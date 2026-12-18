import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['icon.svg', 'apple-touch-icon.png', 'pwa-192x192.png', 'pwa-512x512.png', 'sounds/tsp_notify.wav'],
        manifest: {
          id: '/',
          name: 'TSP Exchange System',
          short_name: 'TSP',
          description: 'Caawiye sarrif iyo lacag-dirista USSD, doorashada SIM-ka, SMS Inbox iyo scanner boodhka sarriflaha.',
          theme_color: '#06143D',
          background_color: '#F5F8FC',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2,wasm,wav}'],
          globIgnores: ['**/version.json', '**/ocr/**'],
          navigateFallbackDenylist: [/^\/version\.json$/],
          maximumFileSizeToCacheInBytes: 10 * 1024 * 1024,
          navigateFallback: '/index.html',
          runtimeCaching: [
            {
              urlPattern: /^\/ocr\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'tsp-ocr-cache',
                expiration: {
                  maxEntries: 20,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
              },
            },
            {
              urlPattern: /\/version\.json(\?.*)?$/i,
              handler: 'NetworkOnly',
            },
          ],
        },
        devOptions: {
          enabled: false,
        },
      }),
      // Emits static version.json for live update checks on Cloudflare Pages / static hosts.
      {
        name: 'emit-app-version-json',
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            if (!req.url || !req.url.split('?')[0].endsWith('/version.json')) {
              next();
              return;
            }
            let version = '2.5.0';
            try {
              const appVersionFile = fs.readFileSync(
                path.resolve(__dirname, 'src/lib/app-version.ts'),
                'utf-8',
              );
              const m = appVersionFile.match(
                /APP_BUILTIN_VERSION\s*=\s*['"]([0-9]+\.[0-9]+(?:\.[0-9]+)?)['"]/,
              );
              if (m?.[1]) version = m[1];
            } catch {
              // Keep fallback
            }
            res.setHeader('Content-Type', 'application/json');
            res.setHeader('Cache-Control', 'no-store, max-age=0');
            res.end(JSON.stringify({ version, builtAt: new Date().toISOString() }));
          });
        },
        closeBundle(error?: Error): void {
          if (error) return;
          const distDir = path.resolve(__dirname, 'dist');
          if (!fs.existsSync(distDir)) return;
          let version = '2.5.0';
          try {
            const appVersionFile = fs.readFileSync(
              path.resolve(__dirname, 'src/lib/app-version.ts'),
              'utf-8',
            );
            const m = appVersionFile.match(
              /APP_BUILTIN_VERSION\s*=\s*['"]([0-9]+\.[0-9]+(?:\.[0-9]+)?)['"]/,
            );
            if (m?.[1]) version = m[1];
          } catch {
            // Keep fallback
          }
          fs.writeFileSync(
            path.join(distDir, 'version.json'),
            JSON.stringify({ version, builtAt: new Date().toISOString() }, null, 2),
            'utf-8',
          );
        },
      },
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'lucide-react',
        '@tanstack/react-query',
        '@tanstack/react-router',
      ],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
