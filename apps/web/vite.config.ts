import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import checker from 'vite-plugin-checker'

export default defineConfig({
    plugins: [
        react(),
        tailwindcss(),
        checker({ typescript: true }),
    ],
    resolve: {
        alias: {
            '@': path.resolve(__dirname, './src'),
            '@mera/types': path.resolve(__dirname, '../../packages/types/src'),
            '@mera/db': path.resolve(__dirname, '../../packages/db/src'),
            '@mera/trpc/client': path.resolve(__dirname, '../../packages/trpc/src/client.ts'),
            '@mera/trpc': path.resolve(__dirname, '../../packages/trpc/src'),
        },
    },
    // Vite reads `.env` from `envDir`; the shared `.env` still lives at repo root.
    envDir: path.resolve(__dirname, '../../'),
    build: {
        sourcemap: false,
        minify: 'esbuild',
        rollupOptions: {
            output: {
                entryFileNames: 'assets/[name]-[hash].js',
                chunkFileNames: 'assets/[name]-[hash].js',
                assetFileNames: 'assets/[name]-[hash][extname]',
            },
        },
    },
    server: {
        host: true,
        port: 5173,
        proxy: {
            '/trpc': {
                target: 'http://localhost:3001',
                changeOrigin: true
            },
            '/webapi': {
                target: 'http://localhost:3001',
                changeOrigin: true
            },
            '/api/v1': {
                target: 'http://localhost:3001',
                changeOrigin: true
            }
        }
    }
})
