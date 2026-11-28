import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { FORMAT_CLASS, type ImageFormat, type RecipeImageRow } from '@/lib/images'
import { cn } from '@/lib/utils'
import RecipeImage from '@/components/RecipeImage'

interface Props {
  img: RecipeImageRow
  url: string | undefined
  alt: string
  /** Size limits for where the picture sits (e.g. "max-h-[28rem]"). */
  className?: string
  onOpen: (img: RecipeImageRow) => void
}

/** A recipe picture in its chosen format. Tap to see it whole and large. */
export function RecipePhoto({ img, url, alt, className, onOpen }: Props) {
  const format = (img.format as ImageFormat) in FORMAT_CLASS ? (img.format as ImageFormat) : 'whole'
  if (!url) return null
  return (
    <button
      type="button"
      onClick={() => onOpen(img)}
      aria-label={`Vis bildet større${alt ? `: ${alt}` : ''}`}
      className="block w-full cursor-zoom-in overflow-hidden rounded-xl focus-visible:outline-2 focus-visible:outline-ring"
    >
      <RecipeImage
        url={url}
        alt={alt}
        className={cn(
          FORMAT_CLASS[format],
          // Uncropped pictures keep their own width, so a tall photo is not stretched into a wide box.
          format === 'whole' && 'mx-auto w-auto max-w-full',
          className,
        )}
      />
    </button>
  )
}

/** Full-screen view of one picture. Closes on tap, Esc or the close button. */
export function PhotoViewer({ url, alt, onClose }: { url: string | undefined; alt: string; onClose: () => void }) {
  const [closeBtn, setCloseBtn] = useState<HTMLButtonElement | null>(null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    closeBtn?.focus()
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, closeBtn])

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Bilde"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 print:hidden"
      onClick={onClose}
    >
      <button
        ref={setCloseBtn}
        type="button"
        aria-label="Lukk"
        className="absolute right-3 top-3 flex size-11 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
        onClick={onClose}
      >
        <X className="size-6" />
      </button>
      {url && <img src={url} alt={alt} className="max-h-full max-w-full rounded-md object-contain" />}
    </div>
  )
}
