import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import checker from 'vite-plugin-checker';

export default defineConfig({
  plugins: [react(), tailwindcss(), checker({ typescript: true })],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      '@mera/types': path.resolve(__dirname, '../../packages/types/src'),
      '@mera/trpc/client': path.resolve(__dirname, '../../packages/trpc/src/client.ts'),
      '@mera/trpc': path.resolve(__dirname, '../../packages/trpc/src'),
    },
  },
  server: {
    host: true,
    port: 5174,
    strictPort: true,
    proxy: {
      '/trpc': { target: 'http://localhost:3001', changeOrigin: true },
      '/webapi': { target: 'http://localhost:3001', changeOrigin: true },
      '/api': { target: 'http://localhost:3001', changeOrigin: true },
    },
  },
});
