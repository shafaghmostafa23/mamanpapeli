import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Production is served under /admin/ (see deploy/nginx). Override with ADMIN_BASE.
export default defineConfig(({ command }) => ({
  base: command === 'build' ? (process.env.ADMIN_BASE ?? '/admin/') : '/',
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': process.env.API_URL ?? 'http://localhost:4000',
      '/uploads': process.env.API_URL ?? 'http://localhost:4000',
    },
  },
}));
