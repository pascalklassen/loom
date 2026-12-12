// Images sent with the person's message (plan step 8.14): they reach the agent
// as images, not as words. One comes with its bytes (dropped from the person's
// computer), or names a file of the Session's checkout, which the server reads.

import { z } from "zod";

/** The kinds of image an agent takes. */
export const imageMediaType = z.enum(["image/png", "image/jpeg", "image/gif", "image/webp"]);
export type ImageMediaType = z.infer<typeof imageMediaType>;

/** An image larger than this isn't sent: the model refuses it. */
export const maxImageBytes = 5 * 1024 * 1024;

/** A file's name as the person knows it: no folders. */
export const fileName = z
  .string()
  .min(1)
  .max(255)
  .refine(
    (name) => !/[/\\\0]/.test(name) && name !== "." && name !== "..",
    "A file name has no folders in it",
  );

export const promptImage = z.union([
  z.object({
    name: fileName,
    mediaType: imageMediaType,
    /** The image's bytes, in base64. */
    data: z.base64().max(Math.ceil(maxImageBytes / 3) * 4),
  }),
  z.object({
    name: fileName,
    /** A file of the Session's checkout, by its path in it. */
    path: z.string().min(1),
  }),
]);
export type PromptImage = z.infer<typeof promptImage>;

/** The images of one message. */
export const promptImages = z.array(promptImage).max(20);

const extensions: Record<string, ImageMediaType> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
};

/** The image kind a file's name says it is, or null when it isn't an image an agent takes. */
export function imageMediaTypeOf(path: string): ImageMediaType | null {
  const dot = path.lastIndexOf(".");
  if (dot === -1 || dot < path.lastIndexOf("/")) return null;
  return extensions[path.slice(dot + 1).toLowerCase()] ?? null;
}
