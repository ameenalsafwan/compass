import { withPayload } from '@payloadcms/next/withPayload'
import type { NextConfig } from 'next'
import { getSecurityHeaders } from './src/lib/security-headers'

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: getSecurityHeaders(process.env.NODE_ENV === 'production'),
      },
    ]
  },
}

export default withPayload(nextConfig, { devBundleServerPackages: false })
