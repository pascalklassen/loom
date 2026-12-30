/**
 * Gives the page Loom's thin scrollbars (styles/globals.css) where the browser's own take
 * room from what scrolls, as on Windows. Where they lie over it and fade, as on a phone
 * and most Macs, they stay: a styled one would take room there too.
 */
export function styleScrollbars(): void {
  const probe = document.createElement("div");
  probe.style.cssText = "position:absolute;width:100px;height:100px;overflow:scroll";
  document.documentElement.append(probe);
  const takesRoom = probe.offsetWidth > probe.clientWidth;
  probe.remove();
  document.documentElement.toggleAttribute("data-scrollbars", takesRoom);
}
