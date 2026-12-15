// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

let cachedNotices: Record<string, Uint8Array> | null = null;
let cachedSpineFile = '';
let cachedSpineNotice: Uint8Array | null = null;

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'wing-release-highlights',
      apply: 'build',
      async transformIndexHtml() {
        const { readHighlights, highlightsId } = await import('./scripts/release-highlights.mjs');
        const rows = readHighlights(import.meta.dirname);
        return [{ tag: 'meta', attrs: { name: 'wing-highlights', content: highlightsId(rows) }, injectTo: 'head' }];
      }
    },
    {
      name: 'egret-distribution-notices',
      // Snapshot notices in `configResolved` BEFORE Vite's `emptyOutDir: true` wipes `dist/vendor/...`.
      async configResolved() {
        const { engineNotices } = await import('./server/engine-notices.mjs');
        cachedNotices = engineNotices();
        const { SPINE_LICENSE_FILE, spineLicense } = await import('./server/spine-runtime.mjs');
        cachedSpineFile = SPINE_LICENSE_FILE;
        cachedSpineNotice = spineLicense();
      },
      async generateBundle() {
        const notices = cachedNotices ?? (await import('./server/engine-notices.mjs')).engineNotices();
        const resolve = createRequire(import.meta.url).resolve;
        this.emitFile({
          type: 'asset',
          fileName: 'vendor/prettier/LICENSE.txt',
          source: readFileSync(resolve('prettier/LICENSE'))
        });
        this.emitFile({
          type: 'asset',
          fileName: 'vendor/prettier/THIRD-PARTY-NOTICES.md',
          source: readFileSync(resolve('prettier/THIRD-PARTY-NOTICES.md'))
        });
        for (const [fileName, source] of Object.entries(notices)) {
          this.emitFile({ type: 'asset', fileName, source });
        }
        if (cachedSpineNotice && cachedSpineFile) {
          this.emitFile({ type: 'asset', fileName: cachedSpineFile, source: cachedSpineNotice });
        } else {
          const { SPINE_LICENSE_FILE, spineLicense } = await import('./server/spine-runtime.mjs');
          this.emitFile({ type: 'asset', fileName: SPINE_LICENSE_FILE, source: spineLicense() });
        }
      }
    }
  ],
  server: {
    host: '127.0.0.1',
    port: 5179,
    fs: { allow: ['src', 'public', 'node_modules', 'index.html'] },
    strictPort: true,
    proxy: {
      '/api': { target: 'http://127.0.0.1:4777' },
      '/mcp': { target: 'http://127.0.0.1:4777' },
      '/games-live': { target: 'http://127.0.0.1:4777' },
      '/play/': { target: 'http://127.0.0.1:4777' },
      '/stage.html': { target: 'http://127.0.0.1:4777' },
      '/ws': {
        target: 'ws://127.0.0.1:4777',
        ws: true
      }
    }
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true
  }
});
