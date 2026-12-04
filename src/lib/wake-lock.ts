// Keeping the screen on with the Screen Wake Lock API. The browser drops the lock whenever the
// app is hidden, so it has to be asked for again each time the user comes back.

export type WakeStatus = 'held' | 'released' | 'refused'

interface Sentinel {
  release(): Promise<void>
  addEventListener(type: 'release', listener: () => void): void
}

export interface WakeLockApi {
  request(type: 'screen'): Promise<Sentinel>
}

type VisibilityDoc = Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>

/** Missing in older browsers. */
export function wakeLockApi(): WakeLockApi | null {
  return typeof navigator !== 'undefined' && 'wakeLock' in navigator ? navigator.wakeLock : null
}

/** Holds the screen awake until the returned function is called. */
export function holdScreenAwake(
  api: WakeLockApi,
  doc: VisibilityDoc,
  onStatus: (status: WakeStatus) => void,
): () => void {
  let stopped = false
  let pending = false
  let sentinel: Sentinel | null = null

  const visible = () => doc.visibilityState === 'visible'

  async function acquire() {
    if (stopped || pending || sentinel || !visible()) return
    pending = true
    try {
      const next = await api.request('screen')
      // Stopped while the request was on its way: let go again straight away.
      if (stopped) {
        void next.release().catch(() => {})
        return
      }
      sentinel = next
      next.addEventListener('release', () => {
        sentinel = null
        // Hidden app: expected, we ask again on return. Visible: the device took it back.
        if (!stopped) onStatus(visible() ? 'refused' : 'released')
      })
      onStatus('held')
    } catch {
      if (!stopped) onStatus(visible() ? 'refused' : 'released')
    } finally {
      pending = false
    }
  }

  const onVisibility = () => void acquire()
  doc.addEventListener('visibilitychange', onVisibility)
  void acquire()

  return () => {
    stopped = true
    doc.removeEventListener('visibilitychange', onVisibility)
    void sentinel?.release().catch(() => {})
    sentinel = null
  }
}
