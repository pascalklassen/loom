/** A place the folder browser starts from. */
export type Shortcut = { kind: 'drive' | 'home' | 'project'; name: string; path: string };

/** One level of a folder: the names of the folders in it, or why Loom couldn't list them. */
export type Listing = { path: string; folders: string[]; error: null } | { path: string; folders: null; error: string };

/** The path of the folder `name` inside `parent`, written the way `parent` is written. */
export function childPath(parent: string, name: string): string {
    if (parent.endsWith('\\') || parent.endsWith('/')) {
        return parent + name;
    }

    const separator = parent.includes('\\') || !parent.includes('/') ? '\\' : '/';

    return parent + separator + name;
}
