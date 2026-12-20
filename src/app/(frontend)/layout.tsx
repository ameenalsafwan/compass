import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import './globals.css'

export const metadata: Metadata = {
  title: {
    default: 'البوصلة COMPASS',
    template: '%s | البوصلة COMPASS',
  },
  description: 'مجلة معرفية متعددة اللغات.',
  metadataBase: new URL(process.env.NEXT_PUBLIC_SERVER_URL || 'http://localhost:3000'),
  alternates: { canonical: '/', languages: { ar: '/', en: '/en' } },
  openGraph: {
    type: 'website',
    siteName: 'البوصلة COMPASS',
    title: 'البوصلة COMPASS',
    description: 'مجلة معرفية متعددة اللغات.',
    locale: 'ar_SA',
    alternateLocale: ['en_US'],
  },
  twitter: { card: 'summary', title: 'البوصلة COMPASS', description: 'مجلة معرفية متعددة اللغات.' },
}

export default function FrontendLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <body>{children}</body>
    </html>
  )
}
