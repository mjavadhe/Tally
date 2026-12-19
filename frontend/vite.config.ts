import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

const FRONTEND_DIR = path.resolve(__dirname);

// Shared config
const sharedConfig = {
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(FRONTEND_DIR, './src'),
      '@shared': path.resolve(FRONTEND_DIR, './shared/src'),
      '@design': path.resolve(FRONTEND_DIR, '../design'),
    },
  },
  css: {
    postcss: path.resolve(FRONTEND_DIR, './postcss.config.js'),
  },
}

// Voter App
export const voterConfig = defineConfig({
  ...sharedConfig,
  root: './voter',
  base: '/voter/',
  build: {
    outDir: '../dist/voter',
    emptyOutDir: true,
    sourcemap: true,
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, './voter/index.html'),
      },
    },
  },
  server: {
    port: 5173,
    host: true,
    hmr: { port: 5173 },
  },
})

// Admin App
export const adminConfig = defineConfig({
  ...sharedConfig,
  root: './admin',
  base: '/admin/',
  build: {
    outDir: '../dist/admin',
    emptyOutDir: true,
    sourcemap: true,
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, './admin/index.html'),
      },
    },
  },
  server: {
    port: 5174,
    host: true,
    hmr: { port: 5174 },
  },
})

// Display App
export const displayConfig = defineConfig({
  ...sharedConfig,
  root: './display',
  base: '/display/',
  build: {
    outDir: '../dist/display',
    emptyOutDir: true,
    sourcemap: true,
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, './display/index.html'),
      },
    },
  },
  server: {
    port: 5175,
    host: true,
    hmr: { port: 5175 },
  },
})

// Default export (for single app dev)
export default defineConfig({
  ...sharedConfig,
  root: './voter',
  base: '/voter/',
})