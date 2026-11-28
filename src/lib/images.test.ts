import { describe, expect, it } from 'vitest'
import { arrangeImages, coverOf, scaledSize, thumbPathOf, type RecipeImageRow } from './images'

describe('scaledSize', () => {
  it('fits the longer side and keeps the aspect ratio', () => {
    expect(scaledSize(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200 })
    expect(scaledSize(3000, 4000, 1600)).toEqual({ width: 1200, height: 1600 })
  })
  it('never upscales', () => {
    expect(scaledSize(800, 600, 1600)).toEqual({ width: 800, height: 600 })
  })
  it('never returns a zero size', () => {
    expect(scaledSize(10000, 1, 1600).height).toBe(1)
  })
})

describe('thumbPathOf', () => {
  it('inserts -thumb before the extension', () => {
    expect(thumbPathOf('abc/123.webp')).toBe('abc/123-thumb.webp')
    expect(thumbPathOf('abc/123.jpg')).toBe('abc/123-thumb.jpg')
  })
})

const img = (id: string, position: number, placement: string, step_index: number | null = null): RecipeImageRow => ({
  id, recipe_id: 'r', path: `r/${id}.webp`, position, placement, step_index, format: 'whole',
})

describe('coverOf', () => {
  it('prefers the cover, else the first picture, else null', () => {
    expect(coverOf([img('a', 0, 'gallery'), img('b', 1, 'cover')])?.id).toBe('b')
    expect(coverOf([img('a', 2, 'gallery'), img('b', 1, 'step', 0)])?.id).toBe('b')
    expect(coverOf([])).toBeNull()
  })
})

describe('arrangeImages', () => {
  it('sorts pictures into their places, in position order', () => {
    const a = arrangeImages(
      [img('g2', 5, 'gallery'), img('c', 0, 'cover'), img('d', 1, 'description'), img('s', 2, 'step', 1), img('g1', 3, 'gallery')],
      3,
    )
    expect(a.cover?.id).toBe('c')
    expect(a.description.map((i) => i.id)).toEqual(['d'])
    expect(a.steps.get(1)?.map((i) => i.id)).toEqual(['s'])
    expect(a.gallery.map((i) => i.id)).toEqual(['g1', 'g2'])
  })

  it('moves pictures of removed steps to the gallery', () => {
    const a = arrangeImages([img('s', 0, 'step', 4)], 2)
    expect(a.steps.size).toBe(0)
    expect(a.gallery.map((i) => i.id)).toEqual(['s'])
  })
})
