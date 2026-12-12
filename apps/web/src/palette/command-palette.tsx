// Mod+K: every place and every available action, searchable.

import { Kbd } from "@loom/ui/components/kbd";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "@loom/ui/components/command";
import { useRouter } from "@tanstack/react-router";
import { type Action, actions } from "../keyboard/actions.ts";
import { shortcutLabel } from "../keyboard/shortcut-label.ts";
import type { Keybindings } from "../keyboard/keyboard-router.ts";
import { useSessions } from "../chats/sessions-query.ts";
import { useProjects } from "../projects/projects-query.ts";
import { useSettings } from "../settings/settings-query.ts";
import { useQuery } from "@tanstack/react-query";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import { openPanelHere, openTab } from "../workbench/open-tab.ts";
import { usePaletteStore } from "./palette-store.ts";
import { allPlaces } from "./places.ts";

const actionGroups = ["View", "Theme"] as const;

export function CommandPalette() {
  const open = usePaletteStore((state) => state.open);
  const setOpen = usePaletteStore((state) => state.setOpen);
  const router = useRouter();
  const projects = useProjects() ?? [];
  const sessions = useSessions() ?? [];
  const workspaces = useQuery(workspacesQuery).data ?? [];
  const keybindings = useSettings()?.keybindings ?? noOverrides;

  // Close first, so focus returns before the action moves it.
  const choose = (run: () => void) => {
    setOpen(false);
    run();
  };

  const available = (action: Action) =>
    open && (action.available ? action.available({ router }) : true);

  return (
    <CommandDialog
      open={open}
      onOpenChange={setOpen}
      title="Search places and actions"
      description="Type to filter; Enter goes there or runs it."
    >
      <Command>
        <CommandInput placeholder="Search places and actions" />
        <CommandList>
          <CommandEmpty>Nothing matches.</CommandEmpty>
          <CommandGroup heading="Places">
            {allPlaces({ projects, sessions, workspaces }).map((place) => (
              <CommandItem
                key={place.id}
                value={place.id}
                keywords={[place.title, place.detail ?? "", ...(place.keywords ?? [])]}
                onSelect={() =>
                  choose(() =>
                    "tab" in place.link
                      ? openTab(router, place.link.tab)
                      : "panel" in place.link
                        ? openPanelHere(router, place.link.panel)
                        : void router.navigate(place.link),
                  )
                }
              >
                <span>{place.title}</span>
                {place.detail && (
                  <span className="text-row text-muted-foreground">{place.detail}</span>
                )}
                {place.shortcutOf && (
                  <Shortcut actionId={place.shortcutOf} overrides={keybindings} />
                )}
              </CommandItem>
            ))}
          </CommandGroup>
          {actionGroups.map((group) => {
            const shown = actions.filter((action) => action.group === group && available(action));
            if (shown.length === 0) return null;
            return (
              <CommandGroup key={group} heading={group}>
                {shown.map((action) => (
                  <CommandItem
                    key={action.id}
                    value={action.id}
                    keywords={[action.title, ...(action.keywords ?? [])]}
                    onSelect={() => choose(() => action.run({ router }))}
                  >
                    <span>{action.title}</span>
                    <Shortcut actionId={action.id} overrides={keybindings} />
                  </CommandItem>
                ))}
              </CommandGroup>
            );
          })}
        </CommandList>
      </Command>
    </CommandDialog>
  );
}

const noOverrides: Keybindings = {};

function Shortcut({ actionId, overrides }: { actionId: string; overrides: Keybindings }) {
  const label = shortcutLabel(actionId, overrides);
  return label ? (
    <CommandShortcut>
      <Kbd>{label}</Kbd>
    </CommandShortcut>
  ) : null;
}
