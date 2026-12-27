import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const apiProxyTarget = process.env.VITE_PROXY_TARGET || 'http://127.0.0.1:8000';

// Prevent Vite dev/preview from resolving `/mobile` to the sibling Expo `mobile/index.js` directory.
const rewriteMobileToSpaIndex = (req, _res, next) => {
  const url = req.url || '';
  const qIdx = url.indexOf('?');
  const path = qIdx >= 0 ? url.slice(0, qIdx) : url;
  const search = qIdx >= 0 ? url.slice(qIdx) : '';
  if (path === '/mobile' || path === '/mobile/' || path.startsWith('/mobile/')) {
    req.url = `/index.html${search}`;
  }
  next();
};

const engibotMobileSpaDevPlugin = () => ({
  name: 'engibot-mobile-spa-dev-rewrite',
  configureServer(server) {
    server.middlewares.use(rewriteMobileToSpaIndex);
  },
  configurePreviewServer(server) {
    server.middlewares.use(rewriteMobileToSpaIndex);
  },
});

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), engibotMobileSpaDevPlugin()],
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
