// Every `*.fixture.tsx` in the web app and the ui kit, found by glob so no
// production entry imports them. Ids are `<package>/<path>:<export>`, e.g.
// `ui/components/button:allVariants`.

import { type Fixture, isFixture } from "@loom/ui/lib/fixture";

type FixtureModule = Record<string, unknown>;

const sources = [
  {
    prefix: "ui/",
    base: "../../../../packages/ui/src/",
    modules: import.meta.glob<FixtureModule>("../../../../packages/ui/src/**/*.fixture.tsx"),
  },
  {
    prefix: "web/",
    base: "../",
    modules: import.meta.glob<FixtureModule>("../**/*.fixture.tsx"),
  },
];

/** File id (`ui/components/button`) to its module loader. */
const files = new Map(
  sources.flatMap(({ prefix, base, modules }) =>
    Object.entries(modules).map(
      ([path, load]) =>
        [prefix + path.slice(base.length).replace(/\.fixture\.tsx$/, ""), load] as const,
    ),
  ),
);

/** Every fixture id, sorted. Loads every fixture module. */
export async function listFixtureIds(): Promise<string[]> {
  const ids = await Promise.all(
    [...files].map(async ([fileId, load]) =>
      Object.entries(await load())
        .filter(([, value]) => isFixture(value))
        .map(([name]) => `${fileId}:${name}`),
    ),
  );
  return ids.flat().toSorted();
}

export async function loadFixture(id: string): Promise<Fixture> {
  const split = id.lastIndexOf(":");
  const load = files.get(id.slice(0, split));
  const fixture = split > 0 && load ? (await load())[id.slice(split + 1)] : undefined;
  if (!isFixture(fixture)) throw new Error(`No fixture "${id}"`);
  return fixture;
}
