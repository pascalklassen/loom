import { router, usePage } from '@inertiajs/react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';

/** Loom's offer to leave its Worktrees out of Microsoft Defender's scans, once for each Project. */
export function DefenderNotice() {
    const offer = usePage().props.loom?.defender ?? null;
    const [pending, setPending] = useState(false);

    if (offer === null) {
        return null;
    }

    const options = { preserveScroll: true, onStart: () => setPending(true), onFinish: () => setPending(false) };
    const exclude = () => router.post('/defender-exclusion', {}, options);
    const decline = () => router.delete('/defender-exclusion', options);
    const projects = offer.projects.join(', ');

    return (
        <section aria-label="Defender" className="flex flex-col gap-2 rounded-md border bg-card px-2.5 py-2 text-xs">
            <p className="font-medium">Defender slows {projects}</p>
            <p className="text-muted-foreground">
                {pending
                    ? 'Waiting for you to allow it in Windows’ prompt…'
                    : 'It scans every file builds and Gates write in Worktrees. Loom can leave its Worktrees and its own folder out of those scans; Windows asks you first.'}
            </p>
            <div className="flex flex-wrap gap-1.5">
                <Button size="xs" disabled={pending} onClick={exclude}>
                    Exclude
                </Button>
                <Button size="xs" variant="ghost" disabled={pending} onClick={decline}>
                    Keep scanning
                </Button>
            </div>
        </section>
    );
}
