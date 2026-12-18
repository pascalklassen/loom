// New Workspace's left pane: what the Workspace is made from. Four tabs
// (anything, GitHub, a branch, a name), the base branch it starts from, a
// search field, and the results always listed under it: a name, issues and
// PRs, branches, emoji for a `:shortcode`. A result that can't be picked says
// why, or opens what already holds it.

import type { BaseBranches, BranchItem, SourceItem, SourceSearch } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
} from "@loom/ui/components/command";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@loom/ui/components/dropdown-menu";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  ArrowRightLeft,
  ChevronDown,
  CircleDot,
  GitBranch,
  GitPullRequest,
  LoaderCircle,
  Search,
  Smile,
  Sparkles,
  Type,
} from "lucide-react";
import { useEffect, useState, type KeyboardEvent, type RefObject } from "react";
import { orpc } from "../rpc/client.ts";
import { emoji, emojiFor, typedShortcode, withEmoji } from "./emoji.ts";
import type { CreateFromTab, NewWorkspaceDraft, Picked } from "./new-workspace-store.ts";

const tabs: readonly { key: CreateFromTab; label: string; icon: typeof Sparkles }[] = [
  { key: "smart", label: "Anything", icon: Sparkles },
  { key: "github", label: "GitHub issues and PRs", icon: GitPullRequest },
  { key: "branch", label: "Branches", icon: GitBranch },
  { key: "name", label: "A name", icon: Type },
];

const placeholders: Record<CreateFromTab, string> = {
  smart: "A name, #123, a branch or a GitHub URL",
  github: "Search issues and PRs, or #123",
  branch: "Search branches",
  name: "The Workspace's name",
};

/** Waits until the person stops typing for `ms`. */
function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

/** Whether `query` names one item: `#12`, `12`, or a URL. */
const namesOne = (query: string) => /^#?\d+$/.test(query) || /^https?:\/\//.test(query);

export interface CreateFromProps {
  projectId: string;
  draft: NewWorkspaceDraft;
  update: (patch: Partial<NewWorkspaceDraft>) => void;
  /** An issue, PR or branch was picked. */
  onPick: (picked: Picked) => void;
  /** Opens the open Workspace that holds a result. */
  onOpenWorkspace: (workspaceId: string) => void;
  /** The titles of open Workspaces, by id, for "Open <title>". */
  workspaceTitles: ReadonlyMap<string, string>;
  /** Switches New Workspace to another Project, keeping what is typed. */
  onSwitchProject: (projectId: string) => void;
  projectNames: ReadonlyMap<string, string>;
  /** Where Enter goes when there is nothing to pick. */
  next: RefObject<HTMLElement | null>;
  inputRef: RefObject<HTMLInputElement | null>;
}

