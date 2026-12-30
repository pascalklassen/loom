// Settings on the server: one row per setting in loom.db, served as a live
// stream so a change in one client reaches every other.

import {
  defaultSettings,
  settings,
  withFavourite,
  type FavouriteInput,
  type Settings,
  type SettingsPatch,
} from "@loom/contract";
import type { Database } from "../db/database.ts";
import { LiveStream } from "../live-stream.ts";

const fields = settings.shape;
type Key = keyof Settings;
const keys = Object.keys(fields) as Key[];

export class SettingsStore {
  readonly #db: Database;
  readonly #onLanguage: (language: Settings["language"]) => void;
  readonly live: LiveStream<Settings, SettingsPatch>;

  /** `onLanguage` hears of each language the person picks. */
  constructor(db: Database, onLanguage: (language: Settings["language"]) => void = () => {}) {
    this.#db = db;
    this.#onLanguage = onLanguage;
    this.live = new LiveStream({ snapshot: () => this.read() });
  }

  /** Every setting: the stored value where it parses, else the default. */
  read(): Settings {
    const stored = new Map(
      this.#db
        .all<{ key: string; value: string }>("SELECT key, value FROM settings")
        .map((row) => [row.key, row.value]),
    );
    const result: Record<string, unknown> = {};
    for (const key of keys) {
      result[key] = parseField(key, stored.get(key)) ?? defaultSettings[key];
    }
    return result as Settings;
  }

  /** Stores each field of `patch` and tells every follower. */
  update(patch: SettingsPatch): Settings {
    const changed = Object.fromEntries(
      Object.entries(patch).filter(
        ([key, value]) => keys.includes(key as Key) && value !== undefined,
      ),
    ) as SettingsPatch;
    if (Object.keys(changed).length === 0) return this.read();
    this.#db.write((tx) => {
      for (const [key, value] of Object.entries(changed)) {
        tx.run(
          "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
          key,
          JSON.stringify(value),
        );
      }
    });
    this.live.publish(changed);
    if (changed.language) this.#onLanguage(changed.language);
    return this.read();
  }

  /** Adds or takes away one favourite of the list as it is now, whatever the client last saw. */
  setFavourite(favourite: FavouriteInput): Settings {
    return this.update({ favourites: withFavourite(this.read().favourites, favourite) });
  }
}

function parseField(key: Key, json: string | undefined): unknown {
  if (json === undefined) return undefined;
  try {
    const parsed = fields[key].safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}
