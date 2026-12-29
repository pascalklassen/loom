// A picture in a Page: in one of three widths, which its edges are dragged to, with a
// caption under it. A click shows it large.

import { pictureWidths, type PictureAttrs, type PictureWidth } from "@loom/pages";
import { Button } from "@loom/ui/components/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@loom/ui/components/dialog";
import { Textarea } from "@loom/ui/components/textarea";
import { TextSelection } from "@tiptap/pm/state";
import { NodeViewWrapper, type Editor, type ReactNodeViewProps } from "@tiptap/react";
import { CloudOff, ImageOff, X } from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
} from "react";
import { useAttachment } from "../attachments/attachment-query.ts";
import { isText, notText } from "../find/drawn-text.ts";
import { NotSent, SendingLine } from "./attached-file-view.tsx";
import { AttachmentCorner } from "./attachment-corner.tsx";
import { missingWords, unsentWords } from "./attachment-words.ts";
import { grip, grippedIn } from "./block-editing.ts";
import { addBelow } from "./blocks.ts";
import { beforeKeeping } from "./unsent.ts";
import { changeBlock, useAttachedBlock } from "./use-attached-block.ts";

/** How much of the text's width each one takes. */
const shares: Record<PictureWidth, number> = { small: 1 / 3, medium: 2 / 3, full: 1 };

export function PictureView({ editor, node, getPos }: ReactNodeViewProps) {
  const { id, name, width, height, shown, caption } = node.attrs as PictureAttrs;
  const { state, url, share, trouble } = useAttachment(id, name);
  const { editable, held } = useAttachedBlock({ editor, getPos });
  /** The width an edge is dragged to, until it is let go. */
  const [dragged, setDragged] = useState<PictureWidth | null>(null);
  const picture = (className?: string) => (
    <img
      className={className}
      src={url ?? undefined}
      alt={caption || name}
      width={width}
      height={height}
      draggable={false}
      decoding="async"
    />
  );
  return (
    <NodeViewWrapper data-name={name} data-state={state}>
      <figure
        style={
          {
            "--own-width": `${width}px`,
            "--share": shares[dragged ?? shown],
          } as CSSProperties
        }
      >
        {url === null ? (
          <div className="picture-frame picture-gone" role="img" aria-label={caption || name}>
            <ImageOff aria-hidden />
            <p {...notText}>{state === "missing" ? missingWords(name) : unsentWords}</p>
          </div>
        ) : (
          <div className="picture-frame">
            <Dialog>
              <DialogTrigger asChild>
                <button type="button" title="Show large">
                  {picture()}
                </button>
              </DialogTrigger>
              <DialogContent variant="picture" showCloseButton={false}>
                <DialogTitle className="sr-only">{name}</DialogTitle>
                <div className="relative w-fit">
                  {picture("picture-large")}
                  <DialogClose asChild>
                    <Button
                      variant="on-picture"
                      size="icon-sm"
                      aria-label="Close"
                      className="absolute top-1 right-1 touch:top-0 touch:right-0"
                    >
                      <X />
                    </Button>
                  </DialogClose>
                </div>
                <DialogDescription className={caption ? "max-sm:mx-2 max-sm:mb-2" : "sr-only"}>
                  {caption || "The picture, large"}
                </DialogDescription>
              </DialogContent>
            </Dialog>
            {state === "sending" && <SendingLine name={name} share={share} />}
            {state === "unsent" && (
              <span {...notText} role="status" className="unsent-tag">
                <CloudOff aria-hidden />
                {unsentWords}
              </span>
            )}
            {editable && (
              <Edges
                onDrag={setDragged}
                onDrop={(to) => {
                  setDragged(null);
                  if (to !== shown) changeBlock({ editor, getPos }, "shown", to);
                }}
              />
            )}
          </div>
        )}
        {editable && (
          <AttachmentCorner
            editor={editor}
            at={getPos}
            name={name}
            variant="on-picture"
            open={held === "corner"}
          />
        )}
        <Caption
          caption={caption}
          editable={editable}
          writing={held === "caption"}
          onWrite={() => {
            const at = getPos();
            if (at !== undefined) grip(editor.view, { at, by: "caption" });
          }}
          onChange={(words) => {
            // As the Page is left, the block is no longer drawn, and has its place in the text alone.
            const at = () => {
              const gripped = grippedIn(editor.state);
              return getPos() ?? (gripped?.by === "caption" ? gripped.at : undefined);
            };
            changeBlock({ editor, getPos: at }, "caption", words);
          }}
          onDone={(by) => {
            const { view } = editor;
            if (view.isDestroyed) return;
            if (grippedIn(view.state)?.by === "caption") grip(view, null);
            const at = getPos();
            if (by === "Enter" && at !== undefined) goBelow(editor, at);
            // The caret is where it was before.
            if (by === "Escape") view.focus();
          }}
        />
      </figure>
      {trouble && <NotSent id={id} name={name} trouble={trouble} />}
    </NodeViewWrapper>
  );
}

