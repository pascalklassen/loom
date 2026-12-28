// The open Page's "…", in the top bar's corner.

import { pageTitle, type Page } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@loom/ui/components/dropdown-menu";
import { useRouter } from "@tanstack/react-router";
import { Ellipsis, History } from "lucide-react";
import { useEffect, useRef } from "react";
import { closeHistory, openHistory } from "./history-place.ts";

export function PageMenu({ page, historyShows }: { page: Page; historyShows: boolean }) {
  const router = useRouter();
  const button = useRef<HTMLButtonElement>(null);
  // Closing the history takes the focus's place with it, so it goes back to where it was opened.
  const showed = useRef(historyShows);
  useEffect(() => {
    if (showed.current && !historyShows && document.activeElement === document.body) {
      button.current?.focus();
    }
    showed.current = historyShows;
  }, [historyShows]);
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          ref={button}
          variant="ghost"
          size="icon-sm"
          aria-label={`More for ${pageTitle(page)}`}
        >
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem
          onSelect={() => (historyShows ? closeHistory(router, page) : openHistory(router, page))}
        >
          <History />
          {historyShows ? "Close the history" : "History"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
