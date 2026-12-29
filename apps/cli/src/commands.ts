// The `loom` command's read commands, and `loom link`. Each asks the server
// through existing procedures and prints the answer: as text, or with --json as
// the procedure gave it. No command holds domain logic.

import {
  allProjects,
  midTurn,
  type Health,
  type Project,
  type Session,
  type SessionSnapshot,
  type SignInLink,
  type Workspace,
  type TranscriptEntry,
} from "@loom/contract";
import { snapshotOf, type Connection } from "./connect.ts";

export interface Output {
  json: boolean;
  write: (text: string) => void;
}

/** The server, and the Sessions that are working or waiting for the person. */
export async function status({ origin, server, client }: Connection, out: Output): Promise<void> {
  const [health, all] = await Promise.all([
    client.system.health() as Promise<Health>,
    snapshotOf<Session[]>(client.session.list()),
  ]);
  const busy = all.filter((session) => midTurn(session.state));
  if (out.json) {
    return print(out, {
      origin,
      pid: server.pid,
      contractVersion: health.contractVersion,
      uptimeMs: health.uptimeMs,
      sessions: busy,
    });
  }
  const working = busy.filter((session) => session.state === "working").length;
  const waiting = busy.length - working;
  out.write(
    `Loom is running at ${origin} (process ${server.pid}, contract v${health.contractVersion}, up ${duration(health.uptimeMs)}).\n`,
  );
  out.write(`Sessions working: ${working}. Waiting for you: ${waiting}.\n`);
  if (busy.length > 0) {
    out.write(
      table(
        busy.map((session) => [
          stateLabel(session.state),
          session.projectId ?? allProjects,
          session.title,
          session.id,
        ]),
      ),
    );
  }
}

export async function projects({ client }: Connection, out: Output): Promise<void> {
  const list = await snapshotOf<Project[]>(client.project.list());
  if (out.json) return print(out, list);
  if (list.length === 0) return out.write("No Projects yet.\n");
  out.write(
    table([
      ["ID", "BASE", "PATH"],
      ...list.map((project) => [
        project.id,
        project.baseBranch ?? "-",
        project.path ?? "no repository",
      ]),
    ]),
  );
}

export async function workspaces(
  { client }: Connection,
  out: Output,
  options: { project?: string },
): Promise<void> {
  const all = await snapshotOf<Workspace[]>(client.workspace.list());
  const list = options.project
    ? all.filter((workspace) => workspace.projectId === options.project)
    : all;
  if (out.json) return print(out, list);
  if (list.length === 0) {
    return out.write(
      options.project ? `No workspaces in ${options.project}.\n` : "No workspaces yet.\n",
    );
  }
  out.write(
    table([
      ["STATE", "PROJECT", "TITLE", "ID"],
      ...list.map((workspace) => [
        workspace.state,
        workspace.projectId,
        shorten(workspace.title),
        workspace.id,
      ]),
    ]),
  );
}

export async function sessions({ client }: Connection, out: Output): Promise<void> {
  const list = await snapshotOf<Session[]>(client.session.list());
  if (out.json) return print(out, list);
  if (list.length === 0) return out.write("No Sessions yet.\n");
  out.write(
    table([
      ["STATE", "PROJECT", "TITLE", "ID"],
      ...list.map((session) => [
        stateLabel(session.state),
        session.projectId ?? allProjects,
        shorten(session.title),
        session.id,
      ]),
    ]),
  );
}

/** One Session's Transcript as it stands now. */
export async function transcript(
  { client }: Connection,
  out: Output,
  sessionId: string,
): Promise<void> {
  const snapshot = await snapshotOf<SessionSnapshot>(client.session.subscribe({ sessionId }));
  if (out.json) return print(out, snapshot);
  const { session, entries } = snapshot;
  out.write(
    `${session.title} (${session.projectId ?? allProjects}, ${stateLabel(session.state)})\n\n`,
  );
  for (const entry of entries) {
    const line = transcriptLine(entry, session.agent);
    if (line !== null) out.write(`${line}\n`);
  }
}

/** A new sign-in link for another device. It spends the previous unused one. */
export async function link({ client }: Connection, out: Output): Promise<void> {
  const signIn = (await client.device.link()) as SignInLink;
  if (out.json) return print(out, signIn);
  out.write(`${signIn.url}\n`);
  out.write(
    `Works once, until ${new Date(signIn.expiresAt).toLocaleTimeString()}. Making a new link cancels this one.\n`,
  );
}

/** A Transcript entry as one or more lines of text, or null to leave it out. */
export function transcriptLine({ event }: TranscriptEntry, agent: string): string | null {
  switch (event.type) {
    case "user-message":
      return `You: ${[event.text, ...(event.attachments ?? []).map(({ name }) => `[${name}]`)].filter(Boolean).join(" ")}`;
    case "text":
    case "text-delta":
      return event.kind === "thinking" ? null : `${agent}: ${event.text}`;
    case "tool-call":
      return `  [${event.name}] ${shorten(toolSummary(event.input), 100)}`;
    case "tool-result":
      return event.isError ? `  [error] ${shorten(event.output, 100)}` : null;
    case "waiting":
      return `  [waiting for you] ${event.waitingPoint.kind}`;
    case "waiting-answered":
      return `  [answered from the ${event.by}]`;
    case "waiting-withdrawn":
      return "  [no longer waiting]";
    case "turn-undone": {
      const undone = event.pages.some((page) => page.undone);
      return `  [Page changes ${undone ? "undone" : "done again"}]`;
    }
    case "turn-ended":
      return event.verdict === "success"
        ? null
        : `  [turn ${event.verdict}${event.error ? `: ${event.error}` : ""}]`;
    case "notice":
      return `  [${event.level}] ${event.text}`;
    case "agent-error":
      return `  [error] ${event.text}`;
    case "ended":
      return `  [the agent's process ended${event.error ? `: ${event.error}` : ""}]`;
    case "turn-started":
      return null;
  }
}

function toolSummary(input: Record<string, unknown>): string {
  for (const key of ["command", "file_path", "path", "pattern", "url", "description"]) {
    const value = input[key];
    if (typeof value === "string") return value;
  }
  return JSON.stringify(input);
}

function stateLabel(state: Session["state"]): string {
  return state === "needs-you" ? "needs you" : state;
}

function print(out: Output, value: unknown): void {
  out.write(`${JSON.stringify(value, null, 2)}\n`);
}

/** Columns padded to their widest cell; the last column is not padded. */
export function table(rows: readonly (readonly string[])[]): string {
  const widths =
    rows[0]?.map((_, column) => Math.max(...rows.map((row) => row[column]?.length ?? 0))) ?? [];
  return rows
    .map((row) =>
      row
        .map((cell, column) => (column === row.length - 1 ? cell : cell.padEnd(widths[column]!)))
        .join("  "),
    )
    .map((line) => `${line}\n`)
    .join("");
}

function shorten(text: string, max = 60): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

function duration(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return "less than a minute";
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `${hours} h ${minutes % 60} min` : `${minutes} min`;
}
