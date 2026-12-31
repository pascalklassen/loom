// New Workspace's left pane: what the Workspace is made from. Five tabs
// (anything, Pages, GitHub, branches, a name), the base branch it starts from, a
// search field, and the results always listed under it: a name, Pages, issues and
// PRs, branches, emoji for a `:shortcode`. A result that can't be picked says
// why, or opens the Workspace that holds it.

import {
  itemReference,
  openWorkspaceFrom,
  pageTitle,
  type BaseBranches,
  type BranchItem,
  type CreateFromResults,
  type GithubFailure,
  type Page,
  type SourceItem,
  type Workspace,
} from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { Command, CommandGroup, CommandItem, CommandList } from "@loom/ui/components/command";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@loom/ui/components/dropdown-menu";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@loom/ui/components/input-group";
import { cn } from "@loom/ui/lib/class-names";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  ArrowRightLeft,
  ChevronDown,
  CircleDot,
  FileText,
  GitBranch,
  GitPullRequest,
  LoaderCircle,
  Search,
  Smile,
  Sparkles,
  Type,
} from "lucide-react";
import { useMemo, type KeyboardEvent, type RefObject } from "react";
import { Code } from "../code/code-spans.tsx";
import { pagesToLink } from "../pages/linked-pages.ts";
import { Filled, slot } from "../filled.tsx";
import { PageIcon } from "../pages/page-icon.tsx";
import { usePages } from "../pages/pages-query.ts";
import { orpc } from "../rpc/client.ts";
import { spinnerAfterMs, useAfter } from "../use-after.ts";
import { useSettled } from "../use-settled.ts";
import { emoji, emojiFor, typedShortcode, withEmoji } from "./emoji.ts";
import {
  isPullRequest,
  type CreateFromTab,
  type NewWorkspaceDraft,
  type Picked,
} from "./new-workspace-store.ts";

const tabs: readonly { key: CreateFromTab; icon: typeof Sparkles }[] = [
  { key: "anything", icon: Sparkles },
  { key: "pages", icon: FileText },
  { key: "github", icon: GitPullRequest },
  { key: "branches", icon: GitBranch },
  { key: "name", icon: Type },
];

/** A row's detail, muted, and as strong as the row while it is highlighted. */
const rowDetail =
  "text-2xs text-muted-foreground group-data-[selected=true]/command-item:text-foreground";

/** How many Pages are over the issues and PRs; the tab for Pages has more. */
const pagesInAnything = 3;
const pagesInTheirTab = 50;

/** The base branches and the branch prefix: also what a new branch name may not take. */
export function useBaseBranches(
  projectId: string,
  { enabled = true }: { enabled?: boolean } = {},
): BaseBranches | undefined {
  return useQuery({
    ...orpc.workspace.baseBranches.queryOptions({ input: { projectId } }),
    enabled,
    // A branch made since is caught by the server when Create asks.
    staleTime: 30_000,
  }).data;
}

export interface CreateFromProps {
  projectId: string;
  draft: NewWorkspaceDraft;
  update: (patch: Partial<NewWorkspaceDraft>) => void;
  /** A Page, issue, PR or branch was picked. */
  onPick: (picked: Picked) => void;
  /** What was picked is put back. */
  onUnpick: () => void;
  /** Opens the open Workspace that holds a result. */
  onOpenWorkspace: (workspaceId: string) => void;
  workspaces: readonly Workspace[];
  /** The titles of open Workspaces, by id, for "Open <title>". */
  workspaceTitles: ReadonlyMap<string, string>;
  /** Switches New Workspace to another Project, keeping what is typed. */
  onSwitchProject: (projectId: string) => void;
  projectNames: ReadonlyMap<string, string>;
  /** Enter was pressed with nothing to pick: the person goes on to the message. */
  onNext: () => void;
  inputRef: RefObject<HTMLInputElement | null>;
  /** Whether the search takes the focus as it opens. */
  autoFocus: boolean;
  /** Everything is filled in, so on a phone the results stay shut until the person goes to them. */
  foldedOnPhone: boolean;
  onUnfold: () => void;
}

