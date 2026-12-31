// Search (Mod+K): one box over everything in Loom, by name and by text, and the
// commands below (https://github.com/pascalklassen/loom/issues/40). Before
// anything is typed it lists what was opened last, so Mod+K, Enter goes back.
// Narrowed (narrow-search.tsx), it lists only what is left, also before typing.

import { t } from "@loom/language";
import { directlyIn, marksIn, searchWords, type SearchResult } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import {
  Command,
  CommandDialog,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@loom/ui/components/command";
import { Kbd } from "@loom/ui/components/kbd";
import { cn } from "@loom/ui/lib/class-names";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { FileCode, FilePlus, Sparkles, SearchX, SquareChevronRight, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useComposerStore } from "../chats/composer-store.ts";
import { withReason } from "../failure.ts";
import { shortcutLabel } from "../keyboard/shortcut-label.ts";
import { Marked } from "../marked.tsx";
import { newPage } from "../pages/pages-query.ts";
import { useProjects } from "../projects/projects-query.ts";
import { useSettings } from "../settings/settings-query.ts";
import { checkoutHere, pagePlaceHere } from "../shell/here.ts";
import { homeLink, trashLink } from "../shell/links.ts";
import { useRecent } from "../shell/recent-things.ts";
import { titleAlone, useThings, type Thing } from "../shell/things.tsx";
import { step, useTrail } from "../shell/trail.ts";
import { openTab } from "../workbench/open-tab.ts";
import { fileTabOf, panelId } from "../workbench/panel-kinds.ts";
import { workspacesQuery } from "../workspaces/workspaces-query.ts";
import { findCommands } from "./commands.ts";
import { useFound, type Found } from "./found.ts";
import { everything, isNarrow, NarrowSearch, type Narrowing } from "./narrow-search.tsx";
import { usePaletteStore } from "./palette-store.ts";
import { showPassage } from "./passage-to-show.ts";

/** How many of the things opened last it lists. */
const lastOpened = 8;
/** How many results show at first, and how many more on scrolling. */
const atOnce = 20;

export function CommandPalette() {
  const open = usePaletteStore((state) => state.open);
  const setOpen = usePaletteStore((state) => state.setOpen);
  // What the person chose, run once the box has closed and focus is back,
  // so an action that moves focus (into a group, a dialog) keeps it there.
  const chosen = useRef<(() => void) | null>(null);
  return (
    <CommandDialog
      open={open}
      onOpenChange={setOpen}
      onCloseAutoFocus={() => {
        const run = chosen.current;
        chosen.current = null;
        // After the dialog has put focus back where it was.
        if (run) queueMicrotask(run);
      }}
      title={t("search.title")}
      description={t("search.about")}
      phone="fills"
      className="sm:max-w-xl"
    >
      <Search
        choose={(run) => {
          chosen.current = run;
          setOpen(false);
        }}
        close={() => setOpen(false)}
      />
    </CommandDialog>
  );
}

/** One line of the list, whatever it leads to. */
interface Row {
  key: string;
  icon: ReactNode;
  title: string;
  /** In grey at its end: the Project it is in. */
  where?: string;
  /** Its Workspace is closed, or it is one that is. */
  closed?: boolean;
  /** For a match in the text, the words around it. */
  passage?: string | null;
  /** The file in the Page that says it. */
  inFile?: string | undefined;
  /** It isn't something found, so what was typed isn't marked in it. */
  said?: boolean;
  /** It stands back behind what was found. */
  quiet?: boolean;
  /** Why it can't be chosen now. */
  withheld?: string | null | undefined;
  /** An action whose shortcut does the same. */
  shortcutOf?: string | undefined;
  /** It changes what Search shows, which stays open. */
  stays?: boolean;
  run: () => void;
}

/** The box and its list. It is there only while it is open, so closing forgets what was typed. */
function Search({ choose, close }: { choose: (run: () => void) => void; close: () => void }) {
  const router = useRouter();
  const [typed, setTyped] = useState("");
  const [shown, setShown] = useState(atOnce);
  const current = useTrail().at(-1);
  const recent = useRecent((state) => state.keys);
  const projects = useProjects() ?? [];
  const place = pagePlaceHere(router);
  const inProject = useProjectHere();
  // As it was when the box opened: the list doesn't turn round under the person.
  const [from] = useState({ projectId: inProject, recent });
  const typedNow = typed.trim();
  const [narrowing, setNarrowing] = useState(everything);
  const { found, inTrash, settled, failure, more } = useFound(typedNow, from, narrowing);
  const rowOf = useRows();
  const input = useRef<HTMLInputElement>(null);
  const narrow = (change: Partial<Narrowing>) => {
    setNarrowing((now) => ({ ...now, ...change }));
    // To type on, or to go through what is left.
    input.current?.focus();
  };

  // The lines stay as they are until all of them answer what is typed, so none
  // moves away under the pointer.
  const [answered, setAnswered] = useState({ text: "", narrowing: everything });
  if (settled && (answered.text !== typedNow || answered.narrowing !== narrowing)) {
    setAnswered({ text: typedNow, narrowing });
    setShown(atOnce);
  }
  const { text } = answered;
  const isLess = isNarrow(answered.narrowing);
  const words = searchWords(text);
  const commands =
    text === "" || isLess
      ? []
      : findCommands(text, words, { router }, { projects }).map(
          ({ id, title, detail, ...rest }): Row => ({
            key: `command:${id}`,
            icon: <SquareChevronRight aria-hidden />,
            title,
            ...(detail ? { where: detail } : {}),
            ...rest,
          }),
        );
  const results =
    text === "" && !isLess
      ? rowOf.opened(recent.filter((key) => key !== current))
      : found.flatMap((each) => rowOf.found(each, text) ?? []);
  const nothing = text !== "" && results.length === 0 && commands.length === 0;
  const project = projects.find(({ id }) => id === place?.projectId);
  const everywhere: Row = {
    key: "everywhere",
    icon: <SearchX aria-hidden />,
    title: t("search.everywhere", { text }),
    said: true,
    stays: true,
    run: () => narrow(everything),
  };
  const offered: Row[] =
    nothing && isLess && !failure
      ? [everywhere]
      : nothing && project && !failure
        ? [
            {
              key: "new-page",
              icon: <FilePlus aria-hidden />,
              title: t("search.newPage", { text }),
              where: project.name,
              said: true,
              run: () => void newPage(router, directlyIn(project.id), { title: text }),
            },
            {
              key: "ask-claude",
              icon: <Sparkles aria-hidden />,
              title: t("search.askClaude", { text }),
              where: t("things.allProjects"),
              said: true,
              run: () => {
                useComposerStore.getState().askAcrossProjects(text);
                void router.navigate(homeLink);
              },
            },
          ]
        : [];
  const trash: Row[] =
    text !== "" && !isLess && inTrash > 0
      ? [
          {
            key: "trash",
            icon: <Trash2 aria-hidden />,
            title: t(results.length > 0 ? "search.moreInTrash" : "search.inTrash", {
              number: inTrash,
            }),
            said: true,
            quiet: true,
            run: () => void router.navigate({ ...trashLink, search: { find: text } }),
          },
        ]
      : [];
  const visible = results.slice(0, shown);
  const rows = [...visible, ...commands, ...offered, ...trash];
  const moreToCome = results.length > shown || more !== undefined;
  const showMore = () => {
    if (results.length < shown + atOnce) more?.();
    setShown((count) => (count <= results.length ? count + atOnce : count));
  };

  const [picked, pick] = usePicked(rows, answered);
  const take = ({ stays, run }: Row) => (stays ? run() : choose(run));
  // Enter before the answer is there takes what the answer puts first.
  const [enterFor, setEnterFor] = useState<string | null>(null);
  const first = rows.find(({ withheld }) => !withheld);
  useEffect(() => {
    if (enterFor === null || !settled) return;
    setEnterFor(null);
    if (enterFor === typedNow && first && !first.stays) choose(first.run);
  }, [enterFor, settled, typedNow, first, choose]);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || settled || event.nativeEvent.isComposing) return;
    event.preventDefault();
    setEnterFor(typedNow);
  };

  const line = (row: Row) => (
    <ResultRow key={row.key} row={row} words={row.said ? [] : words} onChoose={() => take(row)} />
  );
  return (
    <Command
      label={t("search.title")}
      shouldFilter={false}
      loop
      value={picked}
      onValueChange={pick}
      onKeyDown={onKeyDown}
    >
      <div className="flex items-center">
        <div className="min-w-0 flex-1">
          <CommandInput
            ref={input}
            placeholder={t("search.everything")}
            value={typed}
            onValueChange={setTyped}
          />
        </div>
        {/* Nothing is left beside the box to tap there. */}
        <Button variant="ghost" size="sm" className="mt-1 md:hidden" onClick={close}>
          {t("common.cancel")}
        </Button>
      </div>
      <NarrowSearch
        narrowing={narrowing}
        withFiles={checkoutHere(router) !== null}
        onChange={narrow}
      />
      {failure && <Said>{withReason(t("search.failed"), failure)}</Said>}
      {nothing && !failure && (
        <Said>{t(isLess ? "search.nothingLeft" : "search.nothing", { text })}</Said>
      )}
      {text === "" && results.length === 0 && !failure && (
        <Said>
          {t(
            !isLess
              ? "search.finds"
              : answered.narrowing.kind === "file"
                ? "search.typeAFile"
                : "search.nothingHere",
          )}
        </Said>
      )}
      <CommandList
        label={text === "" && !isLess ? t("search.openedLast") : t("search.results")}
        aria-busy={!settled}
        className="max-md:max-h-none max-md:flex-1"
      >
        <CommandGroup>
          {visible.map(line)}
          {moreToCome && <MoreToCome key={shown + found.length} show={showMore} />}
          {visible.length > 0 && commands.length > 0 && (
            <CommandSeparator alwaysRender aria-hidden className="my-1" />
          )}
          {commands.map(line)}
          {offered.map(line)}
          {trash.map(line)}
        </CommandGroup>
      </CommandList>
    </Command>
  );
}

