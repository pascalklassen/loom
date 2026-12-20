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
    },
  },
  // Monaco's editor worker as one pre-bundled file (src/code/editor.worker.ts),
  // named here because the dependency scan doesn't follow `?worker` imports.
  optimizeDeps: { include: ["monaco-editor/editor/editor.worker"] },
  build: { outDir: "dist", emptyOutDir: true },
});
