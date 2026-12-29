// The page a phone keeps, the Quick note box alone (quick-note/index.html). It is built by
// itself, after the web app and into the same folder, so that it shares no part with that:
// one script and one style sheet, which hold nothing the page doesn't need. In dev, Vite
// serves it with the rest (vite.config.ts), and nothing is kept.

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { keptPageWorker } from "./scripts/kept-page.ts";

const dist = join(import.meta.dirname, "dist");

export default defineConfig({
  plugins: [react({ compiler: { target: "19" } }), tailwindcss(), keepsThePage()],
  // The web app's build has put it there.
  publicDir: false,
  build: {
    outDir: dist,
    emptyOutDir: false,
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 1000,
    rolldownOptions: {
      input: { "quick-note-page": "quick-note/index.html" },
      // The page is there whole once it runs, so nothing of an old one is asked for later.
      output: { codeSplitting: false },
    },
  },
});

/** The fonts of the interface. In words it has no letters for, a phone uses its own. */
const itsFonts = /\/inter-latin(-ext)?-wght-normal-[^/]+\.woff2$/;

/** Writes the page's service worker beside it. */
function keepsThePage(): Plugin {
  return {
    name: "loom-kept-page",
    writeBundle(_options, bundle) {
      const own = Object.keys(bundle).filter(
        (file) => /\.(js|css)$/.test(file) || itsFonts.test(file),
      );
      const files = new Map([["/quick-note/", readFileSync(join(dist, "quick-note/index.html"))]]);
      for (const file of ["first-paint.js", ...own]) {
        files.set(`/${file}`, readFileSync(join(dist, file)));
      }
      writeFileSync(join(dist, "quick-note/sw.js"), keptPageWorker(files));
    },
  };
}
