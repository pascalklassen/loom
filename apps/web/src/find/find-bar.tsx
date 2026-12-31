// The bar that finds words in an open Page or chat, at its top right: how many
// matches there are, the next, the one before, and Close.

import { t, inFigures } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from "@loom/ui/components/input-group";
import { Leaving } from "@loom/ui/components/leaving";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import { useRef, useSyncExternalStore } from "react";
import type { Finding, Found } from "./finding.ts";
import type { Find } from "./use-find.ts";

/** The bar, while the person finds something; it takes a row over the text, so it covers none at its top. */
export function FindBar({ find: { finding, field, close } }: { find: Find }) {
  if (!finding) return null;
  return (
    <div className="below-notice pointer-events-none sticky top-0 z-10 flex shrink-0 justify-end px-3 py-1.5">
      <Bar finding={finding} field={field} close={close} />
    </div>
  );
}

function Bar({ finding, field, close }: Pick<Find, "field" | "close"> & { finding: Finding }) {
  const found = useSyncExternalStore(finding.subscribe, finding.found);
  const none = !found.count;
  const bar = useRef<HTMLDivElement>(null);
  return (
    <div
      ref={bar}
      role="search"
      aria-label={t("find.inPage")}
      // Beside what floats over the Page (pages/with-side.tsx), which is nothing in most places.
      className="pointer-events-auto mr-(--floats) flex w-88 max-w-full items-center gap-0.5 rounded-xl bg-popover p-1 text-popover-foreground shadow-float animate-in duration-150 fade-in-0 slide-in-from-top-2"
    >
      <Leaving of={bar} to={{ transform: "translateY(-0.5rem)" }} />
      <InputGroup className="mr-1 min-w-0 flex-1">
        <InputGroupInput
          ref={field}
          aria-label={t("find.inPage")}
          placeholder={t("find.placeholder")}
          autoComplete="off"
          enterKeyHint="search"
          value={found.typed}
          onChange={(event) => finding.type(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            finding.step(event.shiftKey ? -1 : 1);
          }}
        />
        <InputGroupAddon align="inline-end">
          <InputGroupText role="status" className="whitespace-nowrap">
            {said(found)}
          </InputGroupText>
        </InputGroupAddon>
      </InputGroup>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={t("find.previousMatch")}
        title={t("find.previous")}
        disabled={none}
        onClick={() => finding.step(-1)}
      >
        <ChevronUp />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={t("find.nextMatch")}
        title={t("find.next")}
        disabled={none}
        onClick={() => finding.step(1)}
      >
        <ChevronDown />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={t("find.close")}
        title={t("common.close")}
        onClick={close}
      >
        <X />
      </Button>
    </div>
  );
}

function said({ typed, count, at }: Found): string {
  if (typed.trim() === "") return "";
  // Shorter words are looked for in names alone, as in Search.
  if (count === null) return t("find.tooShort");
  return count === 0
    ? t("find.nothing")
    : t("find.at", { at: inFigures(at + 1), all: inFigures(count) });
}
