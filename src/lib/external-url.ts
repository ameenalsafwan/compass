export const toSafeHttpUrl = (value: unknown): string | null => {
  if (typeof value !== 'string' || !value.trim()) return null
  try {
    const url = new URL(value)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    if (url.username || url.password || !url.hostname) return null
    return url.href
  } catch {
    return null
  }
}
