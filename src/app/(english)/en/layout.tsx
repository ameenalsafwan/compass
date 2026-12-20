import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import '../../(frontend)/globals.css'
import './english.css'

export const metadata: Metadata = {
  title: { default: 'COMPASS', template: '%s | COMPASS' },
  description: 'A multilingual knowledge magazine.',
  metadataBase: new URL(process.env.NEXT_PUBLIC_SERVER_URL || 'http://localhost:3000'),
  alternates: { canonical: '/en', languages: { en: '/en', ar: '/' } },
  openGraph: {
    type: 'website',
    siteName: 'COMPASS',
    title: 'COMPASS',
    description: 'A multilingual knowledge magazine.',
    locale: 'en_US',
    alternateLocale: ['ar_SA'],
  },
  twitter: { card: 'summary', title: 'COMPASS', description: 'A multilingual knowledge magazine.' },
}

export default function EnglishLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" dir="ltr">
      <body>{children}</body>
    </html>
  )
}
