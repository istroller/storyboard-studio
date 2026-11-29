// Website build (GitHub Pages). The desktop app keeps using vite.config.ts.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: 'web',
  base: './',
  plugins: [react()],
  server: { fs: { allow: ['..'] } },
  build: {
    outDir: '../dist-web',
    emptyOutDir: true,
    // One self-contained app (React + parser + exporter); ~170 KB gzipped.
    chunkSizeWarningLimit: 800,
  },
});
