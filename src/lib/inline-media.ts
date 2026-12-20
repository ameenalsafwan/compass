export const extractInlineMediaIds = (content: unknown): Array<string | number> => {
  const ids = new Set<string | number>()

  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(visit)
      return
    }

    if (!value || typeof value !== 'object') return

    const node = value as Record<string, unknown>
    if (node.type === 'upload' && node.relationTo === 'media') {
      const upload = node.value
      const id =
        upload && typeof upload === 'object' && 'id' in upload
          ? (upload as { id?: unknown }).id
          : upload

      if (typeof id === 'string' || typeof id === 'number') ids.add(id)
    }

    Object.values(node).forEach(visit)
  }

  visit(content)
  return [...ids]
}
