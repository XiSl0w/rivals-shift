import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react(), {
    name: 'desktop-content-security-policy',
    apply: 'build',
    transformIndexHtml() {
      return [{
        tag: 'meta',
        injectTo: 'head-prepend',
        attrs: {
          'http-equiv': 'Content-Security-Policy',
          content: "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https: rivals-asset:; font-src 'self' data:; connect-src 'self' rivals-asset:; base-uri 'none'; form-action 'none'",
        },
      }];
    },
  }],
  base: './',
  server: { port: 5173, strictPort: true },
});
