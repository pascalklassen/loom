import { expect, test } from "vitest";
import { titleIn } from "./title-in.ts";

const page = (head: string) => Buffer.from(`<!doctype html><html><head>${head}</head>`);

test.each([
  ["as it stands", "<title>Sowing beans</title>", "Sowing beans"],
  [
    "over lines, with its signs written out",
    "<title lang=en>\n Beans &amp; peas\n&ndash; 5&#39;s</title>",
    "Beans & peas – 5's",
  ],
  [
    "not a picture's, a comment's or a script's",
    "<!-- <title>No</title> --><script>'<title>No</title>'</script><svg><title>No</title></svg><title>Yes</title>",
    "Yes",
  ],
  ["without signs nobody sees", "<title>Be\u202eans\u0000 here</title>", "Be ans here"],
])("a title is read %s", (_how, head, title) => {
  expect(titleIn(page(head), "text/html")).toBe(title);
});

test("there may be none", () => {
  expect(titleIn(page("<title> </title>"), "text/html")).toBeNull();
  expect(titleIn(page("<h1>Beans</h1>"), "text/html")).toBeNull();
});

const latin = (head: string) => Buffer.from(head, "latin1");

test("its letters are read as the website says", () => {
  expect(titleIn(latin("<title>Gärten</title>"), "text/html; charset=ISO-8859-1")).toBe("Gärten");
  expect(titleIn(latin('<meta charset="windows-1252"><title>Gärten</title>'), "text/html")).toBe(
    "Gärten",
  );
  expect(titleIn(page('<meta charset="klingon"><title>Gärten</title>'), "text/html")).toBe(
    "Gärten",
  );
});

test("a long one is cut, and no sign in two", () => {
  const cut = titleIn(page(`<title>${"a".repeat(298)}🫘🫘</title>`), "text/html")!;
  expect(cut).toBe(`${"a".repeat(298)}…`);
});
