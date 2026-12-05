import { Check, ChevronRight } from 'lucide-react';
import { stageLabels } from '@/lib/labels';
import { cn } from '@/lib/utils';
import type { Stage } from '@/types';

type StageRailProps = {
    /** The Stages of the Effort's Route, in order, ending in Done. */
    stages: Stage[];
    /** The Stage the Effort is in. */
    current: Stage;
    /** The Stage whose panel is on screen: the current one, or an earlier one being looked back at. */
    viewed: Stage;
    onView: (stage: Stage) => void;
};

/** The Stages of an Effort's Route in order. Earlier Stages and the current one can be opened; later ones cannot yet. */
export function StageRail({ stages, current, viewed, onView }: StageRailProps) {
    const currentIndex = stages.indexOf(current);
    // "Done" is where an Effort ends up, not a Stage to wait in: it joins the rail once reached.
    const shown = current === 'done' ? stages : stages.filter((stage) => stage !== 'done');

    return (
        <nav aria-label="Stages" className="min-w-0 overflow-x-auto">
            <ol className="flex items-center gap-0.5">
                {shown.map((stage, index) => {
                    const reached = index <= currentIndex;
                    const passed = index < currentIndex || current === 'done';

                    return (
                        <li key={stage} className="flex shrink-0 items-center gap-0.5">
                            {index > 0 && (
                                <ChevronRight aria-hidden="true" className="size-3.5 text-muted-foreground/50" />
                            )}
                            <button
                                type="button"
                                disabled={!reached}
                                aria-current={stage === current ? 'step' : undefined}
                                aria-pressed={stage === viewed}
                                onClick={() => onView(stage)}
                                className={cn(
                                    'flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
                                    reached ? 'hover:bg-muted' : 'cursor-not-allowed text-muted-foreground/60',
                                    stage === viewed && 'bg-muted',
                                    reached && stage !== current && stage !== viewed && 'text-muted-foreground',
                                )}
                            >
                                <span
                                    aria-hidden="true"
                                    className={cn(
                                        'flex size-4 items-center justify-center rounded-full border text-[0.625rem] tabular-nums',
                                        stage === current && 'border-primary bg-primary text-primary-foreground',
                                        passed &&
                                            stage !== current &&
                                            'border-transparent bg-muted-foreground/20 text-foreground',
                                    )}
                                >
                                    {passed ? <Check className="size-2.5" strokeWidth={3} /> : index + 1}
                                </span>
                                {stageLabels[stage]}
                                {passed && stage !== current && <span className="sr-only">(completed)</span>}
                            </button>
                        </li>
                    );
                })}
            </ol>
        </nav>
    );
}
