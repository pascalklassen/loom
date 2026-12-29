// Pictures and files in what an agent writes into Pages, for Create and Edit alike:
// a line that names a file by its path becomes the line of an Attachment, before
// anything is changed. From there on it is text like all of it, so the change, its
// history and its Undo know nothing special of it.

import { withAttachments, type NewAttachment } from "@loom/pages/markdown";
import { ToolRefusal } from "../agents/agent-tool.ts";
import { nothingChanged, type SessionTools } from "./session-tools.ts";

/** How many files one call may bring in. */
const filesAtOnce = 50;

/** What both tools say of it. */
export const aboutFiles =
  "A picture or a file is a line of its own. To move or copy one that is in a Page, copy its line as read gave it; “small”, “medium” or “full” in a picture's is how wide it stands. To add a new one, write ![caption](path), or ![caption](path \"medium\"), whatever kind of file it is: the path of a file in this chat's Worktree, or the one the person's message gives for a file they attached. Loom keeps its own copy. Web addresses are refused.";

/** These texts with every picture and file in them there, each only once. Throws a refusal of the whole call. */
export async function placed(
  { files }: Pick<SessionTools, "files">,
  texts: readonly { about: string; text: string }[],
): Promise<string[]> {
  const brought = new Map<string, NewAttachment>();
  const bring = async (source: string) => {
    const known = brought.get(source);
    if (known) return known;
    if (brought.size === filesAtOnce) {
      throw new ToolRefusal(`One call brings in ${filesAtOnce} files at most. Use another one.`);
    }
    const file = await files.bring(source);
    brought.set(source, file);
    return file;
  };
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
