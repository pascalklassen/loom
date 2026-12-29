// Pictures and files that go with the person's message. Each is an Attachment
// (attachment.ts): it is sent to Loom first, however large, and the message names it.

import { z } from "zod";
import { attachmentId } from "./attachment.ts";
import { fromPages } from "./mention.ts";
import { fileName, promptImages } from "./prompt-image.ts";

/** One that goes with a message, by the name the person knows it by. */
export const messageAttachment = z.object({ id: attachmentId, name: fileName });
export type MessageAttachment = z.infer<typeof messageAttachment>;

/** How many go with one message. */
export const maxMessageAttachments = 20;
export const messageAttachments = z.array(messageAttachment).max(maxMessageAttachments);

/** One as the message keeps it, so that its place is known before it is there. */
export const sentAttachment = messageAttachment.extend({
  /** In bytes. */
  size: z.int().nonnegative(),
  /** Of a picture, in pixels. */
  width: z.int().positive().optional(),
  height: z.int().positive().optional(),
});
export type SentAttachment = z.infer<typeof sentAttachment>;

/** What a message is: its words, which may be none beside a picture or a file. */
export const messageFields = {
  text: z.string().trim().max(100_000),
  /** Images of the checkout that go with it. */
  images: promptImages.optional(),
  /** Pictures and files of the person's that go with it. */
  attachments: messageAttachments.optional(),
  ...fromPages,
};

/** Whether a message says something, or brings something along. */
export const saysSomething = (message: {
  text: string;
  images?: readonly unknown[] | undefined;
  attachments?: readonly unknown[] | undefined;
}): boolean => message.text !== "" || !!message.images?.length || !!message.attachments?.length;
export const emptyMessage = {
  error: "A message needs words, or something with it",
  path: ["text"],
};
