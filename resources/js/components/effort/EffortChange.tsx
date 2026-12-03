import { FileDiff } from 'lucide-react';
import { createContext, useContext } from 'react';
import { LineCounts } from '@/components/changes/PatchDiff';
import { quietLink } from '@/components/effort/SessionPane';
import { Button } from '@/components/ui/button';
import { plural } from '@/lib/labels';
import { cn } from '@/lib/utils';
import type { ChangeTotals } from '@/types';

/** Opens the Changes sheet on the Effort's Change, from anywhere on the Effort page. */
export const OpenEffortChange = createContext<() => void>(() => undefined);

/** `Changes · N files +x −y` in the Effort's header. */
export function EffortChangeButton({ change }: { change: ChangeTotals }) {
    const open = useContext(OpenEffortChange);

    return (
        <Button variant="ghost" size="sm" onClick={open} className="text-xs">
            <FileDiff data-icon="inline-start" />
            <span className="hidden sm:inline">Changes ·</span> {plural(change.files, 'file')}
            <LineCounts added={change.added} removed={change.removed} />
        </Button>
    );
}

/** A link from a Stage's panel to the Effort's whole Change. */
export function EffortChangeLink({ change }: { change: ChangeTotals | null }) {
    const open = useContext(OpenEffortChange);

    if (change === null) {
        return null;
    }

    return (
        <button type="button" onClick={open} className={cn(quietLink, 'flex w-fit items-center gap-1.5 text-xs')}>
            <FileDiff aria-hidden="true" className="size-3" />
            See the Effort’s Changes: {plural(change.files, 'file')}
            <LineCounts added={change.added} removed={change.removed} />
        </button>
    );
}
