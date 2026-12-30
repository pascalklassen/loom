import { t } from "@loom/language";
import { toast } from "@loom/ui/components/sonner";

type Copied =
  | "branchName"
  | "code"
  | "details"
  | "link"
  | "message"
  | "path"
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

const as = (type: string, words: string) => ({ [type]: new Blob([words], { type }) });

function write(text: string, html: string | undefined): Promise<void> {
  if (html === undefined) return navigator.clipboard.writeText(text);
  const both = new ClipboardItem({ ...as("text/plain", text), ...as("text/html", html) });
  return navigator.clipboard.write([both]);
}
