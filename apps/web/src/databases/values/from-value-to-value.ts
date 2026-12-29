// The values of a View or of a row's page, one after the other, as Tab goes through
// them while one is being changed.

import { inView } from "../at-view.ts";

/** Marks a value's place: on the button that changes it, or around the control. */
export const valueSpot = (rowId: string, propertyId: string) => `${rowId}:${propertyId}`;

/** Around all the values Tab goes through. */
export const valuesTogether = { "data-values": "" };

const placeOf = (spot: string) => inView(`[data-value="${spot}"]`);
const controlIn = (place: HTMLElement) =>
  place.matches("button") ? place : place.querySelector<HTMLElement>("button, input");

/** Gives a value the focus, now, so that the next key is its own. */
export function focusValue(spot: string): void {
  const place = placeOf(spot);
  if (place) controlIn(place)?.focus();
}

/** What was typed for a value before its row was there, and the key that ended it, if one did. */
export interface TypedAhead {
  words: string;
  key?: "Enter" | "Tab";
}
let ahead: (TypedAhead & { spot: string }) | null = null;
/** Hands it to the field that opens there, once. */
export function typedAhead(spot: string): TypedAhead | null {
  const typed = ahead?.spot === spot ? ahead : null;
  ahead = null;
  return typed;
}

/** The same, and one that is typed in place opens at once, with what was typed `already`. */
export function openValue(spot: string, already: TypedAhead | null = null): void {
  ahead = already && { ...already, spot };
  const place = placeOf(spot);
  const control = place && controlIn(place);
  control?.focus();
  if (place && "typed" in place.dataset) control?.click();
}

/** On to the next value, or the one before; at the last one it stays there. */
export function goToValue(from: string, by: 1 | -1): void {
  const place = placeOf(from);
  const together = place?.closest("[data-values]");
  if (!place || !together) return;
  const all = [...together.querySelectorAll<HTMLElement>("[data-value]")];
  const next = all[all.indexOf(place) + by];
  if (next) openValue(next.dataset["value"]!);
  else focusValue(from);
}