function Said({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="px-3 py-3 text-row text-muted-foreground">
      {children}
    </p>
  );
}

/** The Project the person is in; not one they aren't in, which `pagePlaceHere` may name. */
function useProjectHere(): string | null {
  const trail = useTrail();
  const at = trail.find((key) => key.startsWith(step.project("")));
  return at?.slice(step.project("").length) ?? null;
}

/** Makes lines of what was opened and what was found; none of what this window doesn't know, or no more. */
function useRows() {
  const router = useRouter();
  const thingAt = useThings();
  const workspaces = useQuery(workspacesQuery).data ?? [];
  const lineOf = (thing: Thing): Row => ({
    key: thing.key,
    icon: thing.icon,
    title: titleAlone(thing),
    where: thing.within[0] ?? t("things.project"),
    closed: thing.closed ?? false,
    run: () => void router.navigate(thing.link),
  });
  /** What holds the text a result matched by: a Workspace's is its chat. */
  const textOf = ({ kind, id }: SearchResult) =>
    kind === "workspace"
      ? step.chat(workspaces.find((each) => each.id === id)?.sessionId ?? "")
      : `${kind}:${id}`;
  return {
    opened: (keys: readonly string[]): Row[] =>
      keys
        .flatMap((key) => {
          const thing = thingAt(key);
          return thing ? [lineOf(thing)] : [];
        })
        .slice(0, lastOpened),
    found: (each: Found, text: string): Row | undefined => {
      if (each.kind === "file") {
        const { path } = each;
        const slash = path.lastIndexOf("/");
        return {
          key: `file:${path}`,
          icon: <FileCode aria-hidden />,
          title: path.slice(slash + 1),
          ...(slash === -1 ? {} : { where: path.slice(0, slash) }),
          run: () => openTab(router, panelId(fileTabOf(path))),
        };
      }
      const { result } = each;
      const thing = thingAt(`${result.kind}:${result.id}`);
      if (!thing) return undefined;
      const line = lineOf(thing);
      if (result.by !== "text") return line;
      return {
        ...line,
        passage: result.passage,
        inFile: result.file?.name,
        run: () => {
          showPassage(textOf(result), text, result.file?.id);
          line.run();
        },
      };
    },
  };
}

