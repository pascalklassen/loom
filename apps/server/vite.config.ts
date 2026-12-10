// Bundles the server into one ESM file, dist/main.mjs, with its dependencies
// inlined. Electron's utilityProcess and plain Node both run that file.
// `--mode development` keeps dev-only flags such as --dev-origin. The SQL
// migrations are copied to dist/migrations, where src/db/stores.ts looks. On
// Windows and Linux, native/loom-job is built and copied to dist/loom-job.exe
// or dist/loom-job, where src/processes/loom-job.ts looks.

import { cpSync, globSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import { buildLoomJob, loomJobName } from "../../tools/scripts/loom-job.mjs";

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

export default defineConfig(({ mode }) => ({
  plugins: [migrations, loomJob],
  define: { LOOM_DEV_BUILD: JSON.stringify(mode === "development") },
  ssr: { noExternal: true, target: "node" },
  build: {
    ssr: "src/main.ts",
    outDir: "dist",
    emptyOutDir: true,
    target: "node22",
    sourcemap: true,
    minify: false,
    rollupOptions: {
      // ws loads these native speedups when present; it works without them.
      external: ["bufferutil", "utf-8-validate"],
      output: { format: "es", entryFileNames: "main.mjs" },
    },
  },
}));
