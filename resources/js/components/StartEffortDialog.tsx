import { Form } from '@inertiajs/react';
import { Plus } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { BugReportFields } from '@/components/BugReportFields';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Textarea } from '@/components/ui/textarea';
import { type BugReport, bugReportText, emptyBugReport } from '@/lib/bug-report';
import { routeLabels } from '@/lib/labels';
import type { IssueCategory, Route } from '@/types';

/** The Routes an Effort can start on, Quick first as the usual one. */
const startRoutes: { value: Route; hint: string }[] = [
    { value: 'quick', hint: 'Grill, then build it in the same Session: no Spec, no Tickets.' },
    { value: 'full', hint: 'Grill, Spec and Tickets, then the Tickets are built several at a time.' },
    { value: 'bug', hint: 'Diagnose something broken and fix it with a regression test.' },
];

/** An Issue ready for an Effort, which the Effort starts from. */
export type StartingIssue = { number: number; title: string; brief: string; category: IssueCategory | null };

function BugReportInput({ error }: { error?: string }) {
    const [report, setReport] = useState<BugReport>(emptyBugReport);

    return (
        <>
            <input type="hidden" name="idea" value={bugReportText(report)} />
            <BugReportFields value={report} onChange={setReport} idPrefix="effort-bug" error={error} />
        </>
    );
}

/**
 * Starts an Effort in the Project. Started from an Issue, it opens filled in from the Issue: its
 * title, the Bug Route for a bug, and its Agent Brief as the bug report or idea.
 */
export function StartEffortDialog({
    projectId,
    refused,
    issue,
    trigger,
}: {
    projectId: number;
    refused: string | null;
    issue?: StartingIssue;
    trigger?: ReactNode;
}) {
    const [open, setOpen] = useState(false);
    const [route, setRoute] = useState<Route>(issue?.category === 'bug' ? 'bug' : 'quick');
    const button = trigger ?? (
        <Button size="sm" disabled={refused !== null} title={refused ?? undefined}>
            <Plus data-icon="inline-start" />
            Start an Effort
        </Button>
    );

    if (refused !== null) {
        return button;
    }

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>{button}</DialogTrigger>
            <DialogContent>
                <Form
                    action={`/projects/${projectId}/efforts`}
                    method="post"
                    onSuccess={() => setOpen(false)}
                    className="grid gap-4"
                >
                    {({ errors, processing }) => (
                        <>
                            <DialogHeader>
                                <DialogTitle>
                                    {issue ? `Start an Effort from #${issue.number}` : 'Start an Effort'}
                                </DialogTitle>
                                <DialogDescription>
                                    An Effort takes one piece of work from an idea to a change merged into the Base
                                    branch. It begins with the Grill Stage, where you and Claude Code agree on the
                                    design, or for a bug with the Diagnose Stage, where Claude Code finds its cause and
                                    fixes it.
                                    {issue && ' Loom closes the Issue once the Effort merges.'}
                                </DialogDescription>
                            </DialogHeader>
                            {issue && <input type="hidden" name="issue" value={issue.number} />}
                            <fieldset className="grid gap-1.5">
                                <legend className="mb-1.5 text-sm font-medium">Route</legend>
                                <RadioGroup
                                    name="route"
                                    value={route}
                                    onValueChange={(value) => setRoute(value as Route)}
                                    className="gap-2"
                                >
                                    {startRoutes.map((route) => (
                                        <div key={route.value} className="flex items-start gap-2">
                                            <RadioGroupItem
                                                id={`effort-route-${route.value}`}
                                                value={route.value}
                                                aria-describedby={`effort-route-${route.value}-hint`}
                                                className="mt-0.5"
                                            />
                                            <div className="grid gap-0.5">
                                                <Label htmlFor={`effort-route-${route.value}`}>
                                                    {routeLabels[route.value]}
                                                </Label>
                                                <p
                                                    id={`effort-route-${route.value}-hint`}
                                                    className="text-xs text-muted-foreground"
                                                >
                                                    {route.hint}
                                                </p>
                                            </div>
                                        </div>
                                    ))}
                                </RadioGroup>
                                {errors.route && <p className="text-sm text-destructive">{errors.route}</p>}
                            </fieldset>
                            <div className="grid gap-1.5">
                                <Label htmlFor="effort-title">Title</Label>
                                <Input
                                    id="effort-title"
                                    name="title"
                                    required
                                    autoFocus
                                    autoComplete="off"
                                    defaultValue={issue?.title}
                                    placeholder="Rename Projects from their page"
                                    aria-invalid={errors.title ? true : undefined}
                                />
                                {errors.title && <p className="text-sm text-destructive">{errors.title}</p>}
                            </div>
                            {route === 'bug' && !issue ? (
                                <BugReportInput error={errors.idea} />
                            ) : (
                                <div className="grid gap-1.5">
                                    <Label htmlFor="effort-idea">{route === 'bug' ? 'Bug report' : 'Idea'}</Label>
                                    <Textarea
                                        id="effort-idea"
                                        name="idea"
                                        required
                                        defaultValue={issue?.brief}
                                        placeholder="What should change, and why. A few sentences are enough: the Grill Stage fills in the rest."
                                        aria-invalid={errors.idea ? true : undefined}
                                        className="max-h-80 min-h-32"
                                    />
                                    {errors.idea && <p className="text-sm text-destructive">{errors.idea}</p>}
                                </div>
                            )}
                            <DialogFooter>
                                <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                                    Cancel
                                </Button>
                                <Button type="submit" disabled={processing}>
                                    Start Effort
                                </Button>
                            </DialogFooter>
                        </>
                    )}
                </Form>
            </DialogContent>
        </Dialog>
    );
}