/**
 * The line that is picked: the first one of each new answer, until the person
 * moves on from there. `answered` is what the lines answer, another one each time.
 */
function usePicked(rows: readonly Row[], answered: object) {
  const [picked, setPicked] = useState<{ key: string; by: object } | null>(null);
  const stands = picked && picked.by === answered && rows.some(({ key }) => key === picked.key);
  const first = rows.find(({ withheld }) => !withheld)?.key ?? "";
  return [stands ? picked.key : first, (key: string) => setPicked({ key, by: answered })] as const;
}

function ResultRow({
  row: { key, icon, title, where, closed, quiet, passage, inFile, withheld, shortcutOf },
  words,
  onChoose,
}: {
  row: Row;
  words: readonly string[];
  onChoose: () => void;
}) {
  const overrides = useSettings()?.keybindings;
  const shortcut = shortcutOf && shortcutLabel(shortcutOf, overrides);
  return (
    <CommandItem value={key} disabled={Boolean(withheld)} onSelect={onChoose}>
      <span
        className={cn(
          "flex size-4 shrink-0 items-center justify-center",
          passage && "mt-0.5 self-start",
        )}
      >
        {icon}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        {/* Why it can't run goes below the name where both don't fit. */}
        <span className={cn("flex min-w-0 items-center gap-x-3", withheld && "flex-wrap")}>
          <span className={cn("min-w-0 truncate", quiet && "text-muted-foreground")}>
            <Marked text={title} marks={marksIn(title, words, { typos: true })} />
          </span>
          {withheld && <span className="text-muted-foreground">{withheld}</span>}
          {/* Also without words: it keeps the kit's check mark away. */}
          <CommandShortcut className="max-w-2/5 min-w-0 shrink-0">
            <span className="flex items-center gap-1.5">
              {where && <span className="truncate">{where}</span>}
              {closed && <span className="shrink-0">· {t("search.closed")}</span>}
              {shortcut && <Kbd>{shortcut}</Kbd>}
            </span>
          </CommandShortcut>
        </span>
        {passage && (
          <span className="flex min-w-0 gap-1 text-muted-foreground">
            {inFile && <InFile name={inFile} />}
            <span className="min-w-0 truncate">
              <Marked text={passage} marks={marksIn(passage, words)} />
            </span>
          </span>
        )}
      </span>
    </CommandItem>
  );
}

/**
 * The file that says what follows. A long name gives way, so that the words it is about
 * stay in sight, but for its ending, which says that it is a file.
 */
function InFile({ name }: { name: string }) {
  const [, stem = name, ending = ""] = /^(.+)(\.\w{1,8})$/.exec(name) ?? [];
  return (
    <span className="flex max-w-2/5 shrink-0">
      <span className="truncate">{t("search.inFile", { file: stem })}</span>
      <span className="shrink-0">{`${ending}: `}</span>
    </span>
  );
}

/** At the end of the results so far: brings more as soon as it is nearly in sight. */
function MoreToCome({ show }: { show: () => void }) {
  const end = useRef<HTMLDivElement>(null);
  const latest = useRef(show);
  useEffect(() => {
    latest.current = show;
  });
  useEffect(() => {
    if (!end.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        // A busy window tells of several changes at once: the last is how it is now.
        if (entries.at(-1)?.isIntersecting) latest.current();
      },
      { root: end.current.closest("[cmdk-list]"), rootMargin: "200px" },
    );
    observer.observe(end.current);
    return () => observer.disconnect();
  }, []);
  return <div ref={end} aria-hidden className="h-px" />;
}
