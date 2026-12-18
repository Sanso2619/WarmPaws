// Thin, failure-tolerant wrapper around localStorage.
//
// Policy: localStorage is for SMALL offline-queue metadata only (report fields,
// timestamps, sync state). Never store photos or other large data URLs here:
// the quota is small (~5 MB) and writes throw when it is exceeded. Photos are
// uploaded to S3 when online and are not part of the offline metadata.

const PREFIX = 'warmpaws:'

export function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(PREFIX + key)
    return raw === null ? fallback : (JSON.parse(raw) as T)
  } catch {
    return fallback
  }
}

/** Returns false if the value could not be saved (quota, private mode, etc.). */
export function writeJson(key: string, value: unknown): boolean {
  try {
    window.localStorage.setItem(PREFIX + key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

export function removeKey(key: string): void {
  try {
    window.localStorage.removeItem(PREFIX + key)
  } catch {
    // Ignore: storage may be unavailable.
  }
}
