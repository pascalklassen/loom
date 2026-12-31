// Pictures and files in what an agent writes into Pages, for Create and Edit alike:
// a line that names a file by its path becomes the line of an Attachment, before
// anything is changed. From there on it is text like all of it, so the change, its
// history and its Undo know nothing special of it.

import { attachmentIdFrom, attachmentUrl, type DatabaseSetup, type Page } from "@loom/contract";
import { filesHeld, oneCalled, propertiesOf } from "@loom/databases";
import { withAttachments, type NewAttachment } from "@loom/pages/markdown";
import { ToolRefusal } from "../agents/agent-tool.ts";
import { nothingChanged, type SessionTools } from "./session-tools.ts";

/** How many files one call may bring in. */
const filesAtOnce = 50;

/** What both tools say of it. */
export const aboutFiles =
  "A picture or a file is a line of its own. To move or copy one that is in a Page, copy its line as read gave it; “small”, “medium” or “full” in a picture's is how wide it stands. To add a new one, write ![caption](path), or ![caption](path \"medium\"), whatever kind of file it is: the path of a file in this chat's Worktree, or the one the person's message gives for a file they attached. Loom keeps its own copy. Web addresses are refused.";

/** What both say of a website in the text. */
export const aboutEmbeds =
  'A website that shows in the Page, such as a video or a map, is a line of its own too: [youtube.com](https://… "embed"), or "embed, low" and "embed, high" for how high it stands. It loads only once the person says so there, so put one in only where they want to see it, and a link everywhere else.';

/** Brings files in, each only once and not too many. */
function eachOnce(files: SessionTools["files"]): (source: string) => Promise<NewAttachment> {
  const brought = new Map<string, NewAttachment>();
  return async (source) => {
    const known = brought.get(source);
    if (known) return known;
    if (brought.size === filesAtOnce) {
      throw new ToolRefusal(`One call brings in ${filesAtOnce} files at most. Use another one.`);
    }
    const file = await files.bring(source);
    brought.set(source, file);
    return file;
  };
}

/** These texts with every picture and file in them there, each only once. Throws a refusal of the whole call. */
export async function placed(
  { files }: Pick<SessionTools, "files">,
  texts: readonly { about: string; text: string }[],
): Promise<string[]> {
  const bring = eachOnce(files);
  const done: string[] = [];
  for (const { about, text } of texts) {
    try {
      const whole = await withAttachments(text, bring);
      files.refuseUnseen(whole);
      done.push(whole);
    } catch (error) {
      throw nothingChanged(about, error);
    }
  }
  return done;
}

/** The values an agent gives a row, by the names of its Properties. */
type Values = Readonly<Record<string, string | number | boolean | string[] | null>>;

/**
 * These values with every file in them there: each by its address, whatever it was named by.
 * One the row holds already stays, whether or not it is there. `row` says what the values are
 * for; what is wrong with that is refused where they are read.
 */
export async function filesPlaced(
  { files, databases }: Pick<SessionTools, "files" | "databases">,
  asked: readonly {
    about: string;
    values: Values | undefined;
    row: () => { setup: DatabaseSetup | undefined; page?: Page };
  }[],
): Promise<(Values | undefined)[]> {
  const bring = eachOnce(files);
  const done: (Values | undefined)[] = [];
  for (const { about, values, row } of asked) {
    try {
      const { setup, page } = Object.keys(values ?? {}).length > 0 ? row() : {};
      const now: Record<string, Values[string]> = { ...values };
      const properties = setup ? propertiesOf(setup) : [];
      for (const [name, given] of Object.entries(now)) {
        const property = oneCalled(properties, name);
        if (property?.type !== "files" || given === null) continue;
        const held = page ? filesHeld(databases.values(page.id)[property.id]) : [];
        const addresses: string[] = [];
        for (const source of [given].flat().map(String)) {
          const id = attachmentIdFrom(source);
          const file = held.find((each) => each.id === id) ?? (await bring(source));
          addresses.push(attachmentUrl(file.id, file.name));
        }
        now[name] = addresses;
      }
      done.push(values && now);
    } catch (error) {
      throw nothingChanged(about, error);
    }
  }
  return done;
}
