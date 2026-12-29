// Files whose content goes with the person's message: an agent that opens no files
// (`toolSet`) gets what is in one instead of its path. Images have their own way
// (prompt-image.ts).

import { z } from "zod";
import { fileName } from "./prompt-image.ts";

/** A PDF larger than this isn't sent. */
export const maxPdfBytes = 10 * 1024 * 1024;

/** A text longer than this isn't sent: the model reads it whole, with every message. */
export const maxTextFileBytes = 256 * 1024;

export const promptFile = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("pdf"),
    name: fileName,
    /** Its bytes, in base64. */
    data: z
      .base64()
      .min(1)
      .max(Math.ceil(maxPdfBytes / 3) * 4),
  }),
  z.object({
    kind: z.literal("text"),
    name: fileName,
    text: z.string().min(1).max(maxTextFileBytes),
  }),
]);
export type PromptFile = z.infer<typeof promptFile>;

/** The images and files of one message together: the model takes no more at once. */
export const maxMessageFilesBytes = 20 * 1024 * 1024;

/** How much of that one of them takes. */
export function fileWeight(file: { data: string } | { text: string }): number {
  if ("text" in file) return file.text.length;
  const padding = file.data.endsWith("==") ? 2 : file.data.endsWith("=") ? 1 : 0;
  return (file.data.length * 3) / 4 - padding;
}

/** The files of one message. */
export const promptFiles = z.array(promptFile).max(20);
