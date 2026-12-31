// A theme's file: values, never CSS (docs/adr/0006-a-theme-is-values-not-css.md).
// Nothing in it is required. What a file leaves out, and how the neutral
// colours are mixed from its page and text, is `@loom/ui/lib/theme`'s.
//
// The names here are a format people's files depend on: renaming a token in
// the code must not rename them.

import { z } from "zod";
import { liveListOutput } from "./live-list.ts";
import { defineContract, procedure } from "./procedure.ts";

/** What is wrong with a value of a theme's file. The server says it in words. */
export type ThemeFault =
  | { is: "color" | "tint" | "font" | "name" | "density" | "object" | "file" | "unknown" }
  | { is: "number" | "pixels"; least: number; most: number };

/** A schema's error is a text, so it holds the fault as one. */
const fault = (what: ThemeFault) => ({ error: JSON.stringify(what) });

// Written out for both cases and without flags: an editor's schema holds a
// pattern alone.
const hex = (digits: number) => `[0-9a-fA-F]{${digits}}`;
const number = String.raw`\d{1,3}(?:\.\d+)?`;
const channels = String.raw`(?:rgb|oklch)\(${number} ${number} ${number}`;

/** A colour as Loom reads it: `#1f66b8`, `rgb(31 102 184)` or `oklch(0.5 0.13 255)`. */
const colour = z
  .string(fault({ is: "color" }))
  .regex(new RegExp(String.raw`^(?:#${hex(3)}|#${hex(6)}|${channels}\))$`), fault({ is: "color" }));

/** A colour that may be translucent, for what is laid over others. */
const tint = z
  .string(fault({ is: "tint" }))
  .regex(
    new RegExp(
      String.raw`^(?:#${hex(3)}|#${hex(6)}(?:${hex(2)})?|${channels}(?: / ${number}%?)?\))$`,
    ),
    fault({ is: "tint" }),
  );

/** Code's own colours. */
const codeColours = z
  .object({
    text: colour,
    comment: colour,
    keyword: colour,
    string: colour,
    number: colour,
    function: colour,
    type: colour,
    property: colour,
    punctuation: colour,
    regexp: colour,
    tag: colour,
    /** What is selected. */
    selection: tint,
    /** A changed word, over its line's fill. */
    addedWord: tint,
    removedWord: tint,
  })
  .partial();

/** One side's colours. The first twelve are neutral: mixed from `page` and `text` unless set. */
const themeSide = z
  .object({
    page: colour,
    text: colour,
    /** Titles, and what is in use. */
    strong: colour,
    /** Details, captions, placeholders. */
    secondary: colour,
    /** The side areas and code blocks. */
    sidebar: colour,
    /** Menus, dialogs, the palette. */
    floating: colour,
    /** What is set on the page: a message, a callout. */
    fill: colour,
    /** A row under the pointer, a chosen one, a chip: over any surface. */
    hover: tint,
    chosen: tint,
    chip: tint,
    /** What is selected to be moved or changed, such as a block of a Page: over all of it. */
    selected: tint,
    line: colour,
    /** A field's outline, which is no line: a field can always be found. */
    outline: colour,
    /** What a field is filled with, over any surface: nothing unless set. */
    field: tint,
    /** The line around a field, and around a button that has one; the outline unless set. */
    fieldLine: tint,
    /** The same line while the caret is in the field; the secondary colour unless set. */
    fieldFocus: colour,

    link: colour,
    /** The main button, a ticked box, a switch that is on, and paler a button in a Page; the link's colour unless set. */
    button: colour,
    error: colour,
    needsYou: colour,
    needsYouText: colour,
    working: colour,
    workingText: colour,
    ready: colour,
    readyText: colour,
    /** A changed line in a diff, and the edge at its start. */
    addedLine: colour,
    addedEdge: colour,
    removedLine: colour,
    removedEdge: colour,
    /** A row of a Database that a rule of its View colours. */
    rowRed: colour,
    rowAmber: colour,
    rowGreen: colour,
    /** What lies under highlighted words in a Page. */
    highlight: colour,
    /** A value of a Choice or of Tags that the person gave this colour. */
    tagRed: colour,
    tagOrange: colour,
    tagYellow: colour,
    tagGreen: colour,
    tagTeal: colour,
    tagBlue: colour,
    tagPurple: colour,
    tagPink: colour,
    /** One of Loom's own icons, of a Page or a callout, that the person gave this colour. */
    iconRed: colour,
    iconOrange: colour,
    iconYellow: colour,
    iconGreen: colour,
    iconTeal: colour,
    iconBlue: colour,
    iconPurple: colour,
    iconPink: colour,
    /** The Projects' marks. */
    project1: colour,
    project2: colour,
    project3: colour,
    project4: colour,
    project5: colour,
    project6: colour,
    /** What a chart draws: its first total or part, and up to three more. */
    chart1: colour,
    chart2: colour,
    chart3: colour,
    chart4: colour,
    code: codeColours,
  })
  .partial();

/** A font by its name: one the device has, or one Loom brings. */
const font = z
  .string(fault({ is: "font" }))
  .regex(/^[\p{L}\p{N}](?:[\p{L}\p{N} ._-]{0,78}[\p{L}\p{N}])?$/u, fault({ is: "font" }));

const numberBetween = (least: number, most: number, is: "number" | "pixels" = "number") => {
  const wrong = fault({ is, least, most });
  return z.number(wrong).min(least, wrong).max(most, wrong);
};

