// What is wrong with a line, for the person and for Claude alike.

/** Something a line needs back: a Property, or a whole Database, in the Trash. */
export interface Deleted {
  database: string;
  property?: string | undefined;
}

export interface Problem {
  /** In plain words, to be shown as it is. */
  message: string;
  /** The letters to underline: from the one at `from` up to the one at `to`. */
  from: number;
  to: number;
  /** What to offer to restore, when that would put it right. */
  deleted?: Deleted | undefined;
  /** What it reads was deleted for good, or a value it names was: nothing brings that back. */
  gone?: true | undefined;
  /** The Formula that is at fault, when it is another one that this one reads. */
  broken?: string | undefined;
  /** The Properties that read one another in a circle, each once, this one first. */
  loop?: readonly string[] | undefined;
}

/** A sentence, and how to put it right where that is easily said. */
export const withHint = (sentence: string, hint: string): string =>
  hint === "" ? sentence : `${sentence} ${hint}`;

/** Thrown while a line is read, and never let out of the package. */
export class Wrong extends Error {
  readonly problem: Problem;
  constructor(
    message: string,
    place: { from: number; to: number },
    more: Pick<Problem, "deleted" | "gone" | "loop" | "broken"> = {},
  ) {
    super(message);
    this.problem = { message, from: place.from, to: place.to, ...more };
  }
}
