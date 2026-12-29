// Where a linked file is today, over the wire: a test for each row of the table "What
// happened" (https://github.com/pascalklassen/loom/issues/48), in small repositories.

import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import type { FileNow, FileNowInput, Workspace } from "@loom/contract";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { runGit } from "../git/git-runner.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { lineOf, linkOf, styled, writtenPage } from "../testing/written-page.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

let server: SpawnedServer;
let loom: WsClient;
const folders: string[] = [];
beforeAll(async () => {
  folders.push(mkdtempSync(join(tmpdir(), "loom-linked-worktrees-")));
  server = await spawnServer(["--agent", "fake", "--worktree-root", folders[0]!]);
  loom = await connectClient(server);
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

/** Forty lines, each its own. */
const text = (about: string) =>
  Array.from({ length: 40 }, (_, index) => `${about} says ${index + 1}\n`).join("");

/** A checkout to work in. */
class Repo {
  readonly path: string;

  constructor(path: string) {
    this.path = path;
  }

  write(path: string, content: string): this {
    mkdirSync(dirname(join(this.path, path)), { recursive: true });
    writeFileSync(join(this.path, path), content);
    return this;
  }
  move(from: string, to: string): this {
    mkdirSync(dirname(join(this.path, to)), { recursive: true });
    renameSync(join(this.path, from), join(this.path, to));
    return this;
  }
  remove(path: string): this {
    rmSync(join(this.path, path));
    return this;
  }
  git(...args: string[]) {
    const who = ["-c", "user.name=Loom Test", "-c", "user.email=test@loom.invalid"];
    return runGit([...who, ...args], { cwd: this.path, kind: "write" });
  }
  /** All there is, as one commit, so many minutes from now; answers its hash. */
  async commit(subject: string, later = 0): Promise<string> {
    await this.git("add", "-A");
    const at = `${Math.floor(Date.now() / 1000) + later * 60} +0000`;
    const args = ["-c", "user.name=Loom Test", "-c", "user.email=test@loom.invalid"];
    await runGit([...args, "commit", "-m", subject], {
      cwd: this.path,
      kind: "write",
      env: { GIT_COMMITTER_DATE: at },
    });
    return (await this.git("rev-parse", "HEAD")).stdout.trim();
  }
}

async function project(name: string): Promise<{ repo: Repo; projectId: string }> {
  const repo = new Repo(await makeRepo(name));
  folders.push(dirname(repo.path));
  const { id } = await loom.client.project.add({ path: repo.path });
  return { repo, projectId: id };
}

async function inState(id: string, state: Workspace["state"]): Promise<Workspace> {
  for await (const event of await loom.client.workspace.subscribe({ workspaceId: id })) {
    const { data } = event;
    const now = "workspace" in data ? data.workspace : null;
    if (now?.state === state) return now;
  }
  throw new Error("The stream ended");
}
async function workspace(projectId: string, name: string): Promise<{ id: string; repo: Repo }> {
  const { id } = await loom.client.workspace.create({ projectId, name });
  return { id, repo: new Repo((await inState(id, "open")).worktree!.path) };
}

const now = (
  checkout: FileNowInput["checkout"],
  path: string,
  about: Partial<Pick<FileNowInput, "lines" | "words">> = {},
): Promise<FileNow> =>
  loom.client.files.now({ checkout, path, lines: null, words: null, ...about });

const there = (checkout: FileNowInput["checkout"], path: string) => ({
  state: "there",
  checkout,
  path,
  lines: null,
  rewritten: false,
  words: null,
});

describe("a file that was moved is followed", () => {
  test("once, twice, and changed a little on the way", async () => {
    const { repo, projectId } = await project("moves");
    repo.write("src/a.ts", text("A")).write("src/stays.ts", text("Stays"));
    await repo.commit("Files");
    expect(await now({ projectId }, "src/a.ts")).toEqual(there({ projectId }, "src/a.ts"));
    await repo.move("src/a.ts", "lib/b.ts").commit("Move it");
    expect(await now({ projectId }, "src/a.ts")).toEqual(there({ projectId }, "lib/b.ts"));
    await repo
      .move("lib/b.ts", "lib/deep/c.ts")
      .write("lib/deep/c.ts", `${text("A")}And more\n`)
      .commit("Move it again");
    expect(await now({ projectId }, "src/a.ts")).toEqual(there({ projectId }, "lib/deep/c.ts"));
    expect(await now({ projectId }, "src/stays.ts")).toEqual(there({ projectId }, "src/stays.ts"));
  });

  test("on a branch that was merged", async () => {
    const { repo, projectId } = await project("merged");
    await repo.write("a.ts", text("A")).commit("Files");
    await repo.git("checkout", "-b", "side");
    await repo.move("a.ts", "b.ts").commit("Move it");
    await repo.git("checkout", "main");
    await repo.write("other.ts", "Other\n").commit("Other work");
    await repo.git("merge", "--no-ff", "-m", "Merge", "side");
    expect(await now({ projectId }, "a.ts")).toEqual(there({ projectId }, "b.ts"));
  });

  test("in the merge commit itself", async () => {
    const { repo, projectId } = await project("in-merge");
    // The first `a.ts` went elsewhere long ago.
    await repo.write("a.ts", text("Old")).commit("Files");
    await repo.move("a.ts", "wrong.ts").commit("Move the old one");
    await repo.write("a.ts", text("A")).write("b.ts", text("B")).commit("Make it again");
    await repo.git("checkout", "-b", "side");
    await repo.write("side.ts", "Side\n").commit("Side work");
    await repo.git("checkout", "main");
    await repo.write("late.ts", text("Late")).commit("Other work");
    await repo.git("merge", "--no-ff", "--no-commit", "side");
    // Only one of the two sides ever had the late one.
    repo.move("a.ts", "moved/a.ts").move("late.ts", "moved/late.ts").remove("b.ts");
    const hash = await repo.commit("Merge, and tidy up");
    expect(await now({ projectId }, "a.ts")).toEqual(there({ projectId }, "moved/a.ts"));
    expect(await now({ projectId }, "late.ts")).toEqual(there({ projectId }, "moved/late.ts"));
    expect(await now({ projectId }, "b.ts")).toMatchObject({ state: "deleted", by: { hash } });
  });

  test("though an older branch deleted it later, and the merge kept it", async () => {
    const { repo, projectId } = await project("older-branch");
    await repo.write("a.ts", text("A")).commit("Files");
    await repo.git("checkout", "-b", "old");
    await repo.git("checkout", "main");
    await repo.move("a.ts", "b.ts").commit("Move it", 1);
    await repo.git("checkout", "old");
    const dropped = await repo.remove("a.ts").commit("Drop it", 2);
    await repo.git("checkout", "main");
    await expect(repo.git("merge", "old")).rejects.toThrow("exited with 1");
    await repo.write("b.ts", text("A")).commit("Merge, and keep it", 3);
    expect(await now({ projectId }, "a.ts")).toEqual(there({ projectId }, "b.ts"));
    // Once that is gone too, it is the last one that says so.
    const hash = await repo.remove("b.ts").commit("Drop it for good", 4);
    expect(hash).not.toBe(dropped);
    expect(await now({ projectId }, "a.ts")).toMatchObject({ path: "b.ts", by: { hash } });
  });

  test("before that is committed, staged or not", async () => {
    const { repo, projectId } = await project("uncommitted");
    await repo.write("a.ts", text("A")).commit("Files");
    await repo.move("a.ts", "b.ts").commit("Move it");
    repo.move("b.ts", "c.ts");
    const found = there({ projectId }, "c.ts");
    expect(await now({ projectId }, "a.ts")).toEqual(found);
    // The person's index is as it was.
    expect((await repo.git("status", "--porcelain")).stdout).toBe(" D b.ts\n?? c.ts\n");
    await repo.git("add", "-A");
    expect(await now({ projectId }, "a.ts")).toEqual(found);
    repo.move("c.ts", "d.ts");
    expect(await now({ projectId }, "a.ts")).toEqual(there({ projectId }, "d.ts"));
    repo.remove("d.ts");
    expect(await now({ projectId }, "a.ts")).toEqual({ state: "deleted", path: "b.ts", by: null });
  });

  test("once what took its place, not committed, has its text", async () => {
    const { repo, projectId } = await project("filled");
    await repo.write("a.ts", text("A")).commit("Files");
    repo.remove("a.ts").write("b.ts", "");
    expect(await now({ projectId }, "a.ts")).toEqual({ state: "deleted", path: "a.ts", by: null });
    // To `git status` that is all the same.
    repo.write("b.ts", text("A"));
    expect(await now({ projectId }, "a.ts")).toEqual(there({ projectId }, "b.ts"));
  });

  test("by its newest move, when it was deleted and made again before", async () => {
    const { repo, projectId } = await project("again");
    await repo.write("a.ts", text("Old")).commit("Files");
    await repo.move("a.ts", "wrong.ts").commit("Move the old one");
    await repo.write("a.ts", text("New")).commit("Make it again");
    expect(await now({ projectId }, "a.ts")).toEqual(there({ projectId }, "a.ts"));
    await repo.move("a.ts", "right.ts").commit("Move the new one");
    expect(await now({ projectId }, "a.ts")).toEqual(there({ projectId }, "right.ts"));
    // There and back is no way round in circles.
    await repo.move("right.ts", "a.ts").commit("Move it back");
    const deleted = await repo.remove("a.ts").commit("Drop it");
    expect(await now({ projectId }, "right.ts")).toMatchObject({
      state: "deleted",
      path: "a.ts",
      by: { hash: deleted },
    });
  });
});

test("one that was deleted says when, and by which commit", async () => {
  const { repo, projectId } = await project("deletes");
  await repo.write("a.ts", text("A")).write("b.ts", text("B")).commit("Files");
  await repo.move("a.ts", "moved.ts").commit("Move it");
  const before = Math.floor(Date.now() / 1000) * 1000;
  const hash = await repo.remove("moved.ts").commit("Drop it\n\nNobody used it.");
  const found = await now({ projectId }, "a.ts");
  expect(found).toEqual({
    state: "deleted",
    path: "moved.ts",
    by: { hash, subject: "Drop it", at: expect.any(Number) },
  });
  expect(found.state === "deleted" && found.by!.at).toBeGreaterThanOrEqual(before);

  // Moved and made into something else at once, git doesn't know it again.
  const rewritten = await repo.remove("b.ts").write("c.ts", text("Quite other")).commit("Redo it");
  expect(await now({ projectId }, "b.ts")).toMatchObject({ by: { hash: rewritten } });
});

const functionOf = (name: string) => [`function ${name}() {`, "  return null;", "}", ""];

describe("lines", () => {
  const ten = Array.from({ length: 10 }, (_, index) => `line ${index + 1}`);
  const lines = { from: 4, to: 6 };
  const words = "line 4\nline 5\nline 6";

  test("are found again by their words, with today's numbers", async () => {
    const { repo, projectId } = await project("lines");
    const at = (path = "a.ts", about: Partial<FileNowInput> = { lines, words }) =>
      now({ projectId }, path, about);
    const found = { ...there({ projectId }, "a.ts"), lines };
    await repo.write("a.ts", ten.join("\n")).commit("Files");
    expect(await at()).toEqual(found);
    // Something new above them, and that not committed.
    repo.write("a.ts", ["new", "new", ...ten].join("\n"));
    expect(await at()).toEqual({ ...found, lines: { from: 6, to: 8 } });
    // On Windows, and further in.
    repo.write("a.ts", ["if (all) {", ...ten.map((line) => `  ${line}`), "}"].join("\r\n"));
    expect(await at()).toEqual({ ...found, lines: { from: 5, to: 7 } });
    // Twice, and nothing noted of what is around them: the nearer ones may be others.
    repo.write("a.ts", [...ten, ...ten].join("\n"));
    const further = { lines: { from: 13, to: 15 }, words };
    expect(await at("a.ts", further)).toEqual({
      ...found,
      lines: { from: 14, to: 16 },
      rewritten: true,
    });
    // In a file that has moved.
    await repo.write("a.ts", ten.join("\n")).move("a.ts", "b.ts").commit("Move it");
    expect(await at()).toEqual({ ...found, path: "b.ts" });
  });

  test("that were rewritten are said to be, near the old place", async () => {
    const { repo, projectId } = await project("rewritten");
    const at = (about: Partial<FileNowInput> = { lines, words }) =>
      now({ projectId }, "a.ts", about);
    const found = { ...there({ projectId }, "a.ts"), rewritten: true };
    repo.write("a.ts", ["new", "new", ...ten].join("\n").replace("line 5", "other words"));
    // What is left of them says where that is.
    expect(await at()).toEqual({ ...found, lines: { from: 6, to: 8 } });
    repo.write("a.ts", Array(30).fill("none of it").join("\n"));
    expect(await at()).toEqual({ ...found, lines });
    // The file ends before them now.
    repo.write("a.ts", "short\nfile\n");
    expect(await at()).toEqual({ ...found, lines: { from: 2, to: 2 } });
  });

  test("that say what others say are found by what is around them", async () => {
    const { repo, projectId } = await project("again-and-again");
    const [a, b, c] = ["a", "b", "c"].map(functionOf) as [string[], string[], string[]];
    const rest = ["// The end", "const all = [a, b, c];"];
    const write = (...parts: string[][]) => repo.write("a.ts", parts.flat().join("\n"));
    const tenth = { from: 10, to: 10 };
    const at = (said: FileNowInput["words"]) =>
      now({ projectId }, "a.ts", { lines: tenth, words: said });
    const place = { ...there({ projectId }, "a.ts"), lines: tenth };
    write(a, b, c, rest);
    const linked = (await at(null)) as Extract<FileNow, { state: "there" }>;
    expect(linked).toEqual({
      ...place,
      words: { words: "  return null;", above: ["function c() {"], below: [] },
    });
    const { words: said } = linked;
    expect(await at(said)).toEqual(place);

    // As much came in above them as takes another there.
    write(["1", "2", "3", "4"], a, b, c, rest);
    expect(await at(said)).toEqual({ ...place, lines: { from: 14, to: 14 } });
    // What is below them may change, and all of it may stand further in.
    write(a, c.map((line) => `  ${line}`).with(2, "  } // c"), b);
    expect(await at(said)).toEqual({ ...place, lines: { from: 6, to: 6 } });
    // They are gone, and what says the same isn't it.
    write(a, b, rest);
    expect(await at(said)).toEqual({ ...place, lines: { from: 6, to: 6 }, rewritten: true });
    write(a, rest);
    expect(await at(said)).toMatchObject({ rewritten: true });
    // The whole of it is there twice.
    write(a, c, b, c, rest);
    expect(await at(said)).toEqual({ ...place, lines: { from: 6, to: 6 }, rewritten: true });
  });

  test("that nothing tells from others are said to have changed", async () => {
    const { repo, projectId } = await project("nothing-tells");
    const hundredth = { from: 100, to: 100 };
    const at = (said: FileNowInput["words"]) =>
      now({ projectId }, "a.ts", { lines: hundredth, words: said });
    repo.write("a.ts", "the same\n".repeat(1_000));
    const { words: said } = (await at(null)) as Extract<FileNow, { state: "there" }>;
    expect(said).toEqual({ words: "the same", above: [], below: [] });
    expect(await at(said)).toMatchObject({ lines: hundredth, rewritten: true });
  });

  test("nobody noted the words of keep their numbers, and say what is there", async () => {
    const { repo, projectId } = await project("unnoted");
    repo.write("a.ts", ten.join("\n"));
    expect(await now({ projectId }, "a.ts", { lines })).toEqual({
      ...there({ projectId }, "a.ts"),
      lines,
      words,
    });
  });
});

describe("very long", () => {
  const line = `const all = [${"1, ".repeat(5_000)}];`;

  test("lines say only as much as a link keeps, and are found again by that", async () => {
    const { repo, projectId } = await project("long");
    const at = (about: Partial<FileNowInput>) => now({ projectId }, "a.ts", about);
    for (const [lines, linked] of [
      [{ from: 1, to: 1 }, [line]],
      [{ from: 1, to: 2 }, ["// all of them", line]],
    ] as const) {
      repo.write("a.ts", `${linked.join("\n")}\n`);
      const found = { ...there({ projectId }, "a.ts"), lines };
      const words = linked.join("\n").slice(0, 10_000);
      expect(await at({ lines })).toEqual({ ...found, words });
      expect(await at({ lines, words })).toEqual(found);
      repo.write("a.ts", `new\n  ${linked.join("\n  ")}\n`);
      const further = { from: lines.from + 1, to: lines.to + 1 };
      expect(await at({ lines, words })).toEqual({ ...found, lines: further });
      repo.write("a.ts", `new\n${linked.join("\n").replace("[1, 1", "[1, 2")}\n`);
      expect(await at({ lines, words })).toMatchObject({ rewritten: true });
    }
  });

  test("a line cut inside an emoji is found again", async () => {
    const { repo, projectId } = await project("emoji");
    repo.write("a.ts", `x${"🙂".repeat(6_000)}\n`);
    const lines = { from: 1, to: 1 };
    const linked = await now({ projectId }, "a.ts", { lines });
    const { words } = linked as Extract<FileNow, { state: "there" }>;
    expect(words).toHaveLength(10_000);
    expect(await now({ projectId }, "a.ts", { lines, words })).toMatchObject({ rewritten: false });
  });

  test("a file of lines that are all alike is looked through", async () => {
    const { repo, projectId } = await project("alike");
    repo.write("a.ts", "the same\n".repeat(180_000));
    const lines = { from: 90_000, to: 90_001 };
    expect(await now({ projectId }, "a.ts", { lines, words: "the same\nanother one" })).toEqual({
      ...there({ projectId }, "a.ts"),
      lines,
      rewritten: true,
    });
  });
});

describe("a file only an open Workspace has", () => {
  test("is that Workspace's, until it lands", async () => {
    const { projectId } = await project("lands");
    const work = await workspace(projectId, "Add a wheel");
    work.repo.write("src/wheel.ts", text("Wheel"));
    const inWork = { workspaceId: work.id };
    const found = there(inWork, "src/wheel.ts");
    expect(await now({ projectId }, "src/wheel.ts")).toEqual(found);
    expect(await now(inWork, "src/wheel.ts")).toEqual(found);
    // Moved there, too.
    await work.repo.commit("A wheel");
    await work.repo.move("src/wheel.ts", "src/round.ts").commit("Name it");
    expect(await now({ projectId }, "src/wheel.ts")).toEqual(there(inWork, "src/round.ts"));
    await work.repo.move("src/round.ts", "src/wheel.ts").commit("Name it back");
    // Landing commits as the person, whom a CI machine doesn't know.
    await work.repo.git("config", "user.name", "Loom Test");
    await work.repo.git("config", "user.email", "test@loom.invalid");
    await loom.client.workspace.land({
      workspaceId: work.id,
      route: "local",
      checkOverride: "A test",
    });
    await inState(work.id, "closed");
    expect(await now({ projectId }, "src/wheel.ts")).toEqual(there({ projectId }, "src/wheel.ts"));
  });

  test("isn't in the Project's code once that closed without landing", async () => {
    const { projectId } = await project("drops");
    const work = await workspace(projectId, "Try a wheel");
    work.repo.write("wheel.ts", text("Wheel"));
    expect(await now({ projectId }, "wheel.ts")).toMatchObject({ state: "there" });
    await loom.client.workspace.close({ workspaceId: work.id, discard: true });
    await inState(work.id, "closed");
    expect(await now({ projectId }, "wheel.ts")).toEqual({ state: "not-here" });
  });

  test("a Workspace's own copy comes first, then the Project's", async () => {
    const { repo, projectId } = await project("copies");
    await repo.write("a.ts", text("A")).commit("Files");
    const work = await workspace(projectId, "Tidy up");
    const inWork = { workspaceId: work.id };
    await work.repo.move("a.ts", "b.ts").commit("Move it");
    expect(await now(inWork, "a.ts")).toEqual(there(inWork, "b.ts"));
    expect(await now({ projectId }, "a.ts")).toEqual(there({ projectId }, "a.ts"));
    await repo.write("later.ts", text("Later")).commit("Later work");
    expect(await now(inWork, "later.ts")).toEqual(there({ projectId }, "later.ts"));
    const hash = await work.repo.remove("b.ts").commit("Drop it");
    expect(await now(inWork, "a.ts")).toMatchObject({ state: "deleted", by: { hash } });
  });
});

describe("a file that was deleted and made again", () => {
  test("in an open Workspace is that Workspace's; an old copy there is not", async () => {
    const { repo, projectId } = await project("made-again");
    await repo.write("a.ts", text("A")).write("b.ts", text("B")).commit("Files");
    await repo.move("b.ts", "c.ts").commit("Move one");
    // It has both files from before, and changes one.
    const before = await workspace(projectId, "Old work");
    before.repo.write("a.ts", text("Changed"));
    const hash = await repo.remove("a.ts").remove("c.ts").commit("Drop them");
    const deleted = { state: "deleted", path: "a.ts", by: { hash } };
    expect(await now({ projectId }, "a.ts")).toMatchObject(deleted);

    const work = await workspace(projectId, "Bring them back");
    const inWork = { workspaceId: work.id };
    work.repo.write("a.ts", text("New")).write("c.ts", text("New"));
    expect(await now({ projectId }, "a.ts")).toEqual(there(inWork, "a.ts"));
    expect(await now({ projectId }, "b.ts")).toEqual(there(inWork, "c.ts"));
    // Its own Page says the same, committed or not.
    expect(await now(inWork, "b.ts")).toEqual(there(inWork, "c.ts"));
    await work.repo.commit("Bring them back");
    expect(await now(inWork, "b.ts")).toEqual(there(inWork, "c.ts"));
    expect(await now({ projectId }, "b.ts")).toEqual(there(inWork, "c.ts"));
    await loom.client.workspace.close({ workspaceId: work.id, discard: true });
    await inState(work.id, "closed");
    expect(await now({ projectId }, "a.ts")).toMatchObject(deleted);
  });

  test("in the Project's code is there, for a Workspace that hasn't got it yet", async () => {
    const { repo, projectId } = await project("made-again-in-code");
    await repo.write("a.ts", text("A")).commit("Files");
    await repo.remove("a.ts").commit("Drop it");
    const work = await workspace(projectId, "Other work");
    const inWork = { workspaceId: work.id };
    expect(await now(inWork, "a.ts")).toMatchObject({ state: "deleted" });
    await repo.write("a.ts", text("New")).commit("Bring it back");
    expect(await now(inWork, "a.ts")).toEqual(there({ projectId }, "a.ts"));
  });
});

describe("a repository", () => {
  test("without a commit has what is on the disk, and no more", async () => {
    const path = join(mkdtempSync(join(tmpdir(), "loom-unborn-")), "unborn");
    folders.push(dirname(path));
    mkdirSync(path);
    const repo = new Repo(path);
    await repo.git("init", "--initial-branch=main");
    const { id: projectId } = await loom.client.project.add({ path });
    repo.write("a.ts", text("A"));
    expect(await now({ projectId }, "a.ts")).toEqual(there({ projectId }, "a.ts"));
    expect(await now({ projectId }, "b.ts")).toEqual({ state: "not-here" });
  });

  test("cloned without its history follows as far as that goes", async () => {
    const whole = new Repo(await makeRepo("whole"));
    folders.push(dirname(whole.path));
    await whole.write("a.ts", text("A")).commit("Files");
    await whole.move("a.ts", "b.ts").commit("Move it");
    await whole.write("other.ts", "Other\n").commit("Other work");
    await whole.move("b.ts", "c.ts").commit("Move it again");
    const path = join(dirname(whole.path), "shallow");
    await whole.git("clone", "--depth=2", `file://${whole.path}`, path);
    const { id: projectId } = await loom.client.project.add({ path });
    expect(await now({ projectId }, "b.ts")).toEqual(there({ projectId }, "c.ts"));
    expect(await now({ projectId }, "a.ts")).toEqual({ state: "not-here" });
  });

  test("whose folder is gone leaves the link as it is", async () => {
    const { repo, projectId } = await project("gone");
    rmSync(repo.path, { recursive: true });
    expect(await now({ projectId }, "a.ts")).toEqual({ state: "unknown" });
  });
});

// Windows has no files with such names.
test.skipIf(process.platform === "win32")("a path is never more than a path", async () => {
  const { repo, projectId } = await project("strange");
  const strange = ["--output=pwned", ":(top)a.ts", "*.ts", "-p", "a [b].ts", "$(touch pwned)"];
  for (const path of strange) repo.write(path, text(path));
  await repo.commit("Files");
  for (const path of strange) repo.move(path, `moved/${path}`);
  await repo.commit("Move them");
  for (const path of strange) {
    expect(await now({ projectId }, path)).toEqual(there({ projectId }, `moved/${path}`));
  }
  // A pattern finds nothing, and what isn't in the Project isn't looked at.
  for (const path of ["*", ":(glob)**", "HEAD", "--all"]) {
    expect(await now({ projectId }, path)).toEqual({ state: "not-here" });
  }
  expect((await repo.git("status", "--porcelain")).stdout).toBe("");
  for (const path of ["../secret.txt", "/etc/passwd", "a/../../b", "a\u0000b", ""]) {
    await expect(now({ projectId }, path)).rejects.toThrow("Input validation failed");
  }
  const outside = mkdtempSync(join(tmpdir(), "loom-outside-"));
  folders.push(outside);
  writeFileSync(join(outside, "secret.txt"), "not yours\n");
  symlinkSync(outside, join(repo.path, "out"), "junction");
  const lines = { from: 1, to: 1 };
  expect(await now({ projectId }, "out/secret.txt", { lines })).toEqual({ state: "unknown" });
});

/**
 * A server whose git notes what it is asked, and takes its time over history while `slow`
 * is there, in the repository that names or in all.
 */
async function withNotedGit(work: (asked: () => string[], slow: string) => Promise<void>) {
  const folder = mkdtempSync(join(tmpdir(), "loom-noted-git-"));
  folders.push(folder);
  const [notes, slow] = [join(folder, "notes"), join(folder, "slow")];
  writeFileSync(notes, "");
  const real = (await runGit(["--exec-path"], { cwd: folder, kind: "read" })).stdout.trim();
  const script = `#!/bin/sh
echo "$*" >> "${notes}"
case "$*" in *" log "*)
  while [ -e "${slow}" ]; do
    case "$PWD" in "$(cat "${slow}")"*) sleep 0.05;; *) break;; esac
  done;;
esac
exec "${real}/git" "$@"
`;
  writeFileSync(join(folder, "git"), script, { mode: 0o755 });
  const path = `${folder}${delimiter}${process.env["PATH"]}`;
  const [hadServer, hadLoom] = [server, loom];
  server = await spawnServer(["--agent", "fake"], { env: { PATH: path } });
  loom = await connectClient(server);
  try {
    await work(() => {
      const lines = readFileSync(notes, "utf8").split("\n").filter(Boolean);
      writeFileSync(notes, "");
      return lines;
    }, slow);
  } finally {
    rmSync(slow, { force: true });
    loom.close();
    await server.stop();
    [server, loom] = [hadServer, hadLoom];
  }
}

describe.skipIf(process.platform === "win32")("git", () => {
  test("is asked once for what it found out, until the repository changes", async () => {
    await withNotedGit(async (asked) => {
      const { repo, projectId } = await project("kept");
      const names = Array.from({ length: 20 }, (_, index) => `${index}.ts`);
      for (const name of names) repo.write(name, text(name));
      await repo.commit("Files");
      const all = () => Promise.all(names.map((name) => now({ projectId }, name)));
      asked();
      await all();
      expect(asked()).toEqual([]);

      for (const name of names) repo.move(name, `moved/${name}`);
      await repo.commit("Move them");
      const found = names.map((name) => there({ projectId }, `moved/${name}`));
      asked();
      expect(await all()).toEqual(found);
      expect(asked().filter((each) => each.includes(" log "))).toHaveLength(20);
      expect(await all()).toEqual(found);
      // Only whether there is another commit.
      expect(asked().filter((each) => !each.includes("rev-parse"))).toEqual([]);

      await repo.move("moved/0.ts", "0.ts").commit("Move one back");
      expect((await all())[0]).toEqual(there({ projectId }, "0.ts"));
      expect(asked().some((each) => each.includes(" log "))).toBe(true);
    });
  });

  test("isn't asked again about files that later commits left alone", async () => {
    await withNotedGit(async (asked) => {
      const { repo, projectId } = await project("later");
      const names = Array.from({ length: 20 }, (_, index) => `${index}.ts`);
      for (const name of names) repo.write(name, text(name));
      await repo.commit("Files");
      for (const name of names) repo.move(name, `moved/${name}`);
      repo.remove("moved/1.ts");
      const dropped = await repo.commit("Move all but one");
      const all = () => Promise.all([...names, "never.ts"].map((name) => now({ projectId }, name)));
      const found = await all();
      expect(found[0]).toEqual(there({ projectId }, "moved/0.ts"));
      expect(found[1]).toMatchObject({ state: "deleted", by: { hash: dropped } });
      expect(found.at(-1)).toEqual({ state: "not-here" });

      await repo.write("other.ts", "Other\n").commit("Other work");
      await repo.write("other.ts", "More\n").commit("More of it");
      asked();
      expect(await all()).toEqual(found);
      expect(asked().length).toBeLessThan(6);

      // Only the one that this commit is about.
      const hash = await repo.remove("moved/2.ts").commit("Drop another");
      asked();
      found[2] = expect.objectContaining({
        path: "moved/2.ts",
        by: expect.objectContaining({ hash }),
      });
      expect(await all()).toEqual(found);
      expect(asked().length).toBeLessThan(15);

      // What another history says counts for nothing in this one.
      await repo.git("reset", "--hard", "HEAD~3");
      await repo.git("commit", "--amend", "-m", "Move them, said otherwise");
      const { stdout } = await repo.git("rev-parse", "HEAD");
      expect(await now({ projectId }, "1.ts")).toMatchObject({ by: { hash: stdout.trim() } });
    });
  });

  test("that hangs in one Project holds up no other, and its own links not one by one", async () => {
    await withNotedGit(async (_asked, slow) => {
      const hanging = await project("hangs");
      const names = Array.from({ length: 6 }, (_, index) => `${index}.ts`);
      for (const name of names) hanging.repo.write(name, text(name));
      await hanging.repo.commit("Files");
      for (const name of names) hanging.repo.move(name, `moved/${name}`);
      await hanging.repo.commit("Move them");
      const { repo, projectId } = await project("quick");
      await repo.write("a.ts", text("A")).commit("Files");
      await repo.move("a.ts", "b.ts").commit("Move it");

      writeFileSync(slow, hanging.repo.path);
      const start = Date.now();
      const all = () =>
        Promise.all(names.map((name) => now({ projectId: hanging.projectId }, name)));
      const waiting = all();
      expect(await now({ projectId }, "a.ts")).toEqual(there({ projectId }, "b.ts"));
      expect(Date.now() - start).toBeLessThan(10_000);
      expect(await waiting).toEqual(names.map(() => ({ state: "unknown" })));
      expect(Date.now() - start).toBeLessThan(35_000);
      // Those whose turn never came are looked for the next time.
      rmSync(slow);
      expect((await all()).filter(({ state }) => state === "there")).toHaveLength(4);
    });
  }, 90_000);

  test("that takes long holds up no Page", async () => {
    await withNotedGit(async (_asked, slow) => {
      const { repo, projectId } = await project("slow");
      await repo.write("a.ts", text("A")).commit("Files");
      await repo.move("a.ts", "b.ts").commit("Move it");
      const page = await writtenPage(loom, { projectId }, "Plan", [
        lineOf(styled("See "), linkOf({ kind: "file", projectId, path: "a.ts", lines: null })),
      ]);
      writeFileSync(slow, "");
      let isFound = false;
      const found = now({ projectId }, "a.ts").finally(() => (isFound = true));
      for await (const event of await loom.client.page.subscribe({ pageId: page.id })) {
        expect(event.type).toBe("snapshot");
        break;
      }
      expect(isFound).toBe(false);
      rmSync(slow);
      expect(await found).toEqual(there({ projectId }, "b.ts"));
    });
  });
});
