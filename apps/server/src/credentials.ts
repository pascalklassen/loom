// The launch secret, Device cookies, and one-time sign-in codes.

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { signInLinkTtlMs } from "@loom/contract";
import type { Devices } from "./devices/devices.ts";
import type { Caller, Copied } from "./router.ts";

/** "Open in browser" codes: the desktop opens the link at once. */
const browserCodeTtlMs = 60_000;

type CodeKind = "browser" | "link";

export class Credentials {
  /**
   * 256-bit, new for every process: the owner's credential. Main gets it over the parent port.
   * It outlasts a restore, for which the server starts again within its process.
   */
  readonly secret: string;
  readonly #codes = new Map<string, { expires: number; kind: CodeKind }>();
  /** What the windows read in which pictures are taken, by their keys. */
  readonly #forPictures = new Map<string, NonNullable<Caller["forPictures"]>>();
  readonly #now: () => number;
  readonly #devices: Devices | null;

  constructor(options: { now?: () => number; devices?: Devices; secret?: string } = {}) {
    this.secret = options.secret ?? randomBytes(32).toString("base64url");
    this.#now = options.now ?? Date.now;
    this.#devices = options.devices ?? null;
  }

  /** Cookie names carry the port, so two servers on one host don't clobber each other. */
  cookieName(port: number): string {
    return `loom_session_${port}`;
  }

  /**
   * The cookie a Device keeps. It outlives the browser session; the server
   * forgets the Device after 30 days unseen anyway.
   */
  deviceCookie(port: number, token: string, options: { secure?: boolean } = {}): string {
    const secure = options.secure ? "; Secure" : "";
    return `${this.cookieName(port)}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=34560000${secure}`;
  }

  /** The cookie value a request carries for this server, if any. */
  cookieValue(header: string | undefined, port: number): string | undefined {
    return readCookie(header, this.cookieName(port));
  }

  /**
   * The caller a request's credential names, or null when it has none valid.
   * A bearer token is the owner's (the CLI); a cookie is the desktop window's
   * launch secret or a Device's token.
   */
  callerFrom(
    headers: { cookie?: string; authorization?: string },
    port: number,
    from: string | null = null,
  ): Caller | null {
    const bearer = /^Bearer (\S+)$/.exec(headers.authorization ?? "")?.[1];
    if (bearer !== undefined) return this.#isSecret(bearer) ? { kind: "person" } : null;
    const cookie = this.cookieValue(headers.cookie, port);
    if (cookie === undefined) return null;
    if (this.#isSecret(cookie)) return { kind: "person" };
    const forPictures = this.#forPictures.get(cookie);
    if (forPictures) return { kind: "person", forPictures };
    const device = this.#devices?.authenticate(cookie, from);
    return device ? { kind: "person", deviceId: device.id } : null;
  }

  /** A key for windows that take pictures, of the person's Pages or of a copy's, until `end`. */
  issuePictureKey(copy: Copied | null): { key: string; end: () => void } {
    const key = randomBytes(32).toString("base64url");
    this.#forPictures.set(key, { copy });
    return { key, end: () => void this.#forPictures.delete(key) };
  }

  /** A 128-bit code that signs a browser in once, within 60 s ("Open in browser"). */
  issueLoginCode(): string {
    return this.#issue("browser", browserCodeTtlMs);
  }

  /**
   * A 128-bit code for a sign-in link: once, within 10 minutes. A new link
   * spends the previous one if that is still unused.
   */
  issueLinkCode(): { code: string; expiresAt: number } {
    for (const [code, entry] of this.#codes) if (entry.kind === "link") this.#codes.delete(code);
    const code = this.#issue("link", signInLinkTtlMs);
    return { code, expiresAt: this.#codes.get(code)!.expires };
  }

  /** Spends a code. True only for a known, unexpired, unused code. */
  redeemLoginCode(code: string): boolean {
    const entry = this.#codes.get(code);
    if (entry === undefined) return false;
    this.#codes.delete(code);
    return entry.expires > this.#now();
  }

  #issue(kind: CodeKind, ttlMs: number): string {
    const now = this.#now();
    for (const [code, entry] of this.#codes) if (entry.expires <= now) this.#codes.delete(code);
    const code = randomBytes(16).toString("base64url");
    this.#codes.set(code, { expires: now + ttlMs, kind });
    return code;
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
