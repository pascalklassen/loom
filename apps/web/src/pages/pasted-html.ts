// What is pasted, made ready for a Page: its shape stays, and what a Page has no
// place for goes. All of it is read in documents that no window shows, where a
// browser runs and fetches nothing, and no picture, frame or style leaves here, so
// what is pasted never makes the browser ask another website for anything. A picture
// becomes a link to it, which fetching-pictures.ts has Loom's server follow.

import type { LinkTarget } from "@loom/contract";
import { t } from "@loom/language";
import {
  equationAttribute,
  equationsIn,
  lineBreakAttribute,
  linkAttributes,
  loomAddressed,
  webAddress,
  type EquationInText,
} from "@loom/pages";
import { isValidElement, type ReactNode } from "react";
import markdown from "react-markdown";
import remarkGfm from "remark-gfm";

const read = (html: string): HTMLElement => new DOMParser().parseFromString(html, "text/html").body;

/** Whether Loom has what an address leads to. */
type Has = (to: LinkTarget) => boolean;

/** A picture on a website, and the link that stands for it in what is pasted. */
export interface PastedPicture {
  href: string;
  /** What the link says: what the picture shows, or "Picture". */
  words: string;
  /** Whether the website says what it shows. */
  isNamed: boolean;
  /** How large it is there, in pixels, or a guess when that isn't said. */
  width: number;
  height: number;
}

/**
 * Pasted HTML as a Page can take it. The kinds of block themselves drop fonts and
 * colours. The pictures that became links are added to `pictures`, in their order.
 */
export function cleaned(html: string, has: Has, pictures: PastedPicture[] = []): string {
  const body = read(html);
  clean(body, has, pictures);
  return body.innerHTML;
}

/** The same as lines alone, for a cell, which holds nothing else, or with `lists` for a quote or a callout. */
export function cleanedToLines(html: string, has: Has, { lists }: { lists: boolean }): string {
  const body = read(html);
  clean(body, has, []);
  for (const own of body.querySelectorAll("[data-embed]")) own.removeAttribute("data-embed");
  // No picture stands in a line, so its name does.
  for (const own of body.querySelectorAll("[data-attachment]")) {
    renamed(own, "p").textContent = own.getAttribute("alt") || own.getAttribute("data-name");
  }
  for (const own of body.querySelectorAll(`div[${equationAttribute}]`)) {
    own.replaceWith(equationOf(body.ownerDocument, own.getAttribute(equationAttribute)!, false));
  }
  body.replaceChildren(...linesIn(body, lists));
  return body.innerHTML;
}

/** The words of HTML, a line for each of its lines. */
export function wordsOf(html: string): string {
  const body = read(html);
  for (const each of body.querySelectorAll(nothingToRead)) each.remove();
  for (const each of body.querySelectorAll(ownBreak)) each.removeAttribute(lineBreakAttribute);
  return linesIn(body)
    .map((line) => line.textContent.trim())
    .join("\n");
}

/** Whether this is one table and nothing else. */
export function isTable(html: string): boolean {
  const { children } = read(html);
  return children.length === 1 && children[0]!.localName === "table";
}

/** Whether this is one picture and nothing else, as "Copy image" in a browser gives it. */
export function isPictureAlone(html: string): boolean {
  const body = read(html);
  return body.textContent.trim() === "" && body.querySelectorAll("img").length === 1;
}

export function codeHtml(code: string, language: string): string {
  const { ownerDocument: doc } = read("");
  const block = doc.createElement("pre");
  block.className = `language-${language}`;
  block.append(codeOf(doc, code, block.className));
  return block.outerHTML;
}

// ---------------------------------------------------------------- Markdown

/** What makes a block, a link or a look in Markdown; a stray star or underscore doesn't count. */
const markdownSigns = [
  /^#{1,6} \S/m,
  /^\s*(?:[-*+]|\d{1,9}[.)]) +\S/m,
  /^> ?\S/m,
  /^(?:```|~~~)/m,
  /^(?:-{3,}|\*{3,}|_{3,})$/m,
  /^\|?.+\|.*\n\|?(?: *:?-+:? *\|)+/m,
  /\[[^\]\n]+\]\([^)\s]+\)/,
  /(\*\*|~~|==)(?=[^\s=])[^\n]*?\S\1/,
  /(?<!`)`[^`\n]+`(?!`)/,
];
/** What is surely no price and no name of a variable: "$n$", "$x^2$". */
const isSurely = ({ tex, inBlock }: EquationInText): boolean =>
  inBlock || /^\p{L}$|[\\^_=+*{}<>]/u.test(tex);
