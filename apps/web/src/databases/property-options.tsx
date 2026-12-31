// The values a Choice, Tags or a Status can have, in the Property's panel: renamed,
// given a colour, put in order and deleted right in a list, by dragging, by Alt+↑ and Alt+↓, or by
// "…". A Status has one list for each part, and each keeps at least one.

import {
  optionColours,
  statusParts,
  type Option,
  type OptionColour,
  type Property,
  type StatusPart,
} from "@loom/contract";
import {
  isLastOfPart,
  optionColourName,
  optionsOf,
  optionTrouble,
  partName,
  takesColours,
} from "@loom/databases";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { DropdownMenu, DropdownMenuTrigger } from "@loom/ui/components/dropdown-menu";
import { ColourSwatch } from "@loom/ui/components/status";
import { cn } from "@loom/ui/lib/class-names";
import { touchSized } from "@loom/ui/lib/touch";
import { useQueryClient } from "@tanstack/react-query";
import { Ellipsis, GripVertical, Plus } from "lucide-react";
import { useLayoutEffect, useRef, useState, type DragEvent } from "react";
import { formatChord } from "../keyboard/chords.ts";
import { detectPlatform } from "../keyboard/platform.ts";
import { TreeDropdownItems, type TreeMenuItem } from "../shell/tree-menu.tsx";
import { NameField, OtherName } from "./name-field.tsx";
import { Picker } from "./picker.tsx";
import { addOption, changeOption, removeOption } from "./property-changes.ts";
import { OptionTag } from "./values/option-tag.tsx";

const platform = detectPlatform();

/** Each colour as a tag has it, and grey for none. */
const swatches = () =>
  [null, ...optionColours].map((id) => ({
    id,
    name: id ? optionColourName(id) : t("databases.setup.noColor"),
    sign: <ColourSwatch colour={id ?? "quiet"} />,
  }));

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
            const stays = isLastOfPart(property, option) ? t("databases.setup.lastOfPart") : null;
            const items: TreeMenuItem[] = [
              {
                label: t("shell.moveUp"),
                keys: formatChord("Alt+ArrowUp", platform),
                withheld: index === 0 ? t("databases.view.first") : null,
                run: () => step(option, options, -1),
              },
              {
                label: t("shell.moveDown"),
                keys: formatChord("Alt+ArrowDown", platform),
                withheld: next === null ? t("databases.view.last") : null,
                run: () => step(option, options, 1),
              },
              ...(part ? others : []).map((to, at) => ({
                label: t("databases.setup.moveTo", { part: partName(to) }),
                separated: at === 0,
                withheld: stays,
                run: () => {
                  toFocus.current = `more ${option.id}`;
                  move(option, { part: to });
                },
              })),
              {
                label: t("shell.delete"),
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
                  className="flex h-control w-5 shrink-0 cursor-grab items-center justify-center text-muted-foreground touch:hidden"
                >
                  <GripVertical className="size-3.5" />
                </span>
                <OtherName
                  listed
                  autoFocus={false}
                  label={t("databases.setup.optionName", { option: option.name })}
                  data-focus={`name ${option.id}`}
                  name={option.name}
                  troubleWith={(words) => optionTrouble(words, property, option.id)}
                  keep={(words) => move(option, { name: words })}
                />
                {takesColours(property) && (
                  <span className="mt-0.5 flex shrink-0 touch:mt-0">
                    <Picker<OptionColour | null>
                      bySign
                      signAlone
                      label={t("databases.setup.optionColor", { option: option.name })}
                      now={option.colour ?? null}
                      choices={swatches()}
                      onPick={(colour) => move(option, { colour })}
                    />
                  </span>
                )}
                <DropdownMenu modal={false}>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="mt-0.5 touch:mt-0"
                      data-focus={`more ${option.id}`}
                      aria-label={t("shell.moreFor", { title: option.name })}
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
              className="flex h-control w-5 shrink-0 items-center justify-center text-muted-foreground touch:hidden"
            >
              <Plus className="size-3.5" />
            </span>
            <NewOption
              property={property}
              label={
                part
                  ? t("databases.setup.newStatusUnder", { part: name })
                  : t("databases.setup.newValue")
              }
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
        ? statusParts.map((part) => listOf(part, partName(part)))
        : listOf(undefined, t("databases.setup.options"))}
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
    <NameField
      listed
      label={label}
      placeholder={t(
        property.type === "status" ? "databases.setup.newStatus" : "databases.setup.newValue",
      )}
      autoFocus={autoFocus}
      name={words}
      trouble={trouble}
      onName={setWords}
      onBlur={() => void keep()}
      onKeyDown={(event) => {
        if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
        event.preventDefault();
        void keep();
      }}
    />
  );
}
