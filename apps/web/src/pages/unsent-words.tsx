// What was typed on this device and couldn't be sent, where the server won't take it any
// more: the words to copy, and by name what has none, such as a picture.

import { emojiIn } from "@loom/contract";
import { listed, t } from "@loom/language";
import { changesToName, wordsToCopy, type NamedChange } from "@loom/pages";
import { Button } from "@loom/ui/components/button";
import { toast } from "@loom/ui/components/sonner";
import { copyText } from "../shell/copy-text.ts";
import { PageSection } from "../shell/page.tsx";
import { useIconList } from "./icons-loaded.ts";
import { useLinkNames } from "./linked.ts";
import { removeUndelivered } from "./unsent.ts";
import { useUnsent } from "./unsent-store.ts";

/** What was typed or changed in this Page and will never get into it. Nothing when there is none. */
export function UnsentWords({ pageId }: { pageId: string }) {
  const undelivered = useUnsent((state) => state.undelivered);
  const nameOf = useLinkNames();
  const inWords = useIconList()?.iconInWords;
  const here = Object.entries(undelivered)
    .filter(([, kept]) => kept.pageId === pageId)
    .map(([entry, { unsent }]) => ({
      entry,
      words: wordsToCopy(unsent, nameOf),
      others: changesToName(unsent).map((change) => nameOfChange(change, inWords)),
    }));
  if (here.length === 0) return null;
  const typed = here.some(({ words }) => words !== "");
  return (
    <PageSection title={t(`pages.unsent.${typed ? "typed" : "changed"}`)}>
      {here.map(({ entry, words, others }) => (
        <div key={entry} className="flex flex-col gap-3 rounded-xl bg-card p-4">
          {words !== "" && (
            <p className="text-document wrap-anywhere whitespace-pre-wrap">{words}</p>
          )}
          {others.length > 0 && (
            <p className="text-row wrap-anywhere text-muted-foreground">
              {asSentence(
                words === "" ? listed(others) : t("pages.unsent.and", { changes: listed(others) }),
              )}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {words !== "" && (
              <Button variant="outline" size="sm" onClick={() => copyText(words, "text")}>
                {t("common.copy")}
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={() => remove(entry)}>
              {t("pages.unsent.remove")}
            </Button>
          </div>
        </div>
      ))}
    </PageSection>
  );
}

const asSentence = (words: string) => `${words[0]!.toUpperCase()}${words.slice(1)}.`;

/** `inWords` is there once the icons' words are loaded. */
function nameOfChange(change: NamedChange, inWords?: (icon: string) => string): string {
  switch (change.is) {
    case "picture":
      return t("pages.unsent.picture", { name: change.name });
    case "file":
      return t("pages.unsent.file", { name: change.name });
    case "icon":
      return change.icon === null
        ? t("pages.unsent.iconRemoved")
        : t("pages.unsent.icon", { icon: emojiIn(change.icon) ?? inWords?.(change.icon) ?? "…" });
    case "deletion":
      return t("pages.unsent.deletion");
    case "other":
      return t("pages.unsent.other");
  }
}

function remove(entry: string): void {
  const putBack = removeUndelivered(entry);
  toast(t("pages.unsent.removed"), { action: { label: t("common.undo"), onClick: putBack } });
}
