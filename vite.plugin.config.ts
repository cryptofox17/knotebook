import { defineConfig } from 'vite';

// Penpot's sandbox cannot load modules, so the plugin side is one classic script.
export default defineConfig({
  publicDir: false,
  build: {
    emptyOutDir: false,
    lib: { entry: 'src/plugin/main.ts', formats: ['iife'], name: 'knotebook', fileName: () => 'plugin.js' },
  },
});
