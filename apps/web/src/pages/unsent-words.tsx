// What was typed on this device and couldn't be sent, where the server won't take it any
// more: the words to copy, and by name what has none, such as a picture.

import { changesToName, wordsToCopy, type NamedChange } from "@loom/pages";
import { Button } from "@loom/ui/components/button";
import { toast } from "@loom/ui/components/sonner";
import { copyText } from "../shell/copy-text.ts";
import { PageSection } from "../shell/page.tsx";
import { useLinkNames } from "./linked-pages.ts";
import { removeUndelivered } from "./unsent.ts";
import { useUnsent } from "./unsent-store.ts";

/** What was typed or changed in this Page and will never get into it. Nothing when there is none. */
export function UnsentWords({ pageId }: { pageId: string }) {
  const undelivered = useUnsent((state) => state.undelivered);
  const nameOf = useLinkNames();
  const here = Object.entries(undelivered)
    .filter(([, kept]) => kept.pageId === pageId)
    .map(([entry, { unsent }]) => ({
      entry,
      words: wordsToCopy(unsent, nameOf),
      others: changesToName(unsent).map(nameOfChange),
    }));
  if (here.length === 0) return null;
  const typed = here.some(({ words }) => words !== "");
  return (
    <PageSection title={`What you ${typed ? "typed" : "changed"} here that wasn't sent`}>
      {here.map(({ entry, words, others }) => (
        <div key={entry} className="flex flex-col gap-3 rounded-xl bg-card p-4">
          {words !== "" && (
            <p className="text-document wrap-anywhere whitespace-pre-wrap">{words}</p>
          )}
          {others.length > 0 && (
            <p className="text-row wrap-anywhere text-muted-foreground">
              {asSentence(
                words === "" ? inOneList.format(others) : `and ${inOneList.format(others)}`,
              )}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {words !== "" && (
              <Button variant="outline" size="sm" onClick={() => copyText(words, "Text")}>
                Copy
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={() => remove(entry)}>
              Remove from this device
            </Button>
          </div>
        </div>
      ))}
    </PageSection>
  );
}

const inOneList = new Intl.ListFormat("en");
const asSentence = (words: string) => `${words[0]!.toUpperCase()}${words.slice(1)}.`;

function nameOfChange(change: NamedChange): string {
  switch (change.is) {
    case "picture":
      return `the picture ${change.name}`;
    case "file":
      return `the file ${change.name}`;
    case "icon":
      return change.icon === null ? "the removal of its icon" : `the icon ${change.icon}`;
    case "deletion":
      return "what you deleted";
    case "other":
      return "how you changed what was there";
  }
}

function remove(entry: string): void {
  const putBack = removeUndelivered(entry);
  toast("Removed from this device", { action: { label: "Undo", onClick: putBack } });
}
