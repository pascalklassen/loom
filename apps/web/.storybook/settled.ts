// When a story has finished drawing. After its play function screenshot.ts
// compares it and touch-targets.ts measures it; a play function waits for it
// before a click whose result depends on where things have come to rest.

/**
 * Resolves once the fonts are in, nothing on the page is busy, and the page
 * has been still for 300 ms; or after 5 s, whichever comes first. What loads
 * after first paint marks itself `aria-busy="true"` until it is ready.
 */
export async function settled(): Promise<void> {
  await document.fonts.ready;
  const deadline = performance.now() + 5_000;
  while (document.querySelector('[aria-busy="true"]') && performance.now() < deadline) {
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
  await quietDom(deadline);
}

/**
 * Resolves once nothing has been added, removed or retyped in the page for
 * 300 ms, or at the deadline: some content lands after a component stops being
 * busy, such as Monaco's lines once it has tokenized them. Attribute changes
 * don't count, so a blinking cursor can't hold it open.
 */
function quietDom(deadline: number): Promise<void> {
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout>;
    const done = () => {
      observer.disconnect();
      clearTimeout(timer);
      clearTimeout(cap);
      resolve();
    };
    const restart = () => {
      clearTimeout(timer);
      timer = setTimeout(done, 300);
    };
    const observer = new MutationObserver(restart);
    observer.observe(document.body, { childList: true, characterData: true, subtree: true });
    const cap = setTimeout(done, Math.max(0, deadline - performance.now()));
    restart();
  });
}
