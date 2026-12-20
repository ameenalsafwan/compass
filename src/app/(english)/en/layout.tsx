import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import '../../(frontend)/globals.css'
import './english.css'

export const metadata: Metadata = {
  title: { default: 'COMPASS', template: '%s | COMPASS' },
  description: 'A multilingual knowledge magazine.',
  metadataBase: new URL(process.env.NEXT_PUBLIC_SERVER_URL || 'http://localhost:3000'),
}

export default function EnglishLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" dir="ltr">
      <body>{children}</body>
    </html>
  )
}
