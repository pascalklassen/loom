import { ChevronRight, Folder, FolderGit2, HardDrive, House, X } from 'lucide-react';
import { type KeyboardEvent, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Spinner } from '@/components/ui/spinner';
import { childPath, type Listing, projectPath, type Shortcut } from '@/lib/folders';
import { type CheckState, check, checkState, uncheck } from '@/lib/selection';
import { cn } from '@/lib/utils';
import type { VersionControl } from '@/types';

type Kind = Shortcut['kind'] | 'folder';

/** A folder at the top of the tree: a shortcut, the folder a path was typed for, or a Project's top-level folder. */
type Root = { id: string; kind: Kind; name: string; path: string };

type Loaded =
    | { state: 'loading' }
    | {
          state: 'loaded';
          folders: string[];
          /** The version control the folder is under, and which of its folders are roots of one. */
          vcs: VersionControl | null;
          roots: Record<string, VersionControl>;
      }
    | { state: 'error'; error: string };

type Listings = Record<string, Loaded>;

/** A folder as the tree shows it now; the same folder may show under two roots, so its id is its place. */
type Shown = { id: string; parent: string | null; path: string };

/** Whether the tree chooses one folder, or checks the folders a Snapshot holds. */
type TreeMode =
    | { kind: 'choose'; selected: string | null; onSelect: (item: Shown) => void; onChoose: (path: string) => void }
    | { kind: 'check'; stateOf: (path: string) => CheckState; onToggle: (path: string) => void };

const icons: Record<Kind, typeof Folder> = { drive: HardDrive, home: House, project: FolderGit2, folder: Folder };

const json = { headers: { Accept: 'application/json' } };

function useShortcuts() {
    const [shortcuts, setShortcuts] = useState<Root[] | null>(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        const controller = new AbortController();
        fetch('/folders', { ...json, signal: controller.signal })
            .then((response) => {
                if (!response.ok) {
                    throw new Error(`HTTP ${response.status}`);
                }
                return response.json() as Promise<{ shortcuts: Shortcut[] }>;
            })
            .then(({ shortcuts }) =>
                setShortcuts(shortcuts.map((shortcut) => ({ ...shortcut, id: `${shortcut.kind}:${shortcut.path}` }))),
            )
            .catch(() => {
                if (!controller.signal.aborted) {
                    setFailed(true);
                }
            });

        return () => controller.abort();
    }, []);

    return { shortcuts, failed };
}

/**
 * Each folder's sub-folders, asked for only once the folder is opened. Without a root, paths are
 * the machine's; with one, they are relative to that Project folder and only what a Snapshot could hold.
 */
function useListings(root: string | null) {
    const [listings, setListings] = useState<Listings>({});
    const asked = useRef(new Set<string>());

    const load = useCallback(
        (path: string) => {
            if (asked.current.has(path)) {
                return;
            }
            asked.current.add(path);
            setListings((listings) => ({ ...listings, [path]: { state: 'loading' } }));

            const settle = (loaded: Loaded) => {
                // A folder that couldn't be listed is asked again the next time it opens.
                if (loaded.state === 'error') {
                    asked.current.delete(path);
                }
                setListings((listings) => ({ ...listings, [path]: loaded }));
            };

            const url =
                root === null
                    ? `/folders?path=${encodeURIComponent(path)}`
                    : `/snapshot-folders?root=${encodeURIComponent(root)}&path=${encodeURIComponent(path)}`;

            fetch(url, json)
                .then((response) => {
                    if (!response.ok) {
                        throw new Error(`HTTP ${response.status}`);
                    }
                    return response.json() as Promise<Listing>;
                })
                .then((listing) =>
                    settle(
                        listing.error === null
                            ? {
                                  state: 'loaded',
                                  folders: listing.folders,
                                  vcs: listing.version_control ?? null,
                                  roots: listing.roots ?? {},
                              }
                            : { state: 'error', error: listing.error },
                    ),
                )
                .catch(() => settle({ state: 'error', error: 'Loom couldn’t list this folder.' }));
        },
        [root],
    );

    return { listings, load };
}

/** Which folders are open and which one holds the tree's tab stop, kept by whoever drives the tree. */
function useTreeState() {
    const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
    const [focused, setFocused] = useState<string | null>(null);
    const [revealing, setRevealing] = useState<string | null>(null);

    return { expanded, setExpanded, focused, setFocused, revealing, setRevealing };
}

