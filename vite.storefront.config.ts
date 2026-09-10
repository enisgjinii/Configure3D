import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    outDir: 'extensions/configure3d-theme/assets',
    emptyOutDir: false,
    sourcemap: false,
    lib: {
      entry: 'src/storefront.ts',
      formats: ['iife'],
      name: 'Configure3DStorefront',
      fileName: () => 'configure3d.js'
    },
    rollupOptions: {
      output: {
        inlineDynamicImports: true
      }
    }
  }
});
