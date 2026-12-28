// Puts the right side of the theme on <html> before the page first paints. The
// app's own bundle loads after that, so index.html runs this file on its way: a
// file, since the CSP lets no script stand in the page itself.
//
// src/settings/theme.ts keeps the hint this reads, and follows the setting from
// there on. Without one, the system's side is right.
(() => {
  let kept = null;
  try {
    kept = localStorage.getItem("loom.theme");
  } catch {
    // Storage is off.
  }
  const dark =
    kept === "dark" ||
    (kept !== "light" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.add(dark ? "dark" : "light");
})();
