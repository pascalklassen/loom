// The `loom` command (plan steps 6.4 and 6.5). The installed app runs it as
// `loom` through resources/bin/loom.cmd, which starts Loom's own binary as
// Node. It holds no domain logic: `serve` starts the server, and the other
// commands are clients of its HTTP API.

import { findLayout } from "./layout.ts";
import { serve, servePort } from "./serve.ts";

const usage = `Usage: loom <command> [options]

Commands:
  serve [options]   Run Loom with no window, on http://127.0.0.1:${servePort}.
                    Prints a sign-in link. Options are the server's:
                      --port <n>                  listen on another port
                      --data-dir <dir>            use another data folder
                      --public-origin <https://…> where Tailscale Serve reaches it
  help              Show this help.
`;

const [command, ...args] = process.argv.slice(2);

switch (command) {
  case "serve":
    process.exitCode = await serve(args, findLayout());
    break;
  case undefined:
  case "help":
  case "--help":
  case "-h":
    process.stdout.write(usage);
    break;
  default:
    process.stderr.write(`Unknown command: ${command}\n\n${usage}`);
    process.exitCode = 2;
}
