import { defineConfig } from "vite";

export default defineConfig({
  build: {
    outDir: "runtime-dist",
    emptyOutDir: true,
    sourcemap: false,
    lib: {
      entry: "runtime/storefront.ts",
      formats: ["iife"],
      name: "Configure3DStorefront",
      fileName: () => "configure3d-runtime.js",
    },
    rollupOptions: {
      output: { inlineDynamicImports: true },
    },
  },
});
