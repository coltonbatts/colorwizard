const path = require('path')

/** @type {import('next').NextConfig} */
const isProd = process.env.NODE_ENV === 'production'
const nextConfig = {
  // Keep the workbench visually unobstructed while reviewing in development.
  devIndicators: false,

  // Include consolidated hooks/ alongside Next's default lint directories.
  eslint: {
    dirs: ['app', 'components', 'hooks', 'lib'],
  },

  // Static HTML export is only for `next build` (Vercel + Tauri `out/`).
  // If `output: 'export'` is enabled during `next dev`, App Router CSS can 404 at
  // `/_next/static/css/app/layout.css`, which leaves the app totally unstyled in
  // the browser and Tauri webview.
  ...(isProd ? { output: 'export' } : {}),

  // Optimize package imports to reduce bundle size
  experimental: {
    optimizePackageImports: [
      'framer-motion',
      'culori',
    ],
  },

  // Enable image optimization with modern formats
  images: {
    unoptimized: true,
  },

  // Keep Next's origin-rooted /_next/ URLs. Tauri serves the export at the
  // origin root, while relative URLs resolve inside nested CSS and worker paths.
  // Enable compression for responses
  compress: true,

  // Optimize for production
  productionBrowserSourceMaps: false,

  // Enable strict mode for better error detection in development
  reactStrictMode: true,

  // Pin tracing to this repo so Next does not infer the parent folder as a workspace root.
  outputFileTracingRoot: path.join(__dirname),

  // Dev-only: reduce spurious ChunkLoadError when the browser is slow to fetch large route chunks.
  webpack: (config, { dev, isServer }) => {
    if (dev && !isServer) {
      config.output = {
        ...config.output,
        chunkLoadTimeout: 180000,
      }
    }
    return config
  },
}

module.exports = nextConfig
