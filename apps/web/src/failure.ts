// What failed, and why, for the person: the one place that says it. A line beside what
// failed is `couldnt`, a toast `sayFailed`; `whyFailed` alone stands where the place says
// what was tried, as in a dialog or under a field.

import { t } from "@loom/language";
import { ORPCError } from "@orpc/client";
import { toast, type ExternalToast } from "@loom/ui/components/sonner";
import { isCutOff } from "./rpc/connection.ts";
import { asSentence } from "./words.ts";

/** What the calls' own library says where the server wrote nothing for the person. */
const libraryWords = new Set([
  "Input validation failed",
  "Output validation failed",
  "Internal server error",
]);

const isForeseen = ({ code, message }: ORPCError<string, unknown>): boolean =>
  !libraryWords.has(message) && message !== new ORPCError(code).message;

/**
 * Why it failed, as a sentence. What the server wrote for the person stays as it is;
 * `fetch` and the browser say no more than that they failed, each in its own words.
 */
export function whyFailed(error: unknown): string {
  if (error instanceof ORPCError) {
    return isForeseen(error) ? asSentence(error.message) : t("failure.inLoom");
  }
  if (isCutOff(error)) return t("failure.cutOff");
  if (error instanceof DOMException) return t("failure.inBrowser");
  return asSentence((error as Error).message);
}

/** What failed in a sentence of its own, and why: "Couldn't restore “Beds”: Loom can't be reached." */
export const withReason = (failed: string, error: unknown): string =>
  `${failed}: ${whyFailed(error)}`;

/** The same in a toast, with what became of the person's words `before` or `after` the reason. */
export function sayWithReason(
  failed: string,
  error: unknown,
  { before, after, ...options }: Besides = {},
): void {
  toast.error(failed, {
    ...options,
    description: [before, whyFailed(error), after].filter(Boolean).join(" "),
  });
}
type Besides = { before?: string; after?: string } & ExternalToast;

/**
 * "Couldn't create the Project: Loom can't be reached." Only for a feature whose texts are
 * not in packages/language yet: German has no place for an attempt after "Couldn't".
 */
export const couldnt = (attempt: string, error: unknown): string =>
  `Couldn't ${attempt}: ${whyFailed(error)}`;

/** The same in a toast. */
export const sayFailed = (attempt: string, error: unknown, besides?: Besides): void =>
  sayWithReason(`Couldn't ${attempt}`, error, besides);
