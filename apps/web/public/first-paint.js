// Puts the look on <html> before the page first paints: the right side, and the
// Theme's own values over Loom's. The app's own bundle loads after that, so
// index.html runs this file on its way: a file, since the CSP lets no script
// stand in the page itself.
//
// src/settings/look.ts keeps the hint this reads, and follows the settings from
// there on. Without one, Loom's own theme and the system's side are right.
(() => {
  let kept = {};
  try {
    kept = JSON.parse(localStorage.getItem("loom.look")) ?? {};
  } catch {
    // Storage is off, or holds something else.
  }
  const dark =
    kept.appearance === "dark" ||
    (kept.appearance !== "light" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.add(dark ? "dark" : "light");
  if (!kept.css) return;
  const style = document.createElement("style");
  // packages/ui/src/lib/document-theme.ts goes on from this one.
  style.id = "loom-theme";
  style.textContent = kept.css;
  document.head.append(style);
})();
