// A field that narrows the list under it, in a value's panel: the arrows move, Enter
// or a press takes.

import { t } from "@loom/language";
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@loom/ui/components/command";
import { touchSized } from "@loom/ui/lib/touch";
import { useState, type ReactNode } from "react";

export interface PickLine {
  id: string;
  show: ReactNode;
  /** The row has it now. */
  picked?: boolean;
  /** It stands under the others, and a line sets it apart. */
  apart?: boolean;
  disabled?: boolean;
  run: () => void;
}

export function PickList({
  label,
  placeholder,
  linesFor,
  nothing,
  takeLast,
}: {
  label: string;
  placeholder: string;
  linesFor: (words: string) => PickLine[];
  /** What stands there without a line. */
  nothing?: string;
  /** Backspace in the empty field takes out the last one that is picked. */
  takeLast?: (() => void) | undefined;
}) {
  const [words, setWords] = useState("");
  const lines = linesFor(words.trim());
  // Until the person moves it stands at what is picked now, so that Enter alone changes nothing.
  const [moved, setMoved] = useState<string | null>(null);
  const at = moved ?? lines.find(({ picked }) => picked)?.id ?? "";
  return (
    <Command
      shouldFilter={false}
      loop
      label={label}
      value={at}
      onValueChange={setMoved}
      // In a sheet its field stands under the sheet's head.
      className="-m-1 h-auto w-auto max-md:-mx-2"
    >
      <CommandInput
        // A thumb picks from the list, half of which the keyboard would cover.
        autoFocus={!touchSized()}
        aria-label={label}
        placeholder={placeholder}
        value={words}
        onValueChange={setWords}
        onKeyDown={(event) => {
          // Held to empty the field, it goes no further.
          if (event.key === "Backspace" && words === "" && !event.repeat) takeLast?.();
        }}
      />
      <CommandList label={label} className="max-h-72">
        {/* An option, since a list box without any is none. */}
        {lines.length === 0 && nothing && (
          <CommandGroup>
            <CommandItem disabled value="none">
              {nothing}
            </CommandItem>
          </CommandGroup>
        )}
        {[lines.filter(({ apart }) => !apart), lines.filter(({ apart }) => apart)].map(
          (group, index) =>
            group.length > 0 && (
              <div key={index} className="not-first:border-t">
                <CommandGroup>
                  {group.map(({ id, show, picked = false, disabled = false, run }) => (
                    <CommandItem
                      key={id}
                      value={id}
                      disabled={disabled}
                      data-checked={picked}
                      onSelect={() => {
                        setWords("");
                        run();
                      }}
                    >
                      {show}
                      {picked && <span className="sr-only"> {t("databases.cell.picked")}</span>}
                    </CommandItem>
                  ))}
                </CommandGroup>
              </div>
            ),
        )}
      </CommandList>
    </Command>
  );
}
