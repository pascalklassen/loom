/** The token the server set in the `XSRF-TOKEN` cookie, which it expects back on a state-changing request. */
function xsrfToken(): string | null {
    const cookie = document.cookie.split('; ').find((part) => part.startsWith('XSRF-TOKEN='));

    return cookie ? decodeURIComponent(cookie.slice('XSRF-TOKEN='.length)) : null;
}

/** What a JSON route answered, or the message it refused with. */
export type JsonResult<T> = { ok: true; data: T } | { ok: false; error: string };

/** Asks a JSON route outside Inertia, for a dialog that keeps its own state. */
export async function requestJson<T>(method: 'GET' | 'POST', url: string, body?: unknown): Promise<JsonResult<T>> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    const token = xsrfToken();

    if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
    }
    if (token !== null) {
        headers['X-XSRF-TOKEN'] = token;
    }

    try {
        const init: RequestInit = { method, headers };
        if (body !== undefined) {
            init.body = JSON.stringify(body);
        }
        const response = await fetch(url, init);
        const data: unknown = await response.json().catch(() => null);

        if (response.ok) {
            return { ok: true, data: data as T };
        }

        return { ok: false, error: refusal(data) ?? `Loom answered ${response.status}.` };
    } catch {
        return { ok: false, error: 'Loom couldn’t be reached.' };
    }
}

function refusal(data: unknown): string | null {
    if (typeof data !== 'object' || data === null) {
        return null;
    }

    const { message, errors } = data as { message?: unknown; errors?: Record<string, unknown> };
    const first = errors ? Object.values(errors).flat()[0] : undefined;

    if (typeof first === 'string') {
        return first;
    }

    return typeof message === 'string' && message !== '' ? message : null;
}
