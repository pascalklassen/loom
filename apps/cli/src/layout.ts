// Where the server's entry and the web build are, seen from the `loom`
// command. Installed, all three sit in the app's resources folder
// (resources/cli, resources/server, resources/web). In a source checkout the
// command runs from apps/cli/dist or apps/cli/src, beside apps/server and
// apps/web. LOOM_SERVER_ENTRY and LOOM_WEB_ROOT override both, for tests and
// images that lay things out their own way.

import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export interface Layout {
  serverEntry: string;
  webRoot: string;
}

export function findLayout(
  here: string = dirname(fileURLToPath(import.meta.url)),
  env: NodeJS.ProcessEnv = process.env,
): Layout {
  const installed: Layout = {
    serverEntry: join(here, "..", "server", "main.mjs"),
    webRoot: join(here, "..", "web"),
  };
  const source: Layout = {
    serverEntry: join(here, "..", "..", "server", "dist", "main.mjs"),
    webRoot: join(here, "..", "..", "web", "dist"),
  };
  const found = existsSync(installed.serverEntry) ? installed : source;
  return {
    serverEntry: env.LOOM_SERVER_ENTRY || found.serverEntry,
    webRoot: env.LOOM_WEB_ROOT || found.webRoot,
  };
}
