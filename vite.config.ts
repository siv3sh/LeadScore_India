import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

// The API compares Origin with Host, so the browser's Host has to reach it.
const proxy = { '/api': { target: 'http://localhost:8787', changeOrigin: false } };

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: { proxy },
  preview: { proxy },
  optimizeDeps: {
    exclude: ['lucide-react'],
  },
});
