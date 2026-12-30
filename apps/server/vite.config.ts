// Bundles the server into one ESM file, dist/main.mjs, with its dependencies
// inlined. dist/pdf-reader.mjs and dist/watcher-process.mjs are others, which it starts
// as processes of their own (src/attachments/pdf-text.ts, src/files/watcher-host.ts).
// Electron's utilityProcess and plain Node both run them.
// `--mode development` keeps dev-only flags such as --dev-origin. The SQL
// migrations are copied to dist/migrations, where src/db/stores.ts looks. On
// Windows and Linux, native/loom-job is built and copied to dist/loom-job.exe
// or dist/loom-job, where src/processes/loom-job.ts looks. @parcel/watcher's
// prebuilt binary for this platform, a native addon that can't be bundled, is
// copied to dist/parcel-watcher.node, where src/files/native-watcher.ts looks.

import { cpSync, globSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import { buildLoomJob, loomJobName } from "../../tools/scripts/loom-job.mjs";
import { watcherBindingName, watcherPackage } from "./src/files/native-watcher.ts";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

const migrations: Plugin = {
  name: "loom-migrations",
  buildStart() {
    for (const file of globSync("*.sql", { cwd: here("src/db/migrations/") }))
      this.addWatchFile(here(`src/db/migrations/${file}`));
  },
  writeBundle() {
    cpSync(here("src/db/migrations"), here("dist/migrations"), { recursive: true });
  },
};

let loomJobBinary: string | null | undefined;
const loomJob: Plugin = {
  name: "loom-job",
  buildStart() {
    // Once per run: watch-mode rebuilds don't rebuild the launcher.
    loomJobBinary ??= buildLoomJob();
  },
  writeBundle() {
    if (loomJobBinary) cpSync(loomJobBinary, here(`dist/${loomJobName}`));
  },
};

const watcherBinary: Plugin = {
  name: "parcel-watcher",
  writeBundle() {
    // The platform's package is an optional dependency of @parcel/watcher.
    const fromServer = createRequire(here("package.json"));
    const fromWatcher = createRequire(fromServer.resolve("@parcel/watcher"));
    cpSync(fromWatcher.resolve(watcherPackage()), here(`dist/${watcherBindingName}`));
  },
};

export default defineConfig(({ mode }) => ({
  plugins: [migrations, loomJob, watcherBinary],
  define: { LOOM_DEV_BUILD: JSON.stringify(mode === "development") },
  ssr: { noExternal: true, target: "node" },
  build: {
    ssr: true,
    outDir: "dist",
    emptyOutDir: true,
    target: "node22",
    sourcemap: true,
    minify: false,
    rollupOptions: {
      input: {
        main: "src/main.ts",
        "pdf-reader": "src/attachments/pdf-reader.ts",
        "watcher-process": "src/files/watcher-process.ts",
      },
      // ws loads these native speedups when present; it works without them.
      external: ["bufferutil", "utf-8-validate"],
      output: { format: "es", entryFileNames: "[name].mjs", chunkFileNames: "[name].mjs" },
    },
  },
}));
