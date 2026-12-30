// The Doctor: what Loom needs on this machine, checked, with a fix in plain
// words for each failure. Checks run in parallel. They change nothing, except
// that the root check makes the Worktree root when it is missing, as the first
// workspace would. The one fix Loom makes itself, the Defender exclusion, asks
// for the person's approval through Windows' own prompt.

import { mkdir, mkdtemp, rm, statfs } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import {
  doctorCheckId,
  hasRepository,
  type DoctorAction,
  type DoctorCheck,
  type DoctorCheckId,
  type DoctorReport,
  type Project,
} from "@loom/contract";
import { numberFormat, t } from "@loom/language";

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
import { saidBy } from "../settings/spoken-error.ts";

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
  /** Writes a check for the person, in their language. */
  say: (write: () => DoctorCheck) => DoctorCheck;
}

/** What a check found, before it is written for the person. */
export interface Found extends Pick<DoctorCheck, "id" | "status" | "action"> {
  detail: () => string;
  fix: (() => string) | null;
}

/** What each check's words are kept under. */
const titles = {
  claude: "claude",
  "claude-sign-in": "signIn",
  gh: "gh",
  git: "git",
  "long-paths": "longPaths",
  "worktree-root": "root",
  defender: "defender",
  path: "path",
  "remote-access": "remote",
} as const satisfies Record<DoctorCheckId, string>;

/** `merge-tree --write-tree` arrived in git 2.38. */
export const minimumGitVersion = "2.38.0";
/** Less free space than this under the Worktree root fails the check. */
export const minimumFreeBytes = 2 * 1024 ** 3;

