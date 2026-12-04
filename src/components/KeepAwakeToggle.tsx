import { useEffect, useState } from 'react'
import { Sun } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { holdScreenAwake, wakeLockApi } from '@/lib/wake-lock'

function readWanted(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}

/**
 * Button that stops the screen from sleeping while this page is open. Recipes and shopping lists
 * each remember their own choice on this device. Renders nothing where the browser can't do it.
 * Meant for a wrapping flex row: the message about a refusal takes a line of its own.
 */
export default function KeepAwakeToggle({ page }: { page: 'recipe' | 'list' }) {
  const key = `keep-awake:${page}`
  const [wanted, setWanted] = useState(() => readWanted(key))
  const [refused, setRefused] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const api = wakeLockApi()

  useEffect(() => {
    if (!api || !wanted) return
    return holdScreenAwake(api, document, (status) => setRefused(status === 'refused'))
  }, [api, wanted, attempt])

  if (!api) return null
  const on = wanted && !refused

  function toggle() {
    // A refused button looks off, so pressing it tries again.
    const next = !on
    setWanted(next)
    setRefused(false)
    setAttempt((n) => n + 1)
    try {
      localStorage.setItem(key, next ? '1' : '0')
    } catch {
      /* private mode etc.: the choice just isn't remembered */
    }
  }

  return (
    <>
      <Button variant={on ? 'default' : 'outline'} size="sm" aria-pressed={on} onClick={toggle} className="print:hidden">
        <Sun aria-hidden />
        Hold skjermen på
      </Button>
      {wanted && refused && (
        <p role="status" className="basis-full text-sm text-muted-foreground print:hidden">
          Enheten tillot ikke å holde skjermen på.
        </p>
      )}
    </>
  )
}
