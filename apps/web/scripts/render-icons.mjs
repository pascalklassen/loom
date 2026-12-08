// Draws Loom's app icon, a 3×3 weave, and writes it to apps/web/public/icons:
// an SVG for the tab, and the PNGs the web app manifest names (plan step 6.7).
// The PNGs are committed; run this again only when the icon changes:
//
//   node apps/web/scripts/render-icons.mjs
//
// The colours are the light theme's --primary and --primary-foreground
// (packages/ui/src/styles/tokens.css), as sRGB: a manifest can't read tokens.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const out = join(import.meta.dirname, "..", "public", "icons");
const background = "#1369cb";
const thread = "#fcfcfc";

/** The weave on a 512 square; `corner` rounds the background for the tab and launcher. */
function icon({ corner }) {
  const lines = [176, 256, 336];
  const half = 20;
  const gap = 14;
  const parts = [`<rect width="512" height="512" rx="${corner}" fill="${background}"/>`];
  for (const x of lines) {
    parts.push(`<rect x="${x - half}" y="96" width="40" height="320" rx="20" fill="${thread}"/>`);
  }
  // Across threads lie on top, each with a gap around it…
  for (const y of lines) {
    parts.push(
      `<rect x="96" y="${y - half}" width="320" height="40" rx="20" fill="${thread}" stroke="${background}" stroke-width="${gap * 2}" paint-order="stroke"/>`,
    );
  }
  // …except where the up-and-down thread passes over, every other crossing.
  lines.forEach((x, i) =>
    lines.forEach((y, j) => {
      if ((i + j) % 2 !== 0) return;
      parts.push(
        `<rect x="${x - half}" y="${y - half - gap}" width="40" height="${40 + gap * 2}" fill="${thread}"/>`,
        `<rect x="${x - half - gap}" y="${y - half}" width="${gap}" height="40" fill="${background}"/>`,
        `<rect x="${x + half}" y="${y - half}" width="${gap}" height="40" fill="${background}"/>`,
      );
    }),
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${parts.join("")}</svg>\n`;
}

mkdirSync(out, { recursive: true });
const rounded = icon({ corner: 112 });
// Maskable: the launcher crops it to its own shape, so the colour runs to the
// edge; the weave sits inside the safe circle (radius 40%).
const maskable = icon({ corner: 0 });
writeFileSync(join(out, "icon.svg"), rounded);

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  for (const [name, svg, size] of [
    ["icon-192.png", rounded, 192],
    ["icon-512.png", rounded, 512],
    ["icon-maskable-512.png", maskable, 512],
  ]) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(
      `<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`,
    );
    writeFileSync(join(out, name), await page.screenshot({ omitBackground: true }));
  }
} finally {
  await browser.close();
}
console.log(`Wrote the icons to ${out}`);
