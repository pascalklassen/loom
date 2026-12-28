// What a Page says about a picture or a file it can't show.

/** Stands in its place, so that the person knows what is gone. */
export const missingWords = (name: string): string => `${name} is missing. No backup has it.`;

/** It is on another device, or this one has no connection. */
export const unsentWords = "Not sent yet";
