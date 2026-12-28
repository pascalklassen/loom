/**
 * For a menu's `onCloseAutoFocus`: what was picked may have taken the focus on, to
 * a new Page's title say, before the menu had faded out. It stays there, rather than
 * going back to what opened the menu.
 */
export function keepFocusTaken(event: Event): void {
  if (document.activeElement !== document.body) event.preventDefault();
}
