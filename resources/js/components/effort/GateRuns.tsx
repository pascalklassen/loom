import { CircleCheck, CircleDashed, CircleX, TriangleAlert, type LucideIcon } from 'lucide-react';
import { CodeBlock } from '@/components/session/ToolDetails';
import { Spinner } from '@/components/ui/spinner';
import { formatDuration, gateStatusLabels } from '@/lib/labels';
import { cn } from '@/lib/utils';
import type { Gate, GateRun, GateStatus } from '@/types';

const statusIcons: Record<Exclude<GateStatus, 'running'>, { icon: LucideIcon; tone: string }> = {
    passed: { icon: CircleCheck, tone: 'text-emerald-600 dark:text-emerald-400' },
    failed: { icon: CircleX, tone: 'text-destructive' },
    errored: { icon: TriangleAlert, tone: 'text-destructive' },
};

export function GateStatusIcon({ status, className }: { status: GateStatus; className?: string }) {
    const label = gateStatusLabels[status];

    if (status === 'running') {
        return <Spinner aria-label={label} className={cn('size-4 shrink-0 text-muted-foreground', className)} />;
    }

    const { icon: Icon, tone } = statusIcons[status];
    return <Icon role="img" aria-label={label} className={cn('size-4 shrink-0', tone, className)} />;
}

export function gateFailed(run: GateRun): boolean {
    return run.status === 'failed' || run.status === 'errored';
}

function runFacts(run: GateRun): string {
    const facts = [gateStatusLabels[run.status]];

    if (run.exit_code !== null && run.status !== 'passed') {
        facts.push(`exit code ${run.exit_code}`);
    }

    if (run.finished_at !== null) {
        const elapsed = new Date(run.finished_at).getTime() - new Date(run.started_at).getTime();
        if (!Number.isNaN(elapsed) && elapsed >= 0) {
            facts.push(formatDuration(elapsed));
        }
    }

    return facts.join(' · ');
}

/** One run of a Gate: a line that opens onto its output. A failed run starts open. */
export function GateRunItem({ run, dense = false }: { run: GateRun; dense?: boolean }) {
    return (
        <details open={gateFailed(run)} className="group min-w-0">
            <summary
                className={cn(
                    'flex cursor-pointer list-none items-center gap-2.5 rounded-md outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden',
                    dense ? 'px-1 py-1 text-xs' : 'px-4 py-2.5 text-sm',
                )}
            >
                <GateStatusIcon status={run.status} className={dense ? 'size-3.5' : undefined} />
                <span className="shrink-0 font-medium">{run.name}</span>
                {!dense && (
                    <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">
                        {run.command}
                    </span>
                )}
                <span className={cn('shrink-0 text-xs text-muted-foreground', dense && 'ml-auto')}>
                    {runFacts(run)}
                </span>
            </summary>
            <div className={cn('flex flex-col gap-1.5', dense ? 'pt-1 pb-2' : 'px-4 pb-3')}>
                {dense && <p className="font-mono text-xs break-all text-muted-foreground">{run.command}</p>}
                {run.output.trim() === '' ? (
                    <p className="text-xs text-muted-foreground">
                        {run.status === 'running' ? 'No output yet.' : 'The Gate printed nothing.'}
                    </p>
                ) : (
                    <CodeBlock text={run.output} ansi />
                )}
            </div>
        </details>
    );
}

/** A declared Gate that has not been run. */
export function GateNotRun({ gate }: { gate: Gate }) {
    return (
        <div className="flex items-center gap-2.5 px-4 py-2.5 text-sm">
            <CircleDashed role="img" aria-label="Not run" className="size-4 shrink-0 text-muted-foreground" />
            <span className="shrink-0 font-medium">{gate.name}</span>
            <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">{gate.run}</span>
            <span className="shrink-0 text-xs text-muted-foreground">Not run yet</span>
        </div>
    );
}
