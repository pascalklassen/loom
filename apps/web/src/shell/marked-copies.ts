// What is copied out of Loom with a picture in it says so, for the paste that follows,
// in this window or in another: Loom's server never fetches a picture for text that was
// its own, since an agent may have written the address
// (docs/adr/0007-agents-see-one-project.md).

/** An element that says nothing. Other programs leave it out. */
const mark = "data-copied-from-loom";
const markHtml = `<span ${mark}=""></span>`;

export const isCopiedFromLoom = (html: string): boolean => html.includes(mark);

const hasPicture = (html: string): boolean => /<(?:img|image|picture)\b/i.test(html);

/** Marks what `event` puts on the clipboard, after whatever else had a say in it. */
function markCopy(event: ClipboardEvent): void {
  const data = event.clipboardData;
  if (!data) return;
  if (event.defaultPrevented) {
    const html = data.getData("text/html");
    if (hasPicture(html)) data.setData("text/html", html + markHtml);
    return;
  }
  // The browser copies what is selected itself, once nobody else did.
  const selection = document.getSelection();
  const html = selection ? htmlOf(selection) : "";
  if (!hasPicture(html)) return;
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
