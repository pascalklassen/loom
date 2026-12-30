// Devices: every browser sign-in makes one. The cookie carries a 256-bit token;
// the table keeps only its SHA-256 hash, so a copy of loom.db signs nobody in.
// Revoking or expiring a Device deletes its row and tells listeners, which
// close its sockets.

import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { deviceExpiryMs, type Device, type PushSubscription } from "@loom/contract";
import { t } from "@loom/language";
import type { Database, WriteTransaction } from "../db/database.ts";
import { LiveList } from "../live-list.ts";
import { SpokenError } from "../settings/spoken-error.ts";

/** A request the server refuses, with a message fit to show the person. */
export class DeviceError extends SpokenError {
  readonly reason: "not-found";

  constructor(reason: DeviceError["reason"], say: () => string) {
    super(say);
    this.name = "DeviceError";
    this.reason = reason;
  }
}

interface DeviceRow {
  id: string;
  name: string;
  token_hash: string;
  signed_in_at: number;
  last_seen_at: number;
  last_seen_from: string | null;
  push_endpoint?: string | null;
  push_p256dh?: string | null;
  push_auth?: string | null;
}

const fromRow = (row: DeviceRow): Device => ({
  id: row.id,
  name: row.name,
  signedInAt: row.signed_in_at,
  lastSeenAt: row.last_seen_at,
  lastSeenFrom: row.last_seen_from,
  push: Boolean(row.push_endpoint),
});

const subscriptionOf = (row: DeviceRow): PushSubscription | null =>
  row.push_endpoint && row.push_p256dh && row.push_auth
    ? { endpoint: row.push_endpoint, keys: { p256dh: row.push_p256dh, auth: row.push_auth } }
    : null;

/** Last-seen times move in steps this coarse, so a busy Device doesn't write on every call. */
const touchIntervalMs = 60_000;

export class Devices {
  readonly #db: Database;
  readonly #now: () => number;
  readonly #removedListeners = new Set<(id: string) => void>();
  readonly live: LiveList<Device>;

  constructor(db: Database, options: { now?: () => number } = {}) {
    this.#db = db;
    this.#now = options.now ?? Date.now;
    this.live = new LiveList(() => this.list());
  }

  list(): Device[] {
    return this.#db.all<DeviceRow>("SELECT * FROM devices ORDER BY signed_in_at, id").map(fromRow);
  }