export function isMarkdown(text: string): boolean {
  const lines = text.replaceAll("\r\n", "\n");
  return markdownSigns.some((sign) => sign.test(lines)) || [...equationsIn(lines)].some(isSurely);
}

/** Stands for "\\=", which is no sign of a highlight. No text has it: it is no character. */
const plainSign = "\ufdd0";
/** Around the number of an equation, for the same reason, as long as the Markdown is read. */
const equationSign = "\ufdd1";
/** Code in Markdown, in which nothing is an equation. */
const inCode = /(^|\n) {0,3}(```|~~~)[^]*?(?:\n {0,3}\2|$)|(?<!`)(`+)(?!`)[^]*?[^`]\3(?!`)/;

export function markdownHtml(text: string): string {
  const body = read("");
  const equations: EquationInText[] = [];
  const children = withoutEquations(text.replaceAll("\r\n", "\n"), equations).replaceAll(
    "\\=",
    plainSign,
  );
  body.append(...drawnIn(body.ownerDocument, markdown({ children, remarkPlugins: [remarkGfm] })));
  highlight(body);
  return body.innerHTML.replaceAll(/\ufdd1(\d+)\ufdd1/g, (_all, at: string) => {
    const { tex = "", inBlock = false } = equations[Number(at)] ?? {};
    return equationOf(body.ownerDocument, tex, inBlock).outerHTML;
  });
}

/** The Markdown with a number for each equation, which its signs would else be read in. */
function withoutEquations(text: string, equations: EquationInText[]): string {
  const code = inCode.exec(text);
  const words = code ? text.slice(0, code.index) : text;
  let written = "";
  let at = 0;
  for (const equation of equationsIn(words)) {
    equations.push(equation);
    written += `${words.slice(at, equation.at)}${equationSign}${equations.length - 1}${equationSign}`;
    at = equation.end;
  }
  written += words.slice(at);
  if (!code) return written;
  const after = text.slice(code.index + code[0].length);
  return `${written}${code[0]}${withoutEquations(after, equations)}`;
}

function equationOf(doc: Document, tex: string, inBlock: boolean): Element {
  const element = doc.createElement(inBlock ? "div" : "span");
  element.setAttribute(equationAttribute, tex);
  element.textContent = tex;
  return element;
}

/** What stands between two "==" in a line becomes a highlight, with the looks and links in it. */
function highlight(line: Element): void {
  const isCode = line.matches("code, pre");
  const words = () => [...line.childNodes].filter((node) => node instanceof Text);
  let from = 0;
  for (let start = isCode ? undefined : words()[0]; start; start = words()[from]) {
    const at = start.data.search(/==(?![\s=])/);
    const [end, until] = at < 0 ? [] : endOf(words().slice(from), at + 2);
    if (!end || until === undefined) {
      from += 1;
      continue;
    }
    const range = line.ownerDocument.createRange();
    range.setStart(start, at);
    range.setEnd(end, until + 2);
    const mark = line.ownerDocument.createElement("mark");
    mark.append(range.extractContents());
    range.insertNode(mark);
    (mark.firstChild as Text).deleteData(0, 2);
    const last = mark.lastChild as Text;
    last.deleteData(last.length - 2, 2);
    from = words().findIndex((node) => mark.compareDocumentPosition(node) & 4);
  }
  for (const node of words()) node.data = node.data.replaceAll(plainSign, isCode ? "\\=" : "=");
  for (const inside of line.children) highlight(inside);
}

/** Where a highlight ends that starts in the first of these before `after`. */
function endOf(words: readonly Text[], after: number): [Text, number] | [] {
  for (const [index, node] of words.entries()) {
    const start = index === 0 ? after : 0;
    const found = /(?<!\s)==/.exec(node.data.slice(start));
    if (found) return [node, start + found.index];
  }
  return [];
}

const attributes = {
  className: "class",
  href: "href",
  src: "src",
  alt: "alt",
  type: "type",
  start: "start",
};

