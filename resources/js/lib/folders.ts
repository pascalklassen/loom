/** A place the folder browser starts from. */
export type Shortcut = { kind: 'drive' | 'home' | 'project'; name: string; path: string };

/** One level of a folder: the names of the folders in it, or why Loom couldn't list them. */
export type Listing = { path: string; folders: string[]; error: null } | { path: string; folders: null; error: string };

/**
 * A path typed for a folder inside a Project, relative to the Project's folder and written with `/`.
 * A full path inside the Project works too.
 */
export function projectPath(root: string, typed: string): string {
    const slashed = (path: string) => path.trim().replaceAll('\\', '/').replace(/\/+$/, '');
    const base = slashed(root);
    let path = slashed(typed);

    if (path.toLowerCase() === base.toLowerCase()) {
        return '';
    }
    if (path.toLowerCase().startsWith(`${base.toLowerCase()}/`)) {
        path = path.slice(base.length + 1);
    }

    return path
        .split('/')
        .filter((part) => part !== '' && part !== '.')
        .join('/');
}

/** The path of the folder `name` inside `parent`, written the way `parent` is written. */
export function childPath(parent: string, name: string): string {
    if (parent.endsWith('\\') || parent.endsWith('/')) {
        return parent + name;
    }

    const separator = parent.includes('\\') || !parent.includes('/') ? '\\' : '/';

    return parent + separator + name;
}
