import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  base: '/widget/',
  plugins: [vue()],
  server: { proxy: { '/api/work/public': 'http://localhost:3000' } },
});
