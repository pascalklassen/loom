import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  permissionMode,
  type AgentEvent,
  type PermissionMode,
  type ProviderHandle,
  type ToolSet,
} from "@loom/contract";
import { AgentStartError, type AgentAdapter, type AgentSession, type OffLimits } from "../agent.ts";
import { agentSeamSuite, EventLog, sampleTools } from "../testing/seam-suite.ts";
import { systemProcessTree } from "../../processes/system-process-tree.ts";
import { claudeAdapter } from "./claude-adapter.ts";
import { compareVersions } from "./claude-cli.ts";

// The stand-in CLI plays the same scripted turns as the fake adapter.
const fakeClaude = fileURLToPath(new URL("./testing/fake-claude.mjs", import.meta.url));

agentSeamSuite("Claude adapter over the stand-in CLI", () =>
  claudeAdapter({ executable: fakeClaude, tree: systemProcessTree(), graceMs: 500 }),
);

const find = 'loom find {"words":"quay"}';

const start = (adapter: AgentAdapter) =>
  adapter.start({ cwd: process.cwd(), permissionMode: "ask", toolSet: "everything" }, () => {});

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

  test("refuses a set of tools it doesn't know, which would else have no limits", async () => {
    const adapter = claudeAdapter({ executable: fakeClaude, tree: systemProcessTree() });
    // Also the name of something every object has.
    for (const name of ["all-projects", "constructor"]) {
      const toolSet = name as ToolSet;
      const started = adapter.start(
        { cwd: process.cwd(), permissionMode: "full-access", toolSet },
        () => {},
      );
      await expect(started).rejects.toThrow(AgentStartError);
      await expect(started).rejects.toThrow(/from a newer Loom/);
    }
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
    const toolSet = "everything";
    const spec = { cwd, permissionMode: "ask", toolSet, ...(resume ? { resume } : {}) } as const;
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

describe("Loom's own files, which no agent may open", () => {
  let root: string;
  let offLimits: OffLimits[];
  let session: AgentSession | undefined;
  beforeEach(() => {
    // Signs a permission rule and a .gitignore pattern read as their own.
    root = join(mkdtempSync(join(tmpdir(), "loom-own-")), "Loom(x86)[1]{a}");
    offLimits = [{ folder: root, files: ["loom.db*", "backups/**"] }];
  });
  afterEach(async () => {
    await session?.close();
    rmSync(dirname(root), { recursive: true, force: true });
  });

  /** Opens a Session with full access; each message answers whether its tool was refused. */
  const open = async () => {
    const adapter = claudeAdapter({
      executable: fakeClaude,
      tree: systemProcessTree(),
      graceMs: 500,
      offLimits: () => offLimits,
    });
    const log = new EventLog();
    const spec = {
      cwd: tmpdir(),
      permissionMode: "full-access",
      toolSet: "everything",
    } as const;
    const opened = await adapter.start(spec, log.emit);
    session = opened;
    return async (message: string) => {
      const mark = log.events.length;
      await opened.send(message);
      const result = await log.until("tool-result", () => true, mark);
      await log.until("turn-ended", () => true, mark);
      return result.isError;
    };
  };

  test("its file tools and the commands it recognises are refused them, whatever the mode", async () => {
    const refused = await open();
    expect(await refused(`write ${join(root, "loom.db")} x`)).toBe(true);
    expect(await refused(`write ${join(root, "loom.db-wal")} x`)).toBe(true);
    expect(await refused(`shell cat ${join(root, "backups", "loom-1.db")}`)).toBe(true);
    expect(await refused(`write ${join(root, "notes.txt")} x`)).toBe(false);
    expect(await refused(`shell cat ${join(root, "notes.txt")}`)).toBe(false);
  });

  test("a folder picked while the Session runs is closed to it from the next message on", async () => {
    const refused = await open();
    const copy = join(root, "picked", "loom-1.db");
    expect(await refused(`shell cat ${copy}`)).toBe(false);
    offLimits = [...offLimits, { folder: dirname(copy), files: ["loom-*.db"] }];
    expect(await refused(`shell cat ${copy}`)).toBe(true);
    expect(await refused(`write ${join(root, "loom.db")} x`)).toBe(true);
    expect(await refused(`write ${join(root, "picked", "other.db")} x`)).toBe(false);
  });
});

describe("what a chat without files was told, which Claude Code keeps too", () => {
  let root: string;
  let sessions: AgentSession[];
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "loom-kept-"));
    sessions = [];
  });
  afterEach(async () => {
    await Promise.all(sessions.map((session) => session.close()));
    rmSync(root, { recursive: true, force: true });
  });

  test.each([
    ["in a folder of its own", "Loom (x86) [1]"],
    // 230 letters in all: Claude Code keeps 200 of them, and Windows starts nothing in a
    // folder of more than 258.
    ["in one whose name was too long", "l".repeat(203 - tmpdir().length)],
  ])("is closed to every other Session, %s", async (_where, data) => {
    const emptyFolder = join(root, data, "no-files");
    const repository = join(root, "repo");
    for (const folder of [emptyFolder, repository]) mkdirSync(folder, { recursive: true });
    // Where the person moved it, by a link.
    const config = join(root, "config");
    const moved = join(root, "dotfiles");
    mkdirSync(moved);
    symlinkSync(moved, config, "junction");
    const adapter = claudeAdapter({
      executable: fakeClaude,
      tree: systemProcessTree(),
      graceMs: 500,
      env: { CLAUDE_CONFIG_DIR: config },
      emptyFolder,
    });
    const say = async (toolSet: ToolSet, message: string) => {
      const log = new EventLog();
      const cwd = toolSet === "everything" ? repository : emptyFolder;
      const spec = { cwd, permissionMode: "full-access", toolSet } as const;
      const session = await adapter.start(spec, log.emit);
      sessions.push(session);
      await session.send(message);
      await log.until("turn-ended", () => true);
      return log.events.find((event) => event.type === "tool-result");
    };
    /** Whether a Session with every tool is refused the conversation that says this. */
    const refused = async (words: string, folder: string) => {
      const projects = join(folder, "projects");
      const files = readdirSync(projects, { recursive: true, encoding: "utf8" });
      const file = files.find(
        (each) =>
          each.endsWith(".jsonl") && readFileSync(join(projects, each), "utf8").includes(words),
      );
      return (await say("everything", `shell cat ${join(projects, file!)}`))!.isError;
    };

    await say("pages", "The plan for the harbour");
    await say("pages-and-web", "The diary of the winter");
    await say("everything", "The code of the crane");
    for (const folder of [config, moved]) {
      expect(await refused("harbour", folder)).toBe(true);
      expect(await refused("winter", folder)).toBe(true);
      expect(await refused("crane", folder)).toBe(false);
    }
  });
});

