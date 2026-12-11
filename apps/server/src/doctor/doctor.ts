// The Doctor (plan step 5.7): what Loom needs on this machine, checked, with
// a fix in plain words for each failure. Checks run in parallel. They change
// nothing, except that the root check makes the Worktree root when it is
// missing, as the first workspace would. The one fix Loom makes itself, the
// Defender exclusion, asks for the person's approval through Windows' own
// prompt.

import { mkdir, mkdtemp, rm, statfs } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import {
  doctorCheckId,
  type DoctorAction,
  type DoctorCheck,
  type DoctorCheckId,
  type DoctorReport,
  type Project,
} from "@loom/contract";

/** The checks, in the order the Doctor shows them. */
const doctorCheckIds = doctorCheckId.options;
import { claudeCommand, findClaudeExecutable } from "../agents/claude/claude-cli.ts";
import { CommandError, runGh, runGit } from "../git/git-runner.ts";
import type { PathSource } from "../login-shell.ts";
import { isInsideOrSame } from "../paths.ts";
import {
  encodePowerShell,
  installedClaudeVersion,
  runHostCommand,
  runPowerShell,
  type HostResult,
} from "./host-command.ts";
import { checkRemoteAccess, runTailscale } from "./remote-access.ts";

export interface DoctorDeps {
  /** The Worktree root new Worktrees go under. */
  worktreeRoot: () => string;
  projects: () => readonly Project[];
  /** The root Loom excluded from Defender, as recorded. */
  defenderExcludedRoot: () => string | null;
  /** Records that Loom excluded `root` from Defender. */
  recordDefenderExclusion: (root: string) => void;
  /** The port this server listens on; the remote-access check needs it. */
  port?: () => number;
  /** The public origins in force since start. */
  publicOrigins?: readonly string[];
  /** The public origins in Settings, which apply at the next start. */
  storedPublicOrigins?: () => readonly string[];
  /** Where children's PATH came from (login-shell.ts). */
  pathSource?: PathSource;
  /** Runs `tailscale`; tests stand in for it. */
  tailscale?: (args: readonly string[]) => Promise<HostResult>;
  now?: () => number;
}

/** `merge-tree --write-tree` arrived in git 2.38 (docs/decisions/landing.md). */
export const minimumGitVersion = "2.38.0";
/** Less free space than this under the Worktree root fails the check. */
export const minimumFreeBytes = 2 * 1024 ** 3;

const pass = (check: Omit<DoctorCheck, "status" | "fix" | "action">): DoctorCheck => ({
  ...check,
  status: "pass",
  fix: null,
  action: null,
});
const fail = (
  check: Omit<DoctorCheck, "status" | "action">,
  action: DoctorCheck["action"] = null,
): DoctorCheck => ({ ...check, status: "fail", action });
const skip = (check: Omit<DoctorCheck, "status" | "fix" | "action">): DoctorCheck => ({
  ...check,
  status: "skip",
  fix: null,
  action: null,
});

export class Doctor {
  readonly #deps: DoctorDeps;

  constructor(deps: DoctorDeps) {
    this.#deps = deps;
  }

