// A Page's cover as an agent gives it, and as it is told of one.

import { attachmentUrl, type LoomToolInput, type PageCover } from "@loom/contract";
import { ToolRefusal } from "../agents/agent-tool.ts";
import { oneLine } from "./content.ts";
import { nothingChanged, type SessionTools } from "./session-tools.ts";

export type AskedCover = NonNullable<LoomToolInput<"create">["pages"][number]["cover"]>;
/** The same with its picture in Loom, so that nothing is left to wait for. */
export type ReadyCover = Omit<AskedCover, "picture" | "photo"> & {
  picture?: Extract<PageCover["of"], { type: "picture" }>;
};

/** These covers with every picture of them in Loom. Throws a refusal of the whole call. */
export async function coversBrought(
  { files, photos }: Pick<SessionTools, "files" | "photos">,
  covers: readonly { about: string; cover: AskedCover | null | undefined }[],
): Promise<(ReadyCover | null | undefined)[]> {
  const brought: (ReadyCover | null | undefined)[] = [];
  for (const { about, cover } of covers) {
    if (!cover) {
      brought.push(cover);
      continue;
    }
    const { picture: source, photo, ...others } = cover;
    try {
      if ([source, photo, others.gradient].filter((each) => each !== undefined).length > 1) {
        throw new ToolRefusal("A cover is one of a `picture`, a `photo` and a `gradient`.");
      }
      if (photo !== undefined) {
        brought.push({ ...others, picture: await taken(photos, photo) });
        continue;
      }
      if (source === undefined) {
        brought.push(others);
        continue;
      }
      const { id, name, width } = await files.bring(source);
      if (width === undefined) {
        throw new ToolRefusal(`${JSON.stringify(name)} is no picture that a Page can show.`);
      }
      brought.push({ ...others, picture: { type: "picture", id, name } });
    } catch (error) {
      throw nothingChanged(about, error);
    }
  }
  return brought;
}

async function taken(
  photos: SessionTools["photos"],
  number: number,
): Promise<NonNullable<ReadyCover["picture"]>> {
  if (!photos) {
    throw new ToolRefusal("This chat finds no photos. Take a `picture` or a `gradient`.");
  }
  const kept = await photos.take(number);
  if (!kept) {
    throw new ToolRefusal(
      `Loom couldn't get photo ${number}. Take a number that find_photos gave you a moment ago, or look again.`,
    );
  }
  const { id, name, by } = kept;
  return { type: "picture", id, name, by };
}

/** The cover that this makes of the one that is there. */
export function coverFrom(asked: ReadyCover, was: PageCover | null): PageCover {
  const { picture, gradient, angle, height, at } = asked;
  const before = was?.of;
  const turned = angle ?? (before?.type === "gradient" ? before.angle : 135);
  const colours = gradient ?? (before?.type === "gradient" ? before.colours : undefined);
  const of =
    picture ??
    (gradient || (angle !== undefined && colours)
      ? { type: "gradient" as const, colours: colours!, angle: turned }
      : before);
  if (!of)
    throw new ToolRefusal("Say what the cover shows: a `picture`, a `photo` or a `gradient`.");
  if (angle !== undefined && of.type === "picture") {
    throw new ToolRefusal("`angle` is for a `gradient` only.");
  }
  if (at !== undefined && of.type === "gradient") {
    throw new ToolRefusal("`at` is for a `picture` only.");
  }
  const isSame = of === before;
  return {
    of,
    height: height ?? was?.height ?? "medium",
    // Another picture has its middle elsewhere.
    at: at ?? (isSame && was ? was.at : 50),
  };
}

/** What an agent reads of it, in a sentence. */
export function coverForAgent({ of, height, at }: PageCover): string {
  return of.type === "picture"
    ? `Its cover is the picture ${attachmentUrl(of.id, of.name)}${of.by ? `, a photo by ${oneLine(of.by.name)} on Pexels` : ""}, height ${height}, at ${at}.`
    : `Its cover is a gradient of ${of.colours.join(", ")}, angle ${of.angle}, height ${height}.`;
}
