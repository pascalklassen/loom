// Photos for the stories, and a server for them that lives in the story.

import type { Photo, PhotoTrouble } from "@loom/contract";
import { sampleId } from "../attachments/attachment-samples.ts";
import samplePhoto from "../attachments/sample-photo.svg";
import type { FoundPhotos, PhotoServer, TakenPhoto } from "./photo-server.ts";

const people = ["Mara Lind", "Tomás Ferreira", "Aiko Mori", "Jonas-Maximilian Oberleitner"];
export const samplePhotos: Photo[] = Array.from({ length: 10 }, (_, index) => ({
  id: 5001 + index,
  shows: index === 3 ? "" : `Beans on a fence, ${index + 1}`,
  by: {
    name: people[index % people.length]!,
    page: `https://www.pexels.com/photo/beans-${5001 + index}/`,
  },
  colour: ["#8fae7a", "#c9b38a", "#5f7f94"][index % 3]!,
}));

/** Has a key, and finds the same for any words, but for what the story says. */
export class SamplePhotoServer implements PhotoServer {
  key: string | null = "a-key";
  /** What stands in the way of a search or of a new key. */
  trouble: PhotoTrouble | null = null;
  found: readonly Photo[] = samplePhotos;
  /** What was looked for. */
  readonly asked: { words: string; page: number }[] = [];
  /** Until this is over nothing is found or taken. */
  busy: Promise<void> | null = null;
  /** As if Pexels didn't give the picture. */
  givesNone = false;

  hasKey = async (): Promise<boolean> => this.key !== null;

  setKey = async (key: string | null): Promise<PhotoTrouble | null> => {
    await this.busy;
    if (key !== null && this.trouble) return this.trouble;
    this.key = key;
    return null;
  };

  search = async (words: string, page: number): Promise<FoundPhotos> => {
    this.asked.push({ words, page });
    await this.busy;
    if (this.trouble) return { trouble: this.trouble };
    const from = (page - 1) * 6;
    return {
      photos: this.found.slice(from, from + 6),
      more: this.found.length > from + 6,
    };
  };

  take = async (id: number): Promise<TakenPhoto | null> => {
    await this.busy;
    const photo = this.found.find((each) => each.id === id);
    if (!photo || this.givesNone) return null;
    const size = { size: 640_000, width: 2400, height: 1600 };
    return { id: sampleId(id), name: `photo-${id}.jpg`, ...size, by: photo.by };
  };

  url = (): string => samplePhoto;
}
