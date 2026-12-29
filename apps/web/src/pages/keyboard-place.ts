// How much room a phone's keyboard takes, for what opens in its place.

import { useEffect, useState } from "react";
import { useTouchScreen } from "../shell/use-wide-screen.ts";

/** What a keyboard takes on most phones, for one that hasn't come up yet. */
const usual = 272;
/** Less than this is no keyboard: a browser's own bars, say. */
const least = 140;
/** How long a keyboard may take to go, at most. */
const goesMs = 700;

interface Room {
  width: number;
  /** The window without a keyboard, as far as it has been seen. */
  whole: number;
  now: number;
  /** What the keyboard took when it was last up; 0 while none was. */
  keyboard: number;
}

const seen = (keyboard = 0): Room => ({
  width: window.innerWidth,
  whole: window.innerHeight,
  now: window.innerHeight,
  keyboard,
});

/**
 * The height of what stands in the keyboard's place, `isOpen` while it does: as much
 * as the keyboard has let go of so far. So what is over it stays where it is.
 */
export function useKeyboardPlace(isOpen: boolean): number {
  const hasKeyboard = useTouchScreen();
  const [room, setRoom] = useState(seen);
  useEffect(() => {
    const resized = () =>
      setRoom((before) => {
        const { innerWidth: width, innerHeight: now } = window;
        if (width !== before.width) return seen();
        const whole = Math.max(before.whole, now);
        // On its way out it isn't measured.
        const taken = isOpen || !hasKeyboard ? 0 : whole - now;
        return { width, whole, now, keyboard: taken > least ? taken : before.keyboard };
      });
    window.addEventListener("resize", resized);
    return () => window.removeEventListener("resize", resized);
  }, [isOpen, hasKeyboard]);
  // It wasn't a keyboard: the window itself got lower, as beside another app.
  useEffect(() => {
    if (!isOpen) return;
    const timer = setTimeout(
      () => setRoom((before) => (before.whole - before.now > least ? seen() : before)),
      goesMs,
    );
    return () => clearTimeout(timer);
  }, [isOpen]);
  const { whole, now, keyboard } = room;
  if (keyboard === 0) return Math.min(usual, Math.round(now * 0.55));
  return Math.max(0, keyboard - (whole - now));
}