/** Both edges, for a mouse. They go from one width to the next, and the menu has the same three. */
function Edges({
  onDrag,
  onDrop,
}: {
  onDrag: (to: PictureWidth | null) => void;
  onDrop: (to: PictureWidth) => void;
}) {
  const start = useRef<{ x: number; width: number; room: number } | null>(null);
  const [to, setTo] = useState<PictureWidth | null>(null);
  const move = (event: PointerEvent, side: "left" | "right") => {
    if (!start.current) return;
    const { x, width, room } = start.current;
    const now = width + (side === "right" ? 1 : -1) * (event.clientX - x);
    const away = (each: PictureWidth) => Math.abs(shares[each] * room - now);
    const nearest = pictureWidths.toSorted((a, b) => away(a) - away(b))[0]!;
    if (nearest === to) return;
    setTo(nearest);
    onDrag(nearest);
  };
  const letGo = () => {
    start.current = null;
    setTo(null);
    onDrag(null);
  };
  return (["left", "right"] as const).map((side) => (
    <div
      key={side}
      aria-hidden
      data-edge={side}
      title="Drag to change the width"
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        const frame = event.currentTarget.parentElement!;
        start.current = {
          x: event.clientX,
          width: frame.getBoundingClientRect().width,
          room: frame.closest(".picture")!.getBoundingClientRect().width,
        };
      }}
      onPointerMove={(event) => move(event, side)}
      onPointerUp={() => {
        const chosen = to;
        letGo();
        if (chosen) onDrop(chosen);
      }}
      onPointerCancel={letGo}
    />
  ));
}

/** How a caption's field is left: by one of these keys, or because something else is clicked. */
type LeftBy = "Enter" | "Escape" | "blur";

/** The line under it: text until it is clicked, then a field. Without words it shows only while it is written. */
function Caption({
  caption,
  editable,
  writing,
  onWrite,
  onChange,
  onDone,
}: {
  caption: string;
  editable: boolean;
  writing: boolean;
  onWrite: () => void;
  onChange: (words: string) => void;
  onDone: (by: LeftBy) => void;
}) {
  if (editable && writing) {
    return (
      <figcaption>
        <CaptionField caption={caption} onChange={onChange} onDone={onDone} />
      </figcaption>
    );
  }
  if (!caption) return null;
  return (
    <figcaption>
      {editable ? (
        <button type="button" {...isText} title="Change the caption" onClick={onWrite}>
          {caption}
        </button>
      ) : (
        caption
      )}
    </figcaption>
  );
}

function CaptionField({
  caption,
  onChange,
  onDone,
}: {
  caption: string;
  onChange: (words: string) => void;
  onDone: (by: LeftBy) => void;
}) {
  const [words, setWords] = useState(caption);
  const field = useRef<HTMLTextAreaElement>(null);
  /** What is typed and not in the Page yet. */
  const typed = useRef<string | null>(null);
  const write = useRef(onChange);
  useEffect(() => {
    write.current = onChange;
  }, [onChange]);
  const keep = () => {
    const now = typed.current;
    typed.current = null;
    if (now !== null) write.current(now.trim());
  };
  useEffect(() => {
    const { current } = field;
    current?.focus();
    current?.setSelectionRange(current.value.length, current.value.length);
  }, []);
  useEffect(() => {
    if (typed.current === null) return;
    // Not at every letter: each time is a change of the Page's own.
    const timer = setTimeout(keep, 400);
    return () => clearTimeout(timer);
  }, [words]);
  // There is no time for that when the window goes, nor when the Page is left.
  useLayoutEffect(() => {
    const over = beforeKeeping(keep);
    return () => {
      over();
      keep();
    };
  }, []);
  return (
    <Textarea
      ref={field}
      variant="caption"
      rows={1}
      aria-label="Caption"
      placeholder="What it shows"
      value={words}
      onChange={(event) => {
        const now = event.target.value.replaceAll(/\s*\n\s*/g, " ");
        typed.current = now;
        setWords(now);
      }}
      onBlur={() => {
        keep();
        onDone("blur");
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key !== "Enter" && event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        keep();
        onDone(event.key);
      }}
    />
  );
}

/** The caret goes into the line below the picture, a new one unless there is one. */
function goBelow(editor: Editor, at: number): void {
  const { view } = editor;
  const { tr } = view.state;
  const below = at + tr.doc.nodeAt(at)!.nodeSize;
  if (tr.doc.resolve(below).nodeAfter?.isTextblock) {
    tr.setSelection(TextSelection.create(tr.doc, below + 1));
  } else addBelow(tr, at);
  view.dispatch(tr.scrollIntoView());
  view.focus();
}
