// The rows of a View as a Custom block gets them: by the names of the Properties and of
// their values, as its code was written from what `read` told the agent. Ids say which row
// is meant and nothing else.

/** A value as the code compares and adds it up. */
export type BlockValue = string | number | boolean | string[];

export interface BlockProperty {
  /** What a Property is, a Formula by what it gives. */
  type: string;
  /** Of a Choice, Tags or a Status, in the person's order; `part` is a status's: todo, doing or done. */
  options?: { name: string; part?: string }[];
}

export interface BlockRow {
  id: string;
  title: string;
  icon: string | null;
  /** The color that the View's rules give it. */
  color: string | null;
  /** By the Property's name. An empty one isn't there. */
  values: Record<string, BlockValue>;
  /** The same as Loom shows them to the person: "24 Dec", "€ 1,200", "Yes". */
  words: Record<string, string>;
  /** Where values name Pages, their ids: a row among `rows` is found by them, whatever it is called. */
  links: Record<string, string[]>;
}

export interface BlockRows {
  /** The View's rows that fit its filter, in its order. */
  rows: BlockRow[];
  /** By name, in the person's order. */
  properties: Record<string, BlockProperty>;
  /** The day it is where Loom runs, such as 2026-12-28. */
  today: string;
  /** Names a Property had before, and what it is called now: the code goes on finding it by them. */
  renamed: Record<string, string>;
  /** Whether the block can give these rows other values here, and whether it can add one. */
  mayChange: boolean;
  mayAdd: boolean;
}
