// What was typed on this device and couldn't be sent: the words to copy, where the
// server won't take them any more, and what is wrong with keeping them here.

import { wordsToCopy } from "@loom/pages";
import { Button } from "@loom/ui/components/button";
import { toast } from "@loom/ui/components/sonner";
import { copyText } from "../shell/copy-text.ts";
import { PageSection } from "../shell/page.tsx";
import { useLinkNames } from "./linked-pages.ts";
import { removeUndelivered } from "./unsent.ts";
import { useUnsent } from "./unsent-store.ts";

/** The words typed in this Page that will never get into it. Nothing when there are none. */
export function UnsentWords({ pageId }: { pageId: string }) {
  const undelivered = useUnsent((state) => state.undelivered);
  const nameOf = useLinkNames();
  const here = Object.entries(undelivered)
    .filter(([, kept]) => kept.pageId === pageId)
    .map(([entry, { unsent }]) => ({ entry, words: wordsToCopy(unsent, nameOf) }));
  if (here.length === 0) return null;
  return (
    <PageSection title="What you typed here that wasn't sent">
      {here.map(({ entry, words }) => (
        <div key={entry} className="flex flex-col gap-3 rounded-xl bg-card p-4">
          <p className="text-document wrap-anywhere whitespace-pre-wrap">{words}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => copyText(words, "Text")}>
              Copy
            </Button>
            <Button variant="ghost" size="sm" onClick={() => remove(entry)}>
              Remove from this device
            </Button>
          </div>
        </div>
      ))}
    </PageSection>
  );
}

function remove(entry: string): void {
  const putBack = removeUndelivered(entry);
  toast("Removed from this device", { action: { label: "Undo", onClick: putBack } });
}

/** Says when what is typed can't be kept on this device, or wasn't. */
export function KeepingTrouble() {
  const trouble = useUnsent((state) => state.trouble);
  const nameOf = useLinkNames();
  if (!trouble) return null;
  const { why, unsent } = trouble;
  const words = wordsToCopy(unsent, nameOf);
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg bg-card p-3">
      <p className="min-w-0 flex-1 basis-56 text-row">{troubleWords[why]}</p>
      {words && (
        <Button variant="outline" onClick={() => copyText(words, "Text")}>
          Copy the text
        </Button>
      )}
    </div>
  );
}

const troubleWords = {
  full: "This device has no room left to keep what you type. You can go on as soon as Loom is reached again. Copy your last words to be safe.",
  cleared:
    "Your browser threw away what Loom had kept on this device. It's kept again now, but copy your last words to be safe.",
};
