// The place at the window's right for what goes with a page while the person stays there. It
// is as high as the window, and the top bar and the page end where it starts. The shell has
// it, and a page puts something there, as it does at the top bar's end (`TopBarEnd`).

import { createContext, use, type ReactNode } from "react";
import { createPortal } from "react-dom";

export const BesideContext = createContext<HTMLElement | null>(null);

export function Beside({ children }: { children: ReactNode }) {
  const beside = use(BesideContext);
  return beside && createPortal(children, beside);
}
