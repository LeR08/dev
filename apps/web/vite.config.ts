import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  // Tauri expects a fixed port and relative asset paths.
  base: "./",
  server: { port: 5173, strictPort: true },
  worker: { format: "es" },
  optimizeDeps: {
    // Emscripten output: let it load its .wasm itself, do not pre-bundle.
    exclude: ["replicad-opencascadejs"],
  },
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 2000,
  },
});
