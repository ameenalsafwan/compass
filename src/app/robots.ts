import type { MetadataRoute } from 'next'

export default function robots(): MetadataRoute.Robots {
  const configuredURL = process.env.NEXT_PUBLIC_SERVER_URL || 'http://localhost:3000'
  const baseURL = configuredURL.endsWith('/') ? configuredURL.slice(0, -1) : configuredURL

  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/admin', '/api'],
    },
    sitemap: `${baseURL}/sitemap.xml`,
  }
}