type TreeState = ReturnType<typeof useTreeState>;

/** A keyboard-driven tree of folders, opened one level at a time. */
function FolderTree({
    label,
    roots,
    listings,
    load,
    join,
    tree,
    mode,
}: {
    label: string;
    roots: Root[];
    listings: Listings;
    load: (path: string) => void;
    join: (parent: string, name: string) => string;
    tree: TreeState;
    mode: TreeMode;
}) {
    const { expanded, setExpanded, focused, setFocused, revealing, setRevealing } = tree;
    const items = useRef(new Map<string, HTMLLIElement>());

    const shown: Shown[] = [];
    const walk = (id: string, parent: string | null, folder: string) => {
        shown.push({ id, parent, path: folder });
        const listing = listings[folder];
        if (expanded.has(id) && listing?.state === 'loaded') {
            for (const name of listing.folders) {
                walk(`${id}/${name}`, id, join(folder, name));
            }
        }
    };
    for (const root of roots) {
        walk(root.id, null, root.path);
    }

    // A folder jumped to by its path gets the focus as soon as the levels above it are listed.
    useEffect(() => {
        const item = revealing === null ? undefined : items.current.get(revealing);
        if (revealing !== null && item !== undefined) {
            setFocused(revealing);
            setRevealing(null);
            item.focus();
            item.scrollIntoView({ block: 'nearest' });
        }
    });

    const tabStop = shown.some((item) => item.id === focused) ? focused : (shown[0]?.id ?? null);

    const opens = (folder: string) => {
        const listing = listings[folder];
        return listing?.state !== 'loaded' || listing.folders.length > 0;
    };

    const setOpen = (item: Shown, open: boolean) => {
        setExpanded((expanded) => {
            const next = new Set(expanded);
            if (open) {
                next.add(item.id);
            } else {
                next.delete(item.id);
            }
            return next;
        });
        if (open) {
            load(item.path);
        }
    };

    const focus = (item: Shown | undefined) => {
        if (item !== undefined) {
            setFocused(item.id);
            items.current.get(item.id)?.focus();
        }
    };

    const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
        const index = shown.findIndex((item) => item.id === tabStop);
        const item = shown[index];
        if (item === undefined) {
            return;
        }

        const isOpen = expanded.has(item.id);
        const handled = () => {
            event.preventDefault();
            event.stopPropagation();
        };

        switch (event.key) {
            case 'ArrowDown':
                handled();
                focus(shown[index + 1]);
                break;
            case 'ArrowUp':
                handled();
                focus(shown[index - 1]);
                break;
            case 'Home':
                handled();
                focus(shown[0]);
                break;
            case 'End':
                handled();
                focus(shown.at(-1));
                break;
            case 'ArrowRight':
                handled();
                if (!isOpen && opens(item.path)) {
                    setOpen(item, true);
                } else if (isOpen && shown[index + 1]?.parent === item.id) {
                    focus(shown[index + 1]);
                }
                break;
            case 'ArrowLeft':
                handled();
                if (isOpen) {
                    setOpen(item, false);
                } else {
                    focus(shown.find((other) => other.id === item.parent));
                }
                break;
            case ' ':
                handled();
                if (mode.kind === 'choose') {
                    mode.onSelect(item);
                } else {
                    mode.onToggle(item.path);
                }
                break;
            case 'Enter':
                handled();
                if (mode.kind === 'choose') {
                    mode.onChoose(item.path);
                } else {
                    mode.onToggle(item.path);
                }
                break;
        }
    };

    const renderItem = (
        id: string,
        parent: string | null,
        folder: string,
        name: string,
        kind: Kind,
        level: number,
        root?: VersionControl,
    ) => {
        const item: Shown = { id, parent, path: folder };
        const listing = listings[folder];
        const isOpen = expanded.has(id);
        const canOpen = opens(folder);
        const Icon = icons[kind];
        const errorId = `${id}:error`;
        const checked = mode.kind === 'check' ? mode.stateOf(folder) : null;
        const isSelected = mode.kind === 'choose' && mode.selected === id;

        return (
            <Collapsible key={id} asChild open={isOpen} onOpenChange={(open) => setOpen(item, open)}>
                <li
                    ref={(element) => {
                        if (element !== null) {
                            items.current.set(id, element);
                        } else {
                            items.current.delete(id);
                        }
                    }}
                    role="treeitem"
                    aria-level={level}
                    aria-expanded={canOpen ? isOpen : undefined}
                    aria-selected={mode.kind === 'choose' ? isSelected : undefined}
                    aria-checked={
                        checked === null ? undefined : checked === 'indeterminate' ? 'mixed' : checked === 'checked'
                    }
                    aria-label={name}
                    aria-describedby={listing?.state === 'error' && isOpen ? errorId : undefined}
                    tabIndex={tabStop === id ? 0 : -1}
                    onFocus={(event) => {
                        if (event.target === event.currentTarget) {
                            setFocused(id);
                        }
                    }}
                    className="outline-none [&:focus-visible>[data-row]]:ring-3 [&:focus-visible>[data-row]]:ring-ring/50"
                >
                    <div
                        data-row
                        title={folder}
                        onClick={() => {
                            setFocused(id);
                            if (mode.kind === 'choose') {
                                mode.onSelect(item);
                            } else {
                                mode.onToggle(folder);
                            }
                        }}
                        onDoubleClick={mode.kind === 'choose' ? () => mode.onChoose(folder) : undefined}
                        style={{ paddingLeft: `${(level - 1) * 1.25 + 0.25}rem` }}
                        className={cn(
                            'flex h-7 cursor-default items-center gap-1.5 rounded-md pr-2 text-sm hover:bg-muted/60',
                            isSelected && 'bg-muted font-medium hover:bg-muted',
                        )}
                    >
                        {canOpen ? (
                            <CollapsibleTrigger asChild>
                                <button
                                    type="button"
                                    tabIndex={-1}
                                    aria-label={isOpen ? `Close ${name}` : `Open ${name}`}
                                    onClick={(event) => event.stopPropagation()}
                                    className="grid size-5 shrink-0 place-content-center rounded-sm text-muted-foreground hover:text-foreground"
                                >
                                    <ChevronRight
                                        className={cn('size-4 transition-transform', isOpen && 'rotate-90')}
                                    />
                                </button>
                            </CollapsibleTrigger>
                        ) : (
                            <span className="size-5 shrink-0" />
                        )}
                        {checked !== null && (
                            // The tree item carries the checked state; the box only shows it.
                            <Checkbox
                                tabIndex={-1}
                                aria-hidden
                                checked={checked === 'indeterminate' ? 'indeterminate' : checked === 'checked'}
                                onClick={(event) => event.stopPropagation()}
                                onCheckedChange={() => mode.kind === 'check' && mode.onToggle(folder)}
                            />
                        )}
                        <Icon className="size-4 shrink-0 text-muted-foreground" />
                        <span className="min-w-0 truncate">{name}</span>
                        {root !== undefined && <VersionControlBadge vcs={root} />}
                        {listing?.state === 'loading' && isOpen && (
                            <Spinner className="ml-auto size-3.5 text-muted-foreground" />
                        )}
                    </div>
                    {listing?.state === 'error' && isOpen && (
                        <p
                            id={errorId}
                            className="py-1 pr-2 text-xs text-destructive"
                            style={{ paddingLeft: `${level * 1.25 + 1.5}rem` }}
                        >
                            {listing.error}
                        </p>
                    )}
                    <CollapsibleContent asChild>
                        <ul role="group">
                            {listing?.state === 'loaded' &&
                                listing.folders.map((child) =>
                                    renderItem(
                                        `${id}/${child}`,
                                        id,
                                        join(folder, child),
                                        child,
                                        'folder',
                                        level + 1,
                                        listing.roots[child],
                                    ),
                                )}
                        </ul>
                    </CollapsibleContent>
                </li>
            </Collapsible>
        );
    };

    return (
        <ul
            role="tree"
            aria-label={label}
            aria-multiselectable={mode.kind === 'check' ? true : undefined}
            onKeyDown={onKeyDown}
            className="p-1"
        >
            {roots.map((root) => renderItem(root.id, null, root.path, root.name, root.kind, 1))}
        </ul>
    );
}