  async run(): Promise<DoctorReport> {
    const checks = await Promise.all(doctorCheckIds.map((id) => this.runOne(id)));
    return { checks, ranAt: (this.#deps.now ?? Date.now)() };
  }

  /** One check alone. */
  runOne(id: DoctorCheckId): Promise<DoctorCheck> {
    switch (id) {
      case "claude":
        return this.#claude();
      case "claude-sign-in":
        return this.#claudeSignIn();
      case "gh":
        return this.#gh();
      case "git":
        return this.#git();
      case "long-paths":
        return this.#longPaths();
      case "worktree-root":
        return this.#worktreeRoot();
      case "defender":
        return this.#defender();
      case "path":
        return Promise.resolve(this.#path());
      case "remote-access":
        return checkRemoteAccess({
          port: this.#deps.port?.() ?? 0,
          active: this.#deps.publicOrigins ?? [],
          stored: this.#deps.storedPublicOrigins?.() ?? [],
          tailscale: this.#deps.tailscale ?? runTailscale,
        });
    }
  }

  async fix(action: DoctorAction): Promise<DoctorCheck> {
    switch (action) {
      case "add-defender-exclusion":
        return this.#addDefenderExclusion();
    }
  }

  async #claude(): Promise<DoctorCheck> {
    const title = "Claude Code";
    const executable = findClaudeExecutable();
    if (!executable) {
      return fail({
        id: "claude",
        title,
        detail: "Loom can't find `claude` on the PATH.",
        fix: "Install Claude Code (https://claude.com/claude-code), then restart Loom.",
      });
    }
    try {
      const version = await installedClaudeVersion(executable);
      return pass({ id: "claude", title, detail: `Claude Code ${version}, at ${executable}.` });
    } catch (error) {
      return fail({
        id: "claude",
        title,
        detail: (error as Error).message,
        fix: "Run `claude update` in a terminal, then check again.",
      });
    }
  }

  async #claudeSignIn(): Promise<DoctorCheck> {
    const title = "Claude Code sign-in";
    const executable = findClaudeExecutable();
    if (!executable) {
      return fail({
        id: "claude-sign-in",
        title,
        detail: "Claude Code isn't installed, so it can't be signed in.",
        fix: "Install Claude Code first.",
      });
    }
    const { command, args } = claudeCommand(executable);
    const result = await runHostCommand(command, [...args, "auth", "status", "--json"]);
    const status = parseClaudeAuth(result.stdout);
    if (status.loggedIn) {
      return pass({
        id: "claude-sign-in",
        title,
        detail: `Signed in${status.method ? ` with ${status.method}` : ""}.`,
      });
    }
    return fail({
      id: "claude-sign-in",
      title,
      detail: result.failure
        ? "Loom couldn't ask Claude Code whether it is signed in."
        : "Claude Code isn't signed in.",
      fix: "Run `claude auth login` in a terminal and sign in, then check again.",
    });
  }

  async #gh(): Promise<DoctorCheck> {
    const title = "GitHub CLI";
    const usedFor = "It is needed only to land workspaces through pull requests.";
    try {
      await runGh(["auth", "status", "--hostname", "github.com"], {
        cwd: process.cwd(),
        kind: "network",
      });
      return pass({ id: "gh", title, detail: "gh is installed and signed in to github.com." });
    } catch (error) {
      const missing = error instanceof CommandError && error.failure === "spawn";
      return fail({
        id: "gh",
        title,
        detail: missing
          ? `Loom can't find \`gh\` on the PATH. ${usedFor}`
          : `gh isn't signed in to github.com. ${usedFor}`,
        fix: missing
          ? "Install the GitHub CLI (https://cli.github.com), then run `gh auth login`."
          : "Run `gh auth login` in a terminal, then check again.",
      });
    }
  }

