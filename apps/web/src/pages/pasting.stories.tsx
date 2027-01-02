import { DOMSerializer } from "@tiptap/pm/model";
import { expect, screen, waitFor, within } from "storybook/test";
import { withKeyboardShortcuts } from "../../.storybook/keyboard-shortcuts.tsx";
import type { SampleAttachmentServer } from "../attachments/attachment-samples.ts";
import {
  caretIn,
  paste,
  serverOf,
  textOf,
  writingOn,
  type Canvas,
  type Copied,
  type Loaded,
} from "../../.storybook/page-story.ts";
import preview from "../../.storybook/preview.tsx";
import { settled } from "../../.storybook/settled.ts";
import {
  bullets,
  callout,
  checklist,
  code,
  divider,
  docOf,
  everyBlock,
  heading,
  line,
  linked,
  numbers,
  pageIds,
  quote,
  samplePage,
  table,
  wideColumns,
} from "./page-samples.ts";

// Pasting into a Page, and copying from one. What is pasted keeps its shape, never
// its looks, and nothing in it is fetched.

const meta = preview.meta({ parameters: { layout: "fullscreen" } });

const page = samplePage(pageIds.plan, "Beds for next year", 50);

/** The text the server has, as plain HTML. */
function html(loaded: Loaded): string {
  const { doc } = serverOf(loaded, page.id);
  const box = document.implementation.createHTMLDocument().createElement("div");
  box.append(DOMSerializer.fromSchema(doc.type.schema).serializeFragment(doc.content));
  return box.innerHTML
    .replaceAll(/ (?:aria-level|target|rel)="[^"]*"/g, "")
    .replaceAll("<p></p>", "<p>·</p>");
}
/** A line for each block, for a difference that can be read. */
const lines = (blocks: string) =>
  blocks.split(/(?<=>)(?=<(?:h[1-3]|p|ul|ol|li|pre|table|tr|div|hr|blockquote)\b)/);
const becomes = (loaded: Loaded, ...blocks: string[]) =>
  waitFor(() => expect(lines(html(loaded))).toEqual(lines(blocks.join(""))));

/** What copying the selection puts on the clipboard. */
async function copy(canvas: Canvas): Promise<DataTransfer> {
  const clipboardData = new DataTransfer();
  const event = new ClipboardEvent("copy", { clipboardData, bubbles: true, cancelable: true });
  (await textOf(canvas)).dispatchEvent(event);
  return clipboardData;
}

const click = async (canvas: Canvas, userEvent: { click: (at: Element) => Promise<void> }) =>
  userEvent.click(await textOf(canvas));

// ---------------------------------------------------------------- from a website

const article = `<html><body><!--StartFragment-->
<style>h1 { color: red }</style>
<h1 style="font-family: Papyrus; color: rgb(200, 0, 0); font-size: 44px">Growing beans</h1>
<p style="color: #888; font-size: 11px"><span style="background: yellow">Beans need warmth.</span>
  Read <a href="https://garden.example/frost?after=may" style="color: green" onclick="alert(1)">when the frost ends</a> first.<br>Then sow.</p>
<figure><img src="https://garden.example/beans.jpg" alt="Beans on a fence" width="800"><figcaption>In July</figcaption></figure>
<h2>What you need</h2>
<ul style="list-style: square"><li><font color="green">Poles</font><ul><li>Two metres long</li></ul></li><li>Seeds</li></ul>
<ol><li>Dig</li><li>Water</li></ol>
<table border="1" bgcolor="#eee"><thead><tr><th>Kind</th><th>Sown</th></tr></thead>
<tbody><tr><td align="right"><b>Runner</b></td><td>In May<br>or June</td></tr></tbody></table>
<pre><code class="language-js"><span style="color: red">sow</span>("beans");
water();
</code></pre>
<blockquote><div>Plant peas early.</div><div>Beans late.</div></blockquote>
<!--EndFragment--></body></html>`;