function ownBreakIn(doc: Document): Element {
  const lineBreak = doc.createElement("br");
  lineBreak.setAttribute(lineBreakAttribute, "");
  return lineBreak;
}

/** React's elements as those of a document that isn't shown. */
function drawnIn(doc: Document, node: ReactNode): (Element | string)[] {
  // The one tag that Loom's own Markdown has among words.
  if (typeof node === "string" && /^<br\s*\/?>$/i.test(node)) return [ownBreakIn(doc)];
  if (typeof node === "string" || typeof node === "number") return [String(node)];
  if (Array.isArray(node)) return node.flatMap((each) => drawnIn(doc, each));
  if (!isValidElement<Record<string, unknown> & { children?: ReactNode }>(node)) return [];
  const { children, ...props } = node.props;
  const inside =
    node.type === "code" && typeof children === "string" ? [children] : drawnIn(doc, children);
  if (typeof node.type !== "string") return inside;
  if (node.type === "br") return [ownBreakIn(doc)];
  const element = doc.createElement(node.type);
  for (const [prop, name] of Object.entries(attributes)) {
    if (props[prop] !== undefined) element.setAttribute(name, String(props[prop]));
  }
  if (props["checked"]) element.setAttribute("checked", "");
  element.append(...inside);
  return [element];
}

// ---------------------------------------------------------------- cleaning

const nothingToRead =
  "script, style, noscript, template, link, meta, base, title, iframe, object, embed, audio, video, canvas, svg, math, button, select, textarea, input:not([type=checkbox])";
/** A link to something in Loom, as a Page keeps it (`linkAttributes`). */
const ownLink = "[data-page], [data-workspace], [data-chat], [data-file]";
/** Another line in the same block, from a Page or from Markdown. */
const ownBreak = `[${lineBreakAttribute}]`;
const headings = "h1, h2, h3, h4, h5, h6";
const blockTags = new Set(
  "address article aside blockquote body caption dd details div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr li main nav ol p pre section summary table tbody td tfoot th thead tr ul".split(
    " ",
  ),
);
const isBlock = (node: Node): boolean => blockTags.has(node.nodeName.toLowerCase());
const isEmpty = (element: Element): boolean => element.textContent.trim() === "";

function clean(body: HTMLElement, has: Has, pictures: PastedPicture[]): void {
  const doc = body.ownerDocument;
  // Copied from a Page: it has its shape already, a cell by itself say.
  const isOwn = body.querySelector("[data-pm-slice]") !== null;
  for (const each of body.querySelectorAll(".katex-display, .katex, math")) toEquation(each, body);
  for (const each of body.querySelectorAll(nothingToRead)) each.remove();
  if (!isOwn) {
    for (const each of body.querySelectorAll("[data-embed]")) each.removeAttribute("data-embed");
    for (const each of body.querySelectorAll("[data-attachment]")) {
      each.removeAttribute("data-attachment");
    }
    for (const each of body.querySelectorAll("[data-view]")) each.removeAttribute("data-view");
  }
  for (const picture of body.querySelectorAll("img:not([data-attachment])")) {
    const linked = toLink(picture as HTMLImageElement);
    if (linked) pictures.push(linked);
  }
  // How heavy a heading is, is the Page's own.
  for (const heading of body.querySelectorAll(`${headings}, th`)) heading.removeAttribute("style");
  // Google Docs wraps all it copies in a <b> that isn't bold.
  for (const plain of body.querySelectorAll("b[style*='font-weight:normal']")) {
    plain.replaceWith(...plain.childNodes);
  }
  for (const code of body.querySelectorAll("pre")) toCode(code, isOwn);
  for (const lineBreak of body.querySelectorAll(`br:not(${ownBreak})`)) splitAt(lineBreak);
  for (const list of body.querySelectorAll("ul")) toChecklist(list);
  // A Page has three sizes, and an item starts with a line.
  for (const heading of body.querySelectorAll("h4, h5, h6")) renamed(heading, "h3");
  for (const heading of body.querySelectorAll("li > :first-child")) {
    if (heading.matches(headings)) renamed(heading, "p");
  }
  if (!isOwn) {
    for (const table of body.querySelectorAll("table")) dissolveLayout(table);
    for (const line of body.querySelectorAll("p")) if (isEmpty(line)) line.remove();
  }
  for (const caption of body.querySelectorAll("caption")) {
    caption.closest("table")!.before(...linesIn(caption));
    caption.remove();
  }
  // Its icon is in the callout's own attribute too.
  for (const icon of body.querySelectorAll("[data-callout] > span")) icon.remove();
  for (const lines of body.querySelectorAll("td, th, blockquote, [data-callout] > div")) {
    lines.replaceChildren(...linesIn(lines, !lines.matches("td, th")));
  }
  for (const link of body.querySelectorAll("a:not([data-attachment])")) {
    if (!link.matches(ownLink)) {
      const to = loomAddressed(link.getAttribute("href"));
      for (const [name, value] of Object.entries(to && has(to) ? linkAttributes(to) : {})) {
        link.setAttribute(name, value);
      }
    }
    if (link.matches(ownLink)) {
      // It says the name of what it leads to, whatever words it had. In one piece, as it is one thing.
      link.textContent = link.textContent.trim() || t("pages.link.name");
      continue;
    }
    const href = webAddress(link.getAttribute("href"));
    if (href === null) link.replaceWith(...link.childNodes);
    else link.setAttribute("href", href);
  }
  doc.normalize();
}