const pass = (check: Omit<Found, "status" | "fix" | "action">): Found => ({
  ...check,
  status: "pass",
  fix: null,
  action: null,
});
const fail = (
  check: Omit<Found, "status" | "action">,
  action: DoctorCheck["action"] = null,
): Found => ({ ...check, status: "fail", action });
const skip = (check: Omit<Found, "status" | "fix" | "action">): Found => ({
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
  async runOne(id: DoctorCheckId): Promise<DoctorCheck> {
    return this.#inWords(await this.#look(id));
  }

  #inWords({ id, status, detail, fix, action }: Found): DoctorCheck {
    return this.#deps.say(() => ({
      id,
      title: t(`server.doctor.${titles[id]}.title`),
      status,
      detail: detail(),
      fix: fix && fix(),
      action,
    }));
  }

  #look(id: DoctorCheckId): Promise<Found> {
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
        return this.#inWords(await this.#addDefenderExclusion());
    }
  }

  async #claude(): Promise<Found> {
    const executable = findClaudeExecutable();
    if (!executable) {
      return fail({
        id: "claude",
        detail: () => t("server.doctor.claude.missing"),
        fix: () => t("server.doctor.claude.install"),
      });
    }
    try {
      const version = await installedClaudeVersion(executable);
      return pass({
        id: "claude",
        detail: () => t("server.doctor.claude.found", { version, path: executable }),
      });
    } catch (error) {
      return fail({
        id: "claude",
        detail: () => saidBy(error),
        fix: () => t("server.doctor.claude.update"),
      });
    }
  }

  async #claudeSignIn(): Promise<Found> {
    const executable = findClaudeExecutable();
    if (!executable) {
      return fail({
        id: "claude-sign-in",
        detail: () => t("server.doctor.signIn.missing"),
        fix: () => t("server.doctor.signIn.install"),
      });
    }
    const { command, args } = claudeCommand(executable);
    const result = await runHostCommand(command, [...args, "auth", "status", "--json"]);
    const status = parseClaudeAuth(result.stdout);
    if (status.loggedIn) {
      return pass({
        id: "claude-sign-in",
        detail: () =>
          status.method
            ? t("server.doctor.signIn.doneWith", { method: status.method })
            : t("server.doctor.signIn.done"),
      });
    }
    return fail({
      id: "claude-sign-in",
      detail: () =>
        result.failure ? t("server.doctor.signIn.unknown") : t("server.doctor.signIn.signedOut"),
      fix: () => t("server.doctor.signIn.signIn"),
    });
  }

  async #gh(): Promise<Found> {
    try {
      await runGh(["auth", "status", "--hostname", "github.com"], {
        cwd: process.cwd(),
        kind: "network",
      });
      return pass({ id: "gh", detail: () => t("server.doctor.gh.found") });
    } catch (error) {
      const missing = error instanceof CommandError && error.failure === "spawn";
      return fail({
        id: "gh",
        detail: () => (missing ? t("server.doctor.gh.missing") : t("server.doctor.gh.signedOut")),
        fix: () => (missing ? t("server.doctor.gh.install") : t("server.doctor.gh.signIn")),
      });
    }
  }

  async #git(): Promise<Found> {
    try {
      const { stdout } = await runGit(["--version"], { cwd: process.cwd(), kind: "read" });
      const version = parseGitVersion(stdout);
      if (version && compareDotted(version, minimumGitVersion) >= 0) {
        return pass({ id: "git", detail: () => t("server.doctor.git.found", { version }) });
      }
      return fail({
        id: "git",
        detail: () =>
          version
            ? t("server.doctor.git.tooOld", { version, needed: minimumGitVersion })
            : t("server.doctor.git.unknown", { needed: minimumGitVersion }),
        fix: () => t("server.doctor.git.update"),
      });
    } catch {
      return fail({
        id: "git",
        detail: () => t("server.doctor.git.cantRun"),
        fix: () => t("server.doctor.git.install"),
      });
    }
  }

  async #longPaths(): Promise<Found> {
    if (process.platform !== "win32") {
      return skip({
        id: "long-paths",
        detail: () => t("server.doctor.longPaths.onlyWindows"),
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
        detail: () => t("server.doctor.longPaths.allowed"),
      });
    }
    const command =
      "reg add HKLM\\SYSTEM\\CurrentControlSet\\Control\\FileSystem /v LongPathsEnabled /t REG_DWORD /d 1 /f";
    return fail({
      id: "long-paths",
      detail: () =>
        [
          windowsOn ? null : t("server.doctor.longPaths.windowsLimits"),
          gitOn ? null : t("server.doctor.longPaths.gitLimits"),
          t("server.doctor.longPaths.problem"),
        ]
          .filter(Boolean)
          .join(" "),
      fix: () =>
        [
          windowsOn ? null : t("server.doctor.longPaths.inWindows", { command }),
          gitOn ? null : t("server.doctor.longPaths.inGit"),
        ]
          .filter(Boolean)
          .join(" "),
    });
  }

  #path(): Found {
    const source = this.#deps.pathSource ?? { from: "own", why: null };
    const path = process.env.PATH ?? "";
    if (source.from === "login-shell") {
      return pass({
        id: "path",
        detail: () => t("server.doctor.path.fromShell", { shell: source.shell, path }),
      });
    }
    const { why } = source;
    if (why === null) {
      return skip({
        id: "path",
        detail: () => t("server.doctor.path.own", { path }),
      });
    }
    return fail({
      id: "path",
      detail: () => t("server.doctor.path.unread", { why: why(), path }),
      fix: () => t("server.doctor.path.checkShell"),
    });
  }

  async #worktreeRoot(): Promise<Found> {
    const root = this.#deps.worktreeRoot();
    if (!isAbsolute(root)) {
      return fail({
        id: "worktree-root",
        detail: () => t("server.doctor.root.notAPath", { root }),
        fix: () => t("server.doctor.root.chooseOther"),
      });
    }
    const inside = this.#deps
      .projects()
      .filter(hasRepository)
      .find((project) => isInsideOrSame(project.path, root) || isInsideOrSame(root, project.path));
    if (inside) {
      return fail({
        id: "worktree-root",
        detail: () => t("server.doctor.root.overlaps", { root, project: inside.name }),
        fix: () => t("server.doctor.root.chooseOutside"),
      });
    }
    try {
      await mkdir(root, { recursive: true });
      // Can Loom make and remove a folder there?
      await rm(await mkdtemp(join(root, ".loom-doctor-")), { recursive: true, force: true });
    } catch (error) {
      return fail({
        id: "worktree-root",
        detail: () => t("server.doctor.root.cantWrite", { root, why: saidBy(error) }),
        fix: () => t("server.doctor.root.chooseWritable"),
      });
    }
    const space = await statfs(root).catch(() => null);
    const free = space ? space.bavail * space.bsize : null;
    if (free !== null && free < minimumFreeBytes) {
      return fail({
        id: "worktree-root",
        detail: () => t("server.doctor.root.littleSpace", { root, free: formatBytes(free) }),
        fix: () => t("server.doctor.root.freeSpace"),
      });
    }
    return pass({
      id: "worktree-root",
      detail: () =>
        free === null
          ? t("server.doctor.root.fine", { root })
          : t("server.doctor.root.fineWith", { root, free: formatBytes(free) }),
    });
  }

  async #defender(): Promise<Found> {
    if (process.platform !== "win32") {
      return skip({ id: "defender", detail: () => t("server.doctor.defender.onlyWindows") });
    }
    const root = this.#deps.worktreeRoot();
    const result = await runPowerShell(
      "$s = Get-MpComputerStatus -ErrorAction Stop; $p = Get-MpPreference -ErrorAction Stop; " +
        "ConvertTo-Json -Compress @{ on = [bool]$s.RealTimeProtectionEnabled; paths = @($p.ExclusionPath) }",
    );
    const status = parseDefenderStatus(result.stdout);
    if (!status) {
      return skip({
        id: "defender",
        detail: () => t("server.doctor.defender.notHere"),
      });
    }
    if (!status.realTimeOn) {
      return skip({ id: "defender", detail: () => t("server.doctor.defender.off") });
    }
    const excluded =
      status.paths === null
        ? this.#deps.defenderExcludedRoot() !== null &&
          isInsideOrSame(this.#deps.defenderExcludedRoot()!, root)
        : status.paths.some((path) => isInsideOrSame(path, root));
    if (excluded) {
      return pass({
        id: "defender",
        detail: () =>
          status.paths === null
            ? t("server.doctor.defender.byLoom", { root })
            : t("server.doctor.defender.excluded", { root }),
      });
    }
    return fail(
      {
        id: "defender",
        detail: () => t("server.doctor.defender.scanned", { root }),
        fix: () => t("server.doctor.defender.exclude"),
      },
      "add-defender-exclusion",
    );
  }

  async #addDefenderExclusion(): Promise<Found> {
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
        detail: () =>
          /cancel/i.test(result.stderr)
            ? t("server.doctor.defender.declined")
            : t("server.doctor.defender.notAdded", {
                why: result.stderr.trim().split("\n")[0] || "PowerShell",
              }),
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

const toOneDecimal = numberFormat({ minimumFractionDigits: 1, maximumFractionDigits: 1 });

function formatBytes(bytes: number): string {
  return `${toOneDecimal(bytes / 1024 ** 3)} GiB`;
}
