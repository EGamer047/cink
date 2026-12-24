import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  base: "/ui-assets/",
  // Keep hashed chunks available to tabs opened before a local rebuild.
  build: { outDir: "../app/react-static", emptyOutDir: false },
  server: { fs: { allow: [".."] }, proxy: { "/api": "http://127.0.0.1:8000", "/health": "http://127.0.0.1:8000" } }
});
