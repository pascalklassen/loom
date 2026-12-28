import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";
import { addFindPlace, findHere, type FindPlace } from "./find-here.ts";
import { Finding, type TextToFind } from "./finding.ts";

export interface Find {
  /** While its bar shows. */
  finding: Finding | null;
  /** The bar's field. */
  field: RefObject<HTMLInputElement | null>;
  close: () => void;
  /** Esc anywhere in the Page or chat closes the bar. */
  onKeyDown: (event: KeyboardEvent) => void;
}

/** Makes an open Page or chat, all of which is in `place`, one that `Ctrl+F` finds words in. */
export function useFind(place: HTMLElement | null, textOf: () => TextToFind | null): Find {
  const [finding, setFinding] = useState<Finding | null>(null);
  const now = useRef<Finding | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const before = useRef<Element | null>(null);
  /** What had the focus here before it went on to a control elsewhere, such as the "…". */
  const left = useRef<EventTarget | null>(null);
  const latest = useRef(textOf);
  useEffect(() => {
    latest.current = textOf;
  });

  const close = useCallback(() => {
    if (!now.current) return;
    // Someone who went on elsewhere, such as to another Page, stays there.
    const isHere = place?.contains(document.activeElement);
    const match = now.current.end();
    now.current = null;
    setFinding(null);
    // Back to where the person was. In a text that can be typed in the caret goes to what
    // they found, or the next key would take them away from it.
    const back = before.current;
    if (!(isHere && back instanceof HTMLElement && place?.contains(back))) return;
    back.focus({ preventScroll: true });
    if (match && back.isContentEditable && back.contains(match.endContainer)) {
      document.getSelection()?.collapse(match.endContainer, match.endOffset);
    }
  }, [place]);

  useEffect(() => {
    if (!place) return;
    const here: FindPlace = {
      element: place,
      open: () => {
        const text = !now.current && latest.current();
        if (text) {
          const focused = document.activeElement;
          before.current = (
            place.contains(focused) || focused === document.body ? focused : left.current
          ) as Element | null;
          now.current = new Finding(text);
          // At once: a phone brings up its keyboard only for a focus in the tap itself.
          flushSync(() => setFinding(now.current));
        }
        field.current?.focus();
        field.current?.select();
      },
    };
    const remove = addFindPlace(here);
    const onFocusOut = ({ target, relatedTarget }: FocusEvent) => {
      left.current = relatedTarget && target;
    };
    place.addEventListener("focusout", onFocusOut);
    // A press on text that takes no focus leaves the keys to the window.
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (!closes(event) || !now.current || findHere() !== here) return;
      event.preventDefault();
      close();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      remove();
      place.removeEventListener("focusout", onFocusOut);
      window.removeEventListener("keydown", onKeyDown);
      now.current?.end();
      now.current = null;
    };
  }, [place, close]);

  return {
    finding,
    field,
    close,
    onKeyDown: (event) => {
      // A menu opened from here takes its own Esc, though React passes it on.
      const own = event.target instanceof Node && event.currentTarget.contains(event.target);
      if (!finding || !own || !closes(event.nativeEvent)) return;
      event.preventDefault();
      close();
    },
  };
}

const closes = (event: globalThis.KeyboardEvent) =>
  event.key === "Escape" && !event.defaultPrevented && !event.isComposing;
