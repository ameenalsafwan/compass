type PaginatedPage<T> = { docs: T[]; hasNextPage?: boolean | null }

export const collectPaginatedDocs = async <T>(
  fetchPage: (page: number) => Promise<PaginatedPage<T>>,
): Promise<T[]> => {
  const documents: T[] = []
  let page = 1

  while (true) {
    const result = await fetchPage(page)
    documents.push(...result.docs)
    if (!result.hasNextPage) return documents
    page += 1
  }
}
