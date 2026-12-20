const firstValue = (value: unknown): unknown => Array.isArray(value) ? value[0] : value

export const normalizeSearchQuery = (value: unknown): string => {
  const first = firstValue(value)
  if (typeof first !== 'string') return ''
  return first.replace(/[\\u0000-\\u001f\\u007f]/g, ' ').replace(/[%_]/g, ' ').replace(/\\s+/g, ' ').trim().slice(0, 100).toLowerCase()
}

export const parsePositivePage = (value: unknown): number => {
  const first = firstValue(value)
  if (typeof first !== 'string' || !/^\\d+$/.test(first)) return 1
  const page = Number(first)
  return Number.isSafeInteger(page) && page > 0 ? page : 1
}
