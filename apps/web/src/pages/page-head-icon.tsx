// A Page's icon over its title: a plain sign until the person picks an emoji.

import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { Popover, PopoverTrigger } from "@loom/ui/components/popover";
import { Blocks, Database, FileText } from "lucide-react";
import { useState } from "react";
import { EmojiPanel } from "./emoji-panel.tsx";

export function PageHeadIcon({
  icon,
  database,
  block = false,
  onPick,
}: {
  icon: string | null;
  /** A Database has a sign of its own. */
  database: boolean;
  /** So has a Custom block. */
  block?: boolean | undefined;
  onPick: (icon: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const pick = (picked: string | null) => {
    setOpen(false);
    onPick(picked);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="page-icon"
          aria-label={t("pages.changeIcon")}
          title={t("pages.changeIcon")}
          className="-ml-2 self-start"
        >
          {icon ?? (database ? <Database /> : block ? <Blocks /> : <FileText />)}
        </Button>
      </PopoverTrigger>
      <EmojiPanel onPick={pick} onRemove={icon === null ? undefined : () => pick(null)} />
    </Popover>
  );
}
