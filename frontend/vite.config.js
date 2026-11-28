import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),

  publicDir: "public",

  plugins: [react()],

  server: {
    host: "localhost",
    port: 5173,
    strictPort: true,
  },

  preview: {
    port: 4173,
  },

  worker: {
    format: "es",
  },

  optimizeDeps: {
    include: ["@bjorn3/browser_wasi_shim"],
  },

  build: {
    outDir: "dist",
    sourcemap: false,
    copyPublicDir: true,
  },
});