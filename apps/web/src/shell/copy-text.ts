import { toast } from "@loom/ui/components/sonner";

/** Puts `text` on the clipboard, with `html` for whoever takes that, and says so: "Link copied". */
export function copyText(text: string, what: string, html?: string): void {
  toast.promise(write(text, html), {
    loading: "Copying…",
    success: `${what} copied`,
    error: `Couldn't copy the ${what.toLowerCase()}`,
  });
}

const as = (type: string, words: string) => ({ [type]: new Blob([words], { type }) });

function write(text: string, html: string | undefined): Promise<void> {
  if (html === undefined) return navigator.clipboard.writeText(text);
  const both = new ClipboardItem({ ...as("text/plain", text), ...as("text/html", html) });
  return navigator.clipboard.write([both]);
}