export const themeFile = z
  .object({
    /** What Settings calls it. */
    name: z
      .string(fault({ is: "name" }))
      .regex(
        /^(?!\s)[^\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]{1,60}$/u,
        fault({ is: "name" }),
      ),
    /** The corner of a button, in pixels; those of cards and the message box are in proportion. */
    roundness: numberBetween(0, 24, "pixels"),
    /** How tall rows, buttons and fields are. Under touch none is lower than a thumb's 44 px. */
    density: z.enum(["compact", "normal", "roomy"], fault({ is: "density" })),
    fonts: z
      .object({
        interface: font,
        /** Pages; the interface's unless set. */
        page: font,
        code: font,
        /** The body text, in pixels. Every other size is in proportion. */
        size: numberBetween(12, 18, "pixels"),
      })
      .partial(),
    /** How strong lines are: 0 is none, 1 as Loom has them, 2 double. */
    lines: numberBetween(0, 2),
    /** How strong shadows are, likewise. */
    shadows: numberBetween(0, 2),
    light: themeSide,
    dark: themeSide,
  })
  .partial();
export type ThemeFile = z.infer<typeof themeFile>;
export type ThemeSide = z.infer<typeof themeSide>;

/** What a file holds that Loom can't take. */
export const themeProblem = z.object({
  /** Where, as `light.code.keyword`; empty for the file as a whole. */
  at: z.string(),
  message: z.string(),
});
export type ThemeProblem = z.infer<typeof themeProblem>;

/** The file beside the themes that tells an editor what one can hold; each names it in `$schema`. */
export const themeSchemaFile = "theme.schema.json";

/** What that file says, as JSON Schema: every name and value `readTheme` takes, and no other. */
export function themeSchema(): Record<string, unknown> {
  const { properties, ...schema } = z.toJSONSchema(themeFile, { target: "draft-7" });
  return {
    ...schema,
    title: "A theme for Loom",
    properties: { $schema: { type: "string" }, ...properties },
  };
}

/** A theme of the person's own: a file in Loom's folder for themes. */
export const ownTheme = z.object({
  /** The file's name, `mine.json`. No theme Loom ships has an id that ends in `.json`. */
  id: z.string().min(1),
  /** As the file has it, else the file's name without its ending. */
  name: z.string(),
  /** Where the file is, on the computer Loom runs on. */
  path: z.string(),
  /** The last version that worked; null while there has been none since Loom started. */
  theme: themeFile.nullable(),
  /** Why the file as it is now can't be read, and the line where that shows; null when it can. */
  broken: z.object({ line: z.int().positive().nullable(), message: z.string() }).nullable(),
  /** The values that fall back. */
  problems: z.array(themeProblem),
});
export type OwnTheme = z.infer<typeof ownTheme>;

/** Whether a `theme` setting names a file of the person's own. */
export const isOwnThemeId = (id: string): boolean => id.endsWith(".json");

/**
 * `button` where the theme it starts from has its own; `secondary`, `link` and `error` only
 * where what follows from page and text would be hard to read.
 */
const newSide = themeSide.pick({
  page: true,
  text: true,
  secondary: true,
  link: true,
  button: true,
  error: true,
});

/** What a new theme's file starts with: short, so that the rest follows from page and text. */
export const newTheme = z.object({
  roundness: themeFile.shape.roundness.unwrap(),
  density: themeFile.shape.density.unwrap(),
  fonts: themeFile.shape.fonts.unwrap(),
  light: newSide,
  dark: newSide,
});
export type NewTheme = z.infer<typeof newTheme>;

export const themeContract = defineContract({
  /** The person's own themes, by file name, kept live: saving a file sends it again. */
  list: procedure({ permission: "read", callers: ["person", "agent"] }).output(
    liveListOutput(ownTheme),
  ),
  /** Writes a file for a new theme and switches to it. */
  create: procedure({ permission: "admin", callers: ["person"] })
    .input(newTheme)
    .output(ownTheme),
});

/** One of them, and the value's place in the file, as `light.page`; "" for the file. */
export interface FaultAt {
  at: string;
  fault: ThemeFault;
}

/**
 * Reads a theme's file, parsed from JSON. A value that doesn't hold, or whose
 * name Loom doesn't know, is left out and named among the faults.
 */
export function readTheme(value: unknown): { theme: ThemeFile; faults: FaultAt[] } {
  const faults: FaultAt[] = [];
  // The schema is for the person's editor.
  const { $schema: _, ...file } = isObject(value) ? value : {};
  const theme = readObject(themeFile, isObject(value) ? file : value, "", faults);
  return { theme: theme as ThemeFile, faults };
}

function readObject(
  schema: z.ZodObject,
  value: unknown,
  at: string,
  faults: FaultAt[],
): Record<string, unknown> {
  if (!isObject(value)) {
    faults.push({ at, fault: { is: at ? "object" : "file" } });
    return {};
  }
  const taken: Record<string, unknown> = {};
  for (const [name, given] of Object.entries(value)) {
    const place = at ? `${at}.${name}` : name;
    const field = Object.hasOwn(schema.shape, name) ? schema.shape[name] : undefined;
    const inner = field instanceof z.ZodOptional ? field.unwrap() : field;
    if (!inner) {
      faults.push({ at: place, fault: { is: "unknown" } });
    } else if (inner instanceof z.ZodObject) {
      if (isObject(given)) taken[name] = readObject(inner, given, place, faults);
      else readObject(inner, given, place, faults);
    } else {
      const parsed = z.safeParse(inner, given);
      if (parsed.success) taken[name] = parsed.data;
      else
        faults.push({
          at: place,
          fault: JSON.parse(parsed.error.issues[0]!.message) as ThemeFault,
        });
    }
  }
  return taken;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
