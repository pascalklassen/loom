import { Button } from "@loom/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@loom/ui/components/dropdown-menu";
import { Input } from "@loom/ui/components/input";
import { StatusTag } from "@loom/ui/components/status";
import { toHex } from "@loom/ui/lib/colour";
import { applyTheme, shownSide } from "@loom/ui/lib/document-theme";
import { loomTheme, shippedThemes } from "@loom/ui/lib/theme";
import { Ellipsis } from "lucide-react";
import { expect, screen, waitFor } from "storybook/test";
import { seeded } from "../../.storybook/app-at.ts";
import preview from "../../.storybook/preview.tsx";
import { seedSidebar } from "../../.storybook/sidebar-data.ts";
import { EditDiff } from "../chats/edit-diff.tsx";
import { CodeBlock } from "../code/code-block.tsx";
import { sampleModified, sampleOriginal } from "../code/code-samples.ts";
import { FileView } from "../code/file-view.tsx";
import { Sidebar } from "../shell/sidebar.tsx";

// One picture of each theme Loom ships beside its own, with what a theme sets
// in one place. Every other story is in Loom's own theme.

const edit = {
  path: "src/count-lines.ts",
  oldText: sampleOriginal,
  newText: sampleModified,
  startLine: { old: 1, new: 1 },
};

function Overview() {
  return (
    <div className="flex h-svh overflow-hidden bg-background text-foreground">
      <div className="w-66 shrink-0">
        <Sidebar />
      </div>
      <main className="grid min-w-0 flex-1 grid-cols-2 gap-8 overflow-hidden p-8">
        <article className="flex min-w-0 flex-col gap-4 font-page text-document">
          <h1 className="text-page-title text-strong">A slow morning</h1>
          <p>
            Lines are counted when a file opens. <em>That is the wait people notice</em>, so{" "}
            <a href="#plan" className="text-link underline underline-offset-4">
              the plan
            </a>{" "}
            is to count once and keep the number.
          </p>
          <p className="rounded-xl bg-muted px-4 py-3">
            Nothing here needs a new table. A closed Workspace keeps its count.
          </p>
          <h2 className="text-section text-strong">What it looks like</h2>
          <CodeBlock
            lang="ts"
            code={'// Once per file.\nconst lines = await countLines("a.ts", 10_000);'}
          />
          <p className="text-row text-muted-foreground">Written this morning, linked twice</p>
          <div className="h-52 overflow-hidden border-t">
            <FileView path="overview.ts" language="typescript" code={sampleModified} />
          </div>
        </article>
        <section aria-label="Controls" className="flex min-w-0 flex-col gap-5">
          <div className="flex flex-wrap gap-2">
            <StatusTag status="needs-you" />
            <StatusTag status="working" />
            <StatusTag status="ready" />
            <StatusTag status="quiet">Landed</StatusTag>
            <StatusTag status="failed">Setup failed</StatusTag>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button>Land</Button>
            <Button variant="outline">Open file</Button>
            <Button variant="choice" aria-pressed="true">
              Side by side
            </Button>
            <Button variant="destructive">Close Workspace</Button>
          </div>
          <Input aria-label="Branch" placeholder="What should the branch be called?" />
          <EditDiff edits={[edit]} />
          <div className="flex items-start justify-between gap-4">
            <div className="flex w-52 flex-col gap-1 rounded-xl p-4 shadow-card">
              <strong className="font-medium text-strong">loom-docs</strong>
              <span className="text-2xs text-muted-foreground">2 Workspaces, 5 minutes ago</span>
            </div>
            <DropdownMenu defaultOpen modal={false}>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label="More">
                  <Ellipsis />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent aria-label="More" align="end">
                <DropdownMenuItem>Rename</DropdownMenuItem>
                <DropdownMenuItem>Add to Favourites</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem>Remove from Loom</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </section>
      </main>
    </div>
  );
}

const meta = preview.meta({
  parameters: { layout: "fullscreen" },
  render: () => <Overview />,
});

const keyword = (root: ParentNode) =>
  [...root.querySelectorAll("span")].find(
    (span) => span.children.length === 0 && span.textContent.trim() === "const",
  )!;

/** The page's colour in the editor, and a keyword's on each of the three surfaces for code. */
function coloursOfCode(canvasElement: HTMLElement) {
  const surface = (name: string) =>
    canvasElement.querySelector<HTMLElement>(`[data-code-surface="${name}"]`)!;
  const editor = surface("file-view");
  const diff = surface("edit-diff").querySelector("diffs-container")!.shadowRoot!;
  return {
    editor: getComputedStyle(editor.querySelector(".monaco-editor-background")!).backgroundColor,
    keywords: [editor, surface("code-block"), diff].map(
      (root) => getComputedStyle(keyword(root)).color,
    ),
  };
}

/** `#rrggbb` as a computed colour is written. */
const computed = (hex: string) =>
  `rgb(${[1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)).join(", ")})`;

/** A theme's story: what is in it, all code too, is in its colours, and follows a change while it shows. */
const wearing = (id: string) => ({
  beforeEach: [
    seeded(seedSidebar),
    () => {
      applyTheme(shippedThemes[id]!);
      return () => applyTheme(loomTheme);
    },
  ],
  play: async ({ canvasElement }: { canvasElement: HTMLElement }) => {
    await expect(await screen.findByRole("menu", { name: "More" })).toBeVisible();
    for (const theme of [shippedThemes[id]!, loomTheme, shippedThemes[id]!]) {
      applyTheme(theme);
      const { code } = theme[shownSide()];
      const colour = computed(toHex(code.keyword));
      await waitFor(() =>
        expect(coloursOfCode(canvasElement)).toEqual({
          editor: computed(toHex(code.background)),
          keywords: [colour, colour, colour],
        }),
      );
    }
  },
});

/** Greys, code too, in a mono font and compact rows; only states and diffs have a colour. */
export const Mono = meta.story(wearing("mono"));

/** Neutral greys and roomy rows, with a serif for Pages. */
export const Paper = meta.story(wearing("paper"));
