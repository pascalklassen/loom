// What was typed on this device and couldn't be sent: the words to copy, where the
// server won't take them any more.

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