/** A small git or svn mark beside a folder that is the root of version control. */
function VersionControlBadge({ vcs }: { vcs: VersionControl }) {
    return (
        <span
            title={vcs === 'git' ? 'A git repository' : 'An SVN working copy'}
            className="ml-1 shrink-0 rounded border px-1 font-mono text-[10px] leading-4 text-muted-foreground uppercase"
        >
            {vcs}
        </span>
    );
}

/** The version control a folder is under, as far as the folders listed so far tell. */
function versionControlOf(listings: Listings, path: string): VersionControl | null {
    const own = listings[path];
    if (own?.state === 'loaded') {
        return own.vcs;
    }

    for (const [parent, listing] of Object.entries(listings)) {
        if (listing.state !== 'loaded') {
            continue;
        }

        const child = listing.folders.find((name) => childPath(parent, name) === path);
        if (child !== undefined) {
            return listing.roots[child] ?? listing.vcs;
        }
    }

    return null;
}

function FolderBrowser({ initialPath, onChoose }: { initialPath: string; onChoose: (path: string) => void }) {
    const { shortcuts, failed } = useShortcuts();
    const { listings, load } = useListings(null);
    const tree = useTreeState();
    const [typedRoot, setTypedRoot] = useState<Root | null>(null);
    const [selected, setSelected] = useState<string | null>(null);
    const [path, setPath] = useState(initialPath.trim());
    const chosenVcs = versionControlOf(listings, path.trim());

    const goToTypedPath = () => {
        const typed = path.trim();
        if (typed === '') {
            return;
        }

        const root: Root = { id: `typed:${typed}`, kind: 'folder', name: typed, path: typed };
        setTypedRoot(root);
        tree.setExpanded(new Set([root.id]));
        setSelected(root.id);
        tree.setFocused(root.id);
        load(typed);
    };

    let content: ReactNode;
    if (failed && typedRoot === null) {
        content = <p className="p-3 text-sm text-destructive">Loom couldn’t load the places to start from.</p>;
    } else if (shortcuts === null && typedRoot === null) {
        content = (
            <p className="flex items-center gap-2 p-3 text-sm text-muted-foreground">
                <Spinner /> Loading…
            </p>
        );
    } else {
        content = (
            <FolderTree
                label="Folders"
                roots={typedRoot !== null ? [typedRoot] : (shortcuts ?? [])}
                listings={listings}
                load={load}
                join={childPath}
                tree={tree}
                mode={{
                    kind: 'choose',
                    selected,
                    onSelect: (item) => {
                        setSelected(item.id);
                        setPath(item.path);
                    },
                    onChoose,
                }}
            />
        );
    }

    return (
        <div className="grid min-w-0 gap-3">
            <div className="flex gap-2">
                <Input
                    aria-label="Folder path"
                    value={path}
                    onChange={(event) => setPath(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                            event.preventDefault();
                            goToTypedPath();
                        }
                    }}
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="C:\code or \\server\share"
                    className="font-mono"
                />
                <Button type="button" variant="outline" onClick={goToTypedPath} disabled={path.trim() === ''}>
                    Go
                </Button>
            </div>
            {typedRoot !== null && (
                <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="w-fit"
                    onClick={() => {
                        setTypedRoot(null);
                        tree.setFocused(null);
                    }}
                >
                    Back to drives, home and Projects
                </Button>
            )}
            <ScrollArea className="h-80 rounded-lg border">{content}</ScrollArea>
            <p className="flex items-center gap-1 text-xs text-muted-foreground">
                {chosenVcs !== null && (
                    <>
                        <VersionControlBadge vcs={chosenVcs} />
                        <span className="mr-1">
                            {chosenVcs === 'git' ? 'In a git repository.' : 'In an SVN working copy.'}
                        </span>
                    </>
                )}
                Arrow keys move and open folders, Space selects one and Enter chooses it.
            </p>
            <DialogFooter>
                <DialogClose asChild>
                    <Button type="button" variant="outline">
                        Cancel
                    </Button>
                </DialogClose>
                <Button type="button" disabled={path.trim() === ''} onClick={() => onChoose(path.trim())}>
                    Choose this folder
                </Button>
            </DialogFooter>
        </div>
    );
}

