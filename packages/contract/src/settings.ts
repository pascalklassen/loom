// Settings: the person's preferences, stored on the server so every client
// shares them. Each field has a default, so a missing or unreadable stored
// value never stops Loom from starting.

import { z } from "zod";
import { liveOutput } from "./live.ts";
import { defineContract, procedure } from "./procedure.ts";
import { projectId } from "./project.ts";

/** Whether Loom shows its Theme's light or dark side, or follows the system. */
export const appearance = z.enum(["system", "light", "dark"]);
export type Appearance = z.infer<typeof appearance>;

/** `Mod+Shift+K`: modifiers in the order Mod, Ctrl, Alt, Shift, then one key. */
export const chord = z.string().regex(/^(?:(?:Mod|Ctrl|Alt|Shift)\+)*[^+]+$/);

/** What keeps a text from being a public origin; `more` names the one it holds. */
export type OriginFault =
  | { is: "notAnAddress" | "notHttps" | "userName" }
  | { is: "more"; address: string };

/**
 * Why `text` is not a public origin, or null when it is: `https:`, with a host
 * and maybe a port, and nothing after them. Written exactly as `URL.origin`
 * writes it.
 */
export function publicOriginFault(text: string): OriginFault | null {
  if (!URL.canParse(text)) return { is: "notAnAddress" };
  const url = new URL(text);
  if (url.protocol !== "https:") return { is: "notHttps" };
  if (url.username || url.password) return { is: "userName" };
  if (url.origin !== text) return { is: "more", address: url.origin };
  return null;
}

/**
 * As people type it: trimmed, the host in lower case, a bare trailing slash
 * dropped. Anything else after the host stays, so the check can name it.
 */
export function normalizePublicOrigin(text: string): string {
  const trimmed = text.trim();
  if (!URL.canParse(trimmed)) return trimmed;
  const url = new URL(trimmed);
  const bare = url.pathname === "/" && !url.search && !url.hash && !url.username;
  return bare && !trimmed.includes("?") && !trimmed.includes("#") ? url.origin : trimmed;
}

export const publicOrigin = z.string().refine((text) => publicOriginFault(text) === null, {
  error: "Not a public origin",
});

/** What keeps a text from being a prefix. */
export type PrefixFault = "signs" | "ending";
const fault = (is: PrefixFault) => ({ error: is });

/** One or more parts of a branch name, joined by `/`, as git takes them. */
export const branchPrefixText = z
  .string()
  .trim()
  .min(1)
  .max(60)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/, fault("signs"))
  .refine((text) => !text.includes("..") && !/(?:\.|\.lock)(?:\/|$)/.test(text), fault("ending"));

/** Why `text` can't be a prefix, or null when it can, or is empty. */
export function branchPrefixFault(text: string): PrefixFault | null {
  if (text.trim() === "") return null;
  const { error } = branchPrefixText.safeParse(text);
  return error ? (error.issues.at(-1)!.message === "ending" ? "ending" : "signs") : null;
}

/** What goes before the slug of a branch Loom makes: `<prefix>/<slug>`. */
export const branchPrefixSetting = z.discriminatedUnion("kind", [
  /** The person's git username for the Project, resolved per Project; none if it has none. */
  z.object({ kind: z.literal("git-username") }),
  z.object({ kind: z.literal("custom"), prefix: branchPrefixText }),
  z.object({ kind: z.literal("none") }),
]);
export type BranchPrefixSetting = z.infer<typeof branchPrefixSetting>;

/** Whose way of writing numbers and dates: 1.234,50 € and 5 Jan 2027, or €1,234.50 and Jan 5, 2027. */
export const formats = z.enum(["de-DE", "en-US"]);

/** The language Loom speaks. What Claude reads and writes for itself stays English. */
export const language = z.enum(["en-US", "de-DE"]);
/** The file in the data folder that names it for whoever can't read the database. */
export const languageFile = "language";

export const settings = z.object({
  /** The Theme's id: one Loom ships, or the name of a file of the person's own. A client that knows none of this id shows Loom's own. */
  theme: z.string().min(1),
  appearance,
  language,
  /** How numbers and dates are written for the person, whichever language Loom speaks. */
  formats,
  /**
   * Action id → the chords that replace its default shortcuts on every
   * platform. An empty list leaves the action without a shortcut.
   */
  keybindings: z.record(z.string().min(1), z.array(chord)),
  /** Project ids as the person ordered them; Projects not listed follow, oldest first. */
  projectOrder: z.array(projectId),
  /**
   * Each Project's Workspace ids as the person ordered them. Workspaces not
   * listed (new ones) come first, newest first; closed ones are left out.
   */
  workspaceOrder: z.record(projectId, z.array(z.uuid())),
  /**
   * What the person keeps on top of the sidebar, in the order they added it:
   * `project:<id>`, `workspace:<id>`, `chat:<id>`, `page:<id>`, or `code:<id>` of a
   * Workspace or a Project. A client leaves out what it doesn't know or what
   * is gone, so something that comes back is a favourite again.
   */
  favourites: z.array(z.string().min(1)),
  /**
   * Where new Worktrees go, as an absolute path on the server. Null is the
   * default, `<home>/loom/worktrees`.
   */
  worktreeRoot: z.string().min(1).nullable(),
  /** What goes before the slug of a branch Loom makes. */
  branchPrefix: branchPrefixSetting,
  /** The Worktree root Loom excluded from Windows Defender, as it can't always read the list back. */
  defenderExcludedRoot: z.string().nullable(),
  /**
   * Origins Loom is reached at through Tailscale Serve or a proxy, such as
   * `https://desk.tailnet.ts.net`. Read at start, with `--public-origin`.
   */
  publicOrigins: z.array(publicOrigin).max(8),
});
export type Settings = z.infer<typeof settings>;

/** Some fields; each replaces the stored value whole. */
export const settingsPatch = settings.partial();
export type SettingsPatch = z.infer<typeof settingsPatch>;

export const defaultSettings: Settings = {
  theme: "loom",
  appearance: "system",
  language: "en-US",
  formats: "de-DE",
  keybindings: {},
  projectOrder: [],
  workspaceOrder: {},
  favourites: [],
  worktreeRoot: null,
  branchPrefix: { kind: "git-username" },
  defenderExcludedRoot: null,
  publicOrigins: [],
};

/** One thing to keep on top of the sidebar, or no longer. */
export const favouriteInput = z.object({ key: z.string().min(1), is: z.boolean() });
export type FavouriteInput = z.infer<typeof favouriteInput>;

/** The favourites after that: a new one goes below the others. */
export function withFavourite(
  favourites: readonly string[],
  { key, is }: FavouriteInput,
): string[] {
  if (!is) return favourites.filter((each) => each !== key);
  return favourites.includes(key) ? [...favourites] : [...favourites, key];
}

export const settingsContract = defineContract({
  /** Every setting, kept live: a snapshot, then each change as a patch. */
  get: procedure({ permission: "read", callers: ["person", "agent"] }).output(
    liveOutput(settings, settingsPatch),
  ),
  update: procedure({ permission: "admin", callers: ["person"] })
    .input(settingsPatch)
    .output(settings),
  /** Adds one favourite or takes it away; the others stay, also those another window just added. */
  setFavourite: procedure({ permission: "admin", callers: ["person"] })
    .input(favouriteInput)
    .output(settings),
});
