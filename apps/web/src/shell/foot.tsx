// The place under the page, which takes its room from it: what a page keeps at hand
// there while it scrolls, such as the bar a Page is written with on a phone.

import { createContext, use, type ReactNode } from "react";
import { createPortal } from "react-dom";

export const FootContext = createContext<HTMLElement | null>(null);

export function Foot({ children }: { children: ReactNode }) {
  const foot = use(FootContext);
  return foot && createPortal(children, foot);
}
