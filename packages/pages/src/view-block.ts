// A View of a Database in a Page's text. It holds how that View is set up, and by its
// id which Database it looks at: no rows, and no names. Each setting is an attribute of
// its own, so that two people who change different ones don't disturb each other, and
// an old Version has the View as it was set then. Which rows there are and what
// all of it is called, whoever draws it or writes it out asks the Database.
//
// `withOtherIds` is the one place that says which of its attributes hold ids, for whoever
// copies a View together with its Database (Templates, #94).

import { pageId, viewSettings, type ViewSettings } from "@loom/contract";
import { Node as Block } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { AttrStep } from "@tiptap/pm/transform";

const name = "view";

/** What a View in a text is: whose rows it shows, and how. */
export interface ViewAttrs extends ViewSettings {
  /** The Database, by its Page's id. */
  database: string;
}

type Field = keyof ViewSettings;
const fields = Object.keys(viewSettings.shape) as Field[];
const viewFields: readonly (keyof ViewAttrs)[] = ["database", ...fields];

const isPageId = (id: unknown): id is string => pageId.safeParse(id).success;

/** What a setting is in a View that was put there before Loom had it. */
const plain = viewSettings.parse({ shown: [] });

/** An element of HTML, as far as it is read here. */
interface Written {
  getAttribute(name: string): string | null;
}

/** One that can't be read is as in a plain View. */
function settingIn(element: Written, field: Field): unknown {
  try {
    const written = JSON.parse(element.getAttribute(`data-${field}`) ?? "null") as unknown;
    const read = viewSettings.shape[field].safeParse(written);
    return read.success ? read.data : plain[field];
  } catch {
    return plain[field];
  }
}

export const ViewBlock = Block.create({
  name,
  group: "block",
  atom: true,
  addAttributes: () => ({
    /** Without a default, so none is ever made to fill an empty place. */
    database: {
      isRequired: true,
      validate: (id: unknown) => {
        if (!isPageId(id)) throw new RangeError("No Database has such an id");
      },
      parseHTML: (element: Written) => element.getAttribute("data-view"),
      rendered: false,
    },
    ...Object.fromEntries(
      fields.map((field) => [
        field,
        {
          default: plain[field],
          validate: (value: unknown) => {
            if (!viewSettings.shape[field].safeParse(value).success) {
              throw new RangeError(`That is no ${field} of a View`);
            }
          },
          parseHTML: (element: Written) => settingIn(element, field),
          rendered: false,
        },
      ]),
    ),
  }),
  parseHTML: () => [
    {
      tag: "div[data-view]",
      getAttrs: (element) => (isPageId(element.getAttribute("data-view")) ? null : false),
    },
  ],
  renderHTML: ({ node }) => ["div", viewAsHtml(node)],
});

/** What its element says of it, to be read back from a copy. */
export function viewAsHtml(node: Node): Record<string, string> {
  const { database, ...settings } = node.attrs as ViewAttrs;
  return {
    "data-view": database,
    ...Object.fromEntries(
      Object.entries(settings).map(([field, value]) => [`data-${field}`, JSON.stringify(value)]),
    ),
  };
}

/** The View a node of the text is, if it is one. */
export const viewIn = (node: Node | null | undefined): ViewAttrs | null =>
  node?.type.name === name ? (node.attrs as ViewAttrs) : null;

/** Every View in a text, from top to bottom. */
export function viewsIn(doc: Node): ViewAttrs[] {
  const found: ViewAttrs[] = [];
  doc.descendants((node) => {
    const view = viewIn(node);
    if (view) found.push(view);
    return !node.isTextblock;
  });
  return found;
}

/**
 * The same View with every id in it replaced: the Database's, and those of its
 * Properties and of their values. `idOf` gives back what it doesn't know as it is.
 */
export function withOtherIds(view: ViewAttrs, idOf: (id: string) => string): ViewAttrs {
  const { database, by, folded, filters, sorts, shown, widths } = view;
  return {
    ...view,
    database: idOf(database),
    by: by && idOf(by),
    // `noValueColumn`, "title" and a part of a Status are no ids, and so stay.
    folded: folded.map(idOf),
    filters: filters.map((each) => ({
      ...each,
      property: idOf(each.property),
      ...(each.value === undefined ? {} : { value: idOf(each.value) }),
    })),
    sorts: sorts.map((each) => ({ ...each, property: idOf(each.property) })),
    shown: shown.map(idOf),
    widths: Object.fromEntries(Object.entries(widths).map(([id, width]) => [idOf(id), width])),
  };
}

const isSame = (one: unknown, other: unknown): boolean =>
  one === other || JSON.stringify(one) === JSON.stringify(other);

/** Whether two nodes are a View of the same Database, however each is set up. */
export const isSameView = (one: Node, other: Node): boolean => {
  const view = viewIn(one);
  return view !== null && view.database === viewIn(other)?.database;
};

/** What makes the View at `at` into another of the same Database: a step for each setting that differs. */
export const viewSteps = (before: Node, after: Node, at: number): AttrStep[] =>
  viewFields
    .filter((field) => !isSame(before.attrs[field], after.attrs[field]))
    .map((field) => new AttrStep(at, field, after.attrs[field]));

/**
 * A View as it is `now`, with each setting that was changed from `before` to `wrote`
 * put back, unless someone has set it again since. `left` says whether there was such a one.
 */
export function viewPutBack(
  now: Node,
  { before, wrote }: { before: Node; wrote: Node },
): { view: Node; left: boolean } {
  const attrs = { ...now.attrs };
  let left = false;
  for (const field of viewFields) {
    const [was, came, is] = [before, wrote, now].map((node) => node.attrs[field] as unknown);
    if (isSame(was, came) || isSame(is, was)) continue;
    if (isSame(is, came)) attrs[field] = was;
    else left = true;
  }
  return { view: now.type.create(attrs), left };
}