export function CreateFrom(props: CreateFromProps) {
  const { projectId, draft, update } = props;
  const isName = draft.tab === "name";
  const typed = isName ? draft.name : draft.query;
  const settled = useSettled(draft.query.trim(), 200);
  const search = useQuery({
    ...orpc.workspace.searchSources.queryOptions({
      input: {
        projectId,
        query: settled,
        among: draft.tab === "branch" ? "branches" : draft.tab === "github" ? "github" : "all",
      },
    }),
    enabled: !isName,
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  });
  const found: SourceSearch | undefined = isName ? undefined : search.data;
  const searching = !isName && (search.isFetching || settled !== draft.query.trim());

  const shortcode = typedShortcode(typed);
  const emojiRows = shortcode ? emojiFor(shortcode) : [];
  const offerName =
    (draft.tab === "smart" || isName) &&
    typed.trim() !== "" &&
    !namesOne(typed.trim()) &&
    !shortcode;
  const setTyped = (text: string) => update(isName ? { name: text } : { query: text });
  const rows =
    emojiRows.length +
    (offerName && !isName ? 1 : 0) +
    (found ? found.items.length + found.branches.length + (found.elsewhere ? 1 : 0) : 0);

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter" || event.ctrlKey || event.metaKey) return;
    if (rows === 0) {
      event.preventDefault();
      props.next.current?.focus();
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex items-center gap-2">
        <div role="tablist" aria-label="Create from" className="flex gap-0.5">
          {tabs.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={draft.tab === key}
              aria-label={label}
              title={label}
              onClick={() => {
                update({ tab: key });
                props.inputRef.current?.focus();
              }}
              className="flex size-7 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring aria-selected:text-strong aria-selected:shadow-[inset_0_-2px_0_var(--ring)] pointer-coarse:size-11"
            >
              <Icon className="size-3.5" />
            </button>
          ))}
        </div>
        <span className="flex-1" />
        {draft.picked?.kind === "source" && draft.picked.source.kind === "pr" ? (
          <span className="text-2xs text-muted-foreground">Starts from the PR's branch</span>
        ) : (
          <BaseBranchPicker
            projectId={projectId}
            value={draft.baseBranch}
            onChange={(baseBranch) => update({ baseBranch })}
          />
        )}
      </div>

      <Command shouldFilter={false} label="Create from results" loop>
        <div className="flex h-8 items-center gap-2 rounded-lg border border-input px-2 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
          {searching ? (
            <LoaderCircle aria-hidden className="size-4 animate-spin text-muted-foreground" />
          ) : (
            <Search aria-hidden className="size-4 text-muted-foreground" />
          )}
          <input
            ref={props.inputRef}
            // The dialog opens on what to make it from.
            autoFocus
            aria-label={isName ? "Create from: a name" : "Create from"}
            value={typed}
            placeholder={placeholders[draft.tab]}
            onChange={(event) => setTyped(event.target.value)}
            onKeyDown={onKeyDown}
            className="min-w-0 flex-1 bg-transparent text-row outline-none placeholder:text-muted-foreground"
          />
          {(draft.tab === "smart" || isName) && (
            <EmojiButton
              onPick={(char) =>
                setTyped(`${typed}${typed && !typed.endsWith(" ") ? " " : ""}${char}`)
              }
            />
          )}
        </div>
        {/* The results scroll here, a Tab stop, so they scroll from the keyboard too: cmdk keeps its list out of the Tab order. */}
        <div
          tabIndex={0}
          aria-label="Results"
          role="group"
          className="mt-1 max-h-72 min-h-40 overflow-y-auto rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <CommandList className="max-h-none">
            {emojiRows.length > 0 && (
              <CommandGroup heading="Emoji">
                {emojiRows.map((each) => (
                  <CommandItem
                    key={each.code}
                    value={`emoji:${each.code}`}
                    onSelect={() => setTyped(withEmoji(typed, each.char))}
                  >
                    <span aria-hidden>{each.char}</span>
                    <span className="text-muted-foreground group-data-[selected=true]/command-item:text-foreground">
                      :{each.code}:
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {offerName && !isName && (
              <CommandGroup>
                <CommandItem
                  value="name"
                  onSelect={() => update({ name: draft.query.trim(), query: "", picked: null })}
                >
                  <Type />
                  <span className="truncate">Use “{draft.query.trim()}” as the name</span>
                </CommandItem>
              </CommandGroup>
            )}
            {found?.elsewhere && <Elsewhere {...props} elsewhere={found.elsewhere} />}
            {found && found.items.length > 0 && (
              <CommandGroup heading="Issues and PRs">
                {found.items.map((item) => (
                  <SourceRow key={`${item.kind}-${item.number}`} item={item} {...props} />
                ))}
              </CommandGroup>
            )}
            {found && found.branches.length > 0 && (
              <CommandGroup heading="Branches">
                {found.branches.map((branch) => (
                  <BranchRow key={branch.name} branch={branch} {...props} />
                ))}
              </CommandGroup>
            )}
            {!isName && found && !searching && (
              <CommandEmpty>
                {draft.tab === "branch" ? "No branch matches." : "Nothing matches."}
              </CommandEmpty>
            )}
          </CommandList>
        </div>
        {found?.githubError && (
          <p role="status" className="px-3 py-2 text-2xs text-muted-foreground">
            Couldn't search GitHub: {found.githubError}
          </p>
        )}
        {isName && (
          <p className="px-3 py-2 text-2xs text-muted-foreground">
            A new branch named after it, from the base branch. Type : for an emoji.
          </p>
        )}
      </Command>
    </div>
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
    ? (workspaceTitles.get(item.workspaceId) ?? "its Workspace")
    : null;
  return (
    <CommandItem
      value={`${item.kind}-${item.number}`}
      disabled={item.fromFork}
      onSelect={() => {
        if (item.workspaceId) onOpenWorkspace(item.workspaceId);
        else {
          const { fromFork: _fork, workspaceId: _workspace, ...source } = item;
          onPick({ kind: "source", source });
        }
      }}
    >
      <Icon aria-label={item.kind === "pr" ? "PR" : "Issue"} />
      <span className="text-muted-foreground group-data-[selected=true]/command-item:text-foreground">
        #{item.number}
      </span>
      <span className="min-w-0 flex-1 truncate">{item.title}</span>
      {item.fromFork && (
        <span className="text-2xs text-muted-foreground group-data-[selected=true]/command-item:text-foreground">
          From a fork
        </span>
      )}
      {holder && (
        <span className="truncate text-2xs text-muted-foreground group-data-[selected=true]/command-item:text-foreground">
          Open {holder}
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
      ? (workspaceTitles.get(where.workspaceId) ?? "its Workspace")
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
      {branch.remoteOnly && !where && (
        <span className="text-2xs text-muted-foreground group-data-[selected=true]/command-item:text-foreground">
          origin
        </span>
      )}
      {where?.kind === "main" && (
        <span className="text-2xs text-muted-foreground group-data-[selected=true]/command-item:text-foreground">
          In the Main checkout
        </span>
      )}
      {where?.kind === "elsewhere" && (
        <span className="truncate text-2xs text-muted-foreground group-data-[selected=true]/command-item:text-foreground">
          Checked out elsewhere
        </span>
      )}
      {holder && (
        <span className="truncate text-2xs text-muted-foreground group-data-[selected=true]/command-item:text-foreground">
          Open {holder}
        </span>
      )}
    </CommandItem>
  );
}

function Elsewhere({
  elsewhere,
  onSwitchProject,
  projectNames,
}: { elsewhere: NonNullable<SourceSearch["elsewhere"]> } & CreateFromProps) {
  const name = elsewhere.projectId ? projectNames.get(elsewhere.projectId) : undefined;
  return (
    <CommandGroup>
      <CommandItem
        value="elsewhere"
        disabled={!elsewhere.projectId}
        onSelect={() => elsewhere.projectId && onSwitchProject(elsewhere.projectId)}
      >
        <ArrowRightLeft aria-hidden />
        <span className="min-w-0 flex-1 truncate">
          {elsewhere.projectId
            ? `It's in ${name ?? elsewhere.repo}: switch to that Project`
            : `${elsewhere.repo} isn't a Project in Loom`}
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
  const bases = useQuery({
    ...orpc.workspace.baseBranches.queryOptions({ input: { projectId } }),
    staleTime: 30_000,
  }).data;
  const current = value ?? bases?.default;
  const shown = current ? refName(bases, current) : "…";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="xs" aria-label={`Base branch: ${shown}`}>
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
              <span className="ml-auto text-2xs text-muted-foreground">default</span>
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
          aria-label="Add an emoji"
          title="Add an emoji (or type :)"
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
