// The open Page's "…", in the top bar's corner.

import { pageTitle, type Page } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@loom/ui/components/dropdown-menu";
import { Kbd } from "@loom/ui/components/kbd";
import { useRouter } from "@tanstack/react-router";
import { Ellipsis, History, Search } from "lucide-react";
import { useContext, useEffect, useRef } from "react";
import { useFindItem } from "../find/use-find-item.ts";
import { closeHistory, openHistory } from "./history-place.ts";
import { Covered } from "./with-side.tsx";

export function PageMenu({ page, historyShows }: { page: Page; historyShows: boolean }) {
  // Then there are no words in sight to find.
  const covered = useContext(Covered);
  const find = useFindItem();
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
        {!covered && (
          <DropdownMenuItem onSelect={find.run}>
            <Search />
            {find.label}
            {find.keys && (
              <span className="ml-auto flex pl-4 touch:hidden">
                <Kbd>{find.keys}</Kbd>
              </span>
            )}
          </DropdownMenuItem>
        )}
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
