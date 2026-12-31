// A custom block at work: its code in the frame that lets it draw and nothing else
// (docs/adr/0016-a-custom-block-runs-in-a-locked-frame.md). Loom hands it the code and its own
// look, and gives it as much height as it draws.

import { blockFrameRoute, fromBlock, type FromBlock, type ToBlock } from "@loom/blocks";
import { spoken } from "@loom/language";
import { bareFonts, bareTokens } from "@loom/ui/lib/bare-look";
import { useShownSide, useShownTheme } from "@loom/ui/lib/document-theme";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

type Trouble = Extract<FromBlock, { type: "trouble" }>;

/** In pixels. Taller ones scroll inside: one that grows with its frame would never end. */
const tallest = 4000;

/** Hands Loom a key that was pressed in the frame, whose own events stay in it. */
function pressIn(
  frame: HTMLIFrameElement | null,
  { type: _type, ...key }: Extract<FromBlock, { type: "key" }>,
): void {
  // Of a frame the person isn't in, it is no press of theirs.
  if (!frame || document.activeElement !== frame) return;
  // From here on the keys are Loom's again.
  if (key.key === "Escape") frame.blur();
  frame.dispatchEvent(new KeyboardEvent("keydown", { ...key, bubbles: true, cancelable: true }));
}

/** Runs `code`; other code needs another `LockedFrame`. */
export function LockedFrame({
  code,
  title,
  onTrouble,
  onHeight,
}: {
  code: string;
  /** What it is, for a screen reader. */
  title: string;
  /** Something in the code failed, in the block's own words. */
  onTrouble: (trouble: Trouble) => void;
  /** It drew, and is so many pixels tall now. */
  onHeight?: ((height: number) => void) | undefined;
}) {
  const theme = useShownTheme();
  const side = useShownSide();
  // Asked again by nobody: they are Loom's own files.
  const fonts = useQuery({
    queryKey: ["block-fonts", theme.name],
    queryFn: () => bareFonts(theme),
    staleTime: Infinity,
  }).data;
  const css = fonts === undefined ? undefined : fonts + bareTokens(theme, side);
  const [height, setHeight] = useState<number | null>(null);
  const [loaded, setLoaded] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const port = useRef<MessagePort | null>(null);

  useEffect(() => {
    if (!loaded || css === undefined) return;
    const look = { css, side };
    if (port.current) {
      port.current.postMessage({ type: "look", look } satisfies ToBlock);
      return;
    }
    const { port1, port2 } = new MessageChannel();
    port.current = port1;
    port1.addEventListener("message", ({ data }) => {
      const said = fromBlock.safeParse(data).data;
      if (said?.type === "height") {
        setHeight(Math.min(said.height, tallest));
        onHeight?.(said.height);
      }
      if (said?.type === "trouble") onTrouble(said);
      if (said?.type === "key") pressIn(frame.current, said);
    });
    port1.start();
    const start: ToBlock = { type: "start", code, look, language: spoken() };
    // The frame has no origin to name, and only what the server put there can be in it.
    frame.current!.contentWindow!.postMessage(start, "*", [port2]);
  }, [loaded, css, side, code, onTrouble, onHeight]);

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
