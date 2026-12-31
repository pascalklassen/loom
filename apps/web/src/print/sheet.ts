// What a sheet needs between being drawn and going to paper.

const lookMs = 50;

/**
 * Waits for the sheet's rows, its fonts and its pictures, until nothing of it changes for a
 * moment. `longestMs` is longer than any Page takes that can still be drawn: then it is left
 * as far as it is.
 */
export async function untilDrawn(
  sheet: HTMLElement,
  { longestMs = 15_000, stillMs = 3 * lookMs }: { longestMs?: number; stillMs?: number } = {},
): Promise<void> {
  const until = Date.now() + longestMs;
  let still = 0;
  let before = -1;
  while (still * lookMs < stillMs && Date.now() < until) {
    await new Promise((done) => setTimeout(done, lookMs));
    const pictures = [...sheet.querySelectorAll("img")];
    // One out of sight would never be fetched.
    for (const picture of pictures) picture.loading = "eager";
    const waits =
      sheet.querySelector("[aria-busy=true]") !== null || pictures.some((each) => !each.complete);
    const height = sheet.scrollHeight;
    still = !waits && height === before ? still + 1 : 0;
    before = height;
  }
  await document.fonts.ready;
}

/**
 * Paper can't be scrolled: what is wider than the sheet, a table with many columns say, is
 * made as small as it has to be. And a link within Loom leads nowhere for who gets the paper.
 */
export function fitToSheet(sheet: HTMLElement): void {
  for (const each of sheet.querySelectorAll<HTMLElement>("*")) {
    if (!/auto|scroll/.test(getComputedStyle(each).overflowX)) continue;
    const share = each.clientWidth / each.scrollWidth;
    if (share > 0 && share < 0.995) each.style.setProperty("zoom", String(share));
    // One that still scrolls has its scrollbar on paper.
    each.style.overflow = "visible";
  }
  for (const link of sheet.querySelectorAll<HTMLAnchorElement>("a[href]")) {
    if (link.origin === window.location.origin) link.removeAttribute("href");
  }
}
