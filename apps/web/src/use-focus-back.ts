import { useEffect, useRef } from "react";
import { isUnfocused } from "./unfocused.ts";

/**
 * For the button that opened something: what closes takes the focus with it, so once it is no
 * longer `shown` the button has it again, unless the person is somewhere else by then.
 */
export function useFocusBack<Opener extends HTMLElement>(shown: boolean) {
  const opener = useRef<Opener>(null);
  const showed = useRef(shown);
  useEffect(() => {
    if (showed.current && !shown && isUnfocused()) opener.current?.focus();
    showed.current = shown;
  }, [shown]);
  return opener;
}
