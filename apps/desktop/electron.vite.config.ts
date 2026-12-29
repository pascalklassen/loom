// Electron main and preload. The window loads the web app from the server,
// so there is no renderer build here.

import { defineConfig } from "electron-vite";

export default defineConfig({
  main: {
    build: {
      // @loom/contract and @loom/pages ship TypeScript source; bundle it. @loom/server stays
      // external: main only resolves the path of its built entry.
      // electron-updater is bundled too, so the installed app needs no node_modules.
      externalizeDeps: { exclude: ["@loom/contract", "@loom/pages", "electron-updater"] },
    },
  },
  preload: {
    build: {
      // A sandboxed preload must be CommonJS.
      rollupOptions: { output: { format: "cjs", entryFileNames: "[name].cjs" } },
    },
  },
});
