// The values of a View or of a row's page, one after the other, as Tab goes through
// them while one is being changed.

/** Marks a value's place: on the button that changes it, or around the control. */
export const valueSpot = (rowId: string, propertyId: string) => `${rowId}:${propertyId}`;

/** Around all the values Tab goes through. */
export const valuesTogether = { "data-values": "" };

const placeOf = (spot: string) => document.querySelector<HTMLElement>(`[data-value="${spot}"]`);
const controlIn = (place: HTMLElement) =>
  place.matches("button") ? place : place.querySelector<HTMLElement>("button, input");

/** Gives a value the focus, now, so that the next key is its own. */
export function focusValue(spot: string): void {
  const place = placeOf(spot);
  if (place) controlIn(place)?.focus();
}

/** Words typed for a value before its row was there. */
let ahead: { spot: string; words: string } | null = null;
/** Hands them to the field that opens there, once. */
export function typedAhead(spot: string): string | null {
  const words = ahead?.spot === spot ? ahead.words : null;
  ahead = null;
  return words;
}

/** The same, and one that is typed in place opens at once, with what was typed `already`. */
export function openValue(spot: string, already = ""): void {
  ahead = already ? { spot, words: already } : null;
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
