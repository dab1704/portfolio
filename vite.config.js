import { defineConfig } from 'vite';
// `npm run build` writes the finished site into docs/, which GitHub Pages serves.
export default defineConfig({ base: './', build: { outDir: 'docs', emptyOutDir: true, chunkSizeWarningLimit: 900 } });
