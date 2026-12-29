// Which addresses a link takes: as tables of what is typed or pasted, and what
// comes of it.

import type { LinkTarget } from "@loom/contract";
import { expect, test } from "vitest";
import { loomAddressed, typedAddress } from "./web-address.ts";

test("a typed address is written out, and what is none is refused", () => {
  const table: [typed: string, address: string | null][] = [
    ["https://garden.example/beans", "https://garden.example/beans"],
    ["  http://garden.example ", "http://garden.example/"],
    ["garden.example", "https://garden.example/"],
    ["garden.example/beans?in=may#top", "https://garden.example/beans?in=may#top"],
    ["www.garden.example:8080/beans", "https://www.garden.example:8080/beans"],
    ["anna@garden.example", "mailto:anna@garden.example"],
    ["mailto:anna@garden.example", "mailto:anna@garden.example"],
    ["tel:+4930123", "tel:+4930123"],
    ["", null],
    ["beans", null],
    ["beans by the fence.", null],
    ["2.5", null],
    ["/settings", null],
    ["javascript:alert(1)", null],
    [" java\nscript:alert(1)", null],
    ["data:text/html,hello", null],
    ["file:///etc/passwd", null],
  ];
  expect(table.map(([typed]) => [typed, typedAddress(typed)])).toEqual(table);
});

test("an address of Loom's gives what it leads to, wherever that Loom stands", () => {
  const id = "9a000000-0000-4000-8000-000000000001";
  const page = { kind: "page", id } as const;
  const table: [address: string, to: LinkTarget | null][] = [
    [`http://localhost:4010/pages/${id}`, page],
    [`https://loom.tail1234.ts.net/pages/${id}`, page],
    [`http://localhost:4010/pages/${id.toUpperCase()}/?history=all#top`, page],
    [`http://localhost:4010/projects/loom/workspaces/${id}`, { kind: "workspace", id }],
    [`https://loom.tail1234.ts.net/projects/loom/chats/${id}`, { kind: "chat", id }],
    [
      "http://localhost:4010/projects/loom/code?tab=file%3Asrc%2Flanding.ts&lines=L40-L52",
      {
        kind: "file",
        projectId: "loom",
        path: "src/landing.ts",
        lines: { from: 40, to: 52 },
      },
    ],
    ["http://localhost:4010/pages/beans", null],
    [`http://localhost:4010/projects/${id}`, null],
    [`http://localhost:4010/pages/${id}/more`, null],
    ["http://localhost:4010//pages/x", null],
    [`mailto:/pages/${id}`, null],
    [`/pages/${id}`, null],
    ["", null],
  ];
  expect(table.map(([address]) => [address, loomAddressed(address)])).toEqual(table);
});
