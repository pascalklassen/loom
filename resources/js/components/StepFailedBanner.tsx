import { router } from '@inertiajs/react';
import { Bug, CircleAlert, X } from 'lucide-react';
import { type ReportPrefill, ReportBugDialog } from '@/components/ReportBugDialog';
import { Button } from '@/components/ui/button';

/**
 * The error of the last step Loom ran on an Effort or a Map. The user may report it as a bug, in
 * Loom's own Tracker when Loom is a Project, or dismiss it for good.
 */
export function StepFailedBanner({
    error,
    dismissUrl,
    report,
}: {
    error: string;
    dismissUrl: string;
    report: ReportPrefill;
}) {
    return (
        <div
            role="alert"
            className="flex shrink-0 items-start gap-2 border-b border-destructive/30 bg-destructive/5 px-4 py-2 text-sm text-destructive"
        >
            <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <p className="font-medium">The last step failed</p>
                <p className="wrap-break-word whitespace-pre-wrap">{error}</p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
                <ReportBugDialog
                    prefill={{ preferLoom: true, ...report }}
                    trigger={
                        <Button variant="ghost" size="xs" className="text-destructive hover:text-destructive">
                            <Bug data-icon="inline-start" />
                            Report this
                        </Button>
                    }
                />
                <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Dismiss the error"
                    title="Dismiss"
                    className="text-destructive hover:text-destructive"
                    onClick={() => router.delete(dismissUrl, { preserveScroll: true })}
                >
                    <X />
                </Button>
            </div>
        </div>
    );
}
