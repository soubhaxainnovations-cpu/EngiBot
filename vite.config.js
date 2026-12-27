import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const __dirname = dirname(fileURLToPath(import.meta.url));

const rewriteMobilePath = (req, _res, next) => {
  const url = req.url || '';
  const qIdx = url.indexOf('?');
  const path = qIdx >= 0 ? url.slice(0, qIdx) : url;
  const search = qIdx >= 0 ? url.slice(qIdx) : '';
  if (path === '/mobile' || path === '/mobile/') {
    req.url = `/mobile.html${search}`;
  }
  next();
};

const engibotMobileRoutePlugin = () => ({
  name: 'engibot-mobile-route-rewrite',
  configureServer(server) {
    server.middlewares.use(rewriteMobilePath);
  },
  configurePreviewServer(server) {
    server.middlewares.use(rewriteMobilePath);
  },
});

const apiProxyTarget = process.env.VITE_PROXY_TARGET || 'http://127.0.0.1:8000';

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), engibotMobileRoutePlugin()],
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        mobile: resolve(__dirname, 'mobile.html'),
      },
    },
  },
  server: {
    host: true,
    port: 5173,
    proxy: {
      '/api': {
        target: apiProxyTarget,
        changeOrigin: true,
        secure: false,
      },
      '/uploads': {
        target: apiProxyTarget,
        changeOrigin: true,
        secure: false,
      },
    },
  },
});
