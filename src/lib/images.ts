// Recipe pictures: resize in the browser, store in the private `recipe-images` bucket,
// read back through short-lived signed URLs.

import { useQuery } from '@tanstack/react-query'
import { supabase } from './supabase'

export const BUCKET = 'recipe-images'
const MAX_FILE_BYTES = 25 * 1024 * 1024 // refuse absurdly large inputs before decoding
const FULL_SIDE = 1600
const THUMB_SIDE = 480
const SIGNED_URL_SECONDS = 3600

/** Fit inside `max` on the longer side. Never upscales. */
export function scaledSize(w: number, h: number, max: number): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(w, h))
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) }
}

/** "<id>/123.webp" -> "<id>/123-thumb.webp" */
export const thumbPathOf = (path: string) => path.replace(/(\.\w+)$/, '-thumb$1')

/** Only files inside the recipe's own folder may be deleted: copies share the original's picture. */
const ownsPath = (recipeId: string, path: string | null | undefined): path is string =>
  !!path && path.startsWith(`${recipeId}/`)

interface Encoded {
  blob: Blob
  ext: string
}

async function encode(bitmap: ImageBitmap, maxSide: number, quality: number): Promise<Encoded> {
  const { width, height } = scaledSize(bitmap.width, bitmap.height, maxSide)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas unavailable')
  ctx.drawImage(bitmap, 0, 0, width, height)

  const toBlob = (type: string) => new Promise<Blob | null>((res) => canvas.toBlob(res, type, quality))
  const webp = await toBlob('image/webp')
  if (webp && webp.type === 'image/webp') return { blob: webp, ext: 'webp' }
  // Some browsers cannot encode WebP and silently return PNG: use JPEG instead.
  const jpeg = await toBlob('image/jpeg')
  if (!jpeg) throw new Error('could not encode image')
  return { blob: jpeg, ext: 'jpg' }
}

export const IMAGE_ERROR = 'Kunne ikke lese bildet. Prøv et JPEG-, PNG- eller WebP-bilde.'

async function prepare(file: File) {
  if (!file.type.startsWith('image/') || file.size > MAX_FILE_BYTES) throw new Error(IMAGE_ERROR)
  let bitmap: ImageBitmap
  try {
    // 'from-image' applies the EXIF rotation phones write into photos
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    throw new Error(IMAGE_ERROR)
  }
  try {
    const full = await encode(bitmap, FULL_SIDE, 0.82)
    const thumb = await encode(bitmap, THUMB_SIDE, 0.8)
    return { full, thumb }
  } finally {
    bitmap.close()
  }
}

const AI_SIDE = 2000 // higher than for pictures: small print has to stay legible
const AI_TARGET_BYTES = 600 * 1024

/**
 * A photo or screenshot made ready for recipe reading: upright, at most 2000 px, JPEG of
 * about 600 KB or less (quality steps down until it fits), as base64 without the data: prefix.
 */
export async function prepareForAi(file: File): Promise<{ mime_type: 'image/jpeg'; data: string }> {
  if (!file.type.startsWith('image/') || file.size > MAX_FILE_BYTES) throw new Error(IMAGE_ERROR)
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    throw new Error(IMAGE_ERROR)
  }
  try {
    const { width, height } = scaledSize(bitmap.width, bitmap.height, AI_SIDE)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error(IMAGE_ERROR)
    ctx.fillStyle = '#fff' // transparent PNG screenshots must not turn black as JPEG
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(bitmap, 0, 0, width, height)

    let blob: Blob | null = null
    for (const quality of [0.85, 0.75, 0.65, 0.55]) {
      blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', quality))
      if (blob && blob.size <= AI_TARGET_BYTES) break
    }
    if (!blob) throw new Error(IMAGE_ERROR)
    const dataUrl = await new Promise<string>((res, rej) => {
      const r = new FileReader()
      r.onload = () => res(r.result as string)
      r.onerror = () => rej(r.error)
      r.readAsDataURL(blob)
    })
    return { mime_type: 'image/jpeg', data: dataUrl.slice(dataUrl.indexOf(',') + 1) }
  } finally {
    bitmap.close()
  }
}

export type Placement = 'cover' | 'description' | 'step' | 'gallery'
export type ImageFormat = 'whole' | 'wide' | 'square'

export interface RecipeImageRow {
  id: string
  recipe_id: string
  path: string
  position: number
  placement: string
  step_index: number | null
  format: string
}

export const PLACEMENT_LABEL: Record<Placement, string> = {
  cover: 'Øverst (forsidebilde)',
  description: 'Ved beskrivelsen',
  step: 'Ved et steg',
  gallery: 'Galleri nederst',
}

export const FORMAT_LABEL: Record<ImageFormat, string> = {
  whole: 'Hele bildet',
  wide: 'Bred (16:9)',
  square: 'Kvadrat',
}

/** Image classes per format: whole is uncropped, the others crop to a fixed shape. */
export const FORMAT_CLASS: Record<ImageFormat, string> = {
  whole: 'h-auto object-contain',
  wide: 'aspect-video object-cover',
  square: 'aspect-square object-cover',
}

const byPosition = (a: RecipeImageRow, b: RecipeImageRow) => a.position - b.position

/** The picture used as the recipe's face: the cover, or else the first one. */
export function coverOf<T extends { placement: string; position: number }>(images: readonly T[] | null | undefined): T | null {
  if (!images?.length) return null
  return images.find((i) => i.placement === 'cover') ?? [...images].sort((a, b) => a.position - b.position)[0]
}

export interface ArrangedImages {
  cover: RecipeImageRow | null
  description: RecipeImageRow[]
  /** Step index -> pictures under that step. */
  steps: Map<number, RecipeImageRow[]>
  gallery: RecipeImageRow[]
}

