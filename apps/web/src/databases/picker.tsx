// One of a few, picked from a menu: the button says what counts now. In the panels of
// a Property and of a View's filter and sorting, and quietly under Search's box.

import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@loom/ui/components/dropdown-menu";
import { cn } from "@loom/ui/lib/class-names";
import { Check, ChevronDown, Plus } from "lucide-react";
import { useRef, type ReactNode } from "react";

interface Choice<Id> {
  id: Id;
  name: string;
  /** Before its name in the menu. */
  sign?: ReactNode;
  /** Why it can't be picked now. */
  withheld?: string | null;
}

export function Picker<Id extends string | null>({
  label,
  now,
  words,
  bySign = false,
  signAlone = false,
  quiet = false,
  size = "sm",
  disabled = false,
  choices,
  onPick,
  className,
}: {
  /** What is picked, for a screen reader: "Links to". */
  label: string;
  now: Id;
  /** What the button says, where that isn't the name of the choice. */
  words?: string | undefined;
  /** The button shows the sign of what is picked alone, at the end of its line. */
  bySign?: boolean;
  /** That sign is all there is of the button, where each line of a list has one. */
  signAlone?: boolean;
  /** Without a line around it; filled once something is picked, which null is not. */
  quiet?: boolean;
  size?: "sm" | "default";
  disabled?: boolean;
  choices: readonly Choice<Id>[];
  onPick: (id: Id) => void;
  /** Where the button stands, and whether it gives way there. */
  className?: string;
}) {
  const picked = choices.find(({ id }) => id === now);
  const says = words ?? picked?.name;
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          {...(signAlone
            ? { variant: "ghost", size: "icon-sm" }
            : quiet
              ? { variant: "choice", size: "kind", "aria-pressed": now !== null }
              : { variant: "outline", size })}
          disabled={disabled}
          aria-label={`${label}: ${says}`}
          title={bySign ? says : undefined}
          className={cn("min-w-0", !bySign && "shrink", className)}
        >
          {bySign ? picked?.sign : <span className="truncate">{says}</span>}
          {!signAlone && <ChevronDown />}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={bySign ? "end" : "start"} className="max-w-72">
        {choices.map(({ id, name, sign, withheld }) => (
          <DropdownMenuItem
            key={id}
            disabled={Boolean(withheld)}
            onSelect={() => id !== now && onPick(id)}
          >
            <span className={cn("flex min-w-0 items-center gap-1.5", withheld && "opacity-50")}>
              {sign}
              <span className="truncate">{name}</span>
            </span>
            {withheld && (
              // The item leaves its words as they are for it, and fades none of them.
              <span
                data-slot="withheld"
                className="ml-auto truncate pl-3 text-xs text-muted-foreground"
              >
                {withheld}
              </span>
            )}
            {id === now && <Check aria-label={t("shell.now")} className="ml-auto" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** One more of a list: "Add a condition", then of what. `data-add` marks it for the focus. */
export function AddFrom({
  label,
  choices,
  onAdd,
  thenTo,
}: {
  label: string;
  choices: readonly Choice<string>[];
  onAdd: (id: string) => void;
  /** What has the focus once one was added, if there is something to go on with. */
  thenTo?: () => HTMLElement | null | undefined;
}) {
  const added = useRef(false);
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="-ml-1.5 self-start touch:-ml-2.5" data-add="">
          <Plus />
          {label}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="max-w-72"
        onCloseAutoFocus={(event) => {
          const next = added.current && thenTo?.();
          added.current = false;
          if (!next) return;
          event.preventDefault();
          next.focus();
        }}
      >
        {choices.map(({ id, name, sign }) => (
          <DropdownMenuItem
            key={id}
            onSelect={() => {
              added.current = true;
              onAdd(id);
            }}
          >
            {sign}
            <span className="truncate">{name}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
