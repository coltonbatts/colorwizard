import type { Metadata, Viewport } from 'next'
import Script from 'next/script'
import StoreBootstrap from '@/components/StoreBootstrap'
import CanvasPersistenceNotice from '@/components/CanvasPersistenceNotice'
import DesktopRuntimeMount from '@/components/desktop/DesktopRuntimeMount'
import DesktopShellGate from '@/components/desktop/DesktopShellGate'
// The combined stylesheets carry unicode-range, so a browser only fetches the subsets a page uses.
// (The per-subset files, e.g. latin-400.css, have no range, and every one of them was downloaded.)
import '@fontsource/eb-garamond/400.css'
import '@fontsource/eb-garamond/400-italic.css'
import '@fontsource/eb-garamond/500.css'
import '@fontsource/eb-garamond/600.css'
import '@fontsource/eb-garamond/800.css'
import '@fontsource/jetbrains-mono/400.css'
import '@fontsource/jetbrains-mono/500.css'
import '@fontsource/jetbrains-mono/600.css'
import './globals.css'

/**
 * ColorWizard — Chromatic Instrument System
 *
 * Typography:
 * - Display/wordmark: EB Garamond
 * - UI: Helvetica/system sans
 * - Technical: JetBrains Mono
 *
 * Fonts are self-hosted (@fontsource, imported here) so first paint works offline.
 */

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
}

export const metadata: Metadata = {
  title: 'ColorWizard',
  description: 'Open a picture and click any color. See what it is, how to mix it in paint, and which DMC thread matches. Private: your picture never leaves your device.',
  keywords: ['color picker', 'color mixing', 'paint mixing', 'dmc thread match', 'embroidery', 'oil painting', 'artist tools', 'reference photo'],
  openGraph: {
    title: 'ColorWizard',
    description: 'Open a picture and click any color. See what it is, how to mix it in paint, and which DMC thread matches.',
    url: 'https://colorwizard.app',
    siteName: 'ColorWizard',
    images: [
      {
        url: 'https://colorwizard.app/og-image.png',
        width: 1200,
        height: 630,
      },
    ],
    locale: 'en_US',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'ColorWizard',
    description: 'Open a picture and click any color. See what it is, how to mix it in paint, and which DMC thread matches.',
    creator: '@theColtonBatts',
  },
  icons: {
    icon: { url: '/favicon.svg', type: 'image/svg+xml' },
  },
}

// Set by `scripts/build-desktop.mjs`, `scripts/tauri-dev.mjs` and `npm run dev:tauri`.
// Desktop builds mount `TauriAppShell` immediately on the client; web builds render
// `children` directly and only dynamically load `TauriAppShell` if opened inside Tauri.
const isDesktopBuild = process.env.COLORWIZARD_DESKTOP === '1'

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" data-runtime="boot" suppressHydrationWarning>
      <body className="antialiased" suppressHydrationWarning>
        <Script id="runtime-detect" strategy="beforeInteractive">
          {`(() => {
            try {
              const w = window;
              const g = typeof globalThis !== 'undefined' ? globalThis : w;
              // Keep in sync with lib/desktop/detect.ts isDesktopApp() — Tauri v2 sets globalThis.isTauri.
              const isDesktop =
                g.isTauri === true ||
                !!w.isTauri ||
                !!(w.__TAURI__ && w.__TAURI__.core && w.__TAURI__.core.invoke) ||
                !!(w.__TAURI_INTERNALS__ && w.__TAURI_INTERNALS__.invoke);
              document.documentElement.dataset.runtime = isDesktop ? 'desktop' : 'web';
            } catch {
              document.documentElement.dataset.runtime = 'web';
            }
          })();`}
        </Script>
        <Script id="desktop-boot-fallback" strategy="beforeInteractive">
          {`(() => {
            try {
              window.setTimeout(() => {
                const root = document.documentElement;
                if (root.dataset.runtime === 'desktop' && root.dataset.reactMounted !== 'true') {
                  root.dataset.reactMounted = 'true';
                }
              }, 2500);
            } catch {}
          })();`}
        </Script>

        <div className="desktop-boot-splash" aria-hidden="true">
          <div className="desktop-boot-splash__panel">
            <p className="desktop-boot-splash__eyebrow">ColorWizard Pro</p>
            <h1 className="desktop-boot-splash__title">Opening studio…</h1>
            <p className="desktop-boot-splash__subtitle">Loading your workspace, library, and last session.</p>
          </div>
        </div>

        <div className="runtime-app-root">
          <DesktopRuntimeMount />
          <a href="#main-content" className="skip-link">
            Skip to main content
          </a>
          <StoreBootstrap />
          <CanvasPersistenceNotice />
          <DesktopShellGate desktopBuild={isDesktopBuild}>
            {children}
          </DesktopShellGate>
        </div>
      </body>
    </html>
  )
}
