import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

const backendProxyTarget = process.env.BACKEND_PROXY_TARGET ?? 'http://localhost:8080';
const aiServiceProxyTarget = process.env.AI_SERVICE_PROXY_TARGET ?? 'http://localhost:8000';

export default defineConfig({
  plugins: [react()],
  build: {
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 800,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'vendor-react',
              test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
              priority: 40,
            },
            {
              name: 'vendor-three-core',
              test: /node_modules[\\/]three[\\/]/,
              priority: 35,
            },
            {
              name: 'vendor-r3f',
              test: /node_modules[\\/]@react-three[\\/]/,
              priority: 30,
            },
            {
              name: 'vendor-motion',
              test: /node_modules[\\/](motion|framer-motion)[\\/]/,
              priority: 20,
            },
          ],
        },
      },
    },
  },
  server: {
    proxy: {
      '/api/v1/ai': {
        target: aiServiceProxyTarget,
        changeOrigin: true,
      },
      '/api': {
        target: backendProxyTarget,
        changeOrigin: true,
      },
      '/actuator': {
        target: backendProxyTarget,
        changeOrigin: true,
      },
    },
  },
  test: {
    environment: 'jsdom',
    clearMocks: true,
  },
});
