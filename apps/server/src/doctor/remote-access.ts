// The Doctor's "Remote access" check (plan step 6.3): whether the public
// origin in force reaches this server through Tailscale Serve, and if none is
// set, how to set one up. docs/remote-access.md is the guide it points to.

import { existsSync } from "node:fs";
import { join } from "node:path";
import type { DoctorCheck } from "@loom/contract";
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

const title = "Remote access";
const guide = "See docs/remote-access.md in Loom's repository.";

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

export async function checkRemoteAccess(deps: RemoteAccessDeps): Promise<DoctorCheck> {
  const { port, active, stored } = deps;
  const status = await deps.tailscale(["status", "--json"]);
  const installed = status.failure !== "spawn";
  const self = parseTailscaleStatus(status.stdout);
  const serveCommand = `tailscale serve --bg ${port}`;

  if (active.length === 0 && stored.length === 0) {
    const howTo = !installed
      ? "To open it on your phone, install Tailscale on this computer and the phone (https://tailscale.com/download), then check again."
      : self.running && self.dnsName
        ? `To open it on your phone, run \`${serveCommand}\` in a terminal, then set https://${self.dnsName} as the public origin in Settings and restart Loom.`
        : "To open it on your phone, sign in to Tailscale on this computer, then check again.";
    return skip(`Loom is reachable from this computer only. ${howTo}`);
  }

  if (stored.some((origin) => !active.includes(origin))) {
    return fail(
      `The public origin in Settings, ${stored[0]}, isn't in force yet.`,
      "Restart Loom, then check again.",
    );
  }

  const origin = active.find((candidate) => new URL(candidate).hostname.endsWith(".ts.net"));
  if (!origin) {
    return skip(
      `Loom is reachable at ${active.join(", ")} through a proxy that isn't Tailscale Serve, which Loom doesn't check.`,
    );
  }
  const url = new URL(origin);

  if (!installed) {
    return fail(
      `${origin} is a Tailscale name, but Loom can't find \`tailscale\` on this computer.`,
      `Install Tailscale (https://tailscale.com/download) and sign in, then run \`${serveCommand}\`. ${guide}`,
    );
  }
  if (!self.running) {
    return fail(
      `Tailscale isn't running and signed in${self.state ? ` (it says ${self.state})` : ""}.`,
      "Open Tailscale and sign in, then check again.",
    );
  }
  if (self.dnsName && self.dnsName !== url.hostname) {
    return fail(
      `The public origin names ${url.hostname}, but this computer is ${self.dnsName} on the tailnet.`,
      `Set https://${self.dnsName} as the public origin in Settings, then restart Loom.`,
    );
  }

  const httpsPort = url.port || "443";
  const serve = await deps.tailscale(["serve", "status", "--json"]);
  const target = serveTarget(serve.stdout, `${url.hostname}:${httpsPort}`);
  const command =
    httpsPort === "443" ? serveCommand : `tailscale serve --bg --https=${httpsPort} ${port}`;
  if (target === null || !pointsAt(target, port)) {
    return fail(
      target === null
        ? `Tailscale Serve isn't serving ${origin}.`
        : `Tailscale Serve sends ${origin} to ${target}, not to Loom on port ${port}.`,
      `Run \`${command}\` in a terminal, then check again. ${guide}`,
    );
  }
  return {
    id: "remote-access",
    title,
    status: "pass",
    detail: `${origin} reaches Loom through Tailscale Serve. Open it on a device on your tailnet with a sign-in link from Settings, Devices.`,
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

function skip(detail: string): DoctorCheck {
  return { id: "remote-access", title, status: "skip", detail, fix: null, action: null };
}

function fail(detail: string, fix: string): DoctorCheck {
  return { id: "remote-access", title, status: "fail", detail, fix, action: null };
}
