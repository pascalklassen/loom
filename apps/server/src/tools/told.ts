// What one call of Claude's did to a Database's setup, kept in words for the chat.

import type { Property, SetupEdit, View, ViewGroups } from "@loom/contract";
import { optionOf, setupInWords } from "@loom/databases";
import type { TogetherPages } from "../pages/pages.ts";

/** Makes the changes of a call, and keeps what each of them did in words for the chat. */
export class Told {
  readonly did: string[] = [];
  /** The Properties and Views the call has changed so far, by their ids. */
  readonly changed = new Set<string>();
  readonly databaseId: string;
  readonly pages: TogetherPages;
  readonly #titleOf: (pageId: string) => string;
  #edits: SetupEdit[] = [];

  constructor(pages: TogetherPages, databaseId: string, titleOf: (pageId: string) => string) {
    this.databaseId = databaseId;
    this.#titleOf = titleOf;
    this.pages = {
      ...pages,
      setUp: (id, change) => {
        const edit = pages.setUp(id, change);
        // A Formula of another Database that follows is that one's.
        if (id !== databaseId) return edit;
        this.#edits.push(edit);
        if (edit.of === "view") this.changed.add(edit.id);
        return edit;
      },
    };
  }

  property(id: string): Property {
    return this.pages.setup(this.databaseId).properties.find((each) => each.id === id)!;
  }

  view(id: string): View | undefined {
    return this.pages.setup(this.databaseId).views.find((each) => each.id === id);
  }

  /** Does one thing, which may take several changes. */
  run(work: () => void): void {
    const before = this.pages.rowsChanged();
    this.#edits = [];
    work();
    const rows = this.pages.rowsChanged() - before;
    const isNew = this.#edits.some(({ of, field }) => of === "property" && field === "there");
    // What a Property became is said before what is kept of it.
    const inTurn = this.#edits.toSorted(
      (a, b) => Number(b.field === "type") - Number(a.field === "type"),
    );
    const lines = inTurn.flatMap((edit) => {
      if (edit.of === "view") {
        // That what is new shows in the View goes without saying.
        if (isNew) return [];
        const view = this.view(edit.id)?.name;
        const by =
          edit.field === "groups"
            ? (edit.to as ViewGroups | null)?.property
            : (edit.field === "by" || edit.field === "on" || edit.field === "under") && edit.to;
        const from = typeof by === "string" ? this.property(by).name : undefined;
        return setupInWords(edit, { view, property: from, titleOf: this.#titleOf });
      }
      if (edit.of === "database") {
        const due = edit.field === "dueDate" ? (edit.to ?? edit.before) : null;
        return setupInWords(edit, {
          property: due ? this.property(due).name : undefined,
          titleOf: this.#titleOf,
        });
      }
      if (edit.of === "template") {
        const template = this.#titleOf(edit.id);
        const by = edit.to?.each && this.property(edit.to.each.by).name;
        return setupInWords(edit, { template, property: by, titleOf: this.#titleOf });
      }
      const property = this.property(edit.of === "option" ? edit.in : edit.id);
      const words = setupInWords(edit, {
        property: property.name,
        option: edit.of === "option" ? optionOf(property, edit.id)?.name : undefined,
        titleOf: this.#titleOf,
      });
      const isCopy = edit.of === "property" && edit.field === "there" && edit.copies;
      return rows > 0 && edit.field === "there" && !isCopy
        ? `${words}${rowsToo(edit, rows)}`
        : words;
    });
    this.did.push(...new Set(lines));
  }
}

/** What became of the rows with it. */
const rowsToo = (edit: SetupEdit, rows: number): string => {
  const count = rows === 1 ? "1 row" : `${rows} rows`;
  if (edit.of === "property") return `, so ${count} ${rows === 1 ? "is a Task" : "are Tasks"} now`;
  return `, which ${count} had`;
};