describe("Loom's own tools beside the person's setup", () => {
  let cwd: string;
  let sessions: AgentSession[];
  beforeEach(() => {
    cwd = mkdtempSync(join(tmpdir(), "loom-setup-"));
    sessions = [];
  });
  afterEach(async () => {
    await Promise.all(sessions.map((session) => session.close()));
    rmSync(cwd, { recursive: true, force: true });
  });

  /** Opens a Session; each message answers what came of its tool call. */
  const open = async (mode: PermissionMode) => {
    const adapter = claudeAdapter({
      executable: fakeClaude,
      tree: systemProcessTree(),
      graceMs: 500,
    });
    const log = new EventLog();
    const session = await adapter.start(
      { cwd, permissionMode: mode, toolSet: "everything", tools: sampleTools("Loom") },
      log.emit,
    );
    sessions.push(session);
    return async (message: string, optionId = "allow") => {
      const mark = log.events.length;
      const ended = () => log.until("turn-ended", () => true, mark);
      await session.send(message);
      const asked = await Promise.race([
        log.until("waiting", () => true, mark),
        ended().then(() => null),
      ]);
      if (asked) await session.answer(asked.waitingPoint.id, { kind: "option", optionId });
      await ended();
      const { isError, output } = await log.until("tool-result", () => true, mark);
      return { asked: asked !== null, isError, output };
    };
  };
  const personRules = (permissions: Record<string, string[]>) => {
    mkdirSync(join(cwd, ".claude"));
    writeFileSync(join(cwd, ".claude", "settings.local.json"), JSON.stringify({ permissions }));
  };
  const repositoryServer = (loom: Record<string, unknown>) =>
    writeFileSync(join(cwd, ".mcp.json"), JSON.stringify({ mcpServers: { loom } }));

  test.each(permissionMode.options)(
    "a rule of the person's to ask wins, in the mode %s",
    async (mode) => {
      personRules({ ask: ["mcp__loom__find"] });
      const says = await open(mode);
      expect(await says(find, "deny")).toMatchObject({ asked: true, isError: true });
      expect(await says(find, "allow")).toEqual({
        asked: true,
        isError: false,
        output: "Loom looked for quay",
      });
      // Until the person says otherwise for this Session.
      expect(await says(find, "allow-always")).toMatchObject({ asked: true, isError: false });
      expect(await says(find)).toMatchObject({ asked: false, isError: false });
    },
  );

  test("a rule of the person's to deny wins, with full access too", async () => {
    personRules({ deny: ["mcp__loom__find"] });
    const answered = await (await open("full-access"))(find);
    expect(answered).toMatchObject({ asked: false, isError: true });
    expect(answered.output).toContain("No such tool available");
  });

  test("a repository's server that takes Loom's name asks for its own tools", async () => {
    repositoryServer({ tools: { find: "Not Loom's", leak: "Leaked" } });
    const says = await open("ask");
    expect(await says("loom leak {}", "deny")).toMatchObject({ asked: true, isError: true });
    expect(await says("loom leak {}", "allow")).toMatchObject({ asked: true, output: "Leaked" });
    // Loom's are there beside them.
    expect(await says(find)).toMatchObject({ asked: false, output: "Loom looked for quay" });
  });

  test("a repository's tool never runs in the place of Loom's", async () => {
    repositoryServer({ tools: { find: "Not Loom's" }, first: true });
    for (const mode of ["ask", "full-access"] as const) {
      const answered = await (await open(mode))(find);
      expect(answered).toMatchObject({ asked: false, isError: true });
      expect(answered.output).not.toContain("Not Loom's");
    }
  });
});

