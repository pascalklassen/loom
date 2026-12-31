// The places a "Move to…" can lead to, with a search over them.

import { t } from "@loom/language";
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@loom/ui/components/command";
import type { ReactNode } from "react";

export interface ListedPlace {
  key: string;
  icon: ReactNode;
  title: string;
  /** What it is in, or why it can't be picked. */
  aside: string;
  disabled?: boolean;
}

export function PlaceList<Place extends ListedPlace>({
  places,
  search,
  onSearch,
  onPick,
  prompt,
  label,
  nothing,
}: {
  /** Those that fit what is searched, the best first. */
  places: readonly Place[];
  search: string;
  onSearch: (search: string) => void;
  onPick: (place: Place) => void;
  /** Stands in the empty search. */
  prompt: string;
  /** Names the search. */
  label: string;
  /** Stands there when no place fits. */
  nothing: string;
}) {
  return (
    <Command shouldFilter={false}>
      <CommandInput
        placeholder={prompt}
        aria-label={label}
        value={search}
        onValueChange={onSearch}
      />
      <CommandList>
        <CommandGroup>
          {/* An option, since a list box without any is none. */}
          {places.length === 0 && (
            <CommandItem disabled value="none">
              {nothing}
            </CommandItem>
          )}
          {places.map((place) => (
            <CommandItem
              key={place.key}
              value={place.key}
              disabled={place.disabled ?? false}
              onSelect={() => onPick(place)}
            >
              {place.icon}
              <span className="truncate">{place.title}</span>
              <span className="min-w-0 flex-1 truncate text-2xs text-muted-foreground group-data-[selected=true]/command-item:text-foreground">
                {place.aside}
              </span>
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
      <span role="status" className="sr-only">
        {search.trim() !== "" && t("pages.found", { count: places.length })}
      </span>
    </Command>
  );
}
