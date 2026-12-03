import { estimateText } from '@/lib/usage';
import type { TicketSize as Size, UsageEstimate } from '@/types';

const sizeNames: Record<Size, string> = { S: 'Small', M: 'Medium', L: 'Large' };

/** A Ticket's size, and Loom's Usage estimate for it once it has one. */
export function TicketSize({ size, estimate }: { size: Size | null | undefined; estimate?: UsageEstimate | null }) {
    if (size == null) {
        return null;
    }

    return (
        <span className="inline-flex shrink-0 items-baseline gap-1.5 text-xs text-muted-foreground">
            <abbr title={sizeNames[size]} className="rounded border px-1 font-mono text-[0.65rem] no-underline">
                {size}
            </abbr>
            {estimate && <span className="tabular-nums">{estimateText(estimate)}</span>}
        </span>
    );
}
