import { PageError } from "./page-error.ts";

/**
 * Does these, and answers with those that are refused. One may only wait for another,
 * so it is tried again for as long as that helps.
 */
export function stillRefused<Each>(
  all: readonly Each[],
  doIt: (each: Each) => void,
): readonly Each[] {
  const isRefused = (each: Each) => {
    try {
      doIt(each);
      return false;
    } catch (error) {
      if (error instanceof PageError) return true;
      throw error;
    }
  };
  let waiting = all;
  for (let count = Infinity; waiting.length < count;) {
    count = waiting.length;
    waiting = waiting.filter(isRefused);
  }
  return waiting;
}
