// The web app. In dev, Vite serves it and proxies the server's routes to a
// server started with `--dev-origin http://localhost:5173`, so the server's
// Host and Origin guards accept the proxied requests.

import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const serverPort = Number(process.env.LOOM_SERVER_PORT ?? 7420);
const target = `http://127.0.0.1:${serverPort}`;

export default defineConfig({
  plugins: [
    tanstackRouter({ target: "react", autoCodeSplitting: true }),
    react({ compiler: { target: "19" } }),
    tailwindcss(),
    fixturesPage(),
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
    },
  },
  build: { outDir: "dist", emptyOutDir: true },
});

/** Dev only: serves the fixture explorer (fixtures.html) at /fixtures. */
function fixturesPage(): Plugin {
  return {
    name: "loom-fixtures-page",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url === "/fixtures" || req.url?.startsWith("/fixtures?")) {
          req.url = req.url.replace("/fixtures", "/fixtures.html");
        }
        next();
      });
    },
  };
}
