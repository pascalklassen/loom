import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import type { ProviderHandle } from "@loom/contract";
import { AgentStartError, type AgentAdapter, type AgentSession } from "../agent.ts";
import { agentSeamSuite, EventLog } from "../testing/seam-suite.ts";
import { systemProcessTree } from "../../processes/system-process-tree.ts";
import { claudeAdapter } from "./claude-adapter.ts";
import { compareVersions } from "./claude-cli.ts";

// The stand-in CLI plays the same scripted turns as the fake adapter.
const fakeClaude = fileURLToPath(new URL("./testing/fake-claude.mjs", import.meta.url));

agentSeamSuite("Claude adapter over the stand-in CLI", () =>
  claudeAdapter({ executable: fakeClaude, tree: systemProcessTree(), graceMs: 500 }),
);

const start = (adapter: AgentAdapter) =>
  adapter.start({ cwd: process.cwd(), permissionMode: "ask" }, () => {});

describe("Claude adapter start-up", () => {
  test("refuses a CLI older than the minimum, naming the version it needs", async () => {
    const adapter = claudeAdapter({
      executable: fakeClaude,
      tree: systemProcessTree(),
      env: { FAKE_CLAUDE_VERSION: "2.1.300" },
    });
    await expect(start(adapter)).rejects.toThrow(AgentStartError);
    await expect(start(adapter)).rejects.toThrow(/2\.1\.300 is too old.*2\.1\.326/);
  });

  test("refuses a CLI that isn't there", async () => {
    const adapter = claudeAdapter({
      executable: join(tmpdir(), "no-such-folder", "claude.exe"),
      tree: systemProcessTree(),
    });
    await expect(start(adapter)).rejects.toThrow(AgentStartError);
  });
});

describe("what Claude Code suggests, allowed for this Session", () => {
  let root: string;
  let cwd: string;
  let adapter: AgentAdapter;
  let sessions: AgentSession[];
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "loom-rules-"));
    cwd = join(root, "repo");
    mkdirSync(cwd);
    adapter = claudeAdapter({ executable: fakeClaude, tree: systemProcessTree(), graceMs: 500 });
    sessions = [];
  });
  afterEach(async () => {
    await Promise.all(sessions.map((session) => session.close()));
    rmSync(root, { recursive: true, force: true });
  });

  /** Opens a Session whose turns run one at a time; each reports whether it asked. */
  const open = async (resume?: ProviderHandle) => {
    const log = new EventLog();
    const spec = { cwd, permissionMode: "ask", ...(resume ? { resume } : {}) } as const;
    const session = await adapter.start(spec, log.emit);
    sessions.push(session);
    const asks = async (message: string, optionId = "allow") => {
      const mark = log.events.length;
      const ended = () => log.until("turn-ended", () => true, mark);
      await session.send(message);
      const asked = await Promise.race([
        log.until("waiting", () => true, mark),
        ended().then(() => null),
      ]);
      if (asked) await session.answer(asked.waitingPoint.id, { kind: "option", optionId });
      await ended();
      return asked !== null;
    };
    return { session, asks };
  };

  test("several rules at once each hold, for this Session only", async () => {
    const first = await open();
    const both = `shell node build.mjs && node -e "log(1, 2)"`;
    expect(await first.asks(both, "allow-always")).toBe(true);
    expect(await first.asks("shell node build.mjs")).toBe(false);
    expect(await first.asks("shell node deploy.mjs")).toBe(true);
    await first.session.close();

    const resumed = await open(first.session.handle);
    expect(await resumed.asks(`shell node -e "log(1, 2)"`)).toBe(false);
    expect(await resumed.asks("shell node build.mjs")).toBe(false);
    expect(await resumed.asks("shell node deploy.mjs")).toBe(true);

    expect(await (await open()).asks("shell node build.mjs")).toBe(true);
    expect(existsSync(join(cwd, ".claude"))).toBe(false);
  });

  test("a folder holds for every file in it, for this Session only", async () => {
    const first = await open();
    expect(await first.asks("write ../notes/a.txt one", "allow-always")).toBe(true);
    expect(await first.asks("write ../notes/deep/b.txt two")).toBe(false);
    expect(await first.asks("write ../elsewhere/c.txt three")).toBe(true);
    await first.session.close();

    const resumed = await open(first.session.handle);
    expect(await resumed.asks("write ../notes/d.txt four")).toBe(false);
    expect(await resumed.asks("write ../elsewhere/c.txt five")).toBe(true);

    expect(await (await open()).asks("write ../notes/a.txt six")).toBe(true);
    expect(existsSync(join(cwd, ".claude"))).toBe(false);
  });

  test("a permission mode picked later replaces the one an answer allowed", async () => {
    const first = await open();
    expect(await first.asks("write a.txt one", "allow-always")).toBe(true);
    await first.session.setOption({ key: "permissionMode", value: "ask" });
    expect(await first.asks("write b.txt two")).toBe(true);
    await first.session.close();

    const resumed = await open(first.session.handle);
    expect(await resumed.asks("write c.txt three")).toBe(true);
  });
});

test("compareVersions orders dotted versions numerically", () => {
  expect(compareVersions("2.1.326", "2.1.326")).toBe(0);
  expect(compareVersions("2.1.99", "2.1.326")).toBeLessThan(0);
  expect(compareVersions("2.2.0", "2.1.999")).toBeGreaterThan(0);
});
