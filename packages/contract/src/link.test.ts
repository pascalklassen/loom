// The addresses of what a link leads to, as tables of an address and what it names.

import { expect, test } from "vitest";
import { linkAddressOf, linkedFileName, linkTargetAt, type LinkTarget } from "./link.ts";

const id = "9a000000-0000-4000-8000-000000000001";
const other = "9a000000-0000-4000-8000-000000000002";
const file = (path: string, lines: [number, number] | null = null): LinkTarget => ({
  kind: "file",
  projectId: "loom",
  path,
  lines: lines && { from: lines[0], to: lines[1] },
});

test("each kind has one address, which leads back to it", () => {
  const table: [to: LinkTarget, address: string][] = [
    [{ kind: "page", id }, `/pages/${id}`],
    [{ kind: "page", id, part: other }, `/pages/${id}#${other}`],
    [{ kind: "workspace", id }, `/workspaces/${id}`],
    [{ kind: "chat", id }, `/chats/${id}`],
    [file("src/landing.ts"), "/projects/loom/files/src/landing.ts"],
    [file("src/landing.ts", [40, 52]), "/projects/loom/files/src/landing.ts#L40-L52"],
    [file("src/landing.ts", [7, 7]), "/projects/loom/files/src/landing.ts#L7"],
    [
      file("docs/50% (old) #1?/[a] b.md", [1, 2]),
      "/projects/loom/files/docs/50%25%20%28old%29%20%231%3F/%5Ba%5D%20b.md#L1-L2",
    ],
  ];
  expect(table.map(([to]) => [to, linkAddressOf(to)])).toEqual(table);
  expect(table.map(([, address]) => [linkTargetAt(address), address])).toEqual(table);
});

test("the address of a thing's page in the web app names it too", () => {
  const inCode = "/projects/loom/code?tab=";
  const table: [address: string, to: LinkTarget | null][] = [
    [`/pages/${id.toUpperCase()}/?history=all#top`, { kind: "page", id }],
    [`/projects/loom/workspaces/${id}`, { kind: "workspace", id }],
    [`/projects/loom/chats/${id}`, { kind: "chat", id }],
    [`/projects/loom/workspaces/${other}/chats/${id}?find=x`, { kind: "chat", id }],
    [`${inCode}file%3Asrc%2Flanding.ts`, file("src/landing.ts")],
    [`${inCode}file:src/landing.ts&lines=L40-L52`, file("src/landing.ts", [40, 52])],
    [`${inCode}markdown%3AREADME.md&chat=${id}`, file("README.md")],
    [`/projects/loom/workspaces/${id}/code?tab=image:logo.svg`, file("logo.svg")],
    // Neither is one file as it is.
    [`${inCode}diff%3Asrc%2Flanding.ts`, null],
    ["/projects/loom/code", null],
    [`/projects/loom/pages/${id}`, null],
    [`/projects/loom/workspaces/${id}/changes`, null],
    ["/projects/loom", null],
    ["/workspaces/new", null],
    [`https://loom.example/pages/${id}`, null],
    [`//loom.example/pages/${id}`, null],
    [`/\\loom.example/pages/${id}`, null],
    [`pages/${id}`, null],
    ["", null],
  ];
  expect(table.map(([address]) => [address, linkTargetAt(address)])).toEqual(table);
});

test("no address leads out of a Project's folder", () => {
  const files = "/projects/loom/files";
  for (const address of [
    `${files}/../../secrets`,
    `${files}/%2e%2e/%2e%2e/secrets`,
    `${files}/..%2f..%2fsecrets`,
    `${files}/src%2f..%2f..%2fsecrets`,
    `${files}/..%5c..%5csecrets`,
    `${files}//etc/passwd`,
    `${files}/%2fetc/passwd`,
    `${files}/a%00.ts`,
    `${files}/%ff`,
    `${files}/`,
    "/projects/loom/code?tab=file:../../secrets",
    "/projects/loom/code?tab=file:/etc/passwd",
    "/projects/LOOM/files/src/a.ts",
    "/projects/..%2frelay/files/src/a.ts",
  ]) {
    expect([address, linkTargetAt(address)]).toEqual([address, null]);
  }
});

test("lines that are none leave the whole file", () => {
  for (const lines of ["", "#top", "#L0", "#L9-L3", "#L1.5", "#40"]) {
    expect(linkTargetAt(`/projects/loom/files/a.ts${lines}`)).toEqual(file("a.ts"));
  }
});

test("a file goes by its own name, with its lines", () => {
  const table: [to: { path: string; lines: { from: number; to: number } | null }, name: string][] =
    [
      [{ path: "server/workspaces/landing.ts", lines: null }, "landing.ts"],
      [{ path: "server/workspaces/landing.ts", lines: { from: 40, to: 52 } }, "landing.ts:40–52"],
      [{ path: "Makefile", lines: { from: 7, to: 7 } }, "Makefile:7"],
    ];
  expect(table.map(([to]) => [to, linkedFileName(to)])).toEqual(table);
});
