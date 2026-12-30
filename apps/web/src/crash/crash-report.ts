// What the server hears of a crash. All of it stays on this computer: what of it goes to
// GitHub is decided there (apps/server/src/crashes/ticket.ts).

import type { CrashReport } from "@loom/contract";
import type { AnyRouter } from "@tanstack/react-router";
import type { ErrorInfo } from "react";
import { host } from "../host.ts";

/** React says which components an error came through as it is caught, and not to what it draws then. */
const componentsOf = new WeakMap<object, string>();

export function rememberComponents(error: unknown, { componentStack }: ErrorInfo): void {
  if (typeof error === "object" && error !== null) componentsOf.set(error, componentStack ?? "");
}

const most = { name: 200, message: 4_000, stack: 40_000 };

/** `router` is missing where Loom crashed around it. */
export function crashReportOf(error: unknown, router: AnyRouter | undefined): CrashReport {
  const { name, message, stack = "" } = error instanceof Error ? error : new Error(String(error));
  const { matches = [], location } = router?.state ?? {};
  return {
    name: name.slice(0, most.name),
    message: message.slice(0, most.message),
    // Chromium's begins with the message, which could look like a line of a stack.
    stack: stack.replace(message, () => "").slice(0, most.stack),
    components: (componentsOf.get(error as object) ?? "").slice(0, most.stack),
    // Its pattern, as the address names a Page.
    route: matches.at(-1)?.routeId.slice(0, most.name) ?? null,
    asked: Object.keys(location?.search ?? {})
      .map((each) => each.slice(0, 100))
      .slice(0, 20),
    window: host.kind,
    insisted: false,
  };
}

/** For a person who wants to look or tell someone: everything, the message as it is. */
export function detailsOf(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const stack = error.stack ?? "";
  // Safari's and Firefox's stacks leave out what was wrong.
  const said = stack.includes(error.message) ? stack : `${error.name}: ${error.message}\n${stack}`;
  return [said, componentsOf.get(error)].filter(Boolean).join("\n");
}

/** A part of Loom, or an answer, that didn't arrive: nothing is wrong with the code. */
export const didNotArrive = (error: unknown): boolean =>
  error instanceof TypeError &&
  /failed to fetch|load failed|networkerror|error loading dynamically|importing a module/i.test(
    error.message,
  );
