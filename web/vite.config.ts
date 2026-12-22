import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: { assetsInlineLimit: 0, target: 'es2022' },
  server: { port: 5180, strictPort: true, proxy: { '/api': 'http://localhost:8090', '/in': 'http://localhost:8090' } },
});
