// The page of a window nobody sees (page-picture.html), in which the desktop app takes pictures
// of a Page for Claude to look at (apps/desktop/src/main/pictures.ts). `?page=` names the Page
// and `?side=` the side of the Theme. `drawPage` is called with what the chat that asked may
// see, and says when to take a picture and how tall it is.

// First: configures zod before any imported module builds a schema.
import "../zod-config.ts";
import "../language.ts";
import "@loom/ui/styles.css";
import type { LiveEvent, PageDrawn } from "@loom/contract";
import { readPage } from "@loom/pages";
import { applyAppearance } from "@loom/ui/lib/document-theme";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { RouterContextProvider } from "@tanstack/react-router";
import { createRoot } from "react-dom/client";
import { untilDrawn } from "../print/sheet.ts";
import { projectsQuery } from "../projects/projects-query.ts";
import { createAppRouter } from "../router.ts";
import { client } from "../rpc/client.ts";
import { createQueryClient } from "../rpc/query-client.ts";
import { followFormats, InChosenFormats } from "../settings/formats.ts";
import { followLook } from "../settings/look.ts";
import { ownThemesQuery } from "../settings/own-themes.ts";
import { settingsQuery } from "../settings/settings-query.ts";
import { trashQuery } from "../trash/trash-query.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import { PagePicture } from "./page-picture.tsx";
import { pagesQuery } from "./pages-query.ts";

interface Asked extends Omit<PageDrawn, "kind"> {
  /** How tall one part is, in pixels. */
  tallest: number;
}
/** What the window is told once the Page is drawn. */
interface Drawn {
  /** Of this part, in pixels; 0 where there is no such part. */
  height: number;
  parts: number;
}
declare global {
  var drawPage: (asked: Asked) => Promise<Drawn>;
}

/** One that never comes to rest has its picture taken as it is by then. */
const longestMs = 8000;
/** For a chart to grow, or a Custom block to say how tall it is. */
const stillMs = 700;

globalThis.drawPage = draw;

async function draw({ mayDraw, part, tallest }: Asked): Promise<Drawn> {
  const asked = new URLSearchParams(location.search);
  const pageId = asked.get("page")!;
  const queryClient = createQueryClient();
  followLook(queryClient);
  followFormats(queryClient);
  const [pages, { doc }] = await Promise.all([
    queryClient.ensureQueryData(pagesQuery),
    first(client.page.subscribe({ pageId })),
    queryClient.ensureQueryData(settingsQuery),
    queryClient.ensureQueryData(ownThemesQuery),
  ]);
  await onlyNames(queryClient, pageId);
  const page = pages.find(({ id }) => id === pageId);
  if (!page) return { height: 0, parts: 1 };
  // After the person's own, which the settings bring.
  applyAppearance(asked.get("side") === "dark" ? "dark" : "light");

  const root = document.getElementById("root")!;
  // It scrolls in here, as in Loom's window, for its tint to fill the picture.
  root.className = "h-screen overflow-y-auto [scrollbar-width:none]";
  const whole = document.createElement("div");
  root.append(whole);
  createRoot(whole).render(
    <QueryClientProvider client={queryClient}>
      <RouterContextProvider router={createAppRouter({ queryClient })}>
        <InChosenFormats>
          <PagePicture page={page} doc={readPage(doc)} mayDraw={new Set(mayDraw)} />
        </InChosenFormats>
      </RouterContextProvider>
    </QueryClientProvider>,
  );
  await untilDrawn(whole, { longestMs, stillMs });

  const from = (part - 1) * tallest;
  const height = whole.scrollHeight;
  // What comes before this part goes out at the top.
  whole.style.marginTop = `${-from}px`;
  return { height: Math.max(0, height - from), parts: Math.max(1, Math.ceil(height / tallest)) };
}

/**
 * Of what it links to a chat may know the name and no more: not what became of a Workspace or
 * a file, and nothing of what is in the Trash.
 */
async function onlyNames(queryClient: QueryClient, pageId: string): Promise<void> {
  const [projects, workspaces] = await Promise.all([
    first(client.project.list()),
    first(client.workspace.list()),
  ]);
  queryClient.setQueryData(trashQuery.queryKey, []);
  // What a block says is no name.
  queryClient.setQueryData(pagesQuery.queryKey, (pages) =>
    pages?.map((page) => (page.id === pageId ? page : { ...page, parts: [] })),
  );
  queryClient.setQueryData(
    projectsQuery.queryKey,
    projects.map((project) => ({ ...project, path: null })),
  );
  queryClient.setQueryData(
    workspacesQuery.queryKey,
    workspaces.map((workspace) => ({ ...workspace, state: "open" as const })),
  );
}

/** What a live stream says first, which is how it is now. */
async function first<S>(stream: Promise<AsyncIterable<LiveEvent<S, unknown>>>): Promise<S> {
  for await (const event of await stream) if (event.type === "snapshot") return event.data;
  throw new Error("The stream ended before it said anything");
}
