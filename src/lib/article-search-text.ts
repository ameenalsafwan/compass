const lexicalText = (value: unknown): string => {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value.map(lexicalText).filter(Boolean).join(' ')
  if (!value || typeof value !== 'object') return ''

  const record = value as Record<string, unknown>
  const ownText = typeof record.text === 'string' ? record.text : ''
  const rootText = lexicalText(record.root)
  const childrenText = lexicalText(record.children)

  return [ownText, rootText, childrenText].filter(Boolean).join(' ')
}

export const normalizeArticleSearchText = (value: string): string =>
  value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ی/g, 'ي')
    .replace(/ک/g, 'ك')
    .replace(/\s+/g, ' ')
    .trim()

export const buildArticleSearchText = (article: Record<string, unknown>): string => {
  const title = typeof article.title === 'string' ? article.title : ''
  const summary = typeof article.summary === 'string' ? article.summary : ''
  const body = lexicalText(article.content)

  return normalizeArticleSearchText([title, summary, body].filter(Boolean).join(' '))
}

export const buildArticleSearchQueryVariants = (value: string): string[] =>
  [...new Set([value.trim(), normalizeArticleSearchText(value)].filter(Boolean))]
