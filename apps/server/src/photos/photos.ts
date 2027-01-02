// Photos the person and Claude find on Pexels: the key, the search, and Loom's own copy of
// the one that is picked. Only a photo that a search gave is ever fetched, by its number and
// from the address Pexels gave for it: nobody names an address here
// (docs/adr/0007-agents-see-one-project.md).
//
// The key lies in the data folder in a file of its own that only the owner may read. So it
// is in no backup, no copy of the database and no stream of settings.

import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import type { FetchedPicture, Photo, PhotoCredit, PhotoTrouble } from "@loom/contract";
import { writeFileAtomic } from "../atomic-file.ts";
import { answerFrom } from "../attachments/ask-the-web.ts";
import type { Attachments } from "../attachments/attachments.ts";
import { PictureFetcher } from "../attachments/fetch-picture.ts";
import { pictureHeadBytes, pictureIn } from "../attachments/picture-in.ts";
import type { Web } from "../attachments/web.ts";
import { largeOf, searchPexels, smallOf, type FoundPhoto, type PhotoSearch } from "./pexels.ts";

export const photoKeyFile = "pexels-key";

/** The photos of the last searches, over all windows and chats; an older one has to be looked for again. */
const remembered = 2000;
const smallMs = 15_000;
const mostSmallBytes = 1024 * 1024;

export interface SmallPicture {
  type: string;
  bytes: Buffer;
}

type TakenPhoto = FetchedPicture & { by: PhotoCredit };

export class Photos {
  readonly #path: string;
  readonly #web: Web;
  readonly #pictures: Pick<PictureFetcher, "fetch">;
  readonly #found = new Map<number, FoundPhoto>();

  constructor(dataDir: string, web: Web, pictures: Pick<PictureFetcher, "fetch">) {
    this.#path = join(dataDir, photoKeyFile);
    this.#web = web;
    this.#pictures = pictures;
  }

  async #key(): Promise<string | null> {
    const kept = await readFile(this.#path, "utf8").catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return "";
      throw error;
    });
    return kept.trim() || null;
  }

  hasKey = async (): Promise<boolean> => (await this.#key()) !== null;

  /** Keeps a key that Pexels takes. One it couldn't be asked about isn't kept. */
  async setKey(key: string | null): Promise<PhotoTrouble | null> {
    if (key === null) {
      await rm(this.#path, { force: true });
      return null;
    }
    // Nothing else could stand in a header.
    if (!/^[\x21-\x7e]+$/.test(key)) return "wrong-key";
    const tried = await searchPexels(this.#web, key, {
      words: "paper",
      locale: "en-US",
      page: 1,
      count: 1,
    });
    // It is a key, if one that has asked too often.
    if ("trouble" in tried && tried.trouble !== "too-often") return tried.trouble;
    await writeFileAtomic(this.#path, key, { mode: 0o600 });
    return null;
  }

  async search(
    asked: PhotoSearch,
    signal?: AbortSignal,
  ): Promise<{ photos: Photo[]; more: boolean } | { trouble: PhotoTrouble }> {
    const key = await this.#key();
    if (key === null) return { trouble: "no-key" };
    const came = await searchPexels(this.#web, key, asked, signal);
    if ("trouble" in came) return came;
    for (const each of came.photos) {
      // The newest stand last.
      this.#found.delete(each.id);
      this.#found.set(each.id, each);
    }
    for (const id of this.#found.keys()) {
      if (this.#found.size <= remembered) break;
      this.#found.delete(id);
    }
    return {
      photos: came.photos.map(({ id, shows, by, colour }) => ({ id, shows, by, colour })),
      more: came.more,
    };
  }

  /** The small picture of one that was found; null when there is none to be had. */
  async small(id: number, signal?: AbortSignal): Promise<SmallPicture | null> {
    const photo = this.#found.get(id);
    if (!photo) return null;
    try {
      const over = AbortSignal.any([AbortSignal.timeout(smallMs), ...(signal ? [signal] : [])]);
      const { answer } = await answerFrom(this.#web, new URL(smallOf(photo)), over);
      try {
        const chunks: Buffer[] = [];
        let have = 0;
        for await (const chunk of answer as AsyncIterable<Buffer>) {
          have += chunk.length;
          if (have > mostSmallBytes) return null;
          chunks.push(chunk);
        }
        const bytes = Buffer.concat(chunks);
        const inside = pictureIn(bytes.subarray(0, pictureHeadBytes));
        return inside && { type: inside.type, bytes };
      } finally {
        answer.destroy();
      }
    } catch {
      return null;
    }
  }

  /** Loom's own copy of one that was found, with who took it. */
  take = (id: number, signal?: AbortSignal): Promise<TakenPhoto | null> =>
    this.#takeWith(this.#pictures, id, signal);

  /** The same photos, but what is taken goes to these Attachments: those of a chat's test copy. */
  into(attachments: Pick<Attachments, "add">): Pick<Photos, "search" | "small" | "take"> {
    const pictures = new PictureFetcher(this.#web, attachments);
    return {
      search: (...asked) => this.search(...asked),
      small: (...asked) => this.small(...asked),
      take: (id, signal) => this.#takeWith(pictures, id, signal),
    };
  }

  async #takeWith(
    pictures: Pick<PictureFetcher, "fetch">,
    id: number,
    signal?: AbortSignal,
  ): Promise<TakenPhoto | null> {
    const photo = this.#found.get(id);
    if (!photo) return null;
    const picture = await pictures.fetch(largeOf(photo), signal);
    return picture && { ...picture, by: photo.by };
  }
}
