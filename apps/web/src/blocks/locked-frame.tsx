// A custom block at work: its code in the frame that lets it draw and nothing else
// (docs/adr/0016-a-custom-block-runs-in-a-locked-frame.md). Loom hands it the code and its own
// look, and gives it as much height as it draws.

import {
  blockFrameRoute,
  fromBlock,
  type BlockChange,
  type BlockRows,
  type FromBlock,
  type ToBlock,
} from "@loom/blocks";
import { spoken } from "@loom/language";
import { bareFonts, bareTokens } from "@loom/ui/lib/bare-look";
import { useShownSide, useShownTheme } from "@loom/ui/lib/document-theme";
import { useQuery } from "@tanstack/react-query";
import { LookAround } from "../pages/page-look.tsx";
import { use, useEffect, useEffectEvent, useRef, useState } from "react";
import { OnPaper } from "../databases/shown-rows.ts";
import { useRunsBlock } from "./running-blocks.ts";

type Trouble = Extract<FromBlock, { type: "trouble" }>;

/** In pixels. Taller ones scroll inside: one that grows with its frame would never end. */
const tallest = 4000;

/** Hands Loom a key that was pressed in the frame, whose own events stay in it. */
function pressIn(
  frame: HTMLIFrameElement | null,
  { type: _type, ...key }: Extract<FromBlock, { type: "key" }>,
): void {
  // Of a frame the person isn't in, it is no press of theirs. Undo changes something.
  if (!frame || document.activeElement !== frame) return;
  if (key.key === "z" && !isPressedIn(frame)) return;
  // From here on the keys are Loom's again.
  if (key.key === "Escape") frame.blur();
  frame.dispatchEvent(new KeyboardEvent("keydown", { ...key, bubbles: true, cancelable: true }));
}

/** Whether the person pressed something in the frame a moment ago. Its presses count as Loom's page's too. */
const isPressedIn = (frame: HTMLIFrameElement | null): boolean =>
  frame !== null && document.activeElement === frame && navigator.userActivation.isActive;

/** So long the browser may take to tell the page around that a press gave the frame the focus. */
const focusTakesMs = 100;
function whenPressed(frame: HTMLIFrameElement | null, then: (pressed: boolean) => void): void {
  if (isPressedIn(frame)) then(true);
  else setTimeout(() => then(isPressedIn(frame)), focusTakesMs);
}

/** What the agent is told whose code changes rows on its own. */
export const changedByItself =
  "loom.set or loom.add was called without a press, so nothing was changed";

/** So many changes a block may make within so long: more is no hand's work. */
const mostChanges = 30;
const withinMs = 5_000;

/** Runs `code`; other code needs another `LockedFrame`. */
export function LockedFrame({
  code,
  title,
  rows,
  onTrouble,
  onHeight,
  onWantsRows,
  onOpen,
  onChange,
}: {
  code: string;
  /** What the View it draws shows; undefined for none, and until that is known. */
  rows?: BlockRows | undefined;
  /** What it is, for a screen reader. */
  title: string;
  /** Something in the code failed, in the block's own words. */
  onTrouble: (trouble: Trouble) => void;
  /** It drew, and is so many pixels tall now. */
  onHeight?: ((height: number) => void) | undefined;
  /** Its code asks for rows. */
  onWantsRows?: (() => void) | undefined;
  /** The person pressed what leads to the page of one of `rows`. */
  onOpen?: ((rowId: string) => void) | undefined;
  /**
   * It wants rows changed while the person is in it. Only what they `pressed` for a moment ago
   * may be. One that wants it by itself is trouble.
   */
  onChange?: ((change: BlockChange, pressed: boolean) => void) | undefined;
}) {
  useRunsBlock();
  const theme = useShownTheme();
  const shown = useShownSide();
  const side = use(OnPaper) ? "light" : shown;
  // Asked again by nobody: they are Loom's own files.
  const fonts = useQuery({
    queryKey: ["block-fonts", theme.name],
    queryFn: () => bareFonts(theme),
    staleTime: Infinity,
  }).data;
  const ofPage = use(LookAround);
  const css = fonts === undefined ? undefined : fonts + bareTokens(theme, side, ofPage);
  const [height, setHeight] = useState<number | null>(null);
  const [loaded, setLoaded] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const port = useRef<MessagePort | null>(null);
  const changedAt = useRef<number[]>([]);

  const hear = useEffectEvent((data: unknown) => {
    const said = fromBlock.safeParse(data).data;
    switch (said?.type) {
      case "height":
        setHeight(Math.min(said.height, tallest));
        onHeight?.(said.height);
        break;
      case "trouble":
        onTrouble(said);
        break;
      case "key":
        pressIn(frame.current, said);
        break;
      case "wants-rows":
        onWantsRows?.();
        break;
      case "open":
        // It could say so of any Page, at any time.
        if (rows?.rows.some(({ id }) => id === said.id)) {
          whenPressed(frame.current, (pressed) => pressed && onOpen?.(said.id));
        }
        break;
      case "set":
      case "add":
        whenPressed(frame.current, (pressed) => {
          if (document.activeElement !== frame.current) {
            onTrouble({ type: "trouble", words: changedByItself });
            return;
          }
          const now = performance.now();
          const lately = changedAt.current.filter((at) => now - at < withinMs);
          const mayBe = pressed && lately.length < mostChanges;
          changedAt.current = mayBe ? [...lately, now] : lately;
          onChange?.(said, mayBe);
        });
        break;
      case undefined:
        onTrouble({ type: "trouble", words: "loom was given something it can't read" });
    }
  });
  useEffect(() => {
    if (!loaded || css === undefined) return;
    const look = { css, side };
    if (port.current) {
      port.current.postMessage({ type: "look", look } satisfies ToBlock);
      return;
    }
    const { port1, port2 } = new MessageChannel();
    port.current = port1;
    port1.addEventListener("message", ({ data }) => hear(data));
    port1.start();
    const start: ToBlock = { type: "start", code, look, language: spoken() };
    // The frame has no origin to name, and only what the server put there can be in it.
    frame.current!.contentWindow!.postMessage(start, "*", [port2]);
  }, [loaded, css, side, code]);

  // After the start. What Loom's lists tell anew is often the same for a block.
  const isStarted = loaded && css !== undefined;
  const given = useRef("");
  useEffect(() => {
    if (!isStarted || !rows) return;
    const now = JSON.stringify(rows);
    if (now === given.current) return;
    given.current = now;
    port.current!.postMessage({ type: "rows", rows } satisfies ToBlock);
  }, [isStarted, rows]);

  return (
    <iframe
      ref={frame}
      title={title}
      src={blockFrameRoute}
      sandbox="allow-scripts"
      aria-busy={height === null}
      // Again whenever the block leads its own frame somewhere: it isn't started twice.
      onLoad={() => setLoaded(true)}
      className="block w-full border-0"
      style={{ height: height ?? 0 }}
    />
  );
}
