import { router, usePage } from '@inertiajs/react';
import { useEffect } from 'react';
import { toast } from 'sonner';

/**
 * A refused action stays on screen until dismissed; a confirmation fades on its own. The id makes the
 * same message replace itself rather than stack.
 */
function show(flash: Record<string, unknown>): void {
    if (typeof flash.error === 'string' && flash.error !== '') {
        toast.error(flash.error, { id: `error:${flash.error}`, duration: Infinity, closeButton: true });
    }

    if (typeof flash.notice === 'string' && flash.notice !== '') {
        toast.success(flash.notice, { id: `notice:${flash.notice}` });
    }
}

/**
 * Shows what a mutating route flashed instead of failing: `flash.error` for a refused action,
 * `flash.notice` for a confirmation. Also shows `props.status`, the notice of an expired page.
 */
export function useFlashToasts(): void {
    const page = usePage();
    const initialFlash = page.flash;
    const status = page.props.status;

    useEffect(() => {
        // The flash of the first page load may have been announced before this layout mounted.
        show(initialFlash);

        return router.on('flash', (event) => show(event.detail.flash));
        // Only the flash present at mount is read here; later ones arrive as events.
    }, []);

    useEffect(() => {
        if (typeof status === 'string' && status !== '') {
            toast(status, { id: `status:${status}` });
        }
    }, [status]);
}
