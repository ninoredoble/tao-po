import { defineConfig } from 'vite';

// GitHub Pages cannot send headers, so a build that talks to another host carries its rules in the page.
const api = process.env.VITE_API ? new URL(process.env.VITE_API).origin : '';
const rules = `default-src 'self'; connect-src 'self' ${api}; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'`;

export default defineConfig({
  base: './', // works at / on the Go server and at /tao-po/ on GitHub Pages
  plugins: api
    ? [
        {
          name: 'rules',
          apply: 'build',
          transformIndexHtml: () => [
            {
              tag: 'meta',
              attrs: { 'http-equiv': 'Content-Security-Policy', content: rules },
              injectTo: 'head-prepend',
            },
          ],
        },
      ]
    : [],
  build: { assetsInlineLimit: 0, target: 'es2022' },
  server: {
    port: 5180,
    strictPort: true,
    proxy: { '/api': 'http://localhost:8090', '/in': 'http://localhost:8090' },
  },
});
