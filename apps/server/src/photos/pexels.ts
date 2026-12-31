// Pexels, as far as Loom needs it: https://www.pexels.com/api/documentation/

import type { IncomingMessage } from "node:http";
import { photoCredit, photosAtOnce, type PhotoTrouble } from "@loom/contract";
import { z } from "zod";
import { askAt } from "../attachments/ask-the-web.ts";
import type { Web } from "../attachments/web.ts";

const askMs = 15_000;
const mostBytes = 2 * 1024 * 1024;

/** Pictures come from here alone, whatever an answer says. */
const pictureAddress = z.url({ protocol: /^https$/, hostname: /^images\.pexels\.com$/ });

const found = z.object({
  id: z.int().positive(),
  url: photoCredit.shape.page,
  photographer: z.string().trim().min(1).catch("Pexels"),
  avg_color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .nullable()
    .catch(null),
  alt: z.string().nullable().catch(null),
  src: z.object({ original: pictureAddress }),
});

const answer = z.object({
  photos: z.array(z.unknown()),
  next_page: z.string().optional(),
});

export interface FoundPhoto {
  id: number;
  shows: string;
  by: { name: string; page: string };
  colour: string | null;
  /** The picture as large as there is, as Pexels gave it. */
  address: string;
}

export interface PhotoSearch {
  words: string;
  /** A name of Pexels', such as "blue", or #3d7ea6. */
  colour?: string | undefined;
  /** The language of the words. */
  locale: string;
  page: number;
  /** How many. */
  count?: number;
}

/** What Pexels has for some words, or why it says nothing. */
export async function searchPexels(
  web: Web,
  key: string,
  { words, colour, locale, page, count = photosAtOnce }: PhotoSearch,
  signal?: AbortSignal,
): Promise<{ photos: FoundPhoto[]; more: boolean } | { trouble: PhotoTrouble }> {
  const url = new URL("https://api.pexels.com/v1/search");
  url.search = new URLSearchParams({
    query: words,
    // A cover is a wide strip.
    orientation: "landscape",
    locale,
    page: String(page),
    per_page: String(count),
    ...(colour ? { color: colour } : {}),
  }).toString();
  try {
    const over = AbortSignal.any([AbortSignal.timeout(askMs), ...(signal ? [signal] : [])]);
    // It isn't followed anywhere else, as the key goes along.
    const said = await askAt(web, url, over, { authorization: key, accept: "application/json" });
    try {
      if (said.statusCode === 401 || said.statusCode === 403) return { trouble: "wrong-key" };
      if (said.statusCode === 429) return { trouble: "too-often" };
      if (said.statusCode !== 200) return { trouble: "not-reached" };
      const { photos, next_page: next } = answer.parse(JSON.parse(await textOf(said)));
      return { photos: photos.flatMap(readPhoto), more: next !== undefined };
    } finally {
      said.destroy();
    }
  } catch {
    // What failed may hold the key, so nothing of it is said.
    return { trouble: "not-reached" };
  }
}

/** One that Loom can't use is left out, and the others stay. */
function readPhoto(one: unknown): FoundPhoto[] {
  const read = found.safeParse(one);
  if (!read.success) return [];
  const { id, url, photographer, avg_color: colour, alt, src } = read.data;
  return [
    {
      id,
      shows: (alt ?? "").replaceAll(/\s+/g, " ").trim().slice(0, 300),
      by: { name: photographer.replaceAll(/\s+/g, " ").slice(0, 200), page: url },
      colour,
      address: src.original,
    },
  ];
}

async function textOf(said: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let have = 0;
  for await (const chunk of said as AsyncIterable<Buffer>) {
    have += chunk.length;
    if (have > mostBytes) throw new Error("It is too long");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

const sized = (address: string, size: Record<string, string>): string => {
  const url = new URL(address);
  url.search = new URLSearchParams({ auto: "compress", cs: "tinysrgb", ...size }).toString();
  return url.href;
};
/** To pick from. */
export const smallOf = ({ address }: FoundPhoto): string => sized(address, { h: "350" });
/** To keep: wide enough for a cover on a large screen. */
export const largeOf = ({ address }: FoundPhoto): string => sized(address, { w: "2400" });
