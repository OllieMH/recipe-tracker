// Recipes opened on this device, newest first, for "Sist åpnet" on the front page.
// Only a convenience: storage can be unavailable (private mode) and then the list is just empty.

const KEY = 'recently-opened'
const MAX = 12

export function recentlyOpened(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

export function rememberOpened(id: string): void {
  try {
    const next = [id, ...recentlyOpened().filter((x) => x !== id)].slice(0, MAX)
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // not remembered
  }
}
