import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const { RAILWAYX_BACKEND_ORIGIN = 'http://127.0.0.1:3000' } = loadEnv(mode, process.cwd(), 'RAILWAYX_');
  const proxy = {
    '/api': { target: RAILWAYX_BACKEND_ORIGIN, changeOrigin: true },
    '/socket.io': { target: RAILWAYX_BACKEND_ORIGIN, changeOrigin: true, ws: true },
  };
  return {
    plugins: [react()],
    server: { host: '127.0.0.1', port: 5173, strictPort: true, proxy },
    preview: { host: '127.0.0.1', port: 4173, strictPort: true, proxy },
  };
});
