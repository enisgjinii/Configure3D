import { defineConfig } from "vite";

export default defineConfig({
  publicDir: false,
  build: {
    outDir: "public/runtime",
    emptyOutDir: true,
    sourcemap: false,
    lib: {
      entry: "runtime/storefront.ts",
      formats: ["iife"],
      name: "Configure3DStorefront",
      fileName: () => "configure3d-runtime.v1.5.1.js",
      cssFileName: "configure3d-runtime.v1.5.1",
    },
    rollupOptions: {
      output: { inlineDynamicImports: true },
    },
  },
});
