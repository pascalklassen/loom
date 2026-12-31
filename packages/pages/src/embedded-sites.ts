// How a website is shown in a Page: many have a page of their own for that, at another
// address than the one a person copies. Any other is shown as it is. Whether a website lets
// itself be shown is for it to say, and nothing tells Loom that it didn't.

export interface Embedded {
  /** What is loaded. */
  source: string;
  /** How much room it takes: a video's shape, so many pixels, or as high as the block says. */
  shape: "video" | "page" | number;
  /** The site refuses to play for one that doesn't say where it is shown. */
  saysWhere?: boolean;
}

/** How a site's address, in its parts after the host, is shown; null for one that is shown as it is. */
type Site = (url: URL, parts: string[]) => Embedded | null;

const video = (source: string): Embedded => ({ source, shape: "video" });
const id = /^[\w-]+$/;

/** "90", "90s" and "1m30s" in seconds. */
function secondsOf(time: string | null): number {
  const [, hours, minutes, seconds] = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(time ?? "") ?? [];
  return Number(hours ?? 0) * 3600 + Number(minutes ?? 0) * 60 + Number(seconds ?? 0);
}

/** The one of its two players that keeps no cookie until the video is played. */
function youtubeVideo(which: string | null | undefined, { searchParams }: URL): Embedded | null {
  const list = searchParams.get("list");
  if (!which && !list) return null;
  if ((which && !id.test(which)) || (list && !id.test(list))) return null;
  const to = new URL(`https://www.youtube-nocookie.com/embed/${which || "videoseries"}`);
  if (list) to.searchParams.set("list", list);
  const start = secondsOf(searchParams.get("t") ?? searchParams.get("start"));
  if (start > 0) to.searchParams.set("start", String(start));
  return { ...video(to.href), saysWhere: true };
}

const youtube: Site = (url, [kind = "", which]) =>
  kind === "watch" || kind === "playlist"
    ? youtubeVideo(url.searchParams.get("v"), url)
    : /^(?:shorts|live|embed)$/.test(kind)
      ? youtubeVideo(which === "videoseries" ? null : which, url)
      : null;

const vimeo: Site = (_url, [which = "", unlisted]) => {
  if (!/^\d+$/.test(which)) return null;
  // One that isn't listed needs the second part too.
  const key = unlisted && id.test(unlisted) ? `&h=${unlisted}` : "";
  return video(`https://player.vimeo.com/video/${which}?dnt=1${key}`);
};

const spotify: Site = (_url, parts) => {
  // "intl-de" says only in which language.
  const [kind = "", which = ""] = parts[0]?.startsWith("intl-") ? parts.slice(1) : parts;
  if (!/^(?:track|episode|album|playlist|show|artist)$/.test(kind) || !id.test(which)) return null;
  const isOne = kind === "track" || kind === "episode";
  return { source: `https://open.spotify.com/embed/${kind}/${which}`, shape: isOne ? 152 : 352 };
};

const soundcloud: Site = (url, [who, what]) =>
  who && what
    ? {
        source: `https://w.soundcloud.com/player/?url=${encodeURIComponent(`https://soundcloud.com${url.pathname}`)}`,
        shape: 166,
      }
    : null;

const figma: Site = (url, [kind = ""]) => {
  if (!/^(?:file|design|board|proto|slides|deck)$/.test(kind)) return null;
  const to = new URL(url.pathname + url.search, "https://embed.figma.com");
  to.searchParams.set("embed-host", "loom");
  return { source: to.href, shape: "page" };
};

const codepen: Site = (_url, [who = "", kind = "", which = ""]) =>
  id.test(who) && /^(?:pen|full|details)$/.test(kind) && id.test(which)
    ? { source: `https://codepen.io/${who}/embed/${which}?default-tab=result`, shape: "page" }
    : null;

/** What is shared from Google's Docs, Sheets, Slides and Drive. */
const google: Site = ({ origin, pathname }) => {
  const [file] =
    /^\/(?:document|spreadsheets|presentation|file)\/d\/[\w-]{10,}/.exec(pathname) ?? [];
  return file ? { source: `${origin}${file}/preview`, shape: "page" } : null;
};

const loomVideo: Site = (_url, [kind, which = ""]) =>
  kind === "share" && id.test(which) ? video(`https://www.loom.com/embed/${which}`) : null;

const sites: ReadonlyMap<string, Site> = new Map(
  Object.entries<Site>({
    "youtube.com": youtube,
    "m.youtube.com": youtube,
    "music.youtube.com": youtube,
    "youtube-nocookie.com": youtube,
    "youtu.be": (url, [which]) => youtubeVideo(which, url),
    "vimeo.com": vimeo,
    "player.vimeo.com": (url) => video(url.href),
    "loom.com": loomVideo,
    "open.spotify.com": spotify,
    "soundcloud.com": soundcloud,
    "figma.com": figma,
    "codepen.io": codepen,
    "docs.google.com": google,
    "drive.google.com": google,
  }),
);

/** How the website at this address is shown. */
export function embeddedAs(address: string): Embedded {
  const url = new URL(address);
  const parts = url.pathname.split("/").filter(Boolean);
  const site = sites.get(url.host.replace(/^www\./, ""));
  return site?.(url, parts) ?? { source: address, shape: "page" };
}

/** The address in the code many sites give to copy, `<iframe src="…">`; other words as they are. */
export const addressInCode = (words: string): string =>
  /<iframe\b[^>]*?\ssrc=["']([^"']+)["']/i.exec(words)?.[1]?.replaceAll("&amp;", "&") ?? words;
