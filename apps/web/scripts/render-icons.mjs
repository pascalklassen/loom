// Draws Loom's app icon, a 3×3 weave, and writes it to apps/web/public/icons:
// an SVG for the tab, and the PNGs the web app manifest names. The Quick note's own
// icon on a phone, a pencil in the same colours the other way round, goes to
// apps/web/public/quick-note. The PNGs are committed; run this again only when an icon
// changes:
//
//   node apps/web/scripts/render-icons.mjs
//
// The colours are the light theme's --primary and --primary-foreground
// (packages/ui/src/styles/tokens.css), as sRGB: a manifest can't read tokens.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const publicDir = join(import.meta.dirname, "..", "public");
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

/** The pencil on a 512 square, its tip at the bottom left. */
function pencil({ corner }) {
  const paper = "#e3eefb";
  const parts = [
    `<rect width="512" height="512" rx="${corner}" fill="${paper}"/>`,
    `<g transform="rotate(45 256 256)" fill="${background}">`,
    `<path d="M212 100a24 24 0 0 1 24-24h40a24 24 0 0 1 24 24v24h-88z"/>`,
    `<path d="M212 146h88v196h-88z"/>`,
    `<path d="M212 364h88l-35 68a10 10 0 0 1-18 0z"/>`,
    "</g>",
  ];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${parts.join("")}</svg>\n`;
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  for (const [folder, drawn] of [
    ["icons", icon],
    ["quick-note", pencil],
  ]) {
    const out = join(publicDir, folder);
    mkdirSync(out, { recursive: true });
    const rounded = drawn({ corner: 112 });
    // Maskable: the launcher crops it to its own shape, so the colour runs to the
    // edge; the drawing sits inside the safe circle (radius 40%).
    const maskable = drawn({ corner: 0 });
    writeFileSync(join(out, "icon.svg"), rounded);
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
    console.log(`Wrote the icons to ${out}`);
  }
} finally {
  await browser.close();
}
