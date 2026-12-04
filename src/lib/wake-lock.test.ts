import { describe, expect, it, vi } from 'vitest'
import { holdScreenAwake, type WakeLockApi, type WakeStatus } from './wake-lock'

function fakeDoc() {
  const listeners = new Set<() => void>()
  const doc = {
    visibilityState: 'visible' as DocumentVisibilityState,
    addEventListener: (_: string, fn: () => void) => void listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => void listeners.delete(fn),
  }
  const show = (state: DocumentVisibilityState) => {
    doc.visibilityState = state
    listeners.forEach((fn) => fn())
  }
  return { doc: doc as unknown as Document, show, listeners }
}

function fakeSentinel() {
  let onRelease = () => {}
  const release = vi.fn(async () => onRelease())
  return { release, addEventListener: (_: 'release', fn: () => void) => void (onRelease = fn) }
}

function fakeApi() {
  const sentinels: ReturnType<typeof fakeSentinel>[] = []
  const request = vi.fn(async () => {
    const s = fakeSentinel()
    sentinels.push(s)
    return s
  })
  return { api: { request } satisfies WakeLockApi, request, sentinels }
}

const settle = () => new Promise((r) => setTimeout(r, 0))

describe('holdScreenAwake', () => {
  it('takes a lock and releases it when stopped', async () => {
    const { api, sentinels } = fakeApi()
    const { doc, listeners } = fakeDoc()
    const seen: WakeStatus[] = []
    const stop = holdScreenAwake(api, doc, (s) => seen.push(s))
    await settle()
    stop()
    expect(seen).toEqual(['held'])
    expect(sentinels[0].release).toHaveBeenCalledOnce()
    expect(listeners.size).toBe(0)
  })

  it('asks again when the app comes back into view', async () => {
    const { api, request, sentinels } = fakeApi()
    const { doc, show } = fakeDoc()
    const seen: WakeStatus[] = []
    holdScreenAwake(api, doc, (s) => seen.push(s))
    await settle()
    show('hidden')
    await sentinels[0].release() // what the browser does when hidden
    show('visible')
    await settle()
    expect(request).toHaveBeenCalledTimes(2)
    expect(seen).toEqual(['held', 'released', 'held'])
  })

  it('does not take a second lock while one is held', async () => {
    const { api, request } = fakeApi()
    const { doc, show } = fakeDoc()
    holdScreenAwake(api, doc, () => {})
    show('visible')
    await settle()
    show('visible')
    await settle()
    expect(request).toHaveBeenCalledOnce()
  })

  it('waits for a hidden app to be shown', async () => {
    const { api, request } = fakeApi()
    const { doc, show } = fakeDoc()
    show('hidden')
    holdScreenAwake(api, doc, () => {})
    expect(request).not.toHaveBeenCalled()
    show('visible')
    expect(request).toHaveBeenCalledOnce()
  })

  it('reports a refused request', async () => {
    const api: WakeLockApi = { request: () => Promise.reject(new Error('NotAllowedError')) }
    const seen: WakeStatus[] = []
    holdScreenAwake(api, fakeDoc().doc, (s) => seen.push(s))
    await settle()
    expect(seen).toEqual(['refused'])
  })

  it('reports a lock the device takes back while the app is in view', async () => {
    const { api, sentinels } = fakeApi()
    const seen: WakeStatus[] = []
    holdScreenAwake(api, fakeDoc().doc, (s) => seen.push(s))
    await settle()
    await sentinels[0].release()
    expect(seen).toEqual(['held', 'refused'])
  })

  it('releases a lock that arrives after stopping', async () => {
    const { api, sentinels } = fakeApi()
    const seen: WakeStatus[] = []
    holdScreenAwake(api, fakeDoc().doc, (s) => seen.push(s))()
    await settle()
    expect(sentinels[0].release).toHaveBeenCalledOnce()
    expect(seen).toEqual([])
  })
})
