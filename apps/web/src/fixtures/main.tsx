// The dev-only fixture explorer (fixtures.html, served at /fixtures).
//   /fixtures                          the index
//   /fixtures?id=<id>&theme=dark       one fixture alone, as fixtures:shot sees it
// The page sets data-fixture-ready (or data-fixture-error) on <body> once the
// fixture has painted, nothing is aria-busy, and its animations have finished.

import "../zod-config.ts";
import "@loom/ui/styles.css";
import { applyDocumentTheme } from "@loom/ui/lib/document-theme";
import type { Fixture } from "@loom/ui/lib/fixture";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { listFixtureIds, loadFixture } from "./registry.ts";

declare global {
  interface Window {
    /** Read by tools/scripts/fixtures-shot.mjs. */
    loomFixtureIds?: Promise<string[]>;
  }
}

const params = new URLSearchParams(location.search);
const id = params.get("id");
const theme = params.get("theme");
applyDocumentTheme(theme === "light" || theme === "dark" ? theme : "system");

function reportError(error: unknown) {
  document.body.dataset.fixtureError = error instanceof Error ? error.message : String(error);
  console.error(error);
}

const root = createRoot(document.getElementById("root")!, { onUncaughtError: reportError });

if (id === null) {
  window.loomFixtureIds = listFixtureIds();
  root.render(<FixtureIndex ids={await window.loomFixtureIds} />);
} else {
  try {
    const fixture = await loadFixture(id);
    await fixture.setup?.();
    root.render(<FixtureFrame fixture={fixture} />);
  } catch (error) {
    reportError(error);
  }
}

function FixtureFrame({ fixture }: { fixture: Fixture }) {
  useEffect(() => {
    void settle().then(() => {
      if (document.body.dataset.fixtureError === undefined) document.body.dataset.fixtureReady = "";
    });
  }, []);
  return (
    <div
      data-fixture-frame
      className={fixture.bleed ? "bg-background" : "bg-background p-4"}
      style={{ width: fixture.width }}
    >
      {fixture.render()}
    </div>
  );
}

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

/**
 * Settled: nothing marked aria-busy (a component still loading, such as an
 * editor), two frames for layout and paint, then every running animation that
 * ends (dialogs zoom in; a spinner never ends).
 */
async function settle() {
  const deadline = performance.now() + 10_000;
  while (document.querySelector("[aria-busy='true']") && performance.now() < deadline) {
    await nextFrame();
  }
  await nextFrame();
  await nextFrame();
  const ending = document
    .getAnimations()
    .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity);
  await Promise.all(ending.map((animation) => animation.finished));
}

function FixtureIndex({ ids }: { ids: string[] }) {
  const [filter, setFilter] = useState("");
  const shown = ids.filter((fixtureId) => fixtureId.includes(filter));
  return (
    <main className="flex max-w-3xl flex-col gap-4 p-6">
      <h1 className="text-xl font-semibold">Fixtures</h1>
      <input
        className="rounded-md border px-2 py-1 text-sm"
        placeholder="Filter"
        value={filter}
        onChange={(event) => setFilter(event.target.value)}
      />
      <ul className="flex flex-col gap-1 text-row">
        {shown.map((fixtureId) => (
          <li key={fixtureId} className="flex gap-3">
            <span className="font-mono">{fixtureId}</span>
            <a
              className="underline"
              href={`/fixtures?id=${encodeURIComponent(fixtureId)}&theme=light`}
            >
              light
            </a>
            <a
              className="underline"
              href={`/fixtures?id=${encodeURIComponent(fixtureId)}&theme=dark`}
            >
              dark
            </a>
          </li>
        ))}
      </ul>
    </main>
  );
}
