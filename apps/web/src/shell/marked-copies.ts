// What is copied out of Loom with a picture in it, or as nothing but addresses, says so,
// for the paste that follows, in this window or in another: Loom's server never asks a
// website for a picture or a title for text that was its own, since an agent may have
// written the address (docs/adr/0007-agents-see-one-project.md).

import { loomAddressed, webAddress } from "@loom/contract";

/** An element that says nothing. Other programs leave it out. */
const mark = "data-copied-from-loom";
const markHtml = `<span ${mark}=""></span>`;

export const isCopiedFromLoom = (html: string): boolean => html.includes(mark);

/** The addresses of websites this text consists of, one in each line; null when it says anything else. */
export function addressesIn(text: string): string[] | null {
  const lines = text.trim().split(/\s*\n\s*/);
  const all = lines.map((line) => (/^https?:\/\/\S+$/i.test(line) ? webAddress(line) : null));
  return all.includes(null) ? null : (all as string[]);
}

/** The HTML of a text that is nothing but addresses, each a link in a line of its own. */
export function addressesHtml(addresses: readonly string[]): string {
  const box = document.createElement("div");
  for (const address of addresses) {
    const link = document.createElement("a");
    link.setAttribute("href", address);
    link.append(address);
    const line = document.createElement("p");
    line.append(link);
    box.append(line);
  }
  return addresses.length === 1 ? box.firstElementChild!.innerHTML : box.innerHTML;
}

/** The HTML that marks this text as Loom's, where a website could be asked for something in it. */
export function markedText(text: string): string | undefined {
  const addresses = addressesIn(text);
  // One of Loom's own leads to no website.
  if (!addresses || addresses.every((each) => loomAddressed(each) !== null)) return undefined;
  return addressesHtml(addresses).replaceAll("<a ", `<a ${mark}="" `);
}

const hasPicture = (html: string): boolean => /<(?:img|image|picture)\b/i.test(html);

/** Marks what `event` puts on the clipboard, after whatever else had a say in it. */
function markCopy(event: ClipboardEvent): void {
  const data = event.clipboardData;
  if (!data) return;
  if (event.defaultPrevented) {
    const html = data.getData("text/html");
    if (hasPicture(html)) data.setData("text/html", html + markHtml);
    else {
      const marked = markedText(data.getData("text/plain"));
      if (marked) data.setData("text/html", html ? html + markHtml : marked);
    }
    return;
  }
  // The browser copies what is selected itself, once nobody else did.
  const selection = document.getSelection();
  const html = selection ? htmlOf(selection) : "";
  if (!hasPicture(html) && !markedText(selection?.toString() ?? "")) return;
  event.preventDefault();
  data.setData("text/plain", selection!.toString());
  data.setData("text/html", html + markHtml);
}

function htmlOf(selection: Selection): string {
  const box = document.createElement("div");
  for (let index = 0; index < selection.rangeCount; index += 1) {
    box.append(selection.getRangeAt(index).cloneContents());
  }
  // Another program doesn't know where Loom is.
  for (const link of box.querySelectorAll("a")) link.setAttribute("href", link.href);
  for (const picture of box.querySelectorAll("img")) picture.setAttribute("src", picture.src);
  return box.innerHTML;
}

/** From now on. What it returns ends it. */
export function markCopies(): () => void {
  window.addEventListener("copy", markCopy);
  window.addEventListener("cut", markCopy);
  return () => {
    window.removeEventListener("copy", markCopy);
    window.removeEventListener("cut", markCopy);
  };
}
