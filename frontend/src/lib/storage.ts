// Storage can be blocked by the browser; the app must work without it.
const VISITED = 'rag.visited'
const API_KEY = 'rag.apiKey'

export function hasUsedApp(): boolean {
  try {
    return localStorage.getItem(VISITED) === '1'
  } catch {
    return false
  }
}

export function markAppUsed() {
  try {
    localStorage.setItem(VISITED, '1')
  } catch {
    // The landing page will simply show again next time.
  }
}

export function loadKey(): string | null {
  try {
    return sessionStorage.getItem(API_KEY)
  } catch {
    return null
  }
}

/** Pass null to remove the key. */
export function saveKey(key: string | null) {
  try {
    if (key) sessionStorage.setItem(API_KEY, key)
    else sessionStorage.removeItem(API_KEY)
  } catch {
    // The key stays in memory only.
  }
}
