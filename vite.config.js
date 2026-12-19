import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [react()],
    server: {
      port: 5173,
      open: true,
      proxy: {
        // Demo only: the access point simulator (npm run proxy).
        '/api/access-point': 'http://localhost:8787',
        // The platform's API (mei-api).
        '/api/v1': { target: env.API_TARGET || 'http://localhost:5227', changeOrigin: true, secure: false },
      },
    },
  };
});