/** An equation that a website draws, with KaTeX or in MathML, where it says the TeX it is made of. */
function toEquation(drawn: Element, body: HTMLElement): void {
  // It was in one that is an equation by now.
  if (!body.contains(drawn)) return;
  const tex =
    drawn.querySelector("annotation[encoding='application/x-tex']")?.textContent ??
    drawn.getAttribute("alttext");
  if (!tex?.trim()) return;
  const inBlock = drawn.matches(".katex-display, [display=block]");
  // Wikipedia has a picture beside it, and says of each how large it is.
  const whole = drawn.closest(".mwe-math-element") ?? drawn;
  const said = /^\{\\(?:displaystyle|textstyle) ([^]*)\}$/.exec(tex.trim())?.[1] ?? tex;
  whole.replaceWith(equationOf(body.ownerDocument, said.trim(), inBlock));
}

function renamed(element: Element, tag: string): Element {
  const other = element.ownerDocument.createElement(tag);
  other.append(...element.childNodes);
  element.replaceWith(other);
  return other;
}

/** A picture becomes a link to it, beside the link it was in. An emoji drawn as one is that emoji. */
function toLink(picture: HTMLImageElement): PastedPicture | null {
  const doc = picture.ownerDocument;
  const words = picture.alt.trim();
  const around = picture.closest("a");
  // One that nobody sees only counts who opened a mail.
  const isSeen = ["width", "height"].every((side) => Number(picture.getAttribute(side) ?? 9) > 1);
  const href = webAddress(picture.getAttribute("src"));
  let linked: PastedPicture | null = null;
  if (/^\p{Extended_Pictographic}/u.test(words) && [...words].length < 9) {
    picture.replaceWith(words);
  } else if (!isSeen || href === null) {
    picture.replaceWith(isSeen ? words : "");
  } else {
    const link = doc.createElement("a");
    link.setAttribute("href", href);
    link.append(words || t("pages.attached.picture"));
    linked = {
      href,
      words: words || t("pages.attached.picture"),
      isNamed: words !== "",
      ...sizeOf(picture),
    };
    if (around) {
      around.before(link, " ");
      picture.remove();
    } else picture.replaceWith(" ", link, " ");
  }
  if (around && isEmpty(around)) around.remove();
  return linked;
}

/** As the website draws it, by its attributes or its style. Most pictures lie on their side. */
function sizeOf(picture: HTMLImageElement): Pick<PastedPicture, "width" | "height"> {
  const [width, height] = (["width", "height"] as const).map((side) => {
    const said = /^\s*([\d.]+)(?:px)?\s*$/.exec(
      picture.style[side] || (picture.getAttribute(side) ?? ""),
    );
    return Math.min(Math.round(Number(said?.[1] ?? 0)), 10_000);
  });
  if (width && height) return { width, height };
  if (height) return { width: Math.round((height * 3) / 2), height };
  const wide = width || 640;
  return { width: wide, height: Math.round((wide * 2) / 3) };
}

const codeOf = (doc: Document, code: string, language: string): HTMLElement => {
  const inside = doc.createElement("code");
  inside.className = language;
  inside.append(code);
  return inside;
};

