// The launch secret, the session cookie, and one-time login codes
// (docs/decisions/loopback-security.md, "Credentials" and "Opening a browser").

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { Caller } from "./router.ts";

const loginCodeTtlMs = 60_000;

export class Credentials {
  /** 256-bit, new at every start. Main gets it over the parent port. */
  readonly secret = randomBytes(32).toString("base64url");
  readonly #codes = new Map<string, number>();
  readonly #now: () => number;

  constructor(options: { now?: () => number } = {}) {
    this.#now = options.now ?? Date.now;
  }

  /** Cookie names carry the port, so two servers on one host don't clobber each other. */
  cookieName(port: number): string {
    return `loom_session_${port}`;
  }

  sessionCookie(port: number): string {
    return `${this.cookieName(port)}=${this.secret}; HttpOnly; SameSite=Strict; Path=/`;
  }

  /** The caller a request's credential names, or null when it has none valid. */
  callerFrom(headers: { cookie?: string; authorization?: string }, port: number): Caller | null {
    const bearer = /^Bearer (\S+)$/.exec(headers.authorization ?? "")?.[1];
    if (bearer !== undefined && this.#isSecret(bearer)) return { kind: "person" };
    const cookie = readCookie(headers.cookie, this.cookieName(port));
    if (cookie !== undefined && this.#isSecret(cookie)) return { kind: "person" };
    return null;
  }

  /** A 128-bit code that signs a browser in once, within 60 s. */
  issueLoginCode(): string {
    const now = this.#now();
    for (const [code, expires] of this.#codes) if (expires <= now) this.#codes.delete(code);
    const code = randomBytes(16).toString("base64url");
    this.#codes.set(code, now + loginCodeTtlMs);
    return code;
  }

  /** Spends a login code. True only for a known, unexpired, unused code. */
  redeemLoginCode(code: string): boolean {
    const expires = this.#codes.get(code);
    if (expires === undefined) return false;
    this.#codes.delete(code);
    return expires > this.#now();
  }

  #isSecret(candidate: string): boolean {
    return timingSafeEqual(digest(candidate), digest(this.secret));
  }
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

function readCookie(header: string | undefined, name: string): string | undefined {
  for (const part of (header ?? "").split(";")) {
    const eq = part.indexOf("=");
    if (eq !== -1 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return undefined;
}
