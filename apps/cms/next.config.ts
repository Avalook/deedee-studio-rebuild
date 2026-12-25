import { withPayload } from '@payloadcms/next/withPayload'
import type { NextConfig } from 'next'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(__filename)
const root = path.resolve(dirname, '../..')

const nextConfig: NextConfig = {
  transpilePackages: ['@dd/ui'],
  // Compiled code with a loader of its own: used as it is, not bundled.
  serverExternalPackages: ['heic-decode', 'libheif-js'],
  // The test instance keeps its own build, so rebuilding the trial instances does not pull files from under it.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  // The app (desktop/) ships only the files the admin really uses.
  ...(process.env.DD_STANDALONE ? { output: 'standalone' as const } : {}),
  outputFileTracingRoot: root,
  // @dd/ui lives outside apps/cms in the workspace.
  turbopack: { root },
  async redirects() {
    return [{ source: '/', destination: '/admin', permanent: false }]
  },
}

export default withPayload(nextConfig, { devBundleServerPackages: false })