/** Its headings, lists, links and tables stay, in the Page's own look; a picture is a link to it. */
export const FromAWebsite = meta.story({
  ...writingOn(page),
  play: async ({ canvas, loaded, userEvent }) => {
    await click(canvas, userEvent);
    await paste(canvas, { "text/html": article, "text/plain": "Growing beans …" });
    await becomes(
      loaded,
      "<h1>Growing beans</h1>",
      '<p>Beans need warmth. Read <a href="https://garden.example/frost?after=may">when the frost ends</a> first.</p>',
      "<p>Then sow.</p>",
      '<p><a href="https://garden.example/beans.jpg">Beans on a fence</a></p>',
      "<p>In July</p>",
      "<h2>What you need</h2>",
      "<ul><li><p>Poles</p><ul><li><p>Two metres long</p></li></ul></li><li><p>Seeds</p></li></ul>",
      "<ol><li><p>Dig</p></li><li><p>Water</p></li></ol>",
      "<table><tbody><tr><th><p>Kind</p></th><th><p>Sown</p></th></tr>",
      "<tr><td><p><strong>Runner</strong></p></td><td><p>In May</p><p>or June</p></td></tr></tbody></table>",
      '<pre><code class="language-js">sow("beans");\nwater();</code></pre>',
      "<blockquote><p>Plant peas early.</p><p>Beans late.</p></blockquote>",
    );
    const title = within(await textOf(canvas)).getByRole("heading", { name: "Growing beans" });
    const { fontFamily, fontSize } = getComputedStyle(title);
    await expect(fontFamily).toMatch(/^"?Inter/);
    await expect(fontSize).toBe("28px");
  },
});

/** On a phone. */
export const FromAWebsiteOnAPhone = meta.story({
  ...writingOn(page),
  globals: { viewport: { value: "phone" } },
  play: async ({ canvas, userEvent }) => {
    await click(canvas, userEvent);
    // It takes room from the text, which scrolls by what is left.
    await canvas.findByRole("toolbar", { name: "Writing" });
    await paste(canvas, { "text/html": article });
    await within(await textOf(canvas)).findByRole("heading", { name: "Growing beans" });
    const main = canvas.getByRole("main");
    // How far it has scrolled by now goes by what came first, the text or the keyboard's row.
    await settled();
    main.scrollTop = 0;
    await expect(main.scrollWidth).toBe(main.clientWidth);
  },
});

/** What other programs write as HTML, each in its own way. */
export const FromElsewhere = meta.story({
  ...writingOn(page),
  play: async ({ canvas, loaded, userEvent, step }) => {
    const pasted = async (from: string, copied: string, ...blocks: string[]) =>
      step(from, async () => {
        await click(canvas, userEvent);
        await userEvent.keyboard("{Control>}a{/Control}{Backspace}{Backspace}");
        await becomes(loaded, "<p>·</p>");
        await paste(canvas, { "text/html": copied });
        await becomes(loaded, ...blocks);
      });
    await pasted(
      "A checklist from GitHub",
      '<ul class="contains-task-list"><li class="task-list-item"><input type="checkbox" checked disabled> Dig<div><ul><li>Deep</li></ul></div></li><li class="task-list-item"><input type="checkbox"> Water</li></ul>',
      '<ul data-type="taskList"><li data-checked="true" data-type="taskItem"><label><input type="checkbox" checked="checked"><span></span></label><div><p>Dig</p><ul><li><p>Deep</p></li></ul></div></li>',
      '<li data-checked="false" data-type="taskItem"><label><input type="checkbox"><span></span></label><div><p>Water</p></div></li></ul>',
    );
    await pasted(
      "Google Docs, with its blank lines",
      '<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1"><h1 dir="ltr"><span style="font-size:20pt">Beans</span></h1><br><p dir="ltr"><span>One</span></p><p>&nbsp;</p><p><span>Two</span></p></b>',
      "<h1>Beans</h1>",
      "<p>One</p>",
      "<p>Two</p>",
    );
    await pasted(
      "A mail laid out in tables",
      '<table><tr><td><table><tr><td><font face="Arial">Dear gardener,</font><br><br>the beans are <span style="font-size:9px">here</span>.</td></tr></table></td><td><img src="https://garden.example/seen.gif" width="1" height="1"></td></tr></table>',
      "<p>Dear gardener,</p>",
      "<p>the beans are here.</p>",
    );
    await pasted(
      "Smaller headings, and one in an item",
      "<h2>Beds</h2><h5>By the fence</h5><ol start='3'><li><h4>Beans</h4><p>Two rows</p></li></ol>",
      "<h2>Beds</h2>",
      "<h3>By the fence</h3>",
      '<ol start="3"><li><p>Beans</p><p>Two rows</p></li></ol>',
    );
    await pasted(
      "Pictures: in a link, an emoji, one without an address",
      '<p>Look <a href="https://garden.example/beans"><img src="https://garden.example/small.jpg">The beans</a> <img src="https://garden.example/1f331.png" alt="🌱"> <img src="data:image/png;base64,AAAA" alt="a drawing"></p>',
      '<p>Look <a href="https://garden.example/small.jpg">Picture</a> <a href="https://garden.example/beans">The beans</a> 🌱 a drawing</p>',
    );
    await pasted(
      "A list and code in a cell, and a caption",
      "<table><caption>Beds</caption><tr><td><ul><li>Beans</li><li>Peas</li></ul></td><td colspan='2'><pre>a\nb</pre></td></tr></table>",
      "<p>Beds</p>",
      '<table><tbody><tr><td><p>Beans</p><p>Peas</p></td><td colspan="2"><p>a</p><p>b</p></td></tr></tbody></table>',
    );
    await pasted(
      "Code with a block for each line",
      "<pre class='lang-py'><div>def sow():</div><div>    pass</div></pre>",
      '<pre><code class="language-py">def sow():\n    pass</code></pre>',
    );
  },
});

/** Links that could run something, or lead into Loom or to a file, stay as plain words. */
export const LinksThatAreNoLinks = meta.story({
  ...writingOn(page),
  play: async ({ canvas, loaded, userEvent }) => {
    await click(canvas, userEvent);
    const addresses = [
      "javascript:alert(1)",
      "JaVaScRiPt:alert(1)",
      " java&#10;script:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      "file:///etc/passwd",
      "blob:https://garden.example/1",
      "/settings",
      "#beans",
    ];
    await paste(canvas, {
      "text/html": `<p>${addresses.map((href) => `<a href='${href}'>no</a>`).join(" ")} <a href="mailto:beans@garden.example">yes</a></p>`,
    });
    await becomes(
      loaded,
      `<p>${addresses.map(() => "no").join(" ")} <a href="mailto:beans@garden.example">yes</a></p>`,
    );
    await paste(canvas, {
      "text/plain": "- [run](javascript:alert(1))\n- [go](https://garden.example)",
    });
    await waitFor(() => expect(html(loaded)).toContain(">go</a>"));
    const links = within(await textOf(canvas)).getAllByRole<HTMLAnchorElement>("link");
    await expect(links.map(({ protocol }) => protocol)).toEqual(["mailto:", "https:"]);
    for (const { target, rel } of links) {
      // What opens can't reach back into Loom.
      await expect([target, rel]).toEqual(["_blank", "noopener noreferrer"]);
    }
  },
});

/** Everything in HTML that makes a browser fetch something. */
const fetching = (from: string) => `
<link rel="stylesheet" href="${from}/link.css"><link rel="preload" as="image" href="${from}/preload.png">
<style>@import url("${from}/import.css"); @font-face { font-family: F; src: url("${from}/font.woff2") }
  p { font-family: F; background: url("${from}/style.png") }</style>
<base href="${from}/base/">
<p style="background-image: url('${from}/inline.png')">Beans <img src="${from}/img.png" srcset="${from}/set.png 2x" onerror="fetch('${from}/onerror').catch(() => {})"></p>
<picture><source srcset="${from}/source.png"><img src="${from}/picture.png" loading="eager"></picture>
<video src="${from}/video.mp4" poster="${from}/poster.png" autoplay></video><audio src="${from}/audio.mp3" preload="auto"></audio>
<iframe src="${from}/frame.html"></iframe><object data="${from}/object.svg"></object><embed src="${from}/embed.svg">
<svg width="9" height="9"><image href="${from}/svg.png" width="9" height="9"/><use href="${from}/use.svg#a"/></svg>
<input type="image" src="${from}/input.png"><table background="${from}/table.png"><tr><td background="${from}/cell.png">a</td><td>b</td></tr></table>
<script src="${from}/script.js"></script><script>fetch("${from}/inline-script").catch(() => {})</script>
<noscript><img src="${from}/noscript.png"></noscript><template><img src="${from}/template.png"></template>`;

/**
 * Pasted HTML never makes the browser ask another website for anything: not while
 * it is read, and not by what comes of it. At the end the same HTML is shown as a
 * careless editor would, so that the test is known to notice a request.
 */
export const NothingIsFetched = meta.story({
  ...writingOn(page),
  play: async ({ canvas, canvasElement, loaded, userEvent, step }) => {
    const asked: string[] = [];
    const observer = new PerformanceObserver((list) =>
      asked.push(...list.getEntries().map(({ name }) => name)),
    );
    observer.observe({ type: "resource" });
    const askedOf = (from: string) =>
      asked
        .concat(observer.takeRecords().map(({ name }) => name))
        .filter((name) => name.startsWith(from));
    try {
      await click(canvas, userEvent);
      const from = "https://pasted.example.invalid";
      await step("Pasted, in the text, in a cell and as Markdown", async () => {
        await paste(canvas, { "text/html": fetching(from) });
        await waitFor(() =>
          expect(html(loaded)).toContain(`<a href="${from}/img.png">Picture</a>`),
        );
        caretIn(within(await textOf(canvas)).getByText("b"), 1);
        await paste(canvas, { "text/html": fetching(from) });
        await paste(canvas, { "text/plain": `# Beans\n\n![in a row](${from}/markdown.png)` });
        await waitFor(() => expect(html(loaded)).toContain(">in a row</a>"));
        // Copied from another editor of this kind, which knows pictures.
        await paste(canvas, {
          "text/html": `<p data-pm-slice="0 0 []">Peas<img src="${from}/slice.png"></p>`,
        });
        await waitFor(() => expect(html(loaded)).toContain(`${from}/slice.png`));
      });
      await step("Pasted while a word is being composed", async () => {
        const text = await textOf(canvas);
        text.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
        const event = await paste(canvas, { "text/html": fetching(from) });
        // Or the browser would put the HTML in by itself.
        await expect(event.defaultPrevented).toBe(true);
        text.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
      });
      await step("Dropped, on a line and where there is none", async () => {
        const text = await textOf(canvas);
        const beans = within(text).getAllByText("Beans")[0]!.getBoundingClientRect();
        for (const [clientX, clientY] of [
          [beans.left + 4, beans.top + 4],
          [-50, -50],
        ]) {
          const dataTransfer = new DataTransfer();
          dataTransfer.setData("text/html", fetching(`${from}/dropped`));
          const init = { dataTransfer, clientX, clientY, bubbles: true, cancelable: true };
          const event = new DragEvent("drop", init);
          text.dispatchEvent(event);
          await expect(event.defaultPrevented).toBe(true);
        }
        await waitFor(() => expect(html(loaded)).toContain(`${from}/dropped/img.png`));
      });
      await step("The same HTML, shown, does fetch, and is noticed", async () => {
        const careless = "https://careless.example.invalid";
        const shown = canvasElement.ownerDocument.createElement("div");
        shown.innerHTML = fetching(careless);
        await waitFor(() => expect(askedOf(careless).length).toBeGreaterThan(3));
        shown.remove();
      });
      await expect(askedOf("https://pasted")).toEqual([]);
      // Loom's server was asked instead, for what the HTML of a website had in the text itself.
      const { fetched } = loaded.attachments as SampleAttachmentServer;
      await expect(new Set(fetched)).toEqual(
        new Set(["img", "picture"].map((name) => `${from}/${name}.png`)),
      );
      await expect(
        (await textOf(canvas)).querySelector("img, picture, svg image, iframe, video"),
      ).toBeNull();
    } finally {
      observer.disconnect();
    }
  },
});

// ---------------------------------------------------------------- text and Markdown

const markdown = `# Growing beans

Beans need *warmth*. Read [the guide](https://garden.example/guide).
It is short.

- Poles
  - Two metres long
- [ ] Seeds

1. Dig
2. Water

> Plant peas early.

| Kind | Sown |
| --- | ---: |
| Runner | In May |

\`\`\`ts
const beans = 2;

sow(beans);
\`\`\`

---
![The fence](https://garden.example/fence.jpg)
`;

/** Markdown becomes blocks. */
export const Markdown = meta.story({
  ...writingOn(page),
  play: async ({ canvas, loaded, userEvent }) => {
    await click(canvas, userEvent);
    await paste(canvas, { "text/plain": markdown.replaceAll("\n", "\r\n") });
    await becomes(
      loaded,
      "<h1>Growing beans</h1>",
      '<p>Beans need <em>warmth</em>. Read <a href="https://garden.example/guide">the guide</a>. It is short.</p>',
      '<ul data-type="taskList"><li data-checked="false" data-type="taskItem"><label><input type="checkbox"><span></span></label><div><p>Poles</p><ul><li><p>Two metres long</p></li></ul></div></li>',
      '<li data-checked="false" data-type="taskItem"><label><input type="checkbox"><span></span></label><div><p>Seeds</p></div></li></ul>',
      "<ol><li><p>Dig</p></li><li><p>Water</p></li></ol>",
      "<blockquote><p>Plant peas early.</p></blockquote>",
      "<table><tbody><tr><th><p>Kind</p></th><th><p>Sown</p></th></tr><tr><td><p>Runner</p></td><td><p>In May</p></td></tr></tbody></table>",
      '<pre><code class="language-ts">const beans = 2;\n\nsow(beans);</code></pre>',
      "<hr>",
      '<p><a href="https://garden.example/fence.jpg">The fence</a></p>',
    );
  },
});

/** Text without signs is lines, as it is; an address by itself is a link. Neither opens the list of blocks. */
export const PlainText = meta.story({
  ...writingOn(page),
  play: async ({ canvas, loaded, userEvent }) => {
    await click(canvas, userEvent);
    await paste(canvas, {
      "text/plain": "2 * 3 * 4 = 24, or a_b_c\nBeans #1 and/or <b>peas</b>\n\nLast",
    });
    await userEvent.keyboard("{Enter}");
    await paste(canvas, { "text/plain": "https://garden.example/beans?a=1&b=2" });
    await userEvent.keyboard("{Enter}");
    await paste(canvas, { "text/plain": "/" });
    await expect(screen.queryByRole("listbox")).toBeNull();
    await becomes(
      loaded,
      "<p>2 * 3 * 4 = 24, or a_b_c</p>",
      "<p>Beans #1 and/or &lt;b&gt;peas&lt;/b&gt;</p>",
      "<p>Last</p>",
      '<p><a href="https://garden.example/beans?a=1&amp;b=2">https://garden.example/beans?a=1&amp;b=2</a></p>',
      "<p>/</p>",
    );
  },
});

/** Ctrl+Shift+V pastes only the words, whatever came with them. */
export const OnlyTheWords = meta.story({
  ...writingOn(page),
  play: async ({ canvas, loaded, userEvent }) => {
    await click(canvas, userEvent);
    await userEvent.keyboard("{Control>}{Shift>}v{/Shift}{/Control}");
    await paste(canvas, {
      "text/html": '<h1>Beans</h1><ul><li><a href="https://garden.example">Peas</a></li></ul>',
      "text/plain": "# Beans\n- Peas",
    });
    await becomes(loaded, "<p># Beans</p>", "<p>- Peas</p>");
    // The next one is an ordinary one again.
    await paste(canvas, {
      "text/html": "&nbsp;and <a href='https://garden.example/mint'>mint</a>",
    });
    await becomes(
      loaded,
      "<p># Beans</p>",
      '<p>- Peas&nbsp;and <a href="https://garden.example/mint">mint</a></p>',
    );
  },
});

const fromCode = (mode: string, text: string): Copied => ({
  "text/html": `<div style="font-family: Consolas; white-space: pre">${text}</div>`,
  "text/plain": text,
  "vscode-editor-data": JSON.stringify({ version: 1, mode }),
});

/** Lines copied in a code editor are code, in their language; a word of it goes into the sentence. */
export const FromACodeEditor = meta.story({
  ...writingOn(page),
  play: async ({ canvas, loaded, userEvent }) => {
    await click(canvas, userEvent);
    await userEvent.keyboard("It is ");
    await paste(canvas, fromCode("typescript", "sow()"));
    await userEvent.keyboard(".{Enter}");
    await paste(canvas, fromCode("typescriptreact", "<Bed>\n  <Beans />\n</Bed>"));
    await becomes(
      loaded,
      "<p>It is sow().</p>",
      '<pre><code class="language-typescriptreact">&lt;Bed&gt;\n  &lt;Beans /&gt;\n&lt;/Bed&gt;</code></pre>',
    );
    await expect(canvas.getByRole("button", { name: "Language: TSX" })).toBeVisible();
    // In code, all that is pasted is code.
    await paste(canvas, {
      "text/html": "<h1>Beans</h1><p>Peas</p>",
      "text/plain": "# Beans\n- Peas",
    });
    await waitFor(() => expect(html(loaded)).toContain("&lt;/Bed&gt;# Beans\n- Peas</code>"));
  },
});

/** A cell takes the lines of what is pasted, a quote and a callout its lists too, and all stay whole. */
export const IntoACell = meta.story({
  ...writingOn(
    page,
    docOf(table(["Bed"], ["Beans"]), quote("Quoted"), callout("💡", "Called out"), line("End")),
  ),
  play: async ({ canvas, loaded }) => {
    const copied: Copied = {
      "text/html":
        '<h2>Peas</h2><ul><li>One</li><li><a href="https://garden.example/two">Two</a></li></ul>',
    };
    const pasteAt = async (words: string) => {
      caretIn(await within(await textOf(canvas)).findByText(words), words.length);
      await paste(canvas, copied);
    };
    await pasteAt("Beans");
    await pasteAt("Quoted");
    await pasteAt("Called out");
    const two = '<p>One</p><p><a href="https://garden.example/two">Two</a></p>';
    const list =
      '<ul><li><p>One</p></li><li><p><a href="https://garden.example/two">Two</a></p></li></ul>';
    await becomes(
      loaded,
      `<table><tbody><tr><th><p>Bed</p></th></tr><tr><td><p>BeansPeas</p>${two}</td></tr></tbody></table>`,
      `<blockquote><p>QuotedPeas</p>${list}</blockquote>`,
      `<div data-callout="💡"><span>💡</span><div><p>Called outPeas</p>${list}</div></div>`,
      "<p>End</p>",
    );
  },
});

// ---------------------------------------------------------------- copying

const toCopy = docOf(
  heading(1, "Beds"),
  linked("Beans, as in ", "the guide", "https://garden.example/guide"),
  bullets(["Runner", numbers(["Sow"], ["Water"])], ["Bush"]),
  checklist(["Poles", true], ["Seeds", false]),
  quote("Plant early.", "Pick late."),
  callout("⚠️", "Mind the frost.", "It comes back in May."),
  code("ts", "if (dry) {", "  water();", "}"),
  table(["Bed", "Sown"], ["Beans", "In May"]),
  divider,
  line("End"),
);

/** All of a Page as text: lists have their signs, code its lines, and a table a tab between its cells. */
export const CopiedAsText = meta.story({
  ...writingOn(page, toCopy),
  play: async ({ canvas, userEvent }) => {
    await click(canvas, userEvent);
    await userEvent.keyboard("{Control>}a{/Control}");
    const copied = await copy(canvas);
    await expect(copied.getData("text/plain")).toBe(
      `Beds

Beans, as in the guide

- Runner
  1. Sow
  2. Water
- Bush

- [x] Poles
- [ ] Seeds

> Plant early.
> Pick late.

⚠️ Mind the frost.
It comes back in May.

if (dry) {
  water();
}

Bed\tSown
Beans\tIn May

---

End`,
    );
    // A program that takes more gets headings, lists, links and tables.
    const rich = new DOMParser().parseFromString(copied.getData("text/html"), "text/html").body;
    for (const each of [
      "h1",
      "a[href='https://garden.example/guide']",
      "ul ol li",
      "pre code",
      "table th",
    ]) {
      await expect(rich.querySelector(each)).not.toBeNull();
    }
    await expect(rich.textContent).toContain("⚠️Mind the frost.");
  },
});

/** Words out of a block are only words, whatever it is; whole marked blocks have their shape. */
export const CopyingAPart = meta.story({
  ...writingOn(page, toCopy),
  play: async ({ canvas, userEvent }) => {
    const text = await textOf(canvas);
    const select = async (words: string, from: number, to: number) => {
      const node = (await within(text).findByText(words)).firstChild!;
      text.focus();
      document.getSelection()!.setBaseAndExtent(node, from, node, to);
      return (await copy(canvas)).getData("text/plain");
    };
    await expect(await select("Runner", 0, 3)).toBe("Run");
    await expect(await select("Mind the frost.", 5, 14)).toBe("the frost");
    await expect(await select("In May", 3, 6)).toBe("May");
    caretIn(within(text).getByText("Beans"), 5);
    await userEvent.keyboard("{Shift>}{ArrowRight}{/Shift}");
    await waitFor(() => expect(text.querySelectorAll(".selectedCell")).toHaveLength(2));
    await expect((await copy(canvas)).getData("text/plain")).toBe("Beans\tIn May");
    caretIn(within(text).getByText("Poles"), 2);
    await userEvent.keyboard("{Escape}{Shift>}{ArrowDown}{/Shift}");
    await expect((await copy(canvas)).getData("text/plain")).toBe("- [x] Poles\n- [ ] Seeds");
  },
});

/** Copied out of a Page and pasted into one, it is the same. */
export const CopiedAndPasted = meta.story({
  ...writingOn(page, everyBlock),
  play: async ({ canvas, loaded, userEvent }) => {
    const before = html(loaded);
    await click(canvas, userEvent);
    await userEvent.keyboard("{Control>}a{/Control}");
    const copied = await copy(canvas);
    await userEvent.keyboard("{Backspace}{Backspace}");
    await becomes(loaded, "<p>·</p>");
    await paste(canvas, { "text/html": copied.getData("text/html"), "text/plain": "…" });
    await becomes(loaded, before);
  },
});

/** Columns are as wide in the copy. */
export const CopiedColumnsKeepTheirWidths = meta.story({
  ...writingOn(page, docOf(wideColumns([8, 4], [line("Beans")], [line("Peas")]), line("End"))),
  play: async ({ canvas, loaded, userEvent }) => {
    const before = html(loaded);
    await expect(before).toContain('data-widths="8 4"');
    await click(canvas, userEvent);
    await userEvent.keyboard("{Control>}a{/Control}");
    const copied = await copy(canvas);
    await userEvent.keyboard("{Backspace}{Backspace}");
    await becomes(loaded, "<p>·</p>");
    await paste(canvas, { "text/html": copied.getData("text/html"), "text/plain": "…" });
    await becomes(loaded, before);
  },
});

const marks = (name: string) =>
  [...(CSS.highlights.get(name) ?? [])].map((range) => (range as Range).toString());

/** Ctrl+F finds words in every kind: a callout, code across its colours, a cell and a link. */
export const FoundInEveryKind = meta.story({
  ...writingOn(
    page,
    docOf(
      callout("🌱", "Beans first."),
      code("ts", "const beans = sow(2);"),
      table(["Bed"], ["Beans"]),
      linked("See ", "the beans", "https://garden.example/beans"),
    ),
  ),
  decorators: [withKeyboardShortcuts],
  play: async ({ canvas, userEvent }) => {
    await click(canvas, userEvent);
    await waitFor(async () =>
      expect((await textOf(canvas)).querySelector("[style*=shiki]")).not.toBeNull(),
    );
    await userEvent.keyboard("{Control>}f{/Control}");
    await expect(await screen.findByRole("textbox", { name: "Find in Page" })).toHaveFocus();
    await userEvent.keyboard("beans");
    await waitFor(() => expect(marks("find")).toEqual(["Beans", "beans", "Beans", "beans"]));
    // Loom's own words on a block aren't the Page's.
    await userEvent.clear(screen.getByRole("textbox", { name: "Find in Page" }));
    await userEvent.keyboard("sow(2);");
    await waitFor(() => expect(marks("find-current")).toEqual(["sow(2);"]));
    await userEvent.clear(screen.getByRole("textbox", { name: "Find in Page" }));
    await userEvent.keyboard("typescript");
    await waitFor(() => expect(screen.getByText("No matches")).toBeVisible());
  },
});
