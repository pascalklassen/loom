// What an agent gets from a link in a Page, and which links it can write: a test for
// each row of the table "What Claude gets from a link"
// (https://github.com/pascalklassen/loom/issues/48, docs/adr/0007-agents-see-one-project.md).
// A link to a Page is in find-and-read-wire.test.ts and write-wire.test.ts.

import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  linkAddressOf,
  type LinkTarget,
  type Page,
  type Workspace,
  type LinesSaid,
} from "@loom/contract";
import { fileLinksIn, readPage } from "@loom/pages";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { runGit } from "../git/git-runner.ts";
import { AgentChat } from "../testing/fake-agent.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { lineOf, linkOf, styled, writtenPage } from "../testing/written-page.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

vi.setConfig({ testTimeout: 30_000 });

let server: SpawnedServer;
let loom: WsClient;
/** What to delete at the end. */
const folders: string[] = [];
beforeAll(async () => {
  folders.push(mkdtempSync(join(tmpdir(), "loom-links-worktrees-")));
  server = await spawnServer(["--agent", "fake", "--worktree-root", folders[0]!]);
  loom = await connectClient(server);
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

const nowhere = "00000000-0000-4000-8000-000000000000";

async function project(name: string): Promise<string> {
  const path = await makeRepo(name.toLowerCase());
  folders.push(dirname(path));
  return (await loom.client.project.add({ path, name })).id;
}

/** One whose `pots.txt` says "line 1" to "line 9", and its folder. */
async function projectWithLines(name: string): Promise<[projectId: string, path: string]> {
  const path = await makeRepo(name.toLowerCase());
  folders.push(dirname(path));
  const lines = Array.from({ length: 9 }, (_, index) => `line ${index + 1}\n`);
  writeFileSync(join(path, "pots.txt"), lines.join(""));
  await commitAll(path);
  return [(await loom.client.project.add({ path, name })).id, path];
}
async function commitAll(path: string): Promise<void> {
  const who = ["-c", "user.name=Loom Test", "-c", "user.email=test@loom.invalid"];
  await runGit(["add", "-A"], { cwd: path, kind: "write" });
  await runGit([...who, "commit", "-m", "Work"], { cwd: path, kind: "write" });
}

const file = (projectId: string, path: string, lines?: [number, number]): LinkTarget => ({
  kind: "file",
  projectId,
  path,
  lines: lines ? { from: lines[0], to: lines[1] } : null,
});
const workspaceAt = (id: string): LinkTarget => ({ kind: "workspace", id });
const chatAt = (id: string): LinkTarget => ({ kind: "chat", id });

/** A Workspace of the person's own, once it is open; its state follows. */
async function workspace(projectId: string, name: string): Promise<Workspace> {
  const { id } = await loom.client.workspace.create({ projectId, name });
  return inState(id, "open");
}
async function inState(id: string, state: Workspace["state"]): Promise<Workspace> {
  for await (const event of await loom.client.workspace.subscribe({ workspaceId: id })) {
    const { data } = event;
    const now = "workspace" in data ? data.workspace : null;
    if (now?.state === state) return now;
  }
  throw new Error("The stream ended");
}
async function land(id: string): Promise<void> {
  const { worktree } = await inState(id, "open");
  writeFileSync(join(worktree!.path, "landed.txt"), "Done\n");
  // Landing commits as the person, whom a CI machine doesn't know.
  for (const who of [
    ["user.name", "Loom Test"],
    ["user.email", "test@loom.invalid"],
  ]) {
    await runGit(["config", ...who], { cwd: worktree!.path, kind: "write" });
  }
  await loom.client.workspace.land({ workspaceId: id, route: "local", checkOverride: "A test" });
  await inState(id, "closed");
}

/** A Page with one link. */
const pageWith = (projectId: string, to: LinkTarget, title = "Plan"): Promise<Page> =>
  writtenPage(loom, { projectId }, title, [lineOf(styled("See "), linkOf(to), styled("."))]);

/** All that a chat gets of a link: where its Page is read, and where it is found by its text, or by `words`. */
async function gets(chat: AgentChat, page: Page, words = "see"): Promise<string> {
  const read = await chat.calls("read", { page: page.id });
  const found = await chat.calls("find", { words });
  expect([read.isError, found.isError]).toEqual([false, false]);
  return [read.text, found.text, JSON.stringify([read.pages, found.pages])].join("\n");
}

describe("from a link Claude gets", () => {
  test("of a file in its own Project the path and the lines, which it reads in its own copy", async () => {
    const projectId = await project("Mill");
    const page = await pageWith(projectId, file(projectId, "src/wheel.ts", [40, 52]));
    const inProject = await AgentChat.start(loom, projectId);
    const work = await loom.client.workspace.create({ projectId, name: "Turn", text: "hello" });
    const inWorkspace = await AgentChat.inWorkspace(loom, work.id);
    for (const chat of [inProject, inWorkspace]) {
      expect(await gets(chat, page)).toContain(
        `See [src/wheel.ts:40–52](/projects/${projectId}/files/src/wheel.ts#L40-L52).`,
      );
    }
  });

  test("of a file in its own Project that has moved the path and the lines of today", async () => {
    const [projectId, path] = await projectWithLines("Kiln");
    const link = linkOf(file(projectId, "pots.txt", [2, 3]));
    link.attrs = { ...link.attrs, words: "line 2\nline 3" };
    const page = await writtenPage(loom, { projectId }, "Plan", [lineOf(styled("See "), link)]);
    // A Workspace from before has its own copy as it was.
    const work = await loom.client.workspace.create({ projectId, name: "Glaze", text: "hello" });
    const inWorkspace = await AgentChat.inWorkspace(loom, work.id);
    const inProject = await AgentChat.start(loom, projectId);
    writeFileSync(join(path, "pots.txt"), `new\n${readFileSync(join(path, "pots.txt"), "utf8")}`);
    renameSync(join(path, "pots.txt"), join(path, "jars.txt"));
    await commitAll(path);
    const address = `/projects/${projectId}/files/pots.txt#L2-L3`;
    expect(await gets(inProject, page)).toContain(`See [jars.txt:3–4](${address})`);
    expect(await gets(inWorkspace, page)).toContain(`See [pots.txt:2–3](${address})`);
    // Its address is still what the link goes by, in a change as well.
    const edited = await inProject.calls("edit", {
      edits: [{ page: page.id, passages: [{ old: `[jars.txt:3–4](${address})`, new: `it` }] }],
    });
    expect(edited.isError).toBe(false);
    expect(await gets(inProject, page)).toContain("See it");
  });

  test("of a file elsewhere that has moved, or in a chat that opens none, the path as it was linked", async () => {
    const [mine, theirs] = [
      (await loom.client.project.add({ name: "Yarn" })).id,
      await projectWithLines("Loomery"),
    ];
    const withoutFiles = await AgentChat.start(loom, mine);
    const path = await makeRepo("yarn");
    folders.push(dirname(path));
    writeFileSync(join(path, "wool.txt"), "Wool\n".repeat(9));
    await commitAll(path);
    await loom.client.project.addRepository({ id: mine, path });
    renameSync(join(path, "wool.txt"), join(path, "hidden-mine.txt"));
    await commitAll(path);
    renameSync(join(theirs[1], "pots.txt"), join(theirs[1], "hidden-theirs.txt"));
    await commitAll(theirs[1]);
    const page = await writtenPage(loom, { projectId: mine }, "Plan", [
      lineOf(
        styled("See "),
        linkOf(file(mine, "wool.txt")),
        linkOf(file(theirs[0], "pots.txt", [2, 3])),
      ),
    ]);
    const all = await gets(withoutFiles, page);
    expect(all).toContain("[wool.txt](");
    expect(all).toContain("[pots.txt:2–3 in Loomery](");
    expect(all).not.toMatch(/hidden/i);
    const withFiles = await gets(await AgentChat.start(loom, mine), page);
    expect(withFiles).toContain("[hidden-mine.txt](");
    expect(withFiles).toContain("[pots.txt:2–3 in Loomery](");
  });

  test("of a file in another Project the path and that Project's name", async () => {
    const [mine, theirs] = [await project("Dairy"), await project("Stable")];
    const link = linkOf(file(theirs, "src/horse.ts", [3, 4]));
    // What the lines said is the person's to see, not Claude's.
    link.attrs = { ...link.attrs, words: "const secretName = 'Marzipan';" };
    const page = await writtenPage(loom, { projectId: mine }, "Plan", [
      lineOf(styled("See "), link, styled(".")),
    ]);
    const all = await gets(await AgentChat.start(loom, mine, "full-access"), page);
    expect(all).toContain(
      `See [src/horse.ts:3–4 in Stable](/projects/${theirs}/files/src/horse.ts#L3-L4).`,
    );
    expect(all).not.toMatch(/marzipan|secretName/i);
  });

  test("of a Workspace in its own Project the name and the state, also once it landed", async () => {
    const projectId = await project("Forge");
    const work = await workspace(projectId, "Hotter coals");
    const page = await pageWith(projectId, workspaceAt(work.id));
    const chat = await AgentChat.start(loom, projectId);
    const link = `[Hotter coals](/workspaces/${work.id})`;
    const open = await gets(chat, page);
    expect(open).toContain(`See ${link}.`);
    expect(open).toContain(`- ${link}: open`);
    await land(work.id);
    expect(await gets(chat, page)).toContain(`- ${link}: landed`);

    const dropped = await workspace(projectId, "Colder coals");
    const other = await pageWith(projectId, workspaceAt(dropped.id), "Other");
    await loom.client.workspace.close({ workspaceId: dropped.id });
    await inState(dropped.id, "closed");
    expect(await gets(chat, other)).toContain(
      `- [Colder coals](/workspaces/${dropped.id}): closed without landing`,
    );
  });

  test("of a Workspace in another Project the name, and nothing of how it is", async () => {
    const [mine, theirs] = [await project("Bakery"), await project("Cellar")];
    const work = await workspace(theirs, "Older cheese");
    const page = await pageWith(mine, workspaceAt(work.id));
    const chat = await AgentChat.start(loom, mine, "full-access");
    const all = await gets(chat, page);
    expect(all).toContain(`See [Older cheese](/workspaces/${work.id}).`);
    expect(all).not.toMatch(/cellar|open|landed|closed/i);
  });

  test("of a chat the name, and nothing of what was said", async () => {
    const [mine, theirs] = [await project("Loft"), await project("Vault")];
    const said = (projectId: string) =>
      loom.client.session.create({ projectId, text: "Why the roof leaks\nIt is the marzipan" });
    const chat = await AgentChat.start(loom, mine, "full-access");
    for (const projectId of [mine, theirs]) {
      const { id } = await said(projectId);
      const page = await pageWith(mine, chatAt(id), projectId === mine ? "Ours" : "Theirs");
      const all = await gets(chat, page);
      expect(all).toContain(`See [Why the roof leaks](/chats/${id}).`);
      expect(all).not.toMatch(/marzipan|vault/i);
    }
  });

  test("of what is deleted, for good or not, that it is, as of what was never there", async () => {
    const [mine, theirs] = [await project("Pier"), await project("Wreck")];
    const work = await workspace(theirs, "Hidden hull");
    const talk = await loom.client.session.create({ projectId: theirs, text: "Hidden talk" });
    const links = [
      workspaceAt(work.id),
      workspaceAt(nowhere),
      chatAt(talk.id),
      chatAt(nowhere),
      file(theirs, "src/keel.ts"),
    ];
    const page = await writtenPage(loom, { projectId: mine }, "Plan", [
      lineOf(styled("See "), ...links.map(linkOf)),
    ]);
    const chat = await AgentChat.start(loom, mine);
    const shown = [
      `[Deleted Workspace](/workspaces/${work.id})`,
      `[Deleted Workspace](/workspaces/${nowhere})`,
      `[Deleted chat](/chats/${talk.id})`,
      `[Deleted chat](/chats/${nowhere})`,
      `[src/keel.ts](/projects/${theirs}/files/src/keel.ts)`,
    ].join("");
    const isDeleted = async () => {
      const all = await gets(chat, page);
      expect(all).toContain(`See ${shown}`);
      expect(all.replaceAll(/\(\/.*?\)/g, "")).not.toMatch(/hidden|wreck/i);
      expect((await chat.calls("find", { words: "hidden" })).pages).toEqual([]);
    };
    expect((await chat.calls("find", { words: "hidden" })).pages).toHaveLength(1);
    await loom.client.project.remove({ id: theirs });
    await isDeleted();
    await loom.client.trash.deleteForGood({ ids: [theirs] });
    await isDeleted();
  });

  test("in a chat that opens no files the path of one, and no way to write it", async () => {
    const [mine, theirs] = [
      (await loom.client.project.add({ name: "Herbs" })).id,
      await project("Greenhouse"),
    ];
    const chat = await AgentChat.start(loom, mine);
    // The Project gets a repository, and the chat stays as it is.
    const path = await makeRepo("herbs");
    folders.push(dirname(path));
    await loom.client.project.addRepository({ id: mine, path });
    const page = await writtenPage(loom, { projectId: mine }, "Plan", [
      lineOf(styled("See "), linkOf(file(mine, "README.md", [1, 1])), linkOf(file(theirs, "a.ts"))),
    ]);
    expect(await gets(chat, page)).toContain(
      `See [README.md:1](/projects/${mine}/files/README.md#L1)[a.ts in Greenhouse](/projects/${theirs}/files/a.ts)`,
    );
    for (const projectId of [mine, theirs, "nowhere"]) {
      const text = `[a](/projects/${projectId}/files/README.md)`;
      const { isError, text: why } = await chat.calls("create", {
        pages: [{ title: "New", text }],
      });
      expect([isError, why]).toEqual([
        true,
        "Nothing was changed, in no Page. Page 1 of these: This chat opens no files, so it can't link to one.",
      ]);
    }
  });
});

describe("from a link in a Page of another Project that the person mentions", () => {
  test("Claude gets what it gets from one in its own Project's", async () => {
    const [[mine, path], theirs] = [await projectWithLines("Smithy"), await project("Foundry")];
    const [ours, other] = [
      await workspace(mine, "Our bell"),
      await workspace(theirs, "Their bell"),
    ];
    const talk = await loom.client.session.create({ projectId: theirs, text: "Which bronze" });
    const beside = await writtenPage(loom, { projectId: theirs }, "Beside", ["Marzipan"]);
    const lines = linkOf(file(mine, "pots.txt", [2, 3]));
    lines.attrs = { ...lines.attrs, words: "line 2\nline 3" };
    const page = await writtenPage(loom, { projectId: theirs }, "Plan", [
      lineOf(styled("See "), lines, linkOf(file(theirs, "src/mould.ts", [4, 4]))),
      lineOf(...[workspaceAt(ours.id), workspaceAt(other.id), chatAt(talk.id)].map(linkOf)),
      lineOf(linkOf({ kind: "page", id: beside.id })),
    ]);
    writeFileSync(join(path, "pots.txt"), `new\n${readFileSync(join(path, "pots.txt"), "utf8")}`);
    renameSync(join(path, "pots.txt"), join(path, "jars.txt"));
    await commitAll(path);

    const chat = await AgentChat.start(loom, mine, "full-access");
    await chat.say("Look at this", { mentions: [{ pageId: page.id }] });
    const all = await gets(chat, page);
    // The file of its own Project where it is today, and of the other's no more than the link.
    expect(all).toContain(`See [jars.txt:3–4](/projects/${mine}/files/pots.txt#L2-L3)`);
    expect(all).toContain(`[src/mould.ts:4 in Foundry](/projects/${theirs}/files/src/mould.ts#L4)`);
    expect(all).toContain(`- [Our bell](/workspaces/${ours.id}): open`);
    expect(all).toContain(`[Their bell](/workspaces/${other.id})[Which bronze](/chats/${talk.id})`);
    expect(all).not.toContain(`- [Their bell]`);
    // The Page it links to isn't mentioned with it: that has a title, and no more.
    expect(all).toContain(`[Beside](/pages/${beside.id})`);
    expect((await chat.calls("read", { page: beside.id })).isError).toBe(true);
  });

  test("Claude writes into it only what it may link to from its own Project", async () => {
    const [[mine], theirs] = [await projectWithLines("Tannery"), await project("Saddlery")];
    const other = await workspace(theirs, "Their saddle");
    const page = await writtenPage(loom, { projectId: theirs }, "Plan", ["See"]);
    const chat = await AgentChat.start(loom, mine);
    await chat.say("Look at this", { mentions: [{ pageId: page.id }] });
    await chat.calls("read", { page: page.id });
    const add = (to: LinkTarget) =>
      chat.calls("edit", {
        edits: [{ page: page.id, passages: [{ new: `As in [it](${linkAddressOf(to)})` }] }],
      });
    expect((await add(file(mine, "pots.txt", [2, 3]))).isError).toBe(false);
    expect(await wordsKept(page.id)).toEqual(["line 2\nline 3"]);
    for (const to of [workspaceAt(other.id), file(theirs, "README.md")]) {
      expect((await add(to)).isError).toBe(true);
    }
  });
});

/** What a chat across all Projects gets of a link: it finds every Project's Pages, so this one by its title too. */
const getsAcross = (chat: AgentChat, page: Page): Promise<string> =>
  gets(chat, page, `see ${page.title}`);

describe("across all Projects, from a link Claude gets", () => {
  test("of a file the path it was linked with and its Project's name, wherever it is today", async () => {
    const [projectId, path] = await projectWithLines("Pottery");
    const link = linkOf(file(projectId, "pots.txt", [2, 3]));
    link.attrs = { ...link.attrs, words: "line 2\nline 3" };
    const page = await writtenPage(loom, { projectId }, "Glazes", [
      lineOf(styled("See "), link, styled(".")),
    ]);
    const address = `/projects/${projectId}/files/pots.txt#L2-L3`;
    const asLinked = `See [pots.txt:2–3 in Pottery](${address}).`;
    const chat = await AgentChat.start(loom, null, "full-access");
    const here = await getsAcross(chat, page);
    expect(here).toContain(asLinked);
    expect(here).not.toMatch(/line \d/);

    writeFileSync(join(path, "pots.txt"), `new\n${readFileSync(join(path, "pots.txt"), "utf8")}`);
    renameSync(join(path, "pots.txt"), join(path, "hidden.txt"));
    await commitAll(path);
    const moved = await getsAcross(chat, page);
    expect(moved).toContain(asLinked);
    expect(moved).not.toMatch(/hidden|line \d/);
    // Nor by a change that leaves the link where it is.
    const edited = await chat.calls("edit", {
      edits: [{ page: page.id, passages: [{ old: asLinked, new: `Look at [it](${address}).` }] }],
    });
    expect(edited.isError).toBe(false);
    expect(edited.text).not.toMatch(/hidden|line \d/);
    expect(await wordsKept(page.id)).toEqual(["line 2\nline 3"]);
  });

  test.each([
    ["the Page's own", "Weir"],
    ["another", "Lock"],
  ])(
    "of a Workspace in %s Project the name and the state, also once it landed",
    async (_, name) => {
      const here = await project("Weir");
      const projectId = name === "Weir" ? here : await project(name);
      const chat = await AgentChat.start(loom, null);
      const work = await workspace(projectId, "Higher gates");
      const page = await pageWith(here, workspaceAt(work.id), "Gates");
      const link = `[Higher gates](/workspaces/${work.id})`;
      const open = await getsAcross(chat, page);
      expect(open).toContain(`See ${link}.`);
      expect(open).toContain(`- ${link}: open`);
      await land(work.id);
      expect(await getsAcross(chat, page)).toContain(`- ${link}: landed`);
    },
  );

  test("of a chat the name, and nothing of what was said", async () => {
    const [here, there] = [await project("Belfry"), await project("Crypt")];
    const chat = await AgentChat.start(loom, null);
    for (const projectId of [here, there, null]) {
      const text = "Why the bell cracked\nIt is the marzipan";
      const { id } = await loom.client.session.create({ projectId, text });
      const page = await pageWith(here, chatAt(id), `Bells of ${projectId ?? "all"}`);
      const all = await getsAcross(chat, page);
      expect(all).toContain(`See [Why the bell cracked](/chats/${id}).`);
      expect(all).not.toMatch(/marzipan/i);
    }
  });

  test("of what was deleted with its Project that it is, as of what was never there", async () => {
    const [here, gone] = [await project("Jetty"), await project("Sandbar")];
    const work = await workspace(gone, "Hidden shoal");
    const talk = await loom.client.session.create({ projectId: gone, text: "Hidden shoal" });
    const links = [
      workspaceAt(work.id),
      workspaceAt(nowhere),
      chatAt(talk.id),
      chatAt(nowhere),
      file(gone, "src/sand.ts"),
    ];
    const page = await writtenPage(loom, { projectId: here }, "Charts", [
      lineOf(styled("See "), ...links.map(linkOf)),
    ]);
    const chat = await AgentChat.start(loom, null);
    await loom.client.project.remove({ id: gone });
    const all = await getsAcross(chat, page);
    expect(all).toContain(
      `See ${[
        `[Deleted Workspace](/workspaces/${work.id})`,
        `[Deleted Workspace](/workspaces/${nowhere})`,
        `[Deleted chat](/chats/${talk.id})`,
        `[Deleted chat](/chats/${nowhere})`,
        `[src/sand.ts](/projects/${gone}/files/src/sand.ts)`,
      ].join("")}`,
    );
    expect(all.replaceAll(/\(\/.*?\)/g, "")).not.toMatch(/hidden|sandbar|open/i);
  });
});

test("across all Projects Claude links to every Workspace and chat there is, and to no file", async () => {
  const [here, there] = [await project("Abbey"), await project("Priory")];
  const gone = await project("Ruin");
  const work = await workspace(there, "New roof");
  const buried = await workspace(gone, "Hidden vault");
  const talk = await loom.client.session.create({ projectId: here, text: "Which slate" });
  const buriedTalk = await loom.client.session.create({ projectId: gone, text: "Hidden talk" });
  await loom.client.project.remove({ id: gone });
  const chat = await AgentChat.start(loom, null);
  const create = (to: LinkTarget) =>
    chat.calls("create", {
      pages: [
        { title: "Notes", in: `/projects/${here}`, text: `As in [it](${linkAddressOf(to)})` },
      ],
    });
  for (const [to, name] of [
    [workspaceAt(work.id), "New roof"],
    [chatAt(talk.id), "Which slate"],
    [chatAt(chat.id), "hello"],
  ] as const) {
    const { pages: made } = await create(to);
    const { text } = await chat.calls("read", { page: made![0]!.id });
    expect(text).toContain(`As in [${name}](${linkAddressOf(to)})`);
  }

  const before = (await pages()).length;
  for (const [hidden, missing] of [
    [workspaceAt(buried.id), workspaceAt(nowhere)],
    [chatAt(buriedTalk.id), chatAt(nowhere)],
  ] as const) {
    const [asHidden, asMissing] = [await create(hidden), await create(missing)];
    expect([asHidden.isError, asMissing.isError]).toEqual([true, true]);
    expect(withoutAddress(asHidden.text, hidden)).toBe(withoutAddress(asMissing.text, missing));
    expect(asHidden.text).toContain("It may be deleted.");
    expect(asHidden.text).not.toMatch(/hidden|another Project/i);
  }
  // Refused a Workspace, it hears of those of every Project.
  expect((await create(workspaceAt(nowhere))).text).toContain(
    `- [New roof](/workspaces/${work.id}): open`,
  );
  for (const projectId of [here, gone, "nowhere"]) {
    const { isError, text } = await create(file(projectId, "README.md", [1, 1]));
    expect([isError, text]).toEqual([
      true,
      "Nothing was changed, in no Page. Page 1 of these: This chat opens no files, so it can't link to one.",
    ]);
  }
  expect(await pages()).toHaveLength(before);
});

test("in one Project Claude gets the name of a chat across all of them, and can't link to it", async () => {
  const mine = await project("Cloister");
  const across = await loom.client.session.create({
    projectId: null,
    text: "What is due\nIt is the marzipan",
  });
  const page = await pageWith(mine, chatAt(across.id));
  const chat = await AgentChat.start(loom, mine, "full-access");
  const all = await gets(chat, page);
  expect(all).toContain(`See [What is due](/chats/${across.id}).`);
  expect(all).not.toMatch(/marzipan/i);
  const refusedFor = async (id: string) => {
    const text = `[this](${linkAddressOf(chatAt(id))})`;
    const refused = await chat.calls("create", { pages: [{ title: "New", text }] });
    expect(refused.isError).toBe(true);
    return withoutAddress(refused.text, chatAt(id));
  };
  expect(await refusedFor(across.id)).toBe(await refusedFor(nowhere));
});

const pages = async (): Promise<Page[]> => {
  for await (const event of await loom.client.page.list()) {
    if (event.type === "snapshot") return event.data;
  }
  throw new Error("The stream ended");
};

test("Claude writes a link to a Workspace, a chat and a file of its own Project", async () => {
  const projectId = await project("Quarry");
  const work = await workspace(projectId, "Deeper pit");
  const chat = await AgentChat.start(loom, projectId);
  const links = [
    workspaceAt(work.id),
    chatAt(chat.id),
    file(projectId, "src/pit.ts"),
    file(projectId, "src/pit.ts", [4, 9]),
  ];
  const text = `As in ${links.map((to) => `[it](${linkAddressOf(to)})`).join("")}`;
  const { pages: made, text: said } = await chat.calls("create", {
    pages: [{ title: "Notes", text }],
  });
  expect(said).toContain("Made.");
  const page = (await pages()).find(({ id }) => id === made![0]!.id)!;
  const { text: read } = await chat.calls("read", { page: page.id });
  expect(read).toContain(
    `As in [Deeper pit](/workspaces/${work.id})[hello](/chats/${chat.id})[src/pit.ts](/projects/${projectId}/files/src/pit.ts)[src/pit.ts:4–9](/projects/${projectId}/files/src/pit.ts#L4-L9)`,
  );
  // No link among them is one to a Page.
  expect(page.linksTo).toEqual([]);

  // A change beside them leaves them, and their names in the passage may be other ones.
  const edit = async (old: string, words: string) =>
    chat.calls("edit", { edits: [{ page: page.id, passages: [{ old, new: words }] }] });
  expect((await edit(`As in [Pit](/workspaces/${work.id})`, "Not that")).isError).toBe(false);
  expect((await edit("[src/pit.ts:4–9]", "[lines]")).isError).toBe(true);
  expect((await chat.calls("read", { page: page.id })).text).toContain(
    `Not that[hello](/chats/${chat.id})[src/pit.ts]`,
  );
});

test("lines the person linked keep what they said as Claude puts the link elsewhere in its passage", async () => {
  const projectId = await project("Orchard");
  const chat = await AgentChat.start(loom, projectId);
  const lines = file(projectId, "src/apple.ts", [4, 9]);
  const words = "const apples = 12;";
  const link = linkOf(lines);
  link.attrs = { ...link.attrs, words };
  const it = `[it](${linkAddressOf(lines)})`;
  const reshaped = [
    `- See ${it}.`,
    `## See ${it}.`,
    `See **${it}**.`,
    `${it} has them. See there.`,
  ];
  for (const [index, text] of reshaped.entries()) {
    const page = await writtenPage(loom, { projectId }, `Plan ${index}`, [
      lineOf(styled("See "), link, styled(".")),
    ]);
    await chat.calls("read", { page: page.id });
    const { isError } = await chat.calls("edit", {
      edits: [{ page: page.id, passages: [{ old: `See ${it}.`, new: text }] }],
    });
    expect(isError).toBe(false);
    const kept: unknown[] = [text];
    (await docOf(page.id)).descendants((node) => {
      if (node.type.name === "fileLink") kept.push(node.attrs);
    });
    expect(kept).toEqual([
      text,
      { projectId, path: "src/apple.ts", lines: { from: 4, to: 9 }, words },
    ]);
  }
});

/** A Page's text as the server has it. */
async function docOf(pageId: string) {
  for await (const { data } of await loom.client.page.subscribe({ pageId })) {
    if ("doc" in data) return readPage(data.doc);
  }
  throw new Error("The stream ended");
}

/** What the links to files in a Page keep of what their lines said. */
async function wordsKept(pageId: string): Promise<(LinesSaid | null)[]> {
  return fileLinksIn(await docOf(pageId)).map(({ words }) => words);
}

test("a link Claude writes to lines remembers what they say, and it is never told", async () => {
  const [projectId, path] = await projectWithLines("Orchard");
  const chat = await AgentChat.start(loom, projectId);
  const link = (lines: string) => `[it](/projects/${projectId}/files/pots.txt${lines})`;
  const { pages: made } = await chat.calls("create", {
    pages: [{ title: "Notes", text: `See ${link("#L4-L5")} and ${link("")}\n\nMore` }],
  });
  const pageId = made![0]!.id;
  expect(await wordsKept(pageId)).toEqual(["line 4\nline 5", null]);

  // They move on, and it writes one more.
  writeFileSync(join(path, "pots.txt"), `new\n${readFileSync(join(path, "pots.txt"), "utf8")}`);
  const read = await chat.calls("read", { page: pageId });
  expect(read.text).toContain(`[pots.txt:5–6](/projects/${projectId}/files/pots.txt#L4-L5)`);
  const edit = (old: string, words: string) =>
    chat.calls("edit", { edits: [{ page: pageId, passages: [{ old, new: words }] }] });
  expect((await edit("More", `More in ${link("#L1")}`)).isError).toBe(false);
  expect(await wordsKept(pageId)).toEqual(["line 4\nline 5", null, "new"]);
  // The passage with the first written anew: that link is the one it was.
  const [first] = /See .*#L4-L5\)/.exec(read.text)!;
  expect((await edit(first, `Look at ${link("#L4-L5")}`)).isError).toBe(false);
  expect(await wordsKept(pageId)).toEqual(["line 4\nline 5", null, "new"]);
  expect((await chat.calls("read", { page: pageId })).text).toContain("Look at [pots.txt:5–6](");

  // It goes with the rest of what the turn did.
  const input = { edits: [{ page: pageId, passages: [{ new: link("#L3") }] }] };
  const events = await chat.say(`loom edit ${JSON.stringify(input)}`);
  expect(await wordsKept(pageId)).toHaveLength(4);
  const turn = events.find((event) => event.type === "turn-started")!.turn!;
  const undone = await loom.client.session.undoTurn({ sessionId: chat.id, turn, again: false });
  expect(undone.pages).toMatchObject([{ left: [] }]);
  expect(await wordsKept(pageId)).toEqual(["line 4\nline 5", null, "new"]);
});

const functionOf = (name: string) => `function ${name}() {\n  return null;\n}\n`;

test("a link Claude writes to lines that others are like keeps what tells them apart", async () => {
  const [projectId, path] = await projectWithLines("Loft");
  const write = (...names: string[]) =>
    writeFileSync(join(path, "loft.ts"), names.map(functionOf).join(""));
  write("hay", "straw", "oats");
  const chat = await AgentChat.start(loom, projectId);
  const link = `[it](/projects/${projectId}/files/loft.ts#L8)`;
  const { pages: made } = await chat.calls("create", {
    pages: [{ title: "Notes", text: `See ${link}.` }],
  });
  const pageId = made![0]!.id;
  const said = { words: "  return null;", above: ["function oats() {"], below: [] };
  expect(await wordsKept(pageId)).toEqual([said]);
  const reads = async () => (await chat.calls("read", { page: pageId })).text;
  write("rye", "hay", "straw", "oats");
  expect(await reads()).toContain("See [loft.ts:11](");
  // One more to the same address is another, and the first stays what it was.
  const passages = [{ old: `See ${link}.`, new: `See ${link}.\n\nAnd ${link}.` }];
  const { isError } = await chat.calls("edit", { edits: [{ page: pageId, passages }] });
  expect(isError).toBe(false);
  expect(await wordsKept(pageId)).toEqual([said, { ...said, above: ["function straw() {"] }]);
});

test("lines too long to be remembered whole don't make Claude's change look failed", async () => {
  const [projectId, path] = await projectWithLines("Barn");
  const long = Array.from({ length: 400 }, (_, index) => `${index + 1} ${"hay ".repeat(20)}`);
  writeFileSync(join(path, "hay.txt"), long.join("\n"));
  const chat = await AgentChat.start(loom, projectId);
  const text = `See [it](/projects/${projectId}/files/hay.txt#L1-L400)`;
  const created = await chat.calls("create", { pages: [{ title: "Notes", text }] });
  expect(created).toMatchObject({ isError: false, text: expect.stringContaining("Made.") });
  const pageId = created.pages![0]!.id;
  const edited = await chat.calls("edit", {
    edits: [{ page: pageId, passages: [{ new: text.replace("L400", "L399") }] }],
  });
  expect(edited).toMatchObject({ isError: false, text: expect.stringContaining("Changed.") });
  const start = long.join("\n").slice(0, 10_000);
  expect(await wordsKept(pageId)).toEqual([start, start]);
});

test("a new link to an address the Page has already remembers what is there today", async () => {
  const [projectId, path] = await projectWithLines("Hive");
  const chat = await AgentChat.start(loom, projectId);
  const address = `/projects/${projectId}/files/pots.txt#L4`;
  const link = `[it](${address})`;
  const { pages: made } = await chat.calls("create", {
    pages: [{ title: "Notes", text: `See ${link}.\n\nMore` }],
  });
  const pageId = made![0]!.id;
  const above = "new 1\nnew 2\nnew 3\nnew 4\n";
  writeFileSync(join(path, "pots.txt"), above + readFileSync(join(path, "pots.txt"), "utf8"));
  const edit = async (old: string, words: string) => {
    const passages = [{ old, new: words }];
    const { isError } = await chat.calls("edit", { edits: [{ page: pageId, passages }] });
    expect(isError).toBe(false);
  };
  // Elsewhere in the Page, and right beside the other one.
  await edit("More", `More in ${link}`);
  expect(await wordsKept(pageId)).toEqual(["line 4", "new 4"]);
  await edit(`See ${link}.`, `See ${link}, and ${link}.`);
  expect(await wordsKept(pageId)).toEqual(["line 4", "new 4", "new 4"]);
  // Claude is told each by where its line is today.
  const { text } = await chat.calls("read", { page: pageId });
  expect(text).toContain(
    `See [pots.txt:8](${address}), and [pots.txt:4](${address}).\n\nMore in [pots.txt:4](${address})`,
  );
  // Written anew together, each is still the one it was.
  await edit(`See ${link}, and ${link}.`, `- Look at ${link}\n- And at ${link}`);
  expect(await wordsKept(pageId)).toEqual(["line 4", "new 4", "new 4"]);
});

/** A refusal as it reads whatever the link was. */
const withoutAddress = (refusal: string, to: LinkTarget): string =>
  refusal
    .replaceAll(linkAddressOf(to), "<address>")
    .replaceAll(/page-content-\w+/g, "page-content");

test("no link Claude writes shows it more than it may see", async () => {
  const [mine, theirs] = [await project("Island"), await project("Trove")];
  const work = await workspace(theirs, "Hidden chest");
  const talk = await loom.client.session.create({ projectId: theirs, text: "Hidden map" });
  const own = await workspace(mine, "Our boat");
  const chat = await AgentChat.start(loom, mine, "full-access");
  const page = await writtenPage(loom, { projectId: mine }, "Plan", ["The shore"]);
  await chat.calls("read", { page: page.id });

  /** A link that is refused, and one to what isn't there, which has to be refused alike. */
  const refused: [hidden: LinkTarget, missing: LinkTarget][] = [
    [workspaceAt(work.id), workspaceAt(nowhere)],
    [chatAt(talk.id), chatAt(nowhere)],
    [file(theirs, "src/gold.ts"), file("nowhere", "src/gold.ts")],
    [file(theirs, "src/silver.ts", [1, 2]), file("nowhere", "src/silver.ts", [1, 2])],
  ];
  for (const [hidden, missing] of refused) {
    const inPages = (to: LinkTarget) => {
      const text = `[this](${linkAddressOf(to)})`;
      return [
        ["create", { pages: [{ title: "New", text }] }],
        ["create", { pages: [{ title: "New", text: `| ${text} |\n| --- |` }] }],
        ["edit", { edits: [{ page: page.id, passages: [{ new: text }] }] }],
        ["edit", { edits: [{ page: page.id, passages: [{ old: "The shore", new: text }] }] }],
      ] as const;
    };
    for (const [at, [tool, input]] of inPages(hidden).entries()) {
      const { isError, text } = await chat.calls(tool, input);
      expect(isError).toBe(true);
      const [, asMissing] = inPages(missing)[at]!;
      const other = await chat.calls(tool, asMissing);
      expect(withoutAddress(text, hidden)).toBe(withoutAddress(other.text, missing));
      expect(text).not.toMatch(/hidden|trove(?!\/files)/i);
    }
  }
  // Refused a Workspace, it hears of those it may link to.
  const { text } = await chat.calls("create", {
    pages: [{ title: "New", text: `[this](${linkAddressOf(workspaceAt(nowhere))})` }],
  });
  expect(text).toContain(`- [Our boat](/workspaces/${own.id}): open`);
  expect((await pages()).filter(({ projectId }) => projectId === mine)).toHaveLength(1);
});

test("a path that leads out of the Project stays words", async () => {
  const projectId = await project("Fence");
  const chat = await AgentChat.start(loom, projectId);
  const outside = `[this](/projects/${projectId}/files/..%2f..%2fsecrets)`;
  const { pages: made } = await chat.calls("create", {
    pages: [{ title: "Notes", text: outside }],
  });
  const { text } = await chat.calls("read", { page: made![0]!.id });
  expect(text).toContain(`\n\\[this\\](/projects/${projectId}/files/..%2f..%2fsecrets)\n`);
});
