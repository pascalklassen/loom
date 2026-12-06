import { usePage } from '@inertiajs/react';
import { CircleAlert, Coins } from 'lucide-react';
import { attentionText } from '@/components/SessionStateBadge';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { resetTime, warnAt, windowLabel } from '@/lib/usage';
import { cn } from '@/lib/utils';
import type { SharedProps, UsageWindow } from '@/types';

function WindowBar({ window }: { window: UsageWindow }) {
    const used = Math.round(window.used);
    const resets = resetTime(window.resets_at);
    const label = windowLabel(window);

    return (
        <Tooltip>
            <TooltipTrigger asChild>
                <div
                    role="meter"
                    tabIndex={0}
                    aria-label={label}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.min(used, 100)}
                    aria-valuetext={`${used}% used${window.reached ? ', used up' : ''}${resets ? `, resets ${resets}` : ''}`}
                    className="flex flex-col gap-1 rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                    <div className="flex items-baseline justify-between gap-2 text-xs">
                        <span className="truncate text-muted-foreground">{label}</span>
                        <span
                            className={cn(
                                'shrink-0 tabular-nums',
                                window.reached ? 'font-medium text-destructive' : used >= warnAt && attentionText,
                            )}
                        >
                            {window.reached ? 'used up' : `${used}%`}
                        </span>
                    </div>
                    <div className="h-1 overflow-hidden rounded-full bg-muted">
                        <div
                            className={cn(
                                'h-full rounded-full',
                                window.reached
                                    ? 'bg-destructive'
                                    : used >= warnAt
                                      ? 'bg-amber-500'
                                      : 'bg-foreground/60',
                            )}
                            style={{ width: `${Math.min(window.used, 100)}%` }}
                        />
                    </div>
                </div>
            </TooltipTrigger>
            <TooltipContent side="right">{resets ? `Resets ${resets}` : 'Reset time unknown'}</TooltipContent>
        </Tooltip>
    );
}

/** How much of the Usage limit is used, one bar per window the profile has. */
export function UsageMeter() {
    const { usage } = usePage<SharedProps>().props;

    if (usage === undefined) {
        return null;
    }

    return (
        <section aria-label="Usage limit" className="flex flex-col gap-2 px-2 py-1">
            {usage.windows.length === 0 ? (
                <div className="flex items-baseline justify-between text-xs text-muted-foreground">
                    <span>Usage limit</span>
                    <span aria-label="not known yet">—</span>
                </div>
            ) : (
                usage.windows.map((window) => <WindowBar key={window.kind} window={window} />)
            )}
            {usage.on_credits && (
                <p className={cn('flex items-center gap-1.5 text-xs font-medium', attentionText)}>
                    <Coins aria-hidden="true" className="size-3.5" />
                    On Usage credits
                </p>
            )}
        </section>
    );
}

/** Warns in a composer that a window is nearly or wholly used. */
export function UsageWarning({ className }: { className?: string }) {
    const { usage } = usePage<SharedProps>().props;
    const fullest =
        usage === undefined ? null : ([...usage.windows].sort((left, right) => right.used - left.used)[0] ?? null);

    if (fullest === null || fullest.used < warnAt || usage?.on_credits) {
        return null;
    }

    const resets = resetTime(fullest.resets_at);
    const text = fullest.reached
        ? `${windowLabel(fullest)} used up${resets ? `. It resets at ${resets}` : ''}.`
        : `${windowLabel(fullest)} ${Math.round(fullest.used)}% used${resets ? `, resets at ${resets}` : ''}.`;

    return (
        <p
            className={cn(
                'flex items-center gap-1.5 text-xs',
                fullest.reached ? 'text-destructive' : attentionText,
                className,
            )}
        >
            <CircleAlert aria-hidden="true" className="size-3.5 shrink-0" />
            {text}
        </p>
    );
}