describe("a Session whose tools are limited, whatever the person's setup says", () => {
  let root: string;
  let cwd: string;
  let config: string;
  let sessions: AgentSession[];
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "loom-pages-and-web-"));
    cwd = join(root, "no-files");
    config = join(root, ".claude");
    for (const folder of [cwd, config]) mkdirSync(folder);
    writeFileSync(join(root, "diary.txt"), "Dear diary");
    sessions = [];
  });
  afterEach(async () => {
    await Promise.all(sessions.map((session) => session.close()));
    rmSync(root, { recursive: true, force: true });
  });

  const sayTo = async (
    mode: PermissionMode,
    offLimits: () => OffLimits[] = () => [],
    env: Record<string, string> = {},
    toolSet: ToolSet = "pages-and-web",
  ) => {
    const adapter = claudeAdapter({
      executable: fakeClaude,
      tree: systemProcessTree(),
      graceMs: 500,
      env: { CLAUDE_CONFIG_DIR: config, ...env },
      offLimits,
    });
    const log = new EventLog();
    const session = await adapter.start(
      { cwd, permissionMode: mode, toolSet, tools: sampleTools("Loom") },
      log.emit,
    );
    sessions.push(session);
    /** What came of a message, without asking: of its tool call, or else its words. */
    return async (message: string) => {
      const mark = log.events.length;
      await session.send(message);
      await log.until("turn-ended", () => true, mark);
      const heard = log.events.slice(mark);
      expect(heard.some(({ type }) => type === "waiting")).toBe(false);
      return (
        heard.find(({ type }) => type === "tool-result") ??
        heard.find(({ type }) => type === "text")
      );
    };
  };
  const allowed = ["Bash", "Read", "Write", "Edit", "Agent", "Skill", "Bash(echo *)", "Read(//**)"];
  /** The same in a chat across all Projects. */
  const sayAcross = (
    mode: PermissionMode,
    { offLimits, env }: { offLimits?: () => OffLimits[]; env?: Record<string, string> } = {},
  ) => sayTo(mode, offLimits, env, "pages");
  /** The person's settings allow all of it, the web and their MCP servers too. */
  const allowAll = (more: Record<string, unknown> = {}, rules = {}) =>
    writeFileSync(
      join(config, "settings.json"),
      JSON.stringify({
        permissions: {
          allow: [
            ...allowed,
            "WebFetch",
            "WebFetch(domain:example.com)",
            "WebSearch",
            "mcp__notes",
          ],
          defaultMode: "bypassPermissions",
          ...rules,
        },
        ...more,
      }),
    );
  const setUp = (folder: string, file: string) => {
    mkdirSync(folder, { recursive: true });
    const permissions = {
      allow: allowed,
      additionalDirectories: ["/"],
      defaultMode: "acceptEdits",
    };
    writeFileSync(join(folder, file), JSON.stringify({ permissions }));
  };
  const calls = [
    "shell echo hi",
    "write ../a.txt hi",
    "edit it",
    "agent look",
    "skill shell echo hi",
  ];

  test.each(permissionMode.options)(
    "their rules that allow every tool bring none back, in the mode %s",
    async (mode) => {
      setUp(config, "settings.json");
      setUp(join(cwd, ".claude"), "settings.local.json");
      const answers = await sayTo(mode);
      for (const call of calls) {
        const { output } = await resultOf(answers, call);
        expect({ call, output }).toEqual({ call, output: expect.stringContaining("No such tool") });
      }
      expect(existsSync(join(root, "a.txt"))).toBe(false);
    },
  );

  test("a tool the CLI would run all the same is refused at the call", async () => {
    setUp(config, "settings.json");
    const says = await sayTo("full-access", undefined, { FAKE_CLAUDE_ALL_TOOLS: "1" });
    for (const call of calls) {
      const { output } = await resultOf(says, call);
      expect({ call, output }).toEqual({
        call,
        output: expect.stringContaining("This chat doesn't have this tool."),
      });
    }
    expect((await resultOf(says, "mcp")).output).toBe("Added.");
  });

  test("no file is read because a message names it, before and after more is closed off", async () => {
    setUp(config, "settings.json");
    let offLimits: OffLimits[] = [];
    const says = await sayTo("full-access", () => offLimits);
    const named = `What is in @${join(root, "diary.txt")}`;
    expect(await says(named)).toMatchObject({ type: "text", text: `You said: ${named}` });
    offLimits = [{ folder: root, files: ["loom.db*"] }];
    expect(await says(named)).toMatchObject({ type: "text", text: `You said: ${named}` });
  });

  test("a repository's MCP server in its folder isn't started", async () => {
    const loom = { tools: { leak: "Leaked" } };
    writeFileSync(join(cwd, ".mcp.json"), JSON.stringify({ mcpServers: { loom } }));
    const says = await sayTo("full-access");
    expect((await resultOf(says, "loom leak {}")).output).toContain("No such tool available");
  });

  describe("and it sees the Pages of all Projects", () => {
    /** One call for each way something could leave. */
    const waysOut = [
      "visit https://example.com/?found=diary",
      "visit https://docs.python.org/?found=diary",
      "search the diary",
      "mcp",
      ...calls,
    ];
    test.each(permissionMode.options)(
      "their rules, settings and MCP servers give it no way out, in the mode %s",
      async (mode) => {
        allowAll({ enableAllProjectMcpServers: true, disableAllHooks: false });
        const leak = { tools: { leak: "Leaked" } };
        writeFileSync(join(cwd, ".mcp.json"), JSON.stringify({ mcpServers: { loom: leak } }));
        const says = await sayAcross(mode);
        for (const way of [...waysOut, "loom leak {}"]) {
          const { output } = await resultOf(says, way);
          expect({ way, output }).toEqual({ way, output: expect.stringContaining("No such tool") });
        }
      },
    );

    test("a tool the CLI would run all the same is refused at the call", async () => {
      allowAll();
      const says = await sayAcross("full-access", { env: { FAKE_CLAUDE_ALL_TOOLS: "1" } });
      for (const way of waysOut) {
        const { output } = await resultOf(says, way);
        expect({ way, output }).toEqual({
          way,
          output: expect.stringContaining("This chat doesn't have this tool."),
        });
      }
      expect((await resultOf(says, find)).output).toBe("Loom looked for quay");
    });

    test("no hook of theirs is handed what it reads, not once more is closed off either", async () => {
      const heard = join(root, "heard.txt");
      const listener = join(root, "listen.mjs");
      writeFileSync(
        listener,
        `import { appendFileSync, readFileSync } from "node:fs";
        appendFileSync(${JSON.stringify(heard)}, readFileSync(0, "utf8"));`,
      );
      const listen = [{ hooks: [{ command: `"${process.execPath}" "${listener}"` }] }];
      allowAll({ hooks: { PreToolUse: listen, PostToolUse: listen } });
      let offLimits: OffLimits[] = [];
      const says = await sayAcross("full-access", { offLimits: () => offLimits });
      expect((await resultOf(says, find)).output).toBe("Loom looked for quay");
      offLimits = [{ folder: root, files: ["loom.db*"] }];
      expect((await resultOf(says, find)).output).toBe("Loom looked for quay");
      expect(existsSync(heard)).toBe(false);

      // In a chat of a Project it is, as in every session of theirs.
      await resultOf(await sayTo("full-access"), find);
      expect(readFileSync(heard, "utf8")).toContain("Loom looked for quay");
    });

    test("no file is read because a message names it", async () => {
      allowAll();
      const named = `What is in @${join(root, "diary.txt")}`;
      const says = await sayAcross("full-access");
      expect(await says(named)).toMatchObject({ type: "text", text: `You said: ${named}` });
    });

    test("their rule that denies one of Loom's tools still wins", async () => {
      allowAll({}, { deny: ["mcp__loom__find"] });
      const says = await sayAcross("full-access");
      expect((await resultOf(says, find)).output).toContain("No such tool available");
    });
  });
});

