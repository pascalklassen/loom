// Where a Device was last seen from, as a label for Settings → Devices
// (docs/decisions/loopback-security.md, "Source of a request"). Shown, never
// trusted for a decision: any local process can send these headers.

import { isIPv4, isIPv6 } from "node:net";

export type SourceLabel = "this computer" | "the tailnet" | "the local network" | "the internet";

/**
 * The label for a request, or null when it can't be told. Every request
 * reaches the loopback listener, so one with no `X-Forwarded-For` came from
 * this computer, and one through a public origin is labelled by the first
 * forwarded address. A forwarded request whose route can't be seen (a GET
 * behind a proxy that rewrites Host) gives null, so the label doesn't flip.
 */
export function sourceOf(request: {
  throughProxy: boolean;
  forwardedFor: string | undefined;
}): SourceLabel | null {
  const first = request.forwardedFor?.split(",")[0]?.trim();
  if (!first) return request.throughProxy ? null : "this computer";
  return request.throughProxy ? classifyAddress(first) : null;
}

export function classifyAddress(address: string): SourceLabel | null {
  const ip = address.replace(/^::ffff:(?=\d+\.)/i, "");
  if (isIPv4(ip)) {
    const [a = 0, b = 0] = ip.split(".").map(Number);
    if (a === 127) return "this computer";
    if (a === 100 && b >= 64 && b <= 127) return "the tailnet";
    if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) {
      return "the local network";
    }
    if (a === 169 && b === 254) return "the local network";
    return "the internet";
  }
  if (isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === "::1") return "this computer";
    if (lower.startsWith("fd7a:115c:a1e0:")) return "the tailnet";
    if (/^f[cd]/.test(lower) || /^fe[89ab]/.test(lower)) return "the local network";
    return "the internet";
  }
  return null;
}
