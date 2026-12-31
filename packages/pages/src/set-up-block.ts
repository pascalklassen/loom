// A block of a Page's text that is about another Page and holds how it is set up: Views of a
// Database (view-block.ts), a button for new rows in one (new-row-block.ts), and a Custom
// block (custom-block-in-text.ts). That Page is an id, and each setting an attribute of its own, so that two people who change different ones don't
// disturb each other, and an old Version has the block as it was set up then. What the
// Page is called and holds, whoever draws the block or writes it out asks there.
//
// Each id in it is written as ids are everywhere, so a copy of it together with that
// Page gets the copy's (apps/server/src/pages/copy-page.ts).

import { pageId } from "@loom/contract";
import { Node as Block } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";

const isPageId = (id: unknown): id is string => pageId.safeParse(id).success;

/** Whether two values of a setting are the same. */
export const isSame = (one: unknown, other: unknown): boolean =>
  one === other || JSON.stringify(one) === JSON.stringify(other);

/** An element of HTML, as far as it is read here. */
interface Written {
  getAttribute(name: string): string | null;
}

/** The settings of a kind, as `@loom/contract` has them: each read by itself. */
interface Settings {
  shape: Readonly<
    Record<string, { safeParse: (value: unknown) => { success: boolean; data?: unknown } }>
  >;
}

/** What makes such a kind of block. */
interface Kind {
  name: string;
  /** What an error calls it: "a View". */
  called: string;
  /** In HTML the attribute that has the Page it is about, after "data-". */
  mark: string;
  /** What that Page is to it, as the attribute that has its id is called. */
  about?: "database" | "block";
  settings: Settings;
  /** What a setting is in one that was put there before Loom had it. */
  plain: Readonly<Record<string, unknown>>;
}

export function setUpBlock({ name, called, mark, about = "database", settings, plain }: Kind) {
  const fields = Object.keys(settings.shape);
  const schemaOf = (field: string) => settings.shape[field]!;
  /** One that can't be read is as in a plain one. */
  const settingIn = (element: Written, field: string): unknown => {
    try {
      const written = JSON.parse(element.getAttribute(`data-${field}`) ?? "null") as unknown;
      const read = schemaOf(field).safeParse(written);
      return read.success ? read.data : plain[field];
    } catch {
      return plain[field];
    }
  };
  return Block.create({
    name,
    group: "block",
    atom: true,
    addAttributes: () => ({
      /** Without a default, so none is ever made to fill an empty place. */
      [about]: {
        isRequired: true,
        validate: (id: unknown) => {
          if (!isPageId(id))
            throw new RangeError(
              `No ${about === "block" ? "Custom block" : "Database"} has such an id`,
            );
        },
        parseHTML: (element: Written) => element.getAttribute(`data-${mark}`),
        rendered: false,
      },
      ...Object.fromEntries(
        fields.map((field) => [
          field,
          {
            default: plain[field],
            validate: (value: unknown) => {
              if (!schemaOf(field).safeParse(value).success) {
                throw new RangeError(`That is no ${field} of ${called}`);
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
        tag: `div[data-${mark}]`,
        getAttrs: (element) => (isPageId(element.getAttribute(`data-${mark}`)) ? null : false),
      },
    ],
    renderHTML: ({ node }) => ["div", asHtml(node, mark, about)],
  });
}

/** What its element says of it, to be read back from a copy. */
export function asHtml(
  node: Node,
  mark: string,
  about: NonNullable<Kind["about"]> = "database",
): Record<string, string> {
  const { [about]: page, ...settings } = node.attrs;
  return {
    [`data-${mark}`]: page as string,
    ...Object.fromEntries(
      Object.entries(settings).map(([field, value]) => [`data-${field}`, JSON.stringify(value)]),
    ),
  };
}

/** Every block of one kind in a text, from top to bottom. */
export function allIn<Attrs>(doc: Node, as: (node: Node) => Attrs | null): Attrs[] {
  const found: Attrs[] = [];
  doc.descendants((node) => {
    const is = as(node);
    if (is) found.push(is);
    return !node.isTextblock;
  });
  return found;
}
