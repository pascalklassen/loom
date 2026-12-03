import { router, usePage } from '@inertiajs/react';
import { useState } from 'react';
import { Markdown } from '@/components/Markdown';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { underWayText } from '@/lib/update';

/** The Update the desktop app downloaded, and the user's say over when it installs. */
export function UpdateNotice() {
    const update = usePage().props.loom?.update ?? null;
    const [notesOpen, setNotesOpen] = useState(false);
    const [pending, setPending] = useState(false);

    if (update === null) {
        return null;
    }

    const waitingFor = update.under_way ? underWayText(update.under_way) : null;
    const options = { preserveScroll: true, onStart: () => setPending(true), onFinish: () => setPending(false) };
    const install = (now: boolean) => router.post('/update/installation', { now }, options);
    const putOff = () => router.delete('/update/installation', options);

    return (
        <section aria-label="Update" className="flex flex-col gap-2 rounded-md border bg-card px-2.5 py-2 text-xs">
            <p className="font-medium">Loom {update.version} is out</p>

            {update.installing ? (
                <p className="text-muted-foreground">Installing… Loom restarts by itself.</p>
            ) : update.waiting ? (
                <>
                    <p role="status" className="text-muted-foreground">
                        {waitingFor === null
                            ? 'Installs in a moment.'
                            : `Waiting for ${waitingFor} to finish. Loom starts no new work meanwhile.`}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                        <Button size="xs" variant="outline" disabled={pending} onClick={() => install(true)}>
                            Install now
                        </Button>
                        <Button size="xs" variant="ghost" disabled={pending} onClick={putOff}>
                            Not now
                        </Button>
                    </div>
                </>
            ) : (
                <div className="flex flex-wrap gap-1.5">
                    <Button size="xs" disabled={pending} onClick={() => install(false)}>
                        Install
                    </Button>
                    {update.notes.trim() !== '' && (
                        <Button size="xs" variant="ghost" onClick={() => setNotesOpen(true)}>
                            What’s new
                        </Button>
                    )}
                </div>
            )}

            <Dialog open={notesOpen} onOpenChange={setNotesOpen}>
                <DialogContent className="max-h-[80svh] overflow-y-auto sm:max-w-xl">
                    <DialogHeader>
                        <DialogTitle>What’s new in Loom {update.version}</DialogTitle>
                        <DialogDescription>
                            Installing it restarts Loom. Working Sessions finish first, unless you install now.
                        </DialogDescription>
                    </DialogHeader>
                    <Markdown>{update.notes}</Markdown>
                </DialogContent>
            </Dialog>
        </section>
    );
}