/**
 * Sorts pictures into their places on the recipe page. A picture tied to a step that no
 * longer exists (steps were removed) goes to the gallery so it is never lost.
 */
export function arrangeImages(images: readonly RecipeImageRow[], stepCount: number): ArrangedImages {
  const out: ArrangedImages = { cover: null, description: [], steps: new Map(), gallery: [] }
  for (const img of [...images].sort(byPosition)) {
    if (img.placement === 'cover' && !out.cover) out.cover = img
    else if (img.placement === 'description') out.description.push(img)
    else if (img.placement === 'step' && img.step_index != null && img.step_index < stepCount) {
      out.steps.set(img.step_index, [...(out.steps.get(img.step_index) ?? []), img])
    } else out.gallery.push(img)
  }
  return out
}

async function removeFiles(recipeId: string, paths: (string | null | undefined)[]) {
  const own = paths.filter((p): p is string => ownsPath(recipeId, p))
  if (own.length === 0) return
  await supabase.storage.from(BUCKET).remove(own.flatMap((p) => [p, thumbPathOf(p)]))
}

/** Resizes and uploads a picture and adds it to the recipe. Returns the new row. */
export async function uploadRecipeImage(
  recipeId: string,
  file: File,
  opts: { placement: Placement; format?: ImageFormat; position: number; stepIndex?: number | null },
): Promise<RecipeImageRow> {
  const { full, thumb } = await prepare(file)
  // Random suffix: several pictures may be uploaded within the same millisecond.
  const path = `${recipeId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${full.ext}`
  const uploadOpts = (b: Blob) => ({ contentType: b.type, cacheControl: '31536000', upsert: false })

  const storage = supabase.storage.from(BUCKET)
  const up1 = await storage.upload(path, full.blob, uploadOpts(full.blob))
  if (up1.error) throw up1.error
  const up2 = await storage.upload(thumbPathOf(path), thumb.blob, uploadOpts(thumb.blob))
  if (up2.error) {
    await removeFiles(recipeId, [path])
    throw up2.error
  }

  const { data, error } = await supabase
    .from('recipe_images')
    .insert({
      recipe_id: recipeId,
      path,
      position: opts.position,
      placement: opts.placement,
      step_index: opts.placement === 'step' ? (opts.stepIndex ?? 0) : null,
      format: opts.format ?? 'whole',
    })
    .select()
    .single()
  if (error) {
    await removeFiles(recipeId, [path])
    throw error
  }
  return data
}

/**
 * Uploads several pictures in order. The first becomes the cover when the recipe has none;
 * the rest go to the gallery. Stops at the first failure and rethrows it.
 */
export async function uploadRecipeImages(recipeId: string, files: File[], existing: readonly RecipeImageRow[]) {
  let hasCover = existing.some((i) => i.placement === 'cover')
  let position = existing.reduce((m, i) => Math.max(m, i.position), -1) + 1
  for (const file of files) {
    await uploadRecipeImage(recipeId, file, { placement: hasCover ? 'gallery' : 'cover', position: position++ })
    hasCover = true
  }
}

/** Change where and how a picture is shown. Making one the cover moves the old cover to the gallery. */
export async function updateRecipeImage(
  img: RecipeImageRow,
  patch: { placement?: Placement; format?: ImageFormat; stepIndex?: number | null; position?: number },
  all: readonly RecipeImageRow[],
): Promise<void> {
  const placement = patch.placement ?? (img.placement as Placement)
  if (placement === 'cover' && img.placement !== 'cover') {
    const old = all.find((i) => i.placement === 'cover' && i.id !== img.id)
    if (old) {
      const { error } = await supabase.from('recipe_images').update({ placement: 'gallery', step_index: null }).eq('id', old.id)
      if (error) throw error
    }
  }
  const { error } = await supabase
    .from('recipe_images')
    .update({
      placement,
      step_index: placement === 'step' ? (patch.stepIndex ?? img.step_index ?? 0) : null,
      ...(patch.format ? { format: patch.format } : {}),
      ...(patch.position != null ? { position: patch.position } : {}),
    })
    .eq('id', img.id)
  if (error) throw error
}

/** Swap the order of two pictures. */
export async function swapImagePositions(a: RecipeImageRow, b: RecipeImageRow): Promise<void> {
  // Equal positions would not move anything: fall back to distinct ones.
  const [pa, pb] = a.position === b.position ? [b.position + 1, a.position] : [b.position, a.position]
  const results = await Promise.all([
    supabase.from('recipe_images').update({ position: pa }).eq('id', a.id),
    supabase.from('recipe_images').update({ position: pb }).eq('id', b.id),
  ])
  for (const r of results) if (r.error) throw r.error
}

export async function deleteRecipeImage(img: RecipeImageRow): Promise<void> {
  const { error } = await supabase.from('recipe_images').delete().eq('id', img.id)
  if (error) throw error
  await removeFiles(img.recipe_id, [img.path])
}

/** Deletes a recipe's own picture files (after deleting the recipe row). */
export const removeImageFiles = removeFiles

/** Signed URLs for a set of object paths. Returns path -> url. */
export function useSignedUrls(paths: (string | null | undefined)[]) {
  const unique = [...new Set(paths.filter((p): p is string => !!p))].sort()
  return useQuery({
    queryKey: ['image-urls', unique],
    enabled: unique.length > 0,
    staleTime: (SIGNED_URL_SECONDS - 600) * 1000,
    queryFn: async () => {
      const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(unique, SIGNED_URL_SECONDS)
      if (error) throw error
      const map = new Map<string, string>()
      for (const row of data) if (row.path && row.signedUrl) map.set(row.path, row.signedUrl)
      return map
    },
  })
}
