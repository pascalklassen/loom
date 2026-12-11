// The `loom` command (plan steps 6.4 and 6.5). The installed app runs it as
// `loom` through resources/bin/loom.cmd, which starts Loom's own binary as
// Node. It holds no domain logic: `serve` starts the server, and the other
// commands are clients of its HTTP API, found through `server.json` in the
// data folder.

import { parseArgs } from "node:util";
import { ORPCError } from "@orpc/client";
import * as commands from "./commands.ts";
import { connect, defaultDataDir, NotRunningError, type Connection } from "./connect.ts";
import { findLayout } from "./layout.ts";
import { serve, servePort } from "./serve.ts";

const usage = `Usage: loom <command> [options]

Commands:
  serve [options]        Run Loom with no window, on http://127.0.0.1:${servePort}.
                         Prints a sign-in link. Options are the server's:
                           --port <n>                  listen on another port
                           --data-dir <dir>            use another data folder
                           --public-origin <https://…> where Tailscale Serve reaches it
  status                 Whether Loom runs, and which Sessions work or wait for you.
  projects               The Projects.
  workspaces [--project <id>] The workspaces, of one Project or all.
  sessions               The Sessions: Chats and the workspaces' agents.
  transcript <session>   One Session's conversation so far.
  link                   A sign-in link for another device (works once, 10 minutes).
  help                   Show this help.

Options for every command but serve:
  --json                 Print what the server answered, as JSON.
  --data-dir <dir>       The data folder of the Loom to ask. Default: LOOM_DATA_DIR,
                         else the app's.
`;

const [command, ...args] = process.argv.slice(2);

type Run = (
  connection: Connection,
  out: commands.Output,
  positionals: string[],
  project?: string,
) => Promise<void>;

const clientCommands: Record<string, { run: Run; positionals: number; project?: boolean }> = {
  status: { run: (c, out) => commands.status(c, out), positionals: 0 },
  projects: { run: (c, out) => commands.projects(c, out), positionals: 0 },
  workspaces: {
    run: (c, out, _, project) => commands.workspaces(c, out, project ? { project } : {}),
    positionals: 0,
    project: true,
  },
  sessions: { run: (c, out) => commands.sessions(c, out), positionals: 0 },
  transcript: {
    run: (c, out, [sessionId]) => commands.transcript(c, out, sessionId!),
    positionals: 1,
  },
  link: { run: (c, out) => commands.link(c, out), positionals: 0 },
};

process.exitCode = await main();

async function main(): Promise<number> {
  if (command === "serve") return serve(args, findLayout());
  if (command === undefined || command === "help" || command === "--help" || command === "-h") {
    process.stdout.write(usage);
    return 0;
  }
  const spec = clientCommands[command];
  if (!spec) return usageError(`Unknown command: ${command}`);

  let parsed;
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      options: {
        json: { type: "boolean", default: false },
        "data-dir": { type: "string" },
        ...(spec.project ? { project: { type: "string" } } : {}),
      },
    });
  } catch (error) {
    return usageError((error as Error).message);
  }
  if (parsed.positionals.length !== spec.positionals) {
    return usageError(
      spec.positionals === 0
        ? `loom ${command} takes no arguments.`
        : `loom ${command} takes ${spec.positionals} argument.`,
    );
  }

  const out: commands.Output = {
    json: parsed.values.json === true,
    write: (text) => process.stdout.write(text),
  };
  try {
    const dataDir = parsed.values["data-dir"] || process.env.LOOM_DATA_DIR || defaultDataDir();
    const connection = await connect(dataDir);
    const project = parsed.values.project;
    await spec.run(
      connection,
      out,
      parsed.positionals,
      typeof project === "string" ? project : undefined,
    );
    return 0;
  } catch (error) {
    if (error instanceof NotRunningError) {
      process.stderr.write(`${error.message}\n`);
      return 3;
    }
    if (error instanceof ORPCError) {
      process.stderr.write(`Loom said no: ${error.message}\n`);
      return 1;
    }
    throw error;
  }
}

function usageError(message: string): number {
  process.stderr.write(`${message}\n\n${usage}`);
  return 2;
}
