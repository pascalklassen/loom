import { SpokenError } from "../settings/spoken-error.ts";

/** A request about a Page the server refuses, with a message fit to show the person. */
export class PageError extends SpokenError {
  readonly reason: "invalid" | "conflict" | "not-found";

  constructor(reason: PageError["reason"], say: () => string) {
    super(say);
    this.name = "PageError";
    this.reason = reason;
  }
}

/** Refuses with what `trouble` says is wrong, if anything is. */
export function refuseFor(trouble: () => string | null | undefined): void {
  if (trouble()) throw new PageError("conflict", () => trouble() ?? "");
}
