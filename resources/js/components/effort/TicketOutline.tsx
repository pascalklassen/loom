import type { ReactNode } from 'react';
import { Markdown } from '@/components/Markdown';
import { cn } from '@/lib/utils';

export function positions(list: number[]): string {
    return list.map((position) => `#${position}`).join(', ');
}

type TicketOutlineProps = {
    position: number;
    title: string;
    whatToBuild: string;
    acceptanceCriteria: string[];
    /** Positions of the Tickets blocking this one. */
    blockedBy: number[];
    /** Positions of the Tickets this one blocks. */
    blocks: number[];
    /** Shown at the end of the title line: an issue number, a state. */
    trailing?: ReactNode;
    /** Where the Ticket was published: its issue or its file. */
    published?: ReactNode;
    defaultOpen?: boolean;
};

/** A Ticket, drafted or approved: its title and blocking edges on one line, the rest behind it. */
export function TicketOutline({
    position,
    title,
    whatToBuild,
    acceptanceCriteria,
    blockedBy,
    blocks,
    trailing,
    published,
    defaultOpen = false,
}: TicketOutlineProps) {
    return (
        <details open={defaultOpen} className="group">
            <summary className="flex cursor-pointer list-none flex-col gap-1 rounded-md px-4 py-2.5 outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset [&::-webkit-details-marker]:hidden">
                <span className="flex items-baseline gap-2.5 text-sm">
                    <span className="w-6 shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
                        #{position}
                    </span>
                    <span className="min-w-0 flex-1 font-medium">{title}</span>
                    {trailing}
                </span>
                {(blockedBy.length > 0 || blocks.length > 0) && (
                    <span className="flex flex-wrap gap-x-3 pl-8.5 text-xs text-muted-foreground">
                        {blockedBy.length > 0 && <span>Blocked by {positions(blockedBy)}</span>}
                        {blocks.length > 0 && <span>Blocks {positions(blocks)}</span>}
                    </span>
                )}
            </summary>
            <div className={cn('flex flex-col gap-3 pr-4 pb-4 pl-12.5')}>
                {published}
                <Markdown>{whatToBuild}</Markdown>
                {acceptanceCriteria.length > 0 && (
                    <div className="flex flex-col gap-1.5">
                        <p className="text-xs font-medium text-muted-foreground">Acceptance criteria</p>
                        <ul className="flex list-disc flex-col gap-1 pl-5 text-sm marker:text-muted-foreground">
                            {acceptanceCriteria.map((criterion) => (
                                <li key={criterion}>{criterion}</li>
                            ))}
                        </ul>
                    </div>
                )}
            </div>
        </details>
    );
}
