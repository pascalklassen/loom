// Which open Page or chat `Ctrl+F` is about: with a chat beside a Page, the one
// the caret or the focus is in. The code editor and what opens over a page keep
// the keys for themselves.

/** An open Page or chat that can be searched. */
export interface FindPlace {
  /** All of it: the caret in here means this one. */
  element: HTMLElement;
  /** Opens its bar, or goes back into it. */
  open: () => void;
}

const places = new Set<FindPlace>();

/** What the person last pressed or put the focus on. A text that takes no focus is pressed only. */
let at: Element | null = null;
const remember = (event: Event) => {
  at = event.target instanceof Element ? event.target : null;
};
const tells = ["focusin", "pointerdown"] as const;

export function addFindPlace(place: FindPlace): () => void {
  if (places.size === 0) {
    at = document.activeElement;
    for (const name of tells) window.addEventListener(name, remember, { capture: true });
  }
  places.add(place);
  return () => {
    places.delete(place);
    if (places.size > 0) return;
    for (const name of tells) window.removeEventListener(name, remember, { capture: true });
  };
}

/** The Page or chat to find in now. */
export function findHere(): FindPlace | null {
  if (at?.isConnected) {
    for (const place of places) if (place.element.contains(at)) return place;
    if (at.closest("[role=dialog], [role=alertdialog]")) return null;
  }
  return findOnPage();
}

/** The Page or chat the page is, whatever stands beside it. */
export const findOnPage = (): FindPlace | null => findPlace(false);
/** The one that stands beside the page, or over it on a phone. */
export const findBeside = (): FindPlace | null => findPlace(true);

function findPlace(beside: boolean): FindPlace | null {
  for (const place of places) {
    // Covered, such as by an old Version of the Page.
    if (place.element.closest("[inert]")) continue;
    if ((place.element.closest("[data-side-place]") !== null) === beside) return place;
  }
  return null;
}
