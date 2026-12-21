import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          xlsx: ['xlsx']
        }
      }
    }
  },
  test: {
    environment: 'jsdom',
    globals: false,
    include: ['tests/**/*.test.ts']
  }
});
