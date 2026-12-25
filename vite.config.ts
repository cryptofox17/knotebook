import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset URLs, so the plugin also works when hosted under a subpath.
  base: './',
  plugins: [react()],
  build: { emptyOutDir: false },
  server: { port: 4400 },
  preview: { port: 4400, strictPort: true, cors: true },
});