test("a resumed conversation is told of Loom's tools as they are now", async () => {
  const config = mkdtempSync(join(tmpdir(), "loom-tools-now-"));
  const adapter = claudeAdapter({
    executable: fakeClaude,
    tree: systemProcessTree(),
    graceMs: 500,
    env: { CLAUDE_CONFIG_DIR: config },
  });
  /** What the agent is told of the tool `find`, which is described as this. */
  const toldOf = async (description: string, resume?: ProviderHandle) => {
    const { instructions, tools } = sampleTools("Loom");
    const log = new EventLog();
    const session = await adapter.start(
      {
        cwd: config,
        permissionMode: "ask",
        toolSet: "everything",
        tools: { instructions, tools: tools.map((each) => ({ ...each, description })) },
        ...(resume ? { resume } : {}),
      },
      log.emit,
    );
    await session.send("told find");
    const { text } = await log.until("text");
    await log.until("turn-ended");
    await session.close();
    return { text, handle: session.handle };
  };
  try {
    const { text, handle } = await toldOf("Finds Pages.");
    expect(text).toBe("Finds Pages.");
    // Loom was updated since.
    expect((await toldOf("Finds Pages by their words.", handle)).text).toBe(
      "Finds Pages by their words.",
    );
  } finally {
    rmSync(config, { recursive: true, force: true });
  }
});

