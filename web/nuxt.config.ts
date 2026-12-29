import { join } from 'node:path'
import { retainAssets } from './retainAssets'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// The repository keeps local Compose and Nuxt development settings together at
// the root. Nuxt otherwise only discovers web/.env when launched with --cwd.
if (process.env.NODE_ENV !== 'production' && typeof process.loadEnvFile === 'function') {
  const repositoryEnv = fileURLToPath(new URL('../.env', import.meta.url))
  if (existsSync(repositoryEnv)) process.loadEnvFile(repositoryEnv)
}

const developmentBackendOrigin = process.env.NUXT_DEV_BACKEND_ORIGIN ?? 'https://localhost'

const comparisonDir =
  process.env.VOLLEY_COMPARISON_DIR ||
  fileURLToPath(new URL('./.data/comparison/', import.meta.url))
const comparisonEnabled = existsSync(join(comparisonDir, 'review.json'))

export default defineNuxtConfig({
  compatibilityDate: '2026-08-01',
  devtools: { enabled: true },
  modules: [
    '@nuxtjs/tailwindcss',
    '@pinia/nuxt',
    '@vite-pwa/nuxt',
    // Register after the PWA module so earlier chunks stay out of its precache.
    (_options, nuxt) => {
      const previous = process.env.VOLLEY_PREVIOUS_NUXT
      if (!previous || nuxt.options.dev || !existsSync(previous)) return
      nuxt.hook('nitro:build:public-assets', nitro =>
        retainAssets(previous, join(nitro.options.output.publicDir, '_nuxt')),
      )
    },
  ],
  // utils, composables, lib and components have the same folders: one for each part of the product.
  imports: { dirs: ['composables/**', 'utils/**'] },
  css: ['~/assets/css/main.css'],
  app: {
    head: {
      title: 'VollyAI',
      htmlAttrs: { lang: 'zh-Hant' },
      meta: [
        {
          name: 'viewport',
          content: 'width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no',
        },
        { name: 'theme-color', content: '#0b0d10' },
        { name: 'apple-mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-status-bar-style', content: 'default' },
        { name: 'apple-mobile-web-app-title', content: 'VollyAI' },
        { name: 'format-detection', content: 'telephone=no' },
      ],
      link: [{ rel: 'apple-touch-icon', sizes: '180x180', href: '/icons/apple-touch-icon.png' }],
    },
  },
  runtimeConfig: {
    comparisonGraphql: 'http://server:4000/graphql',
    public: {
      comparisonEnabled,
      // Browser-facing APIs are same-origin behind Traefik. Do not hard-code localhost,
      // because an iPad reaches the host by LAN IP or DNS name.
      graphqlPath: process.env.NUXT_PUBLIC_GRAPHQL_PATH ?? '/graphql',
      annotationWsPath: process.env.NUXT_PUBLIC_ANNOTATION_WS_PATH ?? '/ws/annotations',
      analysisReviewWsPath:
        process.env.NUXT_PUBLIC_ANALYSIS_REVIEW_WS_PATH ?? '/ws/analysis-reviews',
      coachWsPath: process.env.NUXT_PUBLIC_COACH_WS_PATH ?? '/ws/coach',
      devBackendOrigin: developmentBackendOrigin,
      restBasePath: process.env.NUXT_PUBLIC_REST_BASE_PATH ?? '/api/v1',
      liveHlsBasePath: process.env.NUXT_PUBLIC_LIVE_HLS_BASE_PATH ?? '/hls',
      liveMediaBackend:
        process.env.NUXT_PUBLIC_LIVE_MEDIA_BACKEND ?? process.env.LIVE_MEDIA_BACKEND ?? 'legacy',
    },
  },
  routeRules: {
    '/annotate/**': { ssr: false },
    '/experiments/compare': { ssr: false },
    '/control/**': { ssr: false },
    '/matches/**': { ssr: false },
  },
  nitro: {
    serverAssets: comparisonEnabled ? [{ baseName: 'comparison', dir: comparisonDir }] : [],
    // Nothing in front of the web server compresses its files.
    compressPublicAssets: { gzip: true, brotli: true },
    devProxy: {
      '/graphql': {
        target: `${developmentBackendOrigin}/graphql`,
        changeOrigin: true,
        secure: false,
      },
      '/api': { target: `${developmentBackendOrigin}/api`, changeOrigin: true, secure: false },
      '/hls': { target: `${developmentBackendOrigin}/hls`, changeOrigin: true, secure: false },
      '/ome': { target: `${developmentBackendOrigin}/ome`, changeOrigin: true, secure: false },
    },
  },
  pwa: {
    // A release must never reload the big screen or a coach's page on its own.
    registerType: 'prompt',
    strategies: 'generateSW',
    manifest: {
      id: '/',
      name: 'VollyAI',
      short_name: 'VollyAI',
      description: '排球賽事即時標註、完整 DVR 回放與教練分析',
      lang: 'zh-Hant',
      start_url: '/',
      scope: '/',
      display: 'standalone',
      orientation: 'landscape',
      background_color: '#f4f5f7',
      theme_color: '#0b0d10',
      icons: [
        { src: '/icons/pwa-192.png', sizes: '192x192', type: 'image/png' },
        { src: '/icons/pwa-512.png', sizes: '512x512', type: 'image/png' },
        {
          src: '/icons/pwa-maskable-512.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'maskable',
        },
      ],
    },
    workbox: {
      navigateFallback: '/',
      globPatterns: ['**/*.{js,css,html,ico,png,svg,webmanifest}'],
      runtimeCaching: [
        {
          urlPattern: ({ url }: { url: URL }) =>
            url.pathname.startsWith('/api/v1/analysis-runs/') && url.pathname.endsWith('/review'),
          handler: 'NetworkOnly',
        },
        {
          urlPattern: ({ url }: { url: URL }) => url.pathname.startsWith('/graphql'),
          handler: 'NetworkOnly',
        },
        {
          urlPattern: ({ url }: { url: URL }) =>
            url.pathname.startsWith('/api/v1/media') ||
            url.pathname.startsWith('/hls/') ||
            url.pathname.startsWith('/ome/'),
          handler: 'NetworkOnly',
        },
        {
          // Only the overlay data. Clips have their own store, and exports are too large.
          urlPattern: ({ url }: { url: URL }) =>
            /^\/api\/v1\/analysis-runs\/[^/]+\/(analysis-data-manifest|analysis-frame-chunks\/)/.test(
              url.pathname,
            ),
          handler: 'NetworkFirst',
          options: {
            cacheName: 'analysis-read-cache',
            expiration: { maxEntries: 64, maxAgeSeconds: 86400 },
          },
        },
      ],
    },
    client: { installPrompt: true },
    devOptions: { enabled: false },
  },
  typescript: {
    strict: true,
    // Keep the long-running dev server focused on HMR. Type errors are checked by
    // the explicit `bun run typecheck` gate, which avoids an unbounded vue-tsc
    // watcher repeatedly printing the same diagnostic to redirected stderr.
    typeCheck: process.env.NUXT_TYPECHECK === 'true',
  },
})
