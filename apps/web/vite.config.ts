// The web app. In dev, Vite serves it and proxies the server's routes to a
// server started with `--dev-origin http://localhost:5173`, so the server's
// Host and Origin guards accept the proxied requests.

import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const serverPort = Number(process.env.LOOM_SERVER_PORT ?? 7420);
const target = `http://127.0.0.1:${serverPort}`;

export default defineConfig({
  plugins: [
    tanstackRouter({ target: "react", autoCodeSplitting: true }),
    react({ compiler: { target: "19" } }),
    tailwindcss(),
  ],
  server: {
    host: "localhost",
    port: 5173,
    strictPort: true,
    // changeOrigin stays false: the server must see Host localhost:5173.
    proxy: {
      "/rpc": { target },
      "/ws": { target, ws: true },
      "/login": { target },
      "/auth": { target },
      // An image tab's bytes.
      "/files/image": { target },
      // The pictures and files in Pages.
      "/attachments": { target },
      "/photos": { target },
      "/exports": { target },
      // What a custom block runs in.
      "/block-frame": { target },
      // What a website in a Page is shown in.
      "/embed-frame": { target },
    },
  },
  // Monaco's editor worker as one pre-bundled file (src/code/editor.worker.ts),
  // named here because the dependency scan doesn't follow `?worker` imports. And
  // what only packages/pages imports: found late, it reloads the page under the
  // first stories to run.
  optimizeDeps: {
    include: [
      "monaco-editor/editor/editor.worker",
      "monaco-editor/nls/lang/de.js",
      "@tiptap/pm/model",
    ],
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    // No small file goes into the CSS or a script as a data: address, which the
    // server's Content-Security-Policy refuses: a subset of the mono font did.
    assetsInlineLimit: 0,
    // Loom, and the desktop app's own windows: Quick note, and the pictures of blocks and Pages.
    rolldownOptions: {
      input: ["index.html", "quick-note.html", "block-picture.html", "page-picture.html"],
    },
  },
});
