// What a Page says about a picture or a file it can't show.

import type { SendingTrouble } from "../attachments/sending.ts";

/** Stands in its place, so that the person knows what is gone. */
export const missingWords = (name: string): string => `${name} is missing. No backup has it.`;

/** It is on another device, or this one has no connection. */
export const unsentWords = "Not sent yet";

/** It won't be sent by itself. */
export const failedWords: Record<SendingTrouble, string> = {
  refused: "Not sent",
  unreadable: "Not sent: the file changed or is gone",
};
