// What the server refuses, in words for the person. Claude hears of the same refusals through
// its tools and the log keeps them, so an error's `message` is English; what reaches the
// person is said anew in their language.

import { speaking } from "@loom/language";

/** An error whose words `say` writes, each time in the language that is spoken then. */
export class SpokenError extends Error {
  readonly say: () => string;

  constructor(say: () => string, options?: ErrorOptions) {
    super(speaking("en-US", say), options);
    this.say = say;
  }
}

/** What went wrong, in the language that is spoken if Loom has its own words for it. */
export function saidBy(error: unknown): string {
  if (error instanceof SpokenError) return error.say();
  return error instanceof Error ? error.message : String(error);
}
