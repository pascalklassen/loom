import { CircleDashed, CircleDot, CirclePause, CircleStop, type LucideIcon } from 'lucide-react';
import { Spinner } from '@/components/ui/spinner';
import { sessionStateLabels } from '@/lib/labels';
import { cn } from '@/lib/utils';
import type { SessionState } from '@/types';

const icons: Record<Exclude<SessionState, 'working'>, LucideIcon> = {
    needs_you: CircleDot,
    idle: CircleDashed,
    interrupted: CirclePause,
    ended: CircleStop,
};

export const attentionText = 'text-amber-600 dark:text-amber-400';

const tones: Record<SessionState, string> = {
    working: 'text-foreground',
    needs_you: attentionText,
    idle: 'text-muted-foreground',
    interrupted: attentionText,
    ended: 'text-muted-foreground',
};

/** The icon alone, with the state as its accessible name. */
export function SessionStateIcon({ state, className }: { state: SessionState; className?: string }) {
    const label = sessionStateLabels[state];

    if (state === 'working') {
        return <Spinner aria-label={label} className={cn('size-3.5', tones.working, className)} />;
    }

    const Icon = icons[state];
    return <Icon role="img" aria-label={label} className={cn('size-3.5 shrink-0', tones[state], className)} />;
}

export function SessionStateBadge({ state, className }: { state: SessionState; className?: string }) {
    return (
        <span
            className={cn(
                'inline-flex h-5 shrink-0 items-center gap-1 rounded-full border px-1.5 text-xs font-medium whitespace-nowrap',
                tones[state],
                className,
            )}
        >
            <SessionStateIcon state={state} className="size-3" />
            <span aria-hidden="true">{sessionStateLabels[state]}</span>
        </span>
    );
}