  /** A new Device and the token its cookie carries. The token is never stored. */
  create(name: string): { device: Device; token: string } {
    const token = randomBytes(32).toString("base64url");
    const now = this.#now();
    const row: DeviceRow = {
      id: randomUUID(),
      name: name.slice(0, 80) || "Browser",
      token_hash: hashToken(token),
      signed_in_at: now,
      last_seen_at: now,
      last_seen_from: null,
    };
    this.#db.write((tx) =>
      tx.run(
        "INSERT INTO devices (id, name, token_hash, signed_in_at, last_seen_at, last_seen_from) VALUES (?, ?, ?, ?, ?, ?)",
        row.id,
        row.name,
        row.token_hash,
        row.signed_in_at,
        row.last_seen_at,
        row.last_seen_from,
      ),
    );
    const device = fromRow(row);
    this.live.upserted(device);
    return { device, token };
  }

  /**
   * The Device whose token this is, or null. Notes when it was seen; one not
   * seen for `deviceExpiryMs` is removed instead.
   */
  authenticate(token: string, from: string | null = null): Device | null {
    const hash = hashToken(token);
    const row = this.#db.get<DeviceRow>("SELECT * FROM devices WHERE token_hash = ?", hash);
    if (!row || !timingSafeEqual(Buffer.from(row.token_hash), Buffer.from(hash))) return null;
    const now = this.#now();
    if (now - row.last_seen_at >= deviceExpiryMs) {
      if (!this.#db.readOnly) this.#remove(row.id);
      return null;
    }
    const moved = from !== null && from !== row.last_seen_from;
    if ((now - row.last_seen_at >= touchIntervalMs || moved) && !this.#db.readOnly) {
      row.last_seen_at = now;
      if (from !== null) row.last_seen_from = from;
      this.#db.write((tx) =>
        tx.run(
          "UPDATE devices SET last_seen_at = ?, last_seen_from = ? WHERE id = ?",
          row.last_seen_at,
          row.last_seen_from,
          row.id,
        ),
      );
      this.live.upserted(fromRow(row));
    }
    return fromRow(row);
  }

  rename(id: string, name: string): Device {
    const row = this.#db.write((tx) => {
      tx.run("UPDATE devices SET name = ? WHERE id = ?", name, id);
      return tx.get<DeviceRow>("SELECT * FROM devices WHERE id = ?", id);
    });
    if (!row) throw new DeviceError("not-found", () => t("refused.others.deviceGone"));
    const device = fromRow(row);
    this.live.upserted(device);
    return device;
  }

  /**
   * Turns push on with a browser's subscription, or off with null. The
   * subscription lives on the row, so revoking the Device drops it too.
   */
  setPush(id: string, subscription: PushSubscription | null): Device {
    const row = this.#db.write((tx) => {
      tx.run(
        "UPDATE devices SET push_endpoint = ?, push_p256dh = ?, push_auth = ? WHERE id = ?",
        subscription?.endpoint ?? null,
        subscription?.keys.p256dh ?? null,
        subscription?.keys.auth ?? null,
        id,
      );
      return tx.get<DeviceRow>("SELECT * FROM devices WHERE id = ?", id);
    });
    if (!row) throw new DeviceError("not-found", () => t("refused.others.deviceGone"));
    const device = fromRow(row);
    this.live.upserted(device);
    return device;
  }

  /** The Device's push subscription, or null when push is off or it is gone. */
  pushSubscription(id: string): PushSubscription | null {
    const row = this.#db.get<DeviceRow>("SELECT * FROM devices WHERE id = ?", id);
    return row ? subscriptionOf(row) : null;
  }

  /** Every Device with push on, and its subscription. */
  pushTargets(): { id: string; subscription: PushSubscription }[] {
    return this.#db
      .all<DeviceRow>(
        "SELECT * FROM devices WHERE push_endpoint IS NOT NULL ORDER BY signed_in_at, id",
      )
      .flatMap((row) => {
        const subscription = subscriptionOf(row);
        return subscription ? [{ id: row.id, subscription }] : [];
      });
  }

  /** Signs the Device out: its row goes, and listeners close its sockets. */
  revoke(id: string): void {
    if (!this.#remove(id)) {
      throw new DeviceError("not-found", () => t("refused.others.deviceGone"));
    }
  }

  /** Removes every Device not seen for `deviceExpiryMs`. Returns how many. */
  prune(): number {
    if (this.#db.readOnly) return 0;
    const cutoff = this.#now() - deviceExpiryMs;
    const stale = this.#db.all<{ id: string }>(
      "SELECT id FROM devices WHERE last_seen_at <= ?",
      cutoff,
    );
    for (const { id } of stale) this.#remove(id);
    return stale.length;
  }

  /** Calls `listener` with the id of each Device revoked or expired. */
  onRemoved(listener: (id: string) => void): () => void {
    this.#removedListeners.add(listener);
    return () => this.#removedListeners.delete(listener);
  }

  #remove(id: string): boolean {
    const existed = this.#db.write((tx) => {
      const row = tx.get<{ id: string }>("SELECT id FROM devices WHERE id = ?", id);
      if (row) tx.run("DELETE FROM devices WHERE id = ?", id);
      return row !== undefined;
    });
    if (!existed) return false;
    this.live.removed(id);
    for (const listener of this.#removedListeners) listener(id);
    return true;
  }
}

/**
 * Puts the sign-ins of `now` in the place of those in a restored database, so
 * that a browser signed out since the backup doesn't get back in, and the one
 * that restores isn't thrown out.
 */
export function carrySignIns(now: Database, restored: WriteTransaction): void {
  restored.run("DELETE FROM devices");
  for (const row of now.all<DeviceRow>("SELECT * FROM devices")) {
    restored.run(
      `INSERT INTO devices (id, name, token_hash, signed_in_at, last_seen_at, last_seen_from,
         push_endpoint, push_p256dh, push_auth) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      row.id,
      row.name,
      row.token_hash,
      row.signed_in_at,
      row.last_seen_at,
      row.last_seen_from,
      row.push_endpoint ?? null,
      row.push_p256dh ?? null,
      row.push_auth ?? null,
    );
  }
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
