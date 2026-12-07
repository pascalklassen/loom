// A component fixture: one component rendered alone, for the dev explorer at
// /fixtures and for `pnpm fixtures:shot`. Each named export of a
// `*.fixture.tsx` file built with defineFixture is one fixture. A component
// that loads asynchronously (an editor, a highlighter) marks itself
// aria-busy="true" until it is ready; the frame waits for that before a shot.

import type { ReactNode } from "react";

export interface Fixture {
  /** Frame width in CSS pixels. The height fits the content. */
  width: number;
  render: () => ReactNode;
  /** Edge to edge, without the frame's padding: for whole-page fixtures. */
  bleed?: boolean;
  /** Awaited before render, e.g. to let a router load its routes. */
  setup?: () => Promise<void>;
}

const fixtureBrand = Symbol.for("loom.fixture");

type BrandedFixture = Fixture & { readonly [fixtureBrand]: true };

export function defineFixture(fixture: Fixture): Fixture {
  const branded: BrandedFixture = { ...fixture, [fixtureBrand]: true };
  return branded;
}

/** Whether a module export was built with defineFixture. */
export function isFixture(value: unknown): value is Fixture {
  return typeof value === "object" && value !== null && fixtureBrand in value;
}
