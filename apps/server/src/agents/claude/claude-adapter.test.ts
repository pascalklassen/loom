import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { AgentStartError, type AgentAdapter } from "../agent.ts";
import { agentSeamSuite } from "../testing/seam-suite.ts";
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

test("compareVersions orders dotted versions numerically", () => {
  expect(compareVersions("2.1.326", "2.1.326")).toBe(0);
  expect(compareVersions("2.1.99", "2.1.326")).toBeLessThan(0);
  expect(compareVersions("2.2.0", "2.1.999")).toBeGreaterThan(0);
});
