import { toast } from "@loom/ui/components/sonner";

/** Puts `text` on the clipboard, and says so: "Link copied". */
export function copyText(text: string, what: string): void {
  toast.promise(navigator.clipboard.writeText(text), {
    loading: "Copying…",
    success: `${what} copied`,
    error: `Couldn't copy the ${what.toLowerCase()}`,
  });
}
