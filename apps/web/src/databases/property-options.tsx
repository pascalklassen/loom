// The values a Choice, Tags or a Status can have, in the Property's panel: renamed,
// put in order and deleted right in a list, by dragging, by Alt+↑ and Alt+↓, or by
// "…". A Status has one list for each part, and each keeps at least one.

import { statusParts, type Option, type Property, type StatusPart } from "@loom/contract";
import { isLastOfPart, optionsOf, optionTrouble, partNames } from "@loom/databases";
import { Button } from "@loom/ui/components/button";
import { DropdownMenu, DropdownMenuTrigger } from "@loom/ui/components/dropdown-menu";
import { Input } from "@loom/ui/components/input";
import { cn } from "@loom/ui/lib/class-names";
import { touchSized } from "@loom/ui/lib/touch";
import { useQueryClient } from "@tanstack/react-query";
import { Ellipsis, GripVertical, Plus } from "lucide-react";
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
} from "react";
import { formatChord } from "../keyboard/chords.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import { TreeDropdownItems, type TreeMenuItem } from "../shell/tree-menu.tsx";
import { addOption, changeOption, removeOption } from "./property-changes.ts";
import { OptionTag } from "./values/option-tag.tsx";

const platform = detectPlatform();
const lastOfPart = "Each part keeps at least one.";

/** Where a dragged one would go: into this list, in front of this one or last. */
interface Spot {
  part: StatusPart | undefined;
  before: string | null;
}

export function PropertyOptions({
  databaseId,
  property,
  isNew,
}: {
  databaseId: string;
  property: Property;
  /** It was just made, so its values come next. */
  isNew: boolean;
}) {
  const queryClient = useQueryClient();
  const lists = useRef<HTMLDivElement>(null);
  const [dragged, setDragged] = useState<Option | null>(null);
  const [spot, setSpot] = useState<Spot | null>(null);
  /** What has the focus once the lists are drawn again: moving it there takes it away. */
  const toFocus = useRef<string | null>(null);
  useLayoutEffect(() => {
    const id = toFocus.current;
    toFocus.current = null;
    if (id) lists.current?.querySelector<HTMLElement>(`[data-focus="${id}"]`)?.focus();
  });
  const which = { databaseId, property };
  const move = (option: Option, to: Parameters<typeof changeOption>[3]) =>
    void changeOption(queryClient, which, option, to);
  const step = (option: Option, among: readonly Option[], by: 1 | -1, focus?: string) => {
    const at = among.indexOf(option);
    if (!among[at + by]) return;
    toFocus.current = focus ?? null;
    move(option, { before: among[by === 1 ? at + 2 : at - 1]?.id ?? null });
  };

  const drop = (event: DragEvent) => {
    event.preventDefault();
    if (dragged && spot)
      move(dragged, { ...(spot.part ? { part: spot.part } : {}), before: spot.before });
    setDragged(null);
    setSpot(null);
  };
  const over = (event: DragEvent, { part, before }: Spot) => {
    // It says nothing where a drop would do nothing.
    if (!dragged || (part !== dragged.part && isLastOfPart(property, dragged))) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "move";
    if (spot?.part !== part || spot?.before !== before) setSpot({ part, before });
  };

  const listOf = (part: StatusPart | undefined, name: string) => {
    const options = optionsOf(property).filter((option) => option.part === part);
    return (
      <section
        key={name}
        aria-label={name}
        className="flex flex-col gap-0.5"
        onDragOver={(event) => over(event, { part, before: null })}
        onDrop={drop}
      >
        <h3 className="flex min-h-7 items-center px-1 text-xs text-muted-foreground">
          {part ? <OptionTag option={{ name, part }} /> : name}
        </h3>
        <ul aria-label={name} className="flex flex-col">
          {options.map((option, index) => {
            const next = options[index + 1]?.id ?? null;
            const others = statusParts.filter((each) => each !== part);
            const stays = isLastOfPart(property, option) ? lastOfPart : null;
            const items: TreeMenuItem[] = [
              {
                label: "Move up",
                keys: formatChord("Alt+ArrowUp", platform),
                withheld: index === 0 ? "It is the first one." : null,
                run: () => step(option, options, -1),
              },
              {
                label: "Move down",
                keys: formatChord("Alt+ArrowDown", platform),
                withheld: next === null ? "It is the last one." : null,
                run: () => step(option, options, 1),
              },
              ...(part ? others : []).map((to, at) => ({
                label: `Move to ${partNames[to]}`,
                separated: at === 0,
                withheld: stays,
                run: () => {
                  toFocus.current = `more ${option.id}`;
                  move(option, { part: to });
                },
              })),
              {
                label: "Delete",
                separated: true,
                withheld: stays,
                run: () => {
                  const beside = options[index + 1] ?? options[index - 1];
                  toFocus.current = beside ? `more ${beside.id}` : null;
                  void removeOption(queryClient, which, option);
                },
              },
            ];
            return (
              <li
                key={option.id}
                className={cn(
                  "relative flex items-start",
                  dragged?.id === option.id && "opacity-50",
                )}
                onDragOver={(event) => {
                  const { top, height } = event.currentTarget.getBoundingClientRect();
                  over(event, {
                    part,
                    before: event.clientY < top + height / 2 ? option.id : next,
                  });
                }}
                onKeyDown={(event) => {
                  const by = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
                  if (!event.altKey || !by) return;
                  event.preventDefault();
                  step(option, options, by, `name ${option.id}`);
                }}
              >
                {spot && spot.part === part && spot.before === option.id && <DropLine />}
                <span
                  aria-hidden
                  draggable={!touchSized()}
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = "move";
                    event.dataTransfer.setData("application/x-loom-option", option.id);
                    event.dataTransfer.setDragImage(event.currentTarget.parentElement!, 8, 16);
                    setDragged(option);
                  }}
                  onDragEnd={() => {
                    setDragged(null);
                    setSpot(null);
                  }}
                  className="flex h-8 w-5 shrink-0 cursor-grab items-center justify-center text-muted-foreground touch:hidden"
                >
                  <GripVertical className="size-3.5" />
                </span>
                <OptionName
                  option={option}
                  property={property}
                  keep={(to) => move(option, { name: to })}
                />
                <DropdownMenu modal={false}>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="mt-0.5 touch:mt-0"
                      data-focus={`more ${option.id}`}
                      aria-label={`More for ${option.name}`}
                    >
                      <Ellipsis />
                    </Button>
                  </DropdownMenuTrigger>
                  <TreeDropdownItems items={items} />
                </DropdownMenu>
              </li>
            );
          })}
          <li className="relative flex items-start">
            {spot && spot.part === part && spot.before === null && <DropLine />}
            <span
              aria-hidden
              className="flex h-8 w-5 shrink-0 items-center justify-center text-muted-foreground touch:hidden"
            >
              <Plus className="size-3.5" />
            </span>
            <NewOption
              property={property}
              label={part ? `New status under ${name}` : "New value"}
              autoFocus={isNew && !part && !touchSized()}
              add={(added) => addOption(queryClient, which, { name: added, part })}
            />
          </li>
        </ul>
      </section>
    );
  };
  return (
    <div ref={lists} className="flex flex-col gap-1.5">
      {property.type === "status"
        ? statusParts.map((part) => listOf(part, partNames[part]))
        : listOf(undefined, "Values")}
    </div>
  );
}

