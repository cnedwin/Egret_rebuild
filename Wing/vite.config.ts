// SPDX-License-Identifier: Apache-2.0
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'egret-distribution-notices',
      async generateBundle() {
        const { engineNotices } = await import('./server/engine-notices.mjs');
        for (const [fileName, source] of Object.entries(engineNotices())) {
          this.emitFile({ type: 'asset', fileName, source });
        }
        // The licence of the official Spine runtime, which a game with a Spine character carries.
        const { SPINE_LICENSE_FILE, spineLicense } = await import('./server/spine-runtime.mjs');
        this.emitFile({ type: 'asset', fileName: SPINE_LICENSE_FILE, source: spineLicense() });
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
