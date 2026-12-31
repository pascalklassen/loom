// What counts as a word: what stands between two spaces, as a word processor counts, so
// "state-of-the-art" is one. A sign alone, such as a dash or a "&", is none.

const apart = /[\s—]+/u;
const says = /[\p{L}\p{N}]/u;

export const wordsIn = (text: string): number =>
  text.split(apart).filter((part) => says.test(part)).length;

/** With the spaces, and without the ends of lines. */
export const charactersIn = (text: string): number =>
  [...text].filter((sign) => sign !== "\n").length;
