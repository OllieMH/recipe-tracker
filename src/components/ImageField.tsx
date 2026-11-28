import { useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react'
import {
  FORMAT_CLASS,
  FORMAT_LABEL,
  PLACEMENT_LABEL,
  deleteRecipeImage,
  swapImagePositions,
  thumbPathOf,
  updateRecipeImage,
  uploadRecipeImages,
  useSignedUrls,
  type ImageFormat,
  type Placement,
  type RecipeImageRow,
} from '@/lib/images'
import { readClipboardImage, useImagePaste } from '@/lib/clipboard-image'
import { useImagesDrop } from '@/lib/drop-image'
import { cn } from '@/lib/utils'
import RecipeImage from '@/components/RecipeImage'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'

const PASTE_DENIED = 'Fikk ikke tilgang til utklippstavlen. Trykk Ctrl+V (⌘V) på siden i stedet.'
const NO_CLIPBOARD_IMAGE = 'Fant ikke noe bilde i utklippstavlen.'

const iconBtn =
  'flex size-9 shrink-0 items-center justify-center rounded-md border border-foreground/35 hover:bg-accent disabled:opacity-40 disabled:hover:bg-transparent'

interface SavedProps {
  recipeId: string
  images: RecipeImageRow[]
  steps: { text: string }[]
}

/** Picture controls for a saved recipe (edit page). Every change is saved immediately. */
export function SavedImagesField({ recipeId, images, steps }: SavedProps) {
  const queryClient = useQueryClient()
  const inputRef = useRef<HTMLInputElement>(null)
  const sorted = useMemo(() => [...images].sort((a, b) => a.position - b.position), [images])
  const urls = useSignedUrls(sorted.map((i) => thumbPathOf(i.path)))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function run(action: () => Promise<void>, failMessage: string) {
    setError(null)
    setBusy(true)
    try {
      await action()
    } catch (err) {
      setError(err instanceof Error && err.message.startsWith('Kunne ikke lese') ? err.message : failMessage)
    } finally {
      await queryClient.invalidateQueries({ queryKey: ['recipes'] })
      setBusy(false)
    }
  }

  function onFiles(files: File[]) {
    if (files.length === 0 || busy) return
    void run(() => uploadRecipeImages(recipeId, files, sorted), 'Kunne ikke laste opp bildet. Prøv igjen.').then(() => {
      if (inputRef.current) inputRef.current.value = ''
    })
  }

  useImagePaste((file) => onFiles([file]))
  const drop = useImagesDrop(onFiles)

  async function pasteFromButton() {
    setError(null)
    try {
      const file = await readClipboardImage()
      if (file) onFiles([file])
      else setError(NO_CLIPBOARD_IMAGE)
    } catch {
      setError(PASTE_DENIED)
    }
  }

  const update = (img: RecipeImageRow, patch: Parameters<typeof updateRecipeImage>[1]) =>
    run(() => updateRecipeImage(img, patch, sorted), 'Kunne ikke lagre endringen.')

  return (
    <div {...drop.props} className={cn('-m-2 space-y-3 rounded-md p-2', drop.dragging && 'bg-accent ring-2 ring-primary')}>
      <h2 className="text-xl font-bold">Bilder</h2>

      {sorted.length > 0 && (
        <ul className="space-y-3">
          {sorted.map((img, i) => {
            const placement = img.placement as Placement
            return (
              <li key={img.id} className="flex flex-col gap-3 rounded-lg border border-foreground/15 p-3 sm:flex-row">
                <div className="w-full shrink-0 overflow-hidden rounded-md bg-secondary sm:w-40">
                  <RecipeImage
                    url={urls.data?.get(thumbPathOf(img.path))}
                    alt=""
                    className={cn('max-h-48', FORMAT_CLASS[img.format as ImageFormat] ?? FORMAT_CLASS.whole)}
                  />
                </div>
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap gap-2">
                    <Select
                      aria-label="Plassering"
                      className="w-auto min-w-44"
                      disabled={busy}
                      value={placement}
                      onChange={(e) => void update(img, { placement: e.target.value as Placement })}
                    >
                      {(Object.keys(PLACEMENT_LABEL) as Placement[])
                        .filter((p) => p !== 'step' || steps.length > 0)
                        .map((p) => <option key={p} value={p}>{PLACEMENT_LABEL[p]}</option>)}
                    </Select>
                    <Select
                      aria-label="Format"
                      className="w-auto min-w-36"
                      disabled={busy}
                      value={img.format}
                      onChange={(e) => void update(img, { format: e.target.value as ImageFormat })}
                    >
                      {(Object.keys(FORMAT_LABEL) as ImageFormat[]).map((f) => (
                        <option key={f} value={f}>{FORMAT_LABEL[f]}</option>
                      ))}
                    </Select>
                  </div>
                  {placement === 'step' && (
                    <Select
                      aria-label="Steg"
                      className="w-full"
                      disabled={busy}
                      value={String(img.step_index ?? 0)}
                      onChange={(e) => void update(img, { stepIndex: Number(e.target.value) })}
                    >
                      {steps.map((s, si) => (
                        <option key={si} value={si}>
                          Steg {si + 1}: {s.text.length > 50 ? `${s.text.slice(0, 50)} …` : s.text}
                        </option>
                      ))}
                      {img.step_index != null && img.step_index >= steps.length && (
                        <option value={img.step_index}>Steg {img.step_index + 1} (finnes ikke lenger)</option>
                      )}
                    </Select>
                  )}
                  <div className="flex items-center gap-2">
                    <button type="button" className={iconBtn} aria-label="Flytt opp" disabled={busy || i === 0}
                      onClick={() => void run(() => swapImagePositions(img, sorted[i - 1]), 'Kunne ikke flytte bildet.')}>
                      <ArrowUp className="size-4" />
                    </button>
                    <button type="button" className={iconBtn} aria-label="Flytt ned" disabled={busy || i === sorted.length - 1}
                      onClick={() => void run(() => swapImagePositions(img, sorted[i + 1]), 'Kunne ikke flytte bildet.')}>
                      <ArrowDown className="size-4" />
                    </button>
                    <button type="button" className={cn(iconBtn, 'ml-auto hover:text-destructive')} aria-label="Slett bildet" disabled={busy}
                      onClick={() => void run(() => deleteRecipeImage(img), 'Kunne ikke fjerne bildet.')}>
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <input ref={inputRef} type="file" accept="image/*" multiple className="hidden"
          onChange={(e) => onFiles(Array.from(e.target.files ?? []))} />
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => inputRef.current?.click()}>
          {busy ? 'Lagrer …' : 'Legg til bilder'}
        </Button>
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={pasteFromButton}>Lim inn bilde</Button>
        <span className="text-xs text-muted-foreground">
          Du kan også dra bilder hit eller lime inn med Ctrl+V. Bildene lagres med en gang, uavhengig av «Lagre endringer».
        </span>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  )
}

interface PendingProps {
  files: File[]
  onChange: (files: File[]) => void
}

/**
 * Picture chooser for a recipe that is not saved yet (import review). Uploaded after saving:
 * the first becomes the cover, the rest go to the gallery; placement is changed under «Rediger».
 */
export function PendingImagesField({ files, onChange }: PendingProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [previews, setPreviews] = useState<string[]>([])
  const [pasteError, setPasteError] = useState<string | null>(null)

  const add = (more: File[]) => { setPasteError(null); onChange([...files, ...more]) }
  useImagePaste((f) => add([f]))
  const drop = useImagesDrop(add)

  async function pasteFromButton() {
    setPasteError(null)
    try {
      const f = await readClipboardImage()
      if (f) add([f])
      else setPasteError(NO_CLIPBOARD_IMAGE)
    } catch {
      setPasteError(PASTE_DENIED)
    }
  }

  useEffect(() => {
    const urls = files.map((f) => URL.createObjectURL(f))
    setPreviews(urls)
    return () => urls.forEach((u) => URL.revokeObjectURL(u))
  }, [files])

  return (
    <div {...drop.props} className={cn('-m-2 space-y-2 rounded-md p-2', drop.dragging && 'bg-accent ring-2 ring-primary')}>
      <h2 className="text-xl font-bold">Bilder (valgfritt)</h2>
      {previews.length > 0 && (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {previews.map((url, i) => (
            <li key={url} className="relative overflow-hidden rounded-md bg-secondary">
              <img src={url} alt="" className="aspect-square w-full object-cover" />
              {i === 0 && (
                <span className="absolute left-1.5 top-1.5 rounded bg-background/90 px-1.5 py-0.5 text-xs font-semibold">Forsidebilde</span>
              )}
              <button
                type="button"
                aria-label="Fjern bildet"
                className="absolute right-1.5 top-1.5 flex size-8 items-center justify-center rounded-md bg-background/90 hover:text-destructive"
                onClick={() => onChange(files.filter((_, j) => j !== i))}
              >
                <Trash2 className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <input ref={inputRef} type="file" accept="image/*" multiple className="hidden"
          onChange={(e) => { add(Array.from(e.target.files ?? [])); e.target.value = '' }} />
        <Button type="button" variant="outline" size="sm" onClick={() => inputRef.current?.click()}>
          {files.length > 0 ? 'Legg til flere' : 'Velg bilder'}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={pasteFromButton}>Lim inn bilde</Button>
        <span className="text-xs text-muted-foreground">
          Det første blir forsidebilde. Plassering og format endrer du under «Rediger» etterpå.
        </span>
      </div>
      {pasteError && <p role="alert" className="text-sm text-destructive">{pasteError}</p>}
    </div>
  )
}