/** A Browse… button that opens a folder browser drawn by Loom, the same in the desktop app and a browser. */
export function BrowseFolderButton({ value, onChoose }: { value: string; onChoose: (path: string) => void }) {
    const [open, setOpen] = useState(false);

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
                <Button type="button" variant="outline">
                    Browse…
                </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-2xl">
                <DialogHeader>
                    <DialogTitle>Choose a folder</DialogTitle>
                    <DialogDescription>
                        Start from a drive, your home folder or a Project, or type or paste any path and press Enter.
                    </DialogDescription>
                </DialogHeader>
                <FolderBrowser
                    initialPath={value}
                    onChoose={(path) => {
                        onChoose(path);
                        setOpen(false);
                    }}
                />
            </DialogContent>
        </Dialog>
    );
}

/** What a Folder Project's Snapshots hold: everything, or the chosen paths inside its folder. */
export type SnapshotChoice = { everything: boolean; paths: string[] };

/**
 * A checkbox tree rooted at a Project's folder, for choosing what its Snapshots hold. Checking a
 * folder covers everything under it; only the checked folder itself is kept.
 */
export function SnapshotPathPicker({
    root,
    value,
    onChange,
}: {
    root: string;
    value: SnapshotChoice;
    onChange: (value: SnapshotChoice) => void;
}) {
    const { listings, load } = useListings(root);
    const tree = useTreeState();
    const [path, setPath] = useState('');
    const [jumpedTo, setJumpedTo] = useState<string | null>(null);
    const choiceId = useRef(`snapshot-choice-${Math.random().toString(36).slice(2)}`).current;

    useEffect(() => {
        if (!value.everything) {
            load('');
        }
    }, [load, value.everything]);

    const childrenOf = (folder: string) => {
        const listing = listings[folder];
        return listing?.state === 'loaded' ? listing.folders : undefined;
    };

    const toggle = (folder: string) => {
        const paths =
            checkState(value.paths, folder) === 'checked'
                ? uncheck(value.paths, folder, childrenOf)
                : check(value.paths, folder);
        onChange({ everything: false, paths });
    };

    const jump = () => {
        const target = projectPath(root, path);
        if (target === '') {
            return;
        }

        const parts = target.split('/');
        const ancestors = parts.slice(1).map((_, index) => parts.slice(0, index + 1).join('/'));
        tree.setExpanded((expanded) => new Set([...expanded, ...ancestors]));
        for (const folder of ['', ...ancestors]) {
            load(folder);
        }
        tree.setRevealing(target);
        setJumpedTo(target);
    };

    let jumpError: string | null = null;
    if (jumpedTo !== null && tree.revealing === jumpedTo) {
        const parent = jumpedTo.includes('/') ? jumpedTo.slice(0, jumpedTo.lastIndexOf('/')) : '';
        const listing = listings[parent];
        const name = jumpedTo.slice(parent === '' ? 0 : parent.length + 1);
        if (listing?.state === 'error') {
            jumpError = listing.error;
        } else if (listing?.state === 'loaded' && !listing.folders.includes(name)) {
            jumpError = `There is no folder ${jumpedTo} a Snapshot could hold.`;
        }
    }

    const top = listings[''];
    let content: ReactNode;
    if (top === undefined || top.state === 'loading') {
        content = (
            <p className="flex items-center gap-2 p-3 text-sm text-muted-foreground">
                <Spinner /> Loading…
            </p>
        );
    } else if (top.state === 'error') {
        content = <p className="p-3 text-sm text-destructive">{top.error}</p>;
    } else if (top.folders.length === 0) {
        content = (
            <p className="p-3 text-sm text-muted-foreground">This folder has no folders a Snapshot could hold.</p>
        );
    } else {
        content = (
            <FolderTree
                label="Folders to snapshot"
                roots={top.folders.map((name) => ({ id: name, kind: 'folder', name, path: name }))}
                listings={listings}
                load={load}
                join={(parent, name) => `${parent}/${name}`}
                tree={tree}
                mode={{ kind: 'check', stateOf: (folder) => checkState(value.paths, folder), onToggle: toggle }}
            />
        );
    }

    return (
        <div className="grid min-w-0 gap-3">
            <RadioGroup
                aria-label="What Snapshots hold"
                value={value.everything ? 'everything' : 'paths'}
                onValueChange={(choice) => onChange({ ...value, everything: choice === 'everything' })}
                className="gap-1.5"
            >
                <div className="flex items-center gap-2">
                    <RadioGroupItem id={`${choiceId}-everything`} value="everything" />
                    <Label htmlFor={`${choiceId}-everything`} className="font-normal">
                        Everything in the folder
                    </Label>
                </div>
                <div className="flex items-center gap-2">
                    <RadioGroupItem id={`${choiceId}-paths`} value="paths" />
                    <Label htmlFor={`${choiceId}-paths`} className="font-normal">
                        Only the folders I check
                    </Label>
                </div>
            </RadioGroup>

            {!value.everything && (
                <>
                    <div className="flex gap-2">
                        <Input
                            aria-label="Folder inside the Project"
                            value={path}
                            onChange={(event) => setPath(event.target.value)}
                            onKeyDown={(event) => {
                                if (event.key === 'Enter') {
                                    event.preventDefault();
                                    jump();
                                }
                            }}
                            autoComplete="off"
                            spellCheck={false}
                            placeholder="src/libs/core"
                            className="font-mono"
                            aria-describedby={jumpError !== null ? `${choiceId}-jump-error` : undefined}
                        />
                        <Button type="button" variant="outline" onClick={jump} disabled={path.trim() === ''}>
                            Go
                        </Button>
                    </div>
                    {jumpError !== null && (
                        <p id={`${choiceId}-jump-error`} className="text-xs text-destructive">
                            {jumpError}
                        </p>
                    )}
                    <div className="grid gap-3 sm:grid-cols-[3fr_2fr]">
                        <ScrollArea className="h-72 rounded-lg border">{content}</ScrollArea>
                        <div className="flex min-w-0 flex-col gap-1.5">
                            <p id={`${choiceId}-chosen`} className="text-xs font-medium text-muted-foreground">
                                Chosen ({value.paths.length})
                            </p>
                            {value.paths.length === 0 ? (
                                <p className="text-sm text-muted-foreground">
                                    Nothing yet. Check the folders Loom should snapshot.
                                </p>
                            ) : (
                                <ScrollArea className="max-h-64 rounded-lg border">
                                    <ul aria-labelledby={`${choiceId}-chosen`} className="divide-y">
                                        {[...value.paths].sort().map((chosen) => (
                                            <li key={chosen} className="flex items-center gap-1 py-1 pr-1 pl-2.5">
                                                <span
                                                    className="min-w-0 flex-1 truncate font-mono text-xs"
                                                    title={chosen}
                                                >
                                                    {chosen}
                                                </span>
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="icon-xs"
                                                    aria-label={`Remove ${chosen}`}
                                                    onClick={() =>
                                                        onChange({
                                                            everything: false,
                                                            paths: value.paths.filter((other) => other !== chosen),
                                                        })
                                                    }
                                                >
                                                    <X />
                                                </Button>
                                            </li>
                                        ))}
                                    </ul>
                                </ScrollArea>
                            )}
                        </div>
                    </div>
                    <p className="text-xs text-muted-foreground">
                        Arrow keys move and open folders, Space checks or unchecks one. A checked folder covers
                        everything in it. Type a path inside the folder and press Enter to jump to it.
                    </p>
                </>
            )}
        </div>
    );
}

