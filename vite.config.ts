import { defineConfig } from 'vite';

export default defineConfig({
  base: '/touchline/',
  build: { chunkSizeWarningLimit: 1600 }
});
