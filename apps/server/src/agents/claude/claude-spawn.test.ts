import { query } from "@anthropic-ai/claude-agent-sdk";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { cleanEnvironment, type TreeProcess } from "../../processes/process-tree.ts";
import { windowsProcessTree } from "../../processes/windows-process-tree.ts";
import { isRunning, treeFixture, type TreeFixture } from "../../testing/process-fixtures.ts";
import { claudeSpawner } from "./claude-spawn.ts";

describe.runIf(process.platform === "win32")("Claude Code through the process tree", () => {
  let fixture: TreeFixture;
  beforeEach(async () => {
    fixture = await treeFixture();
  });
  afterEach(() => {
    fixture.dispose();
  });

  test("closing a Session leaves no process behind, detached grandchildren included", async () => {
    // A stand-in for Claude Code: it starts a detached grandchild, as a
    // background task does, then ignores stdin's end, so only the tree's
    // ending can stop it.
    const spawnRoot = claudeSpawner(windowsProcessTree(), 300);
    let root: TreeProcess | undefined;
    const session = query({
      prompt: "hello",
      options: {
        pathToClaudeCodeExecutable: fixture.rootScript,
        env: { ...cleanEnvironment(), ...fixture.rootEnv("linger") },
        spawnClaudeCodeProcess: (options) => {
          const child = spawnRoot(options);
          root = child as TreeProcess;
          return child;
        },
      },
    });
    // The stand-in never answers, so the Session ends in an error; that's fine.
    const drained = (async () => {
      try {
        for await (const message of session) void message;
      } catch {
        // Expected.
      }
    })();

    const grandchild = await fixture.grandchildPid();
    expect(await isRunning(grandchild)).toBe(true);
    session.close();
    await drained;
    await root?.exited;
    expect(root?.pid).toBeDefined();
    expect(await isRunning(root?.pid ?? 0)).toBe(false);
    expect(await isRunning(grandchild)).toBe(false);
  }, 20_000);
});