export function CreateFrom(props: CreateFromProps) {
  const { projectId, draft, update } = props;
  const isName = draft.tab === "name";
  const isPages = draft.tab === "pages";
  // Loom knows its Pages and the name typed: only the rest is searched for.
  const asks = !isName && !isPages;
  const typed = isName ? draft.name : draft.query;
  const settled = useSettled(draft.query.trim(), 200);
  const search = useQuery({
    ...orpc.workspace.createFrom.queryOptions({
      input: {
        projectId,
        query: settled,
        among: draft.tab === "branches" ? "branches" : draft.tab === "github" ? "github" : "all",
      },
    }),
    enabled: asks,
    // A failed GitHub is asked again soon, so a search after `gh auth login` finds what it can now.
    staleTime: (query) => (query.state.data?.githubError ? 5_000 : 30_000),
    placeholderData: keepPreviousData,
  });
  const found: CreateFromResults | undefined = asks ? search.data : undefined;
  const searching = useAfter(
    asks && (search.isFetching || settled !== draft.query.trim()),
    spinnerAfterMs,
  );

  const allPages = usePages();
  const pages = useMemo(
    () =>
      draft.tab === "pages" || draft.tab === "anything"
        ? pagesToLink(
            // A Database is a list, not a change to make.
            (allPages ?? []).filter(({ database }) => !database),
            draft.query,
            { projectId, most: draft.tab === "pages" ? pagesInTheirTab : pagesInAnything },
          )
        : [],
    [allPages, draft.tab, draft.query, projectId],
  );

  const shortcode = typedShortcode(typed);
  const emojiRows = shortcode ? emojiFor(shortcode) : [];
  const offerName =
    (draft.tab === "anything" || isName) &&
    typed.trim() !== "" &&
    itemReference(typed.trim()) === null &&
    !shortcode;
  const setTyped = (text: string) => update(isName ? { name: text } : { query: text });
  const rows =
    emojiRows.length +
    (offerName && !isName ? 1 : 0) +
    pages.length +
    (found ? found.items.length + found.branches.length + (found.elsewhere ? 1 : 0) : 0);

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const picked = draft.picked;
    // Backspace in an empty field puts back what was picked; Alt+Enter opens it on GitHub.
    if (event.key === "Backspace" && typed === "" && picked) {
      event.preventDefault();
      props.onUnpick();
      return;
    }
    if (event.key === "Enter" && event.altKey && picked?.kind === "source") {
      event.preventDefault();
      window.open(picked.source.url, "_blank", "noopener");
      return;
    }
    if (event.key === "Enter" && !event.ctrlKey && !event.metaKey && rows === 0) {
      event.preventDefault();
      props.onNext();
    }
  };

  return (
    <div
      className="flex min-w-0 flex-col gap-2"
      onFocus={props.foldedOnPhone ? props.onUnfold : undefined}
    >
      {/* Under touch the tabs and a branch's name are wider than a phone: the branch goes under them. */}
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <div role="tablist" aria-label={t("workspaces.from.label")} className="flex gap-0.5">
          {tabs.map(({ key, icon: Icon }) => (
            <Button
              key={key}
              type="button"
              variant="pill"
              size="icon-sm"
              role="tab"
              aria-selected={draft.tab === key}
              aria-label={t(`workspaces.from.tabs.${key}`)}
              title={t(`workspaces.from.tabs.${key}`)}
              onClick={() => {
                update({ tab: key });
                props.inputRef.current?.focus();
              }}
            >
              <Icon />
            </Button>
          ))}
        </div>
        {isPullRequest(draft.picked) ? (
          <span className="text-2xs text-muted-foreground">{t("workspaces.from.prsBranch")}</span>
        ) : (
          <BaseBranchPicker
            projectId={projectId}
            value={draft.baseBranch}
            onChange={(baseBranch) => update({ baseBranch })}
          />
        )}
      </div>

      <Command shouldFilter={false} label={t("workspaces.from.results")} loop>
        <InputGroup>
          <InputGroupAddon>
            {searching ? <LoaderCircle className="animate-spin" /> : <Search />}
          </InputGroupAddon>
          <InputGroupInput
            ref={props.inputRef}
            // The dialog opens on what to make it from.
            autoFocus={props.autoFocus}
            aria-label={t(isName ? "workspaces.from.labelName" : "workspaces.from.label")}
            value={typed}
            placeholder={t(`workspaces.from.examples.${draft.tab}`)}
            onChange={(event) => setTyped(event.target.value)}
            onKeyDown={onKeyDown}
          />
          {(draft.tab === "anything" || isName) && (
            <InputGroupAddon align="inline-end">
              <EmojiButton
                onPick={(char) =>
                  setTyped(`${typed}${typed && !typed.endsWith(" ") ? " " : ""}${char}`)
                }
              />
            </InputGroupAddon>
          )}
        </InputGroup>
        {/* The results scroll here, a Tab stop, so they scroll from the keyboard too: cmdk keeps its list out of the Tab order. */}
        <div
          tabIndex={0}
          aria-label={t("workspaces.from.resultsShort")}
          role="group"
          // Nine rows high, whatever it holds, so the dialog keeps its height. Every row
          // is 32 px, a group's heading too (CommandGroup's `rows`), so it ends on a whole row;
          // under touch, seven rows of a thumb's 44 px.
          className={cn(
            "mt-1 h-72 touch:h-77 scroll-room-1 overflow-y-auto rounded-md pl-1 outline-none focus-visible:ring-2 focus-visible:ring-ring",
            props.foldedOnPhone && "max-md:hidden",
          )}
        >
          {/* Inside the results' height, so a note doesn't change the dialog's; first, so it is in view. */}
          {found?.githubError && (
            <p role="status" className="px-2 py-2 text-2xs text-muted-foreground">
              <GithubFailureNote failure={found.githubError} />
            </p>
          )}
          <CommandList hidden={rows === 0} scrolls={false}>
            {emojiRows.length > 0 && (
              <CommandGroup heading={t("workspaces.from.emoji")} variant="rows">
                {emojiRows.map((each) => (
                  <CommandItem
                    key={each.code}
                    value={`emoji:${each.code}`}
                    onSelect={() => setTyped(withEmoji(typed, each.char))}
                  >
                    <span aria-hidden>{each.char}</span>
                    <span className={rowDetail}>:{each.code}:</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {offerName && !isName && (
              <CommandGroup variant="rows">
                <CommandItem
                  value="name"
                  onSelect={() => update({ name: draft.query.trim(), query: "", picked: null })}
                >
                  <Type />
                  <span className="truncate">
                    {t("workspaces.from.useAsName", { name: draft.query.trim() })}
                  </span>
                </CommandItem>
              </CommandGroup>
            )}
            {found?.elsewhere && <Elsewhere {...props} elsewhere={found.elsewhere} />}
            {pages.length > 0 && (
              <CommandGroup heading={t("workspaces.from.tabs.pages")} variant="rows">
                {pages.map((page) => (
                  <PageRow key={page.id} page={page} {...props} />
                ))}
              </CommandGroup>
            )}
            {found && found.items.length > 0 && (
              <CommandGroup heading={t("workspaces.from.issues")} variant="rows">
                {found.items.map((item) => (
                  <SourceRow key={`${item.kind}-${item.number}`} item={item} {...props} />
                ))}
              </CommandGroup>
            )}
            {found && found.branches.length > 0 && (
              <CommandGroup heading={t("workspaces.from.tabs.branches")} variant="rows">
                {found.branches.map((branch) => (
                  <BranchRow key={branch.name} branch={branch} {...props} />
                ))}
              </CommandGroup>
            )}
          </CommandList>
          {rows === 0 && (isPages ? allPages : found) && !searching && (
            <p role="status" className="py-6 text-center text-row">
              {t(
                isPages
                  ? "workspaces.from.noPage"
                  : draft.tab === "branches"
                    ? "workspaces.from.noBranch"
                    : "workspaces.from.nothing",
              )}
            </p>
          )}
          {isName && (
            <p className="px-2 py-2 text-2xs text-muted-foreground">
              {t("workspaces.from.aboutName")}
            </p>
          )}
        </div>
      </Command>
    </div>
  );
}

/** Why GitHub couldn't be searched, in plain words, and what mends it. */
function GithubFailureNote({ failure }: { failure: GithubFailure }) {
  switch (failure) {
    case "signed-out":
      return (
        <Filled text={t("workspaces.from.signedOut", { command: slot })}>
          <Code>gh auth login</Code>
        </Filled>
      );
    case "no-gh":
      return (
        <Filled text={t("workspaces.from.noGh", { command: slot })}>
          <Code>gh auth login</Code>
        </Filled>
      );
    case "unreachable":
      return t("workspaces.from.unreachable");
    case "failed":
      return t("workspaces.from.failed");
  }
}

/** A Page is the Source of one open Workspace at a time: picking it then opens that one. */
function PageRow({
  page,
  projectId,
  onPick,
  onOpenWorkspace,
  workspaces,
  projectNames,
}: { page: Page } & CreateFromProps) {
  const holder = openWorkspaceFrom(workspaces, page.id);
  return (
    <CommandItem
      value={`page-${page.id}`}
      onSelect={() => {
        if (holder) onOpenWorkspace(holder.id);
        else onPick({ kind: "page", page });
      }}
    >
      <PageIcon {...page} />
      <span className="min-w-0 flex-1 truncate">{pageTitle(page)}</span>
      {page.projectId !== projectId && (
        <span className={`max-w-32 truncate ${rowDetail}`}>{projectNames.get(page.projectId)}</span>
      )}
      {/* Not its name: beside the Page's, which it often has too, both would be cut. */}
      {holder && <span className={`shrink-0 ${rowDetail}`}>{t("workspaces.open")}</span>}
    </CommandItem>
  );
}

function SourceRow({
  item,
  onPick,
  onOpenWorkspace,
  workspaceTitles,
}: { item: SourceItem } & CreateFromProps) {
  const Icon = item.kind === "pr" ? GitPullRequest : CircleDot;
  const holder = item.workspaceId
    ? (workspaceTitles.get(item.workspaceId) ?? t("workspaces.from.itsWorkspace"))
    : null;
  return (
    <CommandItem
      value={`${item.kind}-${item.number}`}
      disabled={item.fromFork}
      onSelect={() => {
        if (item.workspaceId) onOpenWorkspace(item.workspaceId);
        else {
          const { fromFork: _fork, workspaceId: _workspace, headBranch, ...source } = item;
          onPick({ kind: "source", source, headBranch });
        }
      }}
    >
      <Icon aria-label={t(item.kind === "pr" ? "workspaces.from.pr" : "workspaces.from.issue")} />
      <span className={rowDetail}>#{item.number}</span>
      <span className="min-w-0 flex-1 truncate">{item.title}</span>
      {item.fromFork && <span className={rowDetail}>{t("workspaces.from.fork")}</span>}
      {holder && (
        <span className={`truncate ${rowDetail}`}>
          {t("workspaces.from.openIt", { title: holder })}
        </span>
      )}
    </CommandItem>
  );
}

function BranchRow({
  branch,
  onPick,
  onOpenWorkspace,
  workspaceTitles,
}: { branch: BranchItem } & CreateFromProps) {
  const where = branch.checkedOut;
  const holder =
    where?.kind === "workspace"
      ? (workspaceTitles.get(where.workspaceId) ?? t("workspaces.from.itsWorkspace"))
      : null;
  return (
    <CommandItem
      value={`branch-${branch.name}`}
      disabled={where?.kind === "main" || where?.kind === "elsewhere"}
      onSelect={() => {
        if (where?.kind === "workspace") onOpenWorkspace(where.workspaceId);
        else onPick({ kind: "branch", name: branch.name });
      }}
    >
      <GitBranch aria-hidden />
      <span className="min-w-0 flex-1 truncate font-mono">{branch.name}</span>
      {branch.remoteOnly && !where && <span className={rowDetail}>origin</span>}
      {where?.kind === "main" && (
        <span className={rowDetail}>{t("workspaces.from.mainCheckout")}</span>
      )}
      {where?.kind === "elsewhere" && (
        <span title={where.path} className={`max-w-48 truncate ${rowDetail}`}>
          {t("workspaces.from.checkedOut", { path: where.path })}
        </span>
      )}
      {holder && (
        <span className={`truncate ${rowDetail}`}>
          {t("workspaces.from.openIt", { title: holder })}
        </span>
      )}
    </CommandItem>
  );
}

function Elsewhere({
  elsewhere,
  onSwitchProject,
  projectNames,
}: { elsewhere: NonNullable<CreateFromResults["elsewhere"]> } & CreateFromProps) {
  const name = elsewhere.projectId ? projectNames.get(elsewhere.projectId) : undefined;
  return (
    <CommandGroup variant="rows">
      <CommandItem
        value="elsewhere"
        disabled={!elsewhere.projectId}
        onSelect={() => elsewhere.projectId && onSwitchProject(elsewhere.projectId)}
      >
        <ArrowRightLeft aria-hidden />
        <span className="min-w-0 flex-1 truncate">
          {elsewhere.projectId
            ? t("workspaces.from.switchTo", { project: name ?? elsewhere.repo })
            : t("workspaces.from.notInLoom", { repository: elsewhere.repo })}
        </span>
      </CommandItem>
    </CommandGroup>
  );
}

/** Where the Workspace starts: origin's branches, then local ones; the Project's first. */
function BaseBranchPicker({
  projectId,
  value,
  onChange,
}: {
  projectId: string;
  value: string | null;
  onChange: (branch: string | null) => void;
}) {
  const bases = useBaseBranches(projectId);
  const current = value ?? bases?.default;
  const shown = current ? refName(bases, current) : "…";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="xs"
          aria-label={t("projects.baseBranchIs", { branch: shown })}
        >
          <GitBranch />
          <span className="max-w-40 truncate font-mono">{shown}</span>
          <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-72 overflow-y-auto">
        {bases?.branches.map((branch) => (
          <DropdownMenuItem
            key={branch.name}
            onSelect={() => onChange(branch.name === bases.default ? null : branch.name)}
          >
            <span className="font-mono">{refName(bases, branch.name)}</span>
            {branch.name === bases.default && (
              <span className="ml-auto text-2xs text-muted-foreground">
                {t("workspaces.from.default")}
              </span>
            )}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** `origin/main` for a branch origin has, else its local name. */
function refName(bases: BaseBranches | undefined, branch: string): string {
  const remote = bases?.branches.find((each) => each.name === branch)?.remote ?? true;
  return remote ? `origin/${branch}` : branch;
}

function EmojiButton({ onPick }: { onPick: (char: string) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={t("workspaces.from.addEmoji")}
          title={t("workspaces.from.addEmojiHint")}
        >
          <Smile />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="grid w-56 grid-cols-6">
        {emoji.map((each) => (
          <DropdownMenuItem
            key={each.code}
            aria-label={each.code.replaceAll("_", " ")}
            className="justify-center"
            onSelect={() => onPick(each.char)}
          >
            {each.char}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
