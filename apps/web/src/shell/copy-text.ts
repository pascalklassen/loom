import { t } from "@loom/language";
import { toast } from "@loom/ui/components/sonner";
import { withReason } from "../failure.ts";
import { markedText } from "./marked-copies.ts";

type Copied =
  | "branchName"
  | "cells"
  | "code"
  | "details"
  | "link"
  | "markdown"
  | "message"
  | "path"
  | "syncedBlock"
  | "text"
  | "worktreePath";

/** Puts `text` on the clipboard, with `html` for whoever takes that, and says so: "Link copied". */
export function copyText(text: string, what: Copied, html?: string): void {
  toast.promise(write(text, html), {
    loading: t("copied.copying"),
    success: t(`copied.${what}.done`),
    error: t(`copied.${what}.failed`),
  });
}

/**
 * The same with a text that has yet to come. The browser is asked at once, while it still
 * counts as the person's click. When none comes, the toast says why.
 */
export function copyOnceThere(text: Promise<string>, what: Copied): void {
  const blob = text.then((words) => new Blob([words], { type: "text/plain" }));
  const written = navigator.clipboard.write([new ClipboardItem({ "text/plain": blob })]);
  // The text's own failure first: the browser says only that it got none.
  toast.promise(
    text.then(() => written),
    {
      loading: t("copied.copying"),
      success: t(`copied.${what}.done`),
      error: (error: unknown) => withReason(t(`copied.${what}.failed`), error),
    },
  );
  // Said already, where it is the text's failure.
  for (const each of [blob, written]) each.catch(() => {});
}

const as = (type: string, words: string) => ({ [type]: new Blob([words], { type }) });

function write(text: string, html = markedText(text)): Promise<void> {
  if (html === undefined) return navigator.clipboard.writeText(text);
  const both = new ClipboardItem({ ...as("text/plain", text), ...as("text/html", html) });
  return navigator.clipboard.write([both]);
}