  async #git(): Promise<DoctorCheck> {
    const title = "Git";
    try {
      const { stdout } = await runGit(["--version"], { cwd: process.cwd(), kind: "read" });
      const version = parseGitVersion(stdout);
      if (version && compareDotted(version, minimumGitVersion) >= 0) {
        return pass({ id: "git", title, detail: `Git ${version}.` });
      }
      return fail({
        id: "git",
        title,
        detail: `Git ${version ?? "of an unknown version"} is too old: Loom needs ${minimumGitVersion} or newer.`,
        fix: "Update Git (https://git-scm.com/downloads), then restart Loom.",
      });
    } catch {
      return fail({
        id: "git",
        title,
        detail: "Loom can't run `git`.",
        fix: "Install Git (https://git-scm.com/downloads), then restart Loom.",
      });
    }
  }

  async #longPaths(): Promise<DoctorCheck> {
    const title = "Long paths";
    if (process.platform !== "win32") {
      return skip({
        id: "long-paths",
        title,
        detail: "Only Windows limits paths to 260 characters.",
      });
    }
    const [registry, gitConfig] = await Promise.all([
      runHostCommand("reg.exe", [
        "query",
        "HKLM\\SYSTEM\\CurrentControlSet\\Control\\FileSystem",
        "/v",
        "LongPathsEnabled",
      ]),
      runGit(["config", "--global", "--get", "core.longpaths"], {
        cwd: process.cwd(),
        kind: "read",
      }).then(
        ({ stdout }) => stdout.trim(),
        () => "",
      ),
    ]);
    const windowsOn = parseLongPathsEnabled(registry.stdout);
    const gitOn = gitConfig.toLowerCase() === "true";
    if (windowsOn && gitOn) {
      return pass({
        id: "long-paths",
        title,
        detail: "Windows and Git both allow paths over 260 characters.",
      });
    }
    const steps = [
      windowsOn
        ? null
        : "In an administrator terminal, run `reg add HKLM\\SYSTEM\\CurrentControlSet\\Control\\FileSystem /v LongPathsEnabled /t REG_DWORD /d 1 /f`.",
      gitOn
        ? null
        : "Run `git config --global core.longpaths true`, so agents' own git commands allow them too.",
    ].filter(Boolean);
    return fail({
      id: "long-paths",
      title,
      detail:
        [
          windowsOn ? null : "Windows limits paths to 260 characters.",
          gitOn ? null : "Git's core.longpaths isn't set.",
        ]
          .filter(Boolean)
          .join(" ") + " Deep folders such as node_modules can then fail in a Worktree.",
      fix: steps.join(" "),
    });
  }

  #path(): DoctorCheck {
    const title = "PATH";
    const source = this.#deps.pathSource ?? { from: "own", why: null };
    const path = process.env.PATH ?? "";
    if (source.from === "login-shell") {
      return pass({
        id: "path",
        title,
        detail: `From your login shell, ${source.shell}, then Loom's own: ${path}`,
      });
    }
    if (source.why === null) {
      return skip({
        id: "path",
        title,
        detail: `Loom uses the PATH it was started with: ${path}`,
      });
    }
    return fail({
      id: "path",
      title,
      detail: `Loom couldn't read the PATH your shell sets up (${source.why}), so it uses the one it was started with: ${path}`,
      fix: "Check that your shell's startup files finish quickly when run without a terminal, then restart Loom. Until then, a command your shell finds may be missing here.",
    });
  }

  async #worktreeRoot(): Promise<DoctorCheck> {
    const title = "Worktree root";
    const root = this.#deps.worktreeRoot();
    const fixRoot = "Choose a different root in Settings.";
    if (!isAbsolute(root)) {
      return fail({
        id: "worktree-root",
        title,
        detail: `${root} isn't a full path.`,
        fix: fixRoot,
      });
    }
    const inside = this.#deps
      .projects()
      .find((project) => isInsideOrSame(project.path, root) || isInsideOrSame(root, project.path));
    if (inside) {
      return fail({
        id: "worktree-root",
        title,
        detail: `${root} and the Project ${inside.name} lie one inside the other.`,
        fix: `${fixRoot} It must be outside every Project.`,
      });
    }
    try {
      await mkdir(root, { recursive: true });
      // Can Loom make and remove a folder there?
      await rm(await mkdtemp(join(root, ".loom-doctor-")), { recursive: true, force: true });
    } catch (error) {
      return fail({
        id: "worktree-root",
        title,
        detail: `Loom can't make folders in ${root}: ${(error as Error).message}`,
        fix: `${fixRoot} Or give your account write access to it.`,
      });
    }
    const space = await statfs(root).catch(() => null);
    const free = space ? space.bavail * space.bsize : null;
    if (free !== null && free < minimumFreeBytes) {
      return fail({
        id: "worktree-root",
        title,
        detail: `Only ${formatBytes(free)} is free under ${root}.`,
        fix: "Free up space on that drive, or choose a root on another drive in Settings.",
      });
    }
    return pass({
      id: "worktree-root",
      title,
      detail: `${root}${free === null ? "" : `, with ${formatBytes(free)} free`}.`,
    });
  }

  async #defender(): Promise<DoctorCheck> {
    const title = "Windows Defender exclusion";
    if (process.platform !== "win32") {
      return skip({ id: "defender", title, detail: "Windows Defender runs only on Windows." });
    }
    const root = this.#deps.worktreeRoot();
    const result = await runPowerShell(
      "$s = Get-MpComputerStatus -ErrorAction Stop; $p = Get-MpPreference -ErrorAction Stop; " +
        "ConvertTo-Json -Compress @{ on = [bool]$s.RealTimeProtectionEnabled; paths = @($p.ExclusionPath) }",
    );
    const status = parseDefenderStatus(result.stdout);
    const why =
      "Defender scans every file a build writes in a Worktree, which can make installs and builds several times slower.";
    if (!status) {
      return skip({
        id: "defender",
        title,
        detail:
          "Windows Defender doesn't seem to run here; another antivirus may. Exclude the Worktree root there if builds are slow.",
      });
    }
    if (!status.realTimeOn) {
      return skip({ id: "defender", title, detail: "Defender's real-time protection is off." });
    }
    const excluded =
      status.paths === null
        ? this.#deps.defenderExcludedRoot() !== null &&
          isInsideOrSame(this.#deps.defenderExcludedRoot()!, root)
        : status.paths.some((path) => isInsideOrSame(path, root));
    if (excluded) {
      return pass({
        id: "defender",
        title,
        detail:
          status.paths === null
            ? `Loom excluded ${root}. (Windows shows the list only to administrators.)`
            : `${root} is excluded from scanning.`,
      });
    }
    return fail(
      {
        id: "defender",
        title,
        detail: `${root} isn't excluded from Defender's scanning. ${why}`,
        fix: "Add the exclusion: Windows asks for an administrator's approval. Only the Worktree root is excluded, never your Projects.",
      },
      "add-defender-exclusion",
    );
  }

  async #addDefenderExclusion(): Promise<DoctorCheck> {
    const root = this.#deps.worktreeRoot();
    await mkdir(root, { recursive: true });
    const inner = encodePowerShell(
      `Add-MpPreference -ExclusionPath '${root.replaceAll("'", "''")}'`,
    );
    // The elevated PowerShell runs hidden; Windows shows its own approval prompt.
    const result = await runPowerShell(
      "$p = Start-Process powershell.exe -Verb RunAs -Wait -PassThru -WindowStyle Hidden " +
        `-ArgumentList '-NoProfile','-NonInteractive','-EncodedCommand','${inner}'; exit $p.ExitCode`,
      { timeoutMs: 5 * 60_000 },
    );
    if (result.exitCode === 0) this.#deps.recordDefenderExclusion(root);
    const check = await this.#defender();
    if (check.status === "fail" && result.exitCode !== 0) {
      return {
        ...check,
        detail: /cancel/i.test(result.stderr)
          ? "The exclusion wasn't added: the approval was declined."
          : `The exclusion wasn't added: ${result.stderr.trim().split("\n")[0] || "PowerShell failed"}.`,
      };
    }
    return check;
  }
}

