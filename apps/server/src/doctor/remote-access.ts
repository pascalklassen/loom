// The Doctor's "Remote access" check: whether the public origin in force
// reaches this server through Tailscale Serve, and if none is set, how to set
// one up. docs/remote-access.md is the guide it points to.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { t } from "@loom/language";
import type { Found } from "./doctor.ts";
import { runHostCommand, type HostResult } from "./host-command.ts";

export interface RemoteAccessDeps {
  /** The port this server listens on. */
  port: number;
  /** The public origins in force since start. */
  active: readonly string[];
  /** The public origins in Settings, which apply at the next start. */
  stored: readonly string[];
  /** Runs `tailscale` with these arguments. */
  tailscale: (args: readonly string[]) => Promise<HostResult>;
}

/** Runs the installed `tailscale` CLI, found on the PATH or where its installer puts it. */
export function runTailscale(args: readonly string[]): Promise<HostResult> {
  return runHostCommand(tailscaleCommand(), args, { timeoutMs: 10_000 });
}

function tailscaleCommand(): string {
  if (process.platform === "win32") {
    const installed = join(
      process.env.ProgramFiles ?? "C:\\Program Files",
      "Tailscale",
      "tailscale.exe",
    );
    if (existsSync(installed)) return installed;
  }
  return "tailscale";
}

export async function checkRemoteAccess(deps: RemoteAccessDeps): Promise<Found> {
  const { port, active, stored } = deps;
  const status = await deps.tailscale(["status", "--json"]);
  const installed = status.failure !== "spawn";
  const self = parseTailscaleStatus(status.stdout);
  const serveCommand = `tailscale serve --bg ${port}`;

  if (active.length === 0 && stored.length === 0) {
    if (!installed) return skip(() => t("server.doctor.remote.installBoth"));
    const { running, dnsName } = self;
    return running && dnsName
      ? skip(() =>
          t("server.doctor.remote.serve", { command: serveCommand, address: `https://${dnsName}` }),
        )
      : skip(() => t("server.doctor.remote.signIn"));
  }

  if (stored.some((origin) => !active.includes(origin))) {
    return fail(
      () => t("server.doctor.remote.notYet", { address: stored[0]! }),
      () => t("server.doctor.remote.restart"),
    );
  }

  const origin = active.find((candidate) => new URL(candidate).hostname.endsWith(".ts.net"));
  if (!origin) {
    return skip(() => t("server.doctor.remote.otherProxy", { address: active.join(", ") }));
  }
  const url = new URL(origin);

  if (!installed) {
    return fail(
      () => t("server.doctor.remote.noTailscale", { address: origin }),
      () => t("server.doctor.remote.install", { command: serveCommand }),
    );
  }
  if (!self.running) {
    return fail(
      () =>
        self.state
          ? t("server.doctor.remote.signedOutSays", { state: self.state })
          : t("server.doctor.remote.signedOut"),
      () => t("server.doctor.remote.openTailscale"),
    );
  }
  const own = self.dnsName;
  if (own && own !== url.hostname) {
    return fail(
      () => t("server.doctor.remote.otherName", { name: url.hostname, own }),
      () => t("server.doctor.remote.setOwn", { address: `https://${own}` }),
    );
  }

  const httpsPort = url.port || "443";
  const serve = await deps.tailscale(["serve", "status", "--json"]);
  const target = serveTarget(serve.stdout, `${url.hostname}:${httpsPort}`);
  const command =
    httpsPort === "443" ? serveCommand : `tailscale serve --bg --https=${httpsPort} ${port}`;
  if (target === null || !pointsAt(target, port)) {
    return fail(
      () =>
        target === null
          ? t("server.doctor.remote.notServing", { address: origin })
          : t("server.doctor.remote.elsewhere", { address: origin, target, port: String(port) }),
      () => t("server.doctor.remote.run", { command }),
    );
  }
  return {
    id: "remote-access",
    status: "pass",
    detail: () => t("server.doctor.remote.works", { address: origin }),
    fix: null,
    action: null,
  };
}

/** From `tailscale status --json`: whether it is up, and this computer's MagicDNS name. */
export function parseTailscaleStatus(json: string): {
  running: boolean;
  state: string | null;
  dnsName: string | null;
} {
  try {
    const parsed = JSON.parse(json) as { BackendState?: unknown; Self?: { DNSName?: unknown } };
    const state = typeof parsed.BackendState === "string" ? parsed.BackendState : null;
    const name = parsed.Self?.DNSName;
    return {
      running: state === "Running",
      state,
      dnsName: typeof name === "string" && name !== "" ? name.replace(/\.$/, "") : null,
    };
  } catch {
    return { running: false, state: null, dnsName: null };
  }
}

/** From `tailscale serve status --json`: where `host:port`'s root is proxied, or null. */
export function serveTarget(json: string, hostPort: string): string | null {
  try {
    const parsed = JSON.parse(json) as {
      Web?: Record<string, { Handlers?: Record<string, { Proxy?: unknown }> }>;
    };
    const proxy = parsed.Web?.[hostPort]?.Handlers?.["/"]?.Proxy;
    return typeof proxy === "string" ? proxy : null;
  } catch {
    return null;
  }
}

/** Whether a Serve proxy target is this server's loopback listener. */
export function pointsAt(target: string, port: number): boolean {
  const pattern = new RegExp(`^(?:http://)?(?:127\\.0\\.0\\.1|localhost)?:?${port}/?$`);
  return pattern.test(target);
}

function skip(detail: Found["detail"]): Found {
  return { id: "remote-access", status: "skip", detail, fix: null, action: null };
}

function fail(detail: Found["detail"], fix: () => string): Found {
  return { id: "remote-access", status: "fail", detail, fix, action: null };
}
