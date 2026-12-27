import { defineConfig } from "vite";

export default defineConfig({
  clearScreen: false,
  // Keeps the web app's PostCSS setup out of this build.
  css: { postcss: {} },
  esbuild: { jsx: "automatic" },
  server: { port: 1420, strictPort: true },
});
