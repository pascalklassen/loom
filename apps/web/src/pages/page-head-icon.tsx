// A Page's icon over its title: a plain sign until the person picks an emoji.

import type { Page } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import { Popover, PopoverTrigger } from "@loom/ui/components/popover";
import { useQueryClient } from "@tanstack/react-query";
import { Database, FileText } from "lucide-react";
import { useState } from "react";
import { EmojiPanel } from "./emoji-panel.tsx";
import { setPageIcon } from "./pages-query.ts";

export function PageHeadIcon({ page }: { page: Page }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const pick = (icon: string | null) => {
    setOpen(false);
    void setPageIcon(queryClient, page, icon);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="page-icon"
          aria-label="Change the icon"
          title="Change the icon"
          className="-ml-2 self-start"
        >
          {page.icon ?? (page.database ? <Database /> : <FileText />)}
        </Button>
      </PopoverTrigger>
      <EmojiPanel onPick={pick} onRemove={page.icon === null ? undefined : () => pick(null)} />
    </Popover>
  );
}
