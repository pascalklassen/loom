/**
 * The Snapshot paths chosen in a checkbox tree: folders relative to the Project's folder, written
 * with `/`, the root being `''`. A checked folder stands for everything under it, so the selection
 * never holds a folder together with one of its descendants.
 */
export type CheckState = 'checked' | 'indeterminate' | 'unchecked';

/** Whether `folder` is `ancestor` itself or lies somewhere under it. */
export function isWithin(folder: string, ancestor: string): boolean {
    return ancestor === '' || folder === ancestor || folder.startsWith(`${ancestor}/`);
}

/** Checks a folder: it replaces whatever was selected under it, and is already covered by a checked ancestor. */
export function check(selection: readonly string[], folder: string): string[] {
    if (selection.some((chosen) => isWithin(folder, chosen))) {
        return [...selection];
    }

    return [...selection.filter((chosen) => !isWithin(chosen, folder)), folder];
}

/**
 * Unchecks a folder and everything selected under it. Inside a checked ancestor, the ancestor gives
 * way to the folder's siblings at every level in between, so the rest of it stays selected.
 * `childrenOf` gives the sub-folders of a folder the tree has listed.
 */
export function uncheck(
    selection: readonly string[],
    folder: string,
    childrenOf: (folder: string) => readonly string[] | undefined,
): string[] {
    const ancestor = selection.find((chosen) => chosen !== folder && isWithin(folder, chosen));
    const kept = selection.filter((chosen) => !isWithin(chosen, folder) && chosen !== ancestor);

    if (ancestor === undefined) {
        return kept;
    }

    const parts = folder.split('/');
    const start = ancestor === '' ? 0 : ancestor.split('/').length;
    const siblings: string[] = [];

    for (let depth = start; depth < parts.length; depth++) {
        const parent = parts.slice(0, depth).join('/');
        for (const name of childrenOf(parent) ?? []) {
            if (name !== parts[depth]) {
                siblings.push(parent === '' ? name : `${parent}/${name}`);
            }
        }
    }

    return [...kept, ...siblings];
}

/** How a folder's checkbox shows: checked when it or an ancestor is selected, indeterminate when something under it is. */
export function checkState(selection: readonly string[], folder: string): CheckState {
    if (selection.some((chosen) => isWithin(folder, chosen))) {
        return 'checked';
    }

    return selection.some((chosen) => isWithin(chosen, folder)) ? 'indeterminate' : 'unchecked';
}