/** `git version 2.45.1.windows.1` → `2.45.1`. */
export function parseGitVersion(output: string): string | null {
  return /(\d+\.\d+\.\d+)/.exec(output)?.[1] ?? null;
}

export function compareDotted(a: string, b: string): number {
  const [left, right] = [a.split(".").map(Number), b.split(".").map(Number)];
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/** `LongPathsEnabled    REG_DWORD    0x1` → true. */
export function parseLongPathsEnabled(output: string): boolean {
  return /LongPathsEnabled\s+REG_DWORD\s+0x0*1\b/i.test(output);
}

/** What `claude auth status --json` says, without the account's details. */
export function parseClaudeAuth(output: string): { loggedIn: boolean; method: string | null } {
  try {
    const status = JSON.parse(output) as { loggedIn?: unknown; authMethod?: unknown };
    return {
      loggedIn: status.loggedIn === true,
      method: typeof status.authMethod === "string" ? status.authMethod : null,
    };
  } catch {
    return { loggedIn: false, method: null };
  }
}

/**
 * Defender's state, or null when it isn't running. `paths` is null when
 * Windows hides the exclusions from a non-administrator.
 */
export function parseDefenderStatus(
  output: string,
): { realTimeOn: boolean; paths: string[] | null } | null {
  try {
    const status = JSON.parse(output) as { on?: unknown; paths?: unknown };
    const raw = Array.isArray(status.paths) ? status.paths : [];
    const paths = raw.filter((path): path is string => typeof path === "string" && path !== "");
    const hidden = paths.some((path) => /must be an administrator/i.test(path));
    return { realTimeOn: status.on === true, paths: hidden ? null : paths };
  } catch {
    return null;
  }
}

function formatBytes(bytes: number): string {
  return `${(bytes / 1024 ** 3).toFixed(1)} GiB`;
}
