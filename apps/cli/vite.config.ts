// Bundles the `loom` command into one ESM file, dist/loom.mjs. The installed
// app runs it with its own Electron binary as Node (ELECTRON_RUN_AS_NODE=1),
// through resources/bin/loom.cmd; a source checkout runs it with Node.

import { defineConfig } from "vite";

export default defineConfig({
  ssr: { noExternal: true, target: "node" },
  build: {
    ssr: "src/main.ts",
    outDir: "dist",
    emptyOutDir: true,
    target: "node22",
    sourcemap: true,
    minify: false,
    rollupOptions: { output: { format: "es", entryFileNames: "loom.mjs" } },
  },
});
