// What an answer may do in a chat across all Projects. It has read whatever there is
// in Loom, and an address can carry words out (docs/adr/0007): so nothing in it leads
// to another website by itself. A link there has no address a browser could open or
// fetch ahead; it asks first, and shows the whole address.

import { Button } from "@loom/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@loom/ui/components/dialog";
import {
  createContext,
  use,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type SyntheticEvent,
} from "react";
import { asksFirst, outsideAddress } from "../outside-address.ts";

/** Whether what is drawn is said in a chat across all Projects. */
export const AllProjectsContext = createContext(false);

/** A chat, or cards of one. Across all Projects, each link in it that leads out of Loom asks here first. */
export function ChatOf({ projectId, children }: { projectId: string | null; children: ReactNode }) {
  return projectId === null ? <AcrossProjects>{children}</AcrossProjects> : children;
}

function AcrossProjects({ children }: { children: ReactNode }) {
  const [address, setAddress] = useState("");
  const [open, setOpen] = useState(false);
  const asked = useRef<HTMLElement>(null);
  const ask = (event: SyntheticEvent) => {
    const link = (event.target as Element).closest<HTMLElement>(`[${asksFirst}]`);
    if (!link) return;
    asked.current = link;
    event.preventDefault();
    setAddress(link.getAttribute(asksFirst)!);
    setOpen(true);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Enter") ask(event);
  };
  return (
    <AllProjectsContext value>
      <div className="contents" onClick={ask} onKeyDown={onKeyDown}>
        {children}
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent onCloseAutoFocus={() => asked.current?.focus()}>
          <DialogHeader>
            <DialogTitle>Open this address?</DialogTitle>
            <DialogDescription>
              This chat can read every Page you have, and an address can carry words from them to
              whoever it leads to.
            </DialogDescription>
          </DialogHeader>
          <p
            role="region"
            aria-label="Address"
            tabIndex={0}
            className="max-h-60 overflow-y-auto rounded-lg bg-muted px-3 py-2 font-mono text-code wrap-anywhere outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {address}
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button asChild>
              <a
                href={address}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setOpen(false)}
              >
                Open
              </a>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AllProjectsContext>
  );
}

/** A link in a message. One that leads out of Loom opens beside it, as in a Page. */
export function MessageLink({ href, children }: { href?: string; children?: ReactNode }) {
  const across = use(AllProjectsContext);
  const outside = outsideAddress(href);
  if (outside === null || !across) {
    // The desktop app keeps its window on Loom, and hands on only what asks for another.
    const beside = outside === null ? {} : { target: "_blank", rel: "noopener noreferrer" };
    return (
      <a href={href} {...beside} className={linkClasses}>
        {children}
      </a>
    );
  }
  return (
    <a
      role="link"
      tabIndex={0}
      title={outside}
      {...{ [asksFirst]: outside }}
      className={`${linkClasses} cursor-pointer rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring`}
    >
      {children}
    </a>
  );
}

const linkClasses = "text-link underline underline-offset-4";
