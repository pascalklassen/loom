import { expect, test } from "vitest";
import type { Project } from "@loom/contract";
import { moveProject, orderProjects } from "./project-order.ts";

const p = (id: string, addedAt: number): Project => ({
  id,
  name: id,
  path: `/r/${id}`,
  baseBranch: "main",
  addedAt,
  setupCommand: null,
  checkCommand: null,
  instructions: null,
});
const ids = (projects: Project[]) => projects.map((project) => project.id);
const all = [p("a", 1), p("b", 2), p("c", 3), p("d", 4)];

test("listed Projects come first in their order, the rest follow, oldest first", () => {
  expect(ids(orderProjects(all, ["c", "a"]))).toEqual(["c", "a", "b", "d"]);
  expect(ids(orderProjects(all, []))).toEqual(["a", "b", "c", "d"]);
  expect(ids(orderProjects(all, ["gone", "d"]))).toEqual(["d", "a", "b", "c"]);
});

test("a Project that is back from the Trash is where it was, wherever the list has it", () => {
  const [a, b, c, d] = all as [Project, Project, Project, Project];
  expect(ids(orderProjects([a, c, d, b], []))).toEqual(["a", "b", "c", "d"]);
  expect(ids(orderProjects([a, c, d, b], ["d"]))).toEqual(["d", "a", "b", "c"]);
  // Two of the same moment are in the order of their ids, as the server has them.
  expect(ids(orderProjects([p("f", 5), p("e", 5)], []))).toEqual(["e", "f"]);
});

test("moving swaps with the neighbour and stops at the ends", () => {
  expect(moveProject(all, "c", -1)).toEqual(["a", "c", "b", "d"]);
  expect(moveProject(all, "a", -1)).toEqual(["a", "b", "c", "d"]);
  expect(moveProject(all, "d", 1)).toEqual(["a", "b", "c", "d"]);
});
