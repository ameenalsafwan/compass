type ImageVariant = { url?: string | null; width?: number | null }
type ImageAsset = ImageVariant & {
  sizes?: { card?: ImageVariant | null; wide?: ImageVariant | null } | null
}

export const createImageSrcSet = (image: ImageAsset): string | undefined => {
  const variants = [image.sizes?.card, image.sizes?.wide, image]
  const unique = new Map<number, string>()

  for (const variant of variants) {
    if (
      variant &&
      typeof variant.url === 'string' &&
      variant.url.length > 0 &&
      typeof variant.width === 'number' &&
      Number.isSafeInteger(variant.width) &&
      variant.width > 0 &&
      !unique.has(variant.width)
    ) {
      unique.set(variant.width, variant.url)
    }
  }

  const srcSet = [...unique.entries()]
    .sort(([left], [right]) => left - right)
    .map(([width, url]) => `${url} ${width}w`)
    .join(', ')

  return srcSet || undefined
}
