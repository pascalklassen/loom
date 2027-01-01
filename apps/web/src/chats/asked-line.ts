// What a call of one of Loom's tools asks for, as lines: words, or what is better seen than
// told. `loom-call.ts` says a call in them, and `asked-of-pages.tsx` draws them.

import type { LoomToolName } from "@loom/contract";
import type { AskedLook } from "../pages/look-words.tsx";

/** What a call is about, in short. */
export interface CallSubject {
  /** The words to look for. */
  words: string | null;
  pages: { id: string | null; title?: string }[];
  /** The name of the picture or the file in the Page. */
  file?: string | undefined;
  /** It only looks at a file that it could bring in. */
  looks?: boolean;
  /** How many things it does on a copy, to try them out. */
  steps?: number | undefined;
  /** Which part, of the Page or of the file. */
  part: number;
}

export type AskedLine =
  | string
  | { is: "subject"; tool: LoomToolName; subject: CallSubject }
  /** What the lines after it are about, and where it is to go. */
  | { is: "title"; title: string; icon?: string | undefined; where?: readonly string[] }
  | { is: "icon"; icon: string }
  | { is: "photo"; photo: number }
  | { is: "gradient"; colours: string[]; angle: number }
  | { is: "look"; look: AskedLook }
  | { is: "text"; text: string }
  | { is: "passage"; old: string | undefined; new: string }
  /** A field that this Loom has no words for, as it was given. */
  | { is: "unsaid"; field: string; value: string };

export type Said = AskedLine | readonly AskedLine[];

/**
 * How each field of something asked for is said. Every field has to be here, so one that a
 * tool gains is an error of the types until it has its words; `loom-call.test.ts` holds that
 * they say it. Nothing (`[]`) is for what the words of another field say too.
 */
export type Says<Asked> = {
  readonly [Field in keyof Asked]-?: (
    value: Exclude<Asked[Field], undefined>,
    asked: Asked,
  ) => Said;
};

/** All that is asked for, in the order its words stand in. */
export function saidOf<Asked extends object>(asked: Asked, says: Says<Asked>): AskedLine[] {
  return (Object.keys(says) as (keyof Asked)[]).flatMap((field) => {
    const value = asked[field];
    return value === undefined ? [] : says[field](value as never, asked);
  });
}

/** A field as it was given. */
export const unsaid = (field: string, value: unknown): AskedLine => ({
  is: "unsaid",
  field,
  value: typeof value === "string" ? value : JSON.stringify(value),
});

/** What a Page is called, by the address Claude gives; null for one that isn't there. */
export type TitleOf = (address: string) => string | null;
