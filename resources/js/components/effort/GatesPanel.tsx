import { router } from '@inertiajs/react';
import { Play, Wrench } from 'lucide-react';
import { useState } from 'react';
import { gateFailed, GateNotRun, GateRunItem } from '@/components/effort/GateRuns';
import { PanelColumn, SessionLinks } from '@/components/effort/SessionPane';
import { Button } from '@/components/ui/button';
import { latestRuns, sessionsOfKind } from '@/lib/effort';
import { plural } from '@/lib/labels';
import type { EffortPageProps } from '@/types';

/** The Merge Gates of an Effort: what the Project declares, and how the latest run of each went. */
export function GatesPanel({ effort, gates, gate_runs, sessions }: EffortPageProps) {
    const [pending, setPending] = useState<'run' | 'fix' | null>(null);

    const declared = gates.filter((gate) => gate.when === 'merge');
    const runs = latestRuns(gate_runs, 'merge');
    // A run of a Gate the Project no longer declares is still worth showing.
    const undeclared = runs.filter((run) => !declared.some((gate) => gate.name === run.name));
    const running = runs.some((run) => run.status === 'running');
    const failed = runs.filter(gateFailed);
    const fixSessions = sessionsOfKind(sessions, 'fix');

    const post = (action: 'run' | 'fix') => {
        router.post(
            action === 'run' ? `/efforts/${effort.id}/gate-runs` : `/efforts/${effort.id}/fixes`,
            action === 'run' ? {} : { source: 'gates' },
            { preserveScroll: true, onStart: () => setPending(action), onFinish: () => setPending(null) },
        );
    };

    return (
        <PanelColumn>
            <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="flex flex-col gap-1">
                    <h2 className="text-lg font-semibold tracking-tight">Merge Gates</h2>
                    <p className="text-sm text-muted-foreground">
                        Loom runs these against the Effort’s change. All of them must pass before it merges.
                    </p>
                </div>
                <div className="flex items-center gap-2">
                    {failed.length > 0 && (
                        <Button
                            variant="outline"
                            size="sm"
                            disabled={pending !== null || running}
                            onClick={() => post('fix')}
                        >
                            <Wrench data-icon="inline-start" />
                            Send to Claude to fix
                        </Button>
                    )}
                    <Button
                        size="sm"
                        disabled={pending !== null || running || declared.length === 0}
                        onClick={() => post('run')}
                    >
                        <Play data-icon="inline-start" />
                        {running ? 'Gates are running' : runs.length > 0 ? 'Run Gates again' : 'Run Gates'}
                    </Button>
                </div>
            </div>

            {failed.length > 0 && !running && (
                <p role="status" className="text-sm text-destructive">
                    {plural(failed.length, 'Gate')} did not pass. Send the output to Claude Code to fix, then run the
                    Gates again.
                </p>
            )}

            {declared.length === 0 && undeclared.length === 0 ? (
                <p className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
                    This Project declares no Merge Gates, so nothing stands between this Effort and the Merge Stage.
                </p>
            ) : (
                <ul className="divide-y rounded-xl border">
                    {declared.map((gate) => {
                        const run = runs.find((candidate) => candidate.name === gate.name);
                        return <li key={gate.name}>{run ? <GateRunItem run={run} /> : <GateNotRun gate={gate} />}</li>;
                    })}
                    {undeclared.map((run) => (
                        <li key={run.id}>
                            <GateRunItem run={run} />
                        </li>
                    ))}
                </ul>
            )}

            {fixSessions.length > 0 && (
                <section aria-labelledby="gates-fixes" className="flex flex-col gap-2">
                    <h3 id="gates-fixes" className="text-sm font-medium">
                        Fix Sessions
                    </h3>
                    <SessionLinks sessions={fixSessions} />
                </section>
            )}
        </PanelColumn>
    );
}
