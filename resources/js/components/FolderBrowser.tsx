import { ChevronRight, Folder, FolderGit2, HardDrive, House } from 'lucide-react';
import { type KeyboardEvent, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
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
import { ScrollArea } from '@/components/ui/scroll-area';
import { Spinner } from '@/components/ui/spinner';
import { childPath, type Listing, type Shortcut } from '@/lib/folders';
import { cn } from '@/lib/utils';

type Kind = Shortcut['kind'] | 'folder';

/** A folder at the top of the tree: a shortcut, or the folder a path was typed for. */
type Root = { id: string; kind: Kind; name: string; path: string };

type Loaded = { state: 'loading' } | { state: 'loaded'; folders: string[] } | { state: 'error'; error: string };

/** A folder as the tree shows it now; the same folder may show under two roots, so its id is its place. */
type Shown = { id: string; parent: string | null; path: string };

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

/** Each folder's sub-folders, asked for only once the folder is opened. */
function useListings() {
    const [listings, setListings] = useState<Record<string, Loaded>>({});
    const asked = useRef(new Set<string>());

    const load = useCallback((path: string) => {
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

        fetch(`/folders?path=${encodeURIComponent(path)}`, json)
            .then((response) => {
                if (!response.ok) {
                    throw new Error(`HTTP ${response.status}`);
                }
                return response.json() as Promise<Listing>;
            })
            .then((listing) =>
                settle(
                    listing.error === null
                        ? { state: 'loaded', folders: listing.folders }
                        : { state: 'error', error: listing.error },
                ),
            )
            .catch(() => settle({ state: 'error', error: 'Loom couldn’t list this folder.' }));
    }, []);

    return { listings, load };
}

function FolderBrowser({ initialPath, onChoose }: { initialPath: string; onChoose: (path: string) => void }) {
    const { shortcuts, failed } = useShortcuts();
    const { listings, load } = useListings();
    const [typedRoot, setTypedRoot] = useState<Root | null>(null);
    const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
    const [selected, setSelected] = useState<string | null>(null);
    const [focused, setFocused] = useState<string | null>(null);
    const [path, setPath] = useState(initialPath.trim());
    const items = useRef(new Map<string, HTMLLIElement>());

    const roots = typedRoot !== null ? [typedRoot] : (shortcuts ?? []);

    const shown: Shown[] = [];
    const walk = (id: string, parent: string | null, folder: string) => {
        shown.push({ id, parent, path: folder });
        const listing = listings[folder];
        if (expanded.has(id) && listing?.state === 'loaded') {
            for (const name of listing.folders) {
                walk(`${id}/${name}`, id, childPath(folder, name));
            }
        }
    };
    for (const root of roots) {
        walk(root.id, null, root.path);
    }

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

    const select = (item: Shown) => {
        setSelected(item.id);
        setPath(item.path);
    };

    const focus = (item: Shown | undefined) => {
        if (item !== undefined) {
            setFocused(item.id);
            items.current.get(item.id)?.focus();
        }
    };

    const goToTypedPath = () => {
        const typed = path.trim();
        if (typed === '') {
            return;
        }

        const root: Root = { id: `typed:${typed}`, kind: 'folder', name: typed, path: typed };
        setTypedRoot(root);
        setExpanded(new Set([root.id]));
        setSelected(root.id);
        setFocused(root.id);
        load(typed);
    };

    const onTreeKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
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
                select(item);
                break;
            case 'Enter':
                handled();
                onChoose(item.path);
                break;
        }
    };

    const renderItem = (id: string, parent: string | null, folder: string, name: string, kind: Kind, level: number) => {
        const item: Shown = { id, parent, path: folder };
        const listing = listings[folder];
        const isOpen = expanded.has(id);
        const canOpen = opens(folder);
        const Icon = icons[kind];
        const errorId = `${id}:error`;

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
                    aria-selected={selected === id}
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
                        onClick={() => select(item)}
                        onDoubleClick={() => onChoose(folder)}
                        style={{ paddingLeft: `${(level - 1) * 1.25 + 0.25}rem` }}
                        className={cn(
                            'flex h-7 cursor-default items-center gap-1.5 rounded-md pr-2 text-sm hover:bg-muted/60',
                            selected === id && 'bg-muted font-medium hover:bg-muted',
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
                        <Icon className="size-4 shrink-0 text-muted-foreground" />
                        <span className="min-w-0 truncate">{name}</span>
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
                                        childPath(folder, child),
                                        child,
                                        'folder',
                                        level + 1,
                                    ),
                                )}
                        </ul>
                    </CollapsibleContent>
                </li>
            </Collapsible>
        );
    };

    let tree: ReactNode;
    if (failed && typedRoot === null) {
        tree = <p className="p-3 text-sm text-destructive">Loom couldn’t load the places to start from.</p>;
    } else if (shortcuts === null && typedRoot === null) {
        tree = (
            <p className="flex items-center gap-2 p-3 text-sm text-muted-foreground">
                <Spinner /> Loading…
            </p>
        );
    } else {
        tree = (
            <ul role="tree" aria-label="Folders" onKeyDown={onTreeKeyDown} className="p-1">
                {roots.map((root) => renderItem(root.id, null, root.path, root.name, root.kind, 1))}
            </ul>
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
                        setFocused(null);
                    }}
                >
                    Back to drives, home and Projects
                </Button>
            )}
            <ScrollArea className="h-80 rounded-lg border">{tree}</ScrollArea>
            <p className="text-xs text-muted-foreground">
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
