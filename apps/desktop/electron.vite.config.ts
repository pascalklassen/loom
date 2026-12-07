// Electron main and preload. The window loads the web app from the server,
// so there is no renderer build here.

import { defineConfig } from "electron-vite";

export default defineConfig({
  main: {
    build: {
      // @loom/contract ships TypeScript source; bundle it. @loom/server stays
      // external: main only resolves the path of its built entry.
      externalizeDeps: { exclude: ["@loom/contract"] },
    },
  },
  preload: {
    build: {
      // A sandboxed preload must be CommonJS.
      rollupOptions: { output: { format: "cjs", entryFileNames: "[name].cjs" } },
    },
  },
});
