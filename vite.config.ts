import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// The frontend lives in app/; the build lands in dist/ (tauri.conf.json frontendDist).
export default defineConfig({
  base: "./",  // the front end is also loaded from file:// by glasshost (docs/glasshost.md)
  plugins: [react(), tailwindcss()],
  root: "app",
  build: { outDir: "../dist", emptyOutDir: true },
  clearScreen: false,
  server: { port: 1430, strictPort: true, watch: { ignored: ["**/src-tauri/**"] } },
});
