/** A request about a Page the server refuses, with a message fit to show the person. */
export class PageError extends Error {
  readonly reason: "invalid" | "conflict" | "not-found";

  constructor(reason: PageError["reason"], message: string) {
    super(message);
    this.name = "PageError";
    this.reason = reason;
  }
}