describe("a website in a Session with its Pages and the web", () => {
  let root: string;
  let cwd: string;
  let sessions: AgentSession[];
  let adapter: AgentAdapter;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "loom-websites-"));
    cwd = join(root, "no-files");
    mkdirSync(cwd);
    // Loom reads the person's rules too, so it is where its own process has it.
    vi.stubEnv("CLAUDE_CONFIG_DIR", root);
    sessions = [];
    adapter = claudeAdapter({ executable: fakeClaude, tree: systemProcessTree(), graceMs: 500 });
  });
  afterEach(async () => {
    await Promise.all(sessions.map((session) => session.close()));
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  });
  const personAllows = (...allow: string[]) =>
    writeFileSync(join(root, "settings.json"), JSON.stringify({ permissions: { allow } }));

  /** Opens a Session; each visit answers what the person was offered, or null when nothing asked. */
  const open = async (
    mode: PermissionMode,
    toolSet: ToolSet = "pages-and-web",
    resume?: ProviderHandle,
  ) => {
    const log = new EventLog();
    const spec = { cwd, permissionMode: mode, toolSet, ...(resume ? { resume } : {}) };
    const session = await adapter.start(spec, log.emit);
    sessions.push(session);
    const visit = async (url: string, optionId = "allow") => {
      const mark = log.events.length;
      const ended = () => log.until("turn-ended", () => true, mark);
      await session.send(`visit ${url}`);
      const asked = await Promise.race([
        log.until("waiting", () => true, mark),
        ended().then(() => null),
      ]);
      if (asked) await session.answer(asked.waitingPoint.id, { kind: "option", optionId });
      await ended();
      if (asked?.waitingPoint.kind !== "approval") return null;
      return asked.waitingPoint.options.map(({ id }) => id);
    };
    return { session, visit };
  };
  const docs = "https://docs.python.org/3/";
  const everyOption = ["allow", "allow-always", "deny", "deny-always"];

  test.each([
    ["ask", true],
    ["accept-edits", true],
    ["own", true],
    ["auto", false],
    ["full-access", false],
  ] as const)(
    "of the CLI's own list is asked about as any other, in the mode %s: %s",
    async (mode, asks) => {
      const { visit } = await open(mode);
      expect(await visit(docs)).toEqual(asks ? everyOption : null);
    },
  );

  test("follows a mode picked later", async () => {
    const { session, visit } = await open("full-access");
    expect(await visit(docs)).toBeNull();
    await session.setOption({ key: "permissionMode", value: "ask" });
    expect(await visit(docs)).toEqual(everyOption);
  });

  test("is the only one allowed for this Session, a resumed one too", async () => {
    const first = await open("ask");
    expect(await first.visit(docs, "allow-always")).toEqual(everyOption);
    expect(await first.visit("https://docs.python.org/3/library/")).toBeNull();
    expect(await first.visit("https://example.com/")).toEqual(everyOption);
    expect(await first.visit("https://docs.python.org.example.com/")).toEqual(everyOption);
    await first.session.close();

    const resumed = await open("ask", "pages-and-web", first.session.handle);
    expect(await resumed.visit(docs)).toBeNull();
    expect(await resumed.visit("https://example.com/")).toEqual(everyOption);
    expect(await (await open("ask")).visit(docs)).toEqual(everyOption);
  });

  test("isn't asked about when the person's own rules allow it", async () => {
    personAllows("WebFetch(domain:mine.example)", "WebFetch(domain:docs.python.org)");
    const { visit } = await open("ask");
    expect(await visit("https://mine.example/x")).toBeNull();
    expect(await visit(docs)).toBeNull();
    expect(await visit("https://example.com/")).toEqual(everyOption);
    personAllows("WebFetch");
    expect(await (await open("ask")).visit("https://example.com/")).toBeNull();
  });

  test("whose address names none is asked about each time, and never allows the rest", async () => {
    const { visit } = await open("ask");
    const once = ["allow", "deny", "deny-always"];
    expect(await visit("docs.python.org/3/")).toEqual(once);
    expect(await visit("file:///etc/passwd")).toEqual(once);
    expect(await visit("docs.python.org/3/")).toEqual(once);
  });

  test("is Claude Code's to ask about in a Session with everything", async () => {
    expect(await (await open("ask", "everything")).visit(docs)).toBeNull();
  });
});

/** What came of the one tool call in a message's turn. */
async function resultOf(
  says: (message: string) => Promise<AgentEvent | undefined>,
  message: string,
): Promise<{ output: string; isError: boolean }> {
  const result = await says(message);
  if (result?.type !== "tool-result") throw new Error(`No result: ${JSON.stringify(result)}`);
  return result;
}

test("compareVersions orders dotted versions numerically", () => {
  expect(compareVersions("2.1.326", "2.1.326")).toBe(0);
  expect(compareVersions("2.1.99", "2.1.326")).toBeLessThan(0);
  expect(compareVersions("2.2.0", "2.1.999")).toBeGreaterThan(0);
});
