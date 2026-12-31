// The page of a window nobody sees (block-picture.html), in which the desktop app takes
// pictures of a Custom block for the agent that wrote it
// (apps/desktop/src/main/block-pictures.ts). `?page=` names the block and `?side=` the side of
// the Theme. `drawBlock` is called with the rows it draws, and says when to take a picture, how
// tall it is and what failed.

// First: configures zod before any imported module builds a schema.
import "../zod-config.ts";
import "../language.ts";
import "@loom/ui/styles.css";
import type { BlockRows, FromBlock } from "@loom/blocks";
import { blockCode, readPage } from "@loom/pages";
import { applyAppearance } from "@loom/ui/lib/document-theme";
import { QueryClientProvider } from "@tanstack/react-query";
import { createRoot } from "react-dom/client";
import { client } from "../rpc/client.ts";
import { createQueryClient } from "../rpc/query-client.ts";
import { ownThemesQuery } from "../settings/own-themes.ts";
import { followLook } from "../settings/look.ts";
import { settingsQuery } from "../settings/settings-query.ts";
import { LockedFrame } from "./locked-frame.tsx";

/** What the window is told once the block drew. */
interface Drawn {
  /** In pixels; 0 for a block that drew nothing in time. */
  height: number;
  troubles: string[];
}
declare global {
  var drawBlock: (rows: BlockRows | null) => Promise<Drawn>;
}

/** For a chart to grow and a fault to come up, from the last change of its height on. */
const settlesMs = 700;
/** One that never comes to rest has its picture taken as it is by then. */
const longestMs = 8000;

globalThis.drawBlock = draw;

async function draw(rows: BlockRows | null): Promise<Drawn> {
  const asked = new URLSearchParams(location.search);
  const queryClient = createQueryClient();
  followLook(queryClient);
  const [code] = await Promise.all([
    codeOf(asked.get("page")!),
    queryClient.ensureQueryData(settingsQuery),
    queryClient.ensureQueryData(ownThemesQuery),
  ]);
  // After the person's own, which the settings bring.
  applyAppearance(asked.get("side") === "dark" ? "dark" : "light");
  const troubles = new Set<string>();
  let height = 0;
  if (code === null) return { height, troubles: [] };

  return new Promise((resolve) => {
    const done = () => resolve({ height, troubles: [...troubles] });
    setTimeout(done, longestMs);
    let settled: ReturnType<typeof setTimeout> | undefined;
    const settles = () => {
      clearTimeout(settled);
      settled = setTimeout(done, settlesMs);
    };
    const onHeight = (now: number) => {
      height = now;
      settles();
    };
    createRoot(document.getElementById("root")!).render(
      <QueryClientProvider client={queryClient}>
        <div className="p-4">
          <LockedFrame
            code={code}
            title=""
            rows={rows ?? undefined}
            onTrouble={(trouble) => note(troubles, trouble)}
            onHeight={onHeight}
            onChange={() =>
              note(troubles, {
                type: "trouble",
                words: "loom.set or loom.add was called without a press, so nothing was changed",
              })
            }
          />
        </div>
      </QueryClientProvider>,
    );
  });
}

function note(troubles: Set<string>, { words, line }: Extract<FromBlock, { type: "trouble" }>) {
  if (troubles.size < 10) troubles.add(line === undefined ? words : `${words} (line ${line})`);
}

async function codeOf(pageId: string): Promise<string | null> {
  for await (const event of await client.page.subscribe({ pageId })) {
    if (event.type === "snapshot") return blockCode(readPage(event.data.doc));
  }
  return null;
}
