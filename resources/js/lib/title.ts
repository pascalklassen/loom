const appName = 'Loom';

/** "(2) Spec · Loom": the number of things waiting for the user leads the tab title. */
export function withNeedsYouCount(title: string, needsYou: number): string {
    const bare = title.replace(/^\(\d+\)\s+/, '');
    return needsYou > 0 ? `(${needsYou}) ${bare}` : bare;
}

/** A page title with the app's name after it, unless the server's title template already added it. */
export function withAppName(title: string): string {
    if (title === '') {
        return appName;
    }

    return title === appName || title.endsWith(` · ${appName}`) ? title : `${title} · ${appName}`;
}
