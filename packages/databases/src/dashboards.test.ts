import { describe, expect, test } from "vitest";
import {
  lostFrom,
  newView,
  tilesOf,
  viewFault,
  viewInWords,
  viewsForTiles,
  type ViewFault,
} from "./index.ts";

const tile = (view: string, wide = false) => ({ view, wide });
const open = newView({ name: "Open", shown: [] }, 1, "open");
const hours = newView({ name: "Hours", shown: [], layout: "figures" }, 0, "hours");
const overview = newView(
  {
    name: "Overview",
    shown: [],
    layout: "dashboard",
    tiles: [tile("open", true), tile("gone"), tile("hours")],
  },
  2,
  "overview",
);
const setup = { properties: [], views: [open, hours, overview] };

const names = (views = setup.views) => tilesOf({ views }, overview).map(({ view }) => view.name);

describe("the Views on a dashboard", () => {
  test("come in its order, without one that is gone or a dashboard by now", () => {
    expect(names()).toEqual(["Open", "Hours"]);
    expect(names([{ ...open, layout: "dashboard" }, hours, overview])).toEqual(["Hours"]);
  });

  test("can be any but dashboards, in the order of the Views", () => {
    expect(viewsForTiles(setup).map(({ name }) => name)).toEqual(["Hours", "Open"]);
  });

  test("stand in what it is in words, and one that goes is told", () => {
    expect(viewInWords(setup, overview).layout).toBe("Dashboard of Open, Hours");
    expect(viewInWords(setup, { ...overview, tiles: [] }).layout).toBe("Dashboard");
    const after = { ...setup, views: [hours, overview] };
    expect(lostFrom(overview, { before: setup, after })).toEqual([
      "no longer shows the View “Open”",
    ]);
  });

  test("are there and each of them once, but one that is gone since may stay", () => {
    const fault: ViewFault = { is: "tiles" };
    expect(viewFault(setup, overview, { tiles: overview.tiles })).toBeNull();
    expect(viewFault(setup, overview, { tiles: [tile("other")] })).toEqual(fault);
    expect(viewFault(setup, overview, { tiles: [tile("open"), tile("open", true)] })).toEqual(
      fault,
    );
  });
});