function DropLine() {
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute inset-x-1 -top-px z-20 h-0.5 rounded-full bg-strong"
    />
  );
}

/** A name in its field, kept by Enter and by leaving it. What can't be one leaves the one it has. */
function OptionName({
  option: { id, name },
  property,
  keep,
}: {
  option: Option;
  property: Property;
  keep: (name: string) => void;
}) {
  /** While it is changed. */
  const [typed, setTyped] = useState<string | null>(null);
  const trouble = typed === null ? null : optionTrouble(typed, property, id);
  const keepTyped = () => {
    const words = typed?.trim();
    if (!trouble && words && words !== name) keep(words);
    setTyped(null);
  };
  return (
    <OptionField
      label={`Name of ${name}`}
      mark={`name ${id}`}
      words={typed ?? name}
      trouble={trouble}
      onWords={setTyped}
      onBlur={keepTyped}
      onEnter={() => trouble === null && keepTyped()}
    />
  );
}

function NewOption({
  property,
  label,
  autoFocus,
  add,
}: {
  property: Property;
  label: string;
  autoFocus: boolean;
  add: (name: string) => Promise<Option | null>;
}) {
  const [words, setWords] = useState("");
  const trouble = optionTrouble(words, property);
  const keep = async () => {
    const name = words.trim();
    if (trouble || !name) return;
    setWords("");
    // It is typed again only when nobody typed on meanwhile.
    if (!(await add(name))) setWords((now) => now || name);
  };
  return (
    <OptionField
      label={label}
      placeholder={property.type === "status" ? "New status" : "New value"}
      autoFocus={autoFocus}
      words={words}
      trouble={trouble}
      onWords={setWords}
      onBlur={() => void keep()}
      onEnter={() => void keep()}
    />
  );
}

function OptionField({
  label,
  mark,
  placeholder,
  autoFocus = false,
  words,
  trouble,
  onWords,
  onBlur,
  onEnter,
}: {
  label: string;
  mark?: string;
  placeholder?: string;
  autoFocus?: boolean;
  words: string;
  trouble: string | null;
  onWords: (words: string) => void;
  onBlur: () => void;
  onEnter: () => void;
}) {
  const why = useId();
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      <Input
        variant="listed"
        autoFocus={autoFocus}
        aria-label={label}
        data-focus={mark}
        placeholder={placeholder}
        aria-invalid={trouble !== null || undefined}
        aria-describedby={trouble === null ? undefined : why}
        enterKeyHint="done"
        value={words}
        onChange={(event) => onWords(event.target.value)}
        onBlur={onBlur}
        onKeyDown={(event: KeyboardEvent) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          onEnter();
        }}
      />
      {trouble !== null && (
        <span id={why} role="alert" className="px-2 py-1 text-xs text-destructive">
          {trouble}
        </span>
      )}
    </span>
  );
}