/** Code keeps its letters and its language, whatever coloured it or numbered its lines. */
function toCode(block: Element, isOwn: boolean): void {
  const doc = block.ownerDocument;
  for (const lineBreak of block.querySelectorAll("br")) lineBreak.replaceWith("\n");
  for (const line of block.querySelectorAll("div, p, li")) {
    if (line.nextSibling && !line.textContent.endsWith("\n")) line.append("\n");
  }
  const code = isOwn ? block.textContent : block.textContent.replace(/\r?\n$/, "");
  const language = `${block.className} ${block.firstElementChild?.className ?? ""}`;
  block.replaceChildren(codeOf(doc, code, language));
}

/** A line break of another program starts another line: a Page has a block for each. */
function splitAt(lineBreak: Element): void {
  const doc = lineBreak.ownerDocument;
  const line = lineBreak.closest(`p, ${headings}`);
  let top = lineBreak;
  while (line ? top !== line : !isBlock(top.parentNode!)) top = top.parentElement!;
  const rest = doc.createRange();
  rest.setStartAfter(lineBreak);
  rest.setEndAfter(top);
  const next = top === lineBreak ? null : rest.extractContents();
  // Between words that are in no block of their own, an empty one ends the line.
  if (!line) top.after(doc.createElement("div"));
  if (next) (line ?? top.nextElementSibling!).after(next);
  lineBreak.remove();
}

/** A list with boxes to tick, as GitHub and others write one. */
function toChecklist(list: Element): void {
  const items = [...list.children].filter((each) => each.localName === "li");
  const boxes = items.map((item) => {
    const box = item.querySelector("input");
    return box?.closest("li") === item ? box : null;
  });
  if (boxes.every((box) => box === null)) return;
  list.setAttribute("data-type", "taskList");
  for (const [index, item] of items.entries()) {
    item.setAttribute("data-type", "taskItem");
    item.setAttribute("data-checked", String(boxes[index]?.hasAttribute("checked") ?? false));
    boxes[index]?.remove();
    const inside = item.ownerDocument.createElement("div");
    inside.append(...item.childNodes);
    item.append(inside);
  }
}

/** Mails and old websites use tables to place things: those with others in them, or with one cell. */
function dissolveLayout(table: Element): void {
  const cells = [...table.querySelectorAll("td, th")].filter(
    (cell) => cell.closest("table") === table,
  );
  if (cells.length > 1 && !table.querySelector("table")) return;
  for (const cell of cells) {
    const part = table.ownerDocument.createElement("div");
    part.append(...cell.childNodes);
    table.before(part);
  }
  table.remove();
}

/** All that is in an element as lines, each in a paragraph, with the links in them. With `lists` those stay as they are. */
function linesIn(element: Element, lists = false): Element[] {
  const doc = element.ownerDocument;
  const lines: Element[] = [];
  let line: Element | null = null;
  const write = (text: string, from: Node) => {
    if (!line && text.trim() === "") return;
    if (!line) lines.push((line = doc.createElement("p")));
    let words: Node = doc.createTextNode(text);
    let around = from.parentElement!;
    // Where no block of code can be, code is lines like others.
    if (around.closest("pre")) around = around.closest("pre")!;
    while (around !== element && !isBlock(around)) {
      const copy = around.cloneNode(false);
      copy.appendChild(words);
      words = copy;
      around = around.parentElement!;
    }
    line.append(words);
  };
  const look = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.nodeValue!;
      const isCode = node.parentElement!.closest("pre") !== null;
      for (const [index, part] of (isCode ? text.split("\n") : [text]).entries()) {
        if (index > 0) line = null;
        write(part, node);
      }
      return;
    }
    if ((node as Element).matches?.(ownBreak)) {
      if (!line) lines.push((line = doc.createElement("p")));
      line.append(node.cloneNode());
      return;
    }
    if (lists && (node as Element).matches?.("ul:has(> li), ol:has(> li)")) {
      lines.push(node as Element);
      line = null;
      return;
    }
    const isApart = isBlock(node) || node.nodeName === "BR";
    if (isApart) line = null;
    node.childNodes.forEach(look);
    if (isApart) line = null;
  };
  element.childNodes.forEach(look);
  return lines;
}
