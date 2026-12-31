// What narrows a View down to the rows with some words, for whoever looks now alone: the
// View stays as it is. The button makes room for its field. Where the View is narrow the
// View's "…" has it, and the field stands on a line of its own. Esc goes back.

import type { Day, Page, Property } from "@loom/contract";
import { hasTyped, textOfRow } from "@loom/databases";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@loom/ui/components/input-group";
import { Search, X } from "lucide-react";
import { useDeferredValue, useMemo, useRef, type ReactNode, type RefObject } from "react";
import { flushSync } from "react-dom";
import { usePages } from "../pages/pages-query.ts";
import type { TreeMenuItem } from "../shell/tree-menu.tsx";
import type { OpenDatabase } from "./database-query.ts";
import { useShownRows } from "./shown-rows.ts";

/** What is typed over a View, or null while its field is shut. */
export const useTyped = (viewId: string): string | null =>
  useShownRows((state) => state.typed[viewId]) ?? null;

/** Those of a View's rows that have what is typed, by their titles and the values that show. */
export function useFoundRows(
  fitting: Page[],
  {
    typed,
    properties,
    valuesOf,
    today,
  }: {
    typed: string | null;
    properties: readonly Property[];
    valuesOf: OpenDatabase["valuesOf"];
    today: Day;
  },
): Page[] {
  const pages = usePages();
  const words = useDeferredValue(typed ?? "").trim();
  const looks = words !== "";
  const texts = useMemo(() => {
    if (!looks) return new Map<string, string>();
    const titles = new Map(pages?.map(({ id, title }) => [id, title]));
    const as = { today, titleOf: (id: string) => titles.get(id) ?? "" };
    return new Map(
      fitting.map((row) => [row.id, textOfRow(row, valuesOf(row.id), properties, as)]),
    );
  }, [looks, fitting, valuesOf, properties, today, pages]);
  return useMemo(() => {
    if (!looks) return fitting;
    const has = hasTyped(words);
    return fitting.filter(({ id }) => has(texts.get(id)!));
  }, [looks, words, fitting, texts]);
}

/** The button for the bar or the item for the View's "…", and the field: in the button's place, or for a line under the bar. */
export function useFindRows({
  viewId,
  typed,
  found,
  narrow,
  more,
}: {
  viewId: string;
  typed: string | null;
  /** How many rows show. */
  found: number;
  narrow: boolean;
  /** The View's "…". */
  more: RefObject<HTMLButtonElement | null>;
}): { inBar: ReactNode; items: TreeMenuItem[]; under: ReactNode } {
  const button = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const type = (words: string | null) => useShownRows.getState().type(viewId, words);
  const shut = () => {
    flushSync(() => type(null));
    (narrow ? more : button).current?.focus();
  };
  const open = () => {
    // At once: a phone brings up its keyboard only for a focus in the tap itself.
    flushSync(() => type(typed ?? ""));
    field.current?.focus();
  };
  if (narrow && typed === null) {
    return { inBar: null, items: [{ label: t("databases.view.find"), run: open }], under: null };
  }
  const opens = (
    <Button
      ref={button}
      variant="ghost"
      size="icon-sm"
      aria-label={t("databases.view.find")}
      title={t("databases.view.find")}
      onClick={open}
    >
      <Search />
    </Button>
  );
  if (typed === null) return { inBar: opens, items: [], under: null };
  const asked = (
    <InputGroup role="search" size="sm" className={narrow ? "basis-full" : "mr-1 w-52"}>
      <InputGroupAddon>
        <Search aria-hidden />
      </InputGroupAddon>
      <InputGroupInput
        ref={field}
        aria-label={t("databases.view.find")}
        placeholder={t("databases.view.find")}
        autoComplete="off"
        autoCapitalize="none"
        enterKeyHint="search"
        value={typed}
        onChange={({ target }) => type(target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          event.stopPropagation();
          shut();
        }}
      />
      <InputGroupAddon align="inline-end">
        <InputGroupButton
          size="icon-xs"
          aria-label={t("databases.view.findNoMore")}
          title={t("databases.view.findNoMore")}
          onClick={shut}
        >
          <X />
        </InputGroupButton>
      </InputGroupAddon>
      <span role="status" className="sr-only">
        {typed.trim() !== "" && t("databases.view.found", { count: found })}
      </span>
    </InputGroup>
  );
  return narrow
    ? { inBar: null, items: [], under: asked }
    : { inBar: asked, items: [], under: null };
}