/** The paths to save for a choice: none when the Snapshot holds everything. */
export function snapshotPaths(choice: SnapshotChoice): string[] {
    return choice.everything ? [] : choice.paths;
}

/** A button opening the Snapshot path picker in a dialog, which saves the choice when it is confirmed. */
export function SnapshotPathsDialog({
    root,
    initial,
    title,
    trigger,
    saveLabel,
    onSave,
}: {
    root: string;
    initial: SnapshotChoice;
    title: string;
    trigger: ReactNode;
    saveLabel: string;
    onSave: (choice: SnapshotChoice, close: () => void) => void;
}) {
    const [open, setOpen] = useState(false);
    const [choice, setChoice] = useState(initial);
    const nothingChosen = !choice.everything && choice.paths.length === 0;

    return (
        <Dialog
            open={open}
            onOpenChange={(open) => {
                if (open) {
                    setChoice(initial);
                }
                setOpen(open);
            }}
        >
            <DialogTrigger asChild>{trigger}</DialogTrigger>
            <DialogContent className="sm:max-w-3xl">
                <DialogHeader>
                    <DialogTitle>{title}</DialogTitle>
                    <DialogDescription>
                        Loom copies only these folders of <span className="font-mono text-xs">{root}</span> into its
                        Snapshots. The rest stays readable to Efforts, but they can't change it.
                    </DialogDescription>
                </DialogHeader>
                <SnapshotPathPicker root={root} value={choice} onChange={setChoice} />
                <DialogFooter>
                    <DialogClose asChild>
                        <Button type="button" variant="outline">
                            Cancel
                        </Button>
                    </DialogClose>
                    <Button type="button" disabled={nothingChosen} onClick={() => onSave(choice, () => setOpen(false))}>
                        {saveLabel}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
