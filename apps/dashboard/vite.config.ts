import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';

export default defineConfig({
  base: '/app/',
  plugins: [react(), tailwind()],
  server: {
    proxy: {
      '/api/auth': 'http://localhost:8080',
      '/api/work': 'http://localhost:3000',
      '/api/analytics': 'http://localhost:8000',
      '/socket.io': { target: 'ws://localhost:3000', ws: true },
    },
  },
});
