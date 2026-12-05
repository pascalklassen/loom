import { router } from '@inertiajs/react';
import { type ReactNode, useEffect, useId, useState } from 'react';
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { type BugReport, bugReportText, emptyBugReport } from '@/lib/bug-report';
import { requestJson } from '@/lib/http';

/** A Project a Bug report can be filed in: one whose Tracker is GitHub. */
type ReportProject = { id: number; name: string; loom: boolean };

/** What the report starts with, and where it goes unless the user picks another Project. */
export type ReportPrefill = {
    title?: string;
    report?: Partial<BugReport>;
    /** The Project it goes to by default. Loom's own, when Loom is a Project, if this is absent, isn't on GitHub, or `preferLoom`. */
    projectId?: number;
    /** A bug in Loom itself, such as a failed step, goes to Loom's own Tracker when Loom is a Project. */
    preferLoom?: boolean;
};

function defaultProject(projects: ReportProject[], prefill: ReportPrefill): number | null {
    const loom = projects.find((project) => project.loom);
    const given = projects.find((project) => project.id === prefill.projectId);

    if (prefill.preferLoom && loom) {
        return loom.id;
    }

    return (given ?? loom ?? projects[0])?.id ?? null;
}

/**
 * Files a Bug report as an Issue of a Project's Tracker, labelled bug and needs-triage, for Triage
 * to take up. Loom files it at once: no Session sharpens it first.
 */
export function ReportBugDialog({ trigger, prefill = {} }: { trigger: ReactNode; prefill?: ReportPrefill }) {
    const [open, setOpen] = useState(false);
    const [projects, setProjects] = useState<ReportProject[] | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [projectId, setProjectId] = useState<number | null>(null);
    const [title, setTitle] = useState('');
    const [report, setReport] = useState<BugReport>(emptyBugReport);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [sending, setSending] = useState(false);
    const id = useId();

    useEffect(() => {
        if (!open) {
            return;
        }

        setTitle(prefill.title ?? '');
        setReport({ ...emptyBugReport, ...prefill.report });
        setErrors({});
        setProjects(null);
        setLoadError(null);

        let current = true;
        void requestJson<{ projects: ReportProject[] }>('GET', '/bug-report-projects').then((result) => {
            if (!current) {
                return;
            }
            if (result.ok) {
                setProjects(result.data.projects);
                setProjectId(defaultProject(result.data.projects, prefill));
            } else {
                setLoadError(result.error);
            }
        });

        return () => {
            current = false;
        };
        // The prefill is read when the dialog opens, not while the user edits it.
    }, [open]);

    const submit = (event: React.FormEvent) => {
        event.preventDefault();
        if (projectId === null) {
            return;
        }

        router.post(
            `/projects/${projectId}/issues`,
            { title, body: bugReportText(report) },
            {
                preserveScroll: true,
                onStart: () => setSending(true),
                onFinish: () => setSending(false),
                onError: (failed) => setErrors(failed),
                onSuccess: () => setOpen(false),
            },
        );
    };

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>{trigger}</DialogTrigger>
            <DialogContent className="sm:max-w-xl">
                <form onSubmit={submit} className="grid gap-4">
                    <DialogHeader>
                        <DialogTitle>Report a bug</DialogTitle>
                        <DialogDescription>
                            Loom files it as an Issue in the Project&apos;s Tracker, labelled bug and needs-triage,
                            where Triage takes it up.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-1.5">
                        <Label htmlFor={`${id}-project`}>Project</Label>
                        {projects === null ? (
                            loadError === null ? (
                                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                                    <Spinner className="size-3.5" />
                                    Finding the Projects on GitHub…
                                </p>
                            ) : (
                                <p className="text-sm text-destructive">{loadError}</p>
                            )
                        ) : projects.length === 0 ? (
                            <p className="text-sm text-muted-foreground">
                                No Project&apos;s Tracker is GitHub issues, so there is nowhere to file a Bug report.
                            </p>
                        ) : (
                            <Select
                                value={projectId === null ? undefined : String(projectId)}
                                onValueChange={(value) => setProjectId(Number(value))}
                            >
                                <SelectTrigger id={`${id}-project`} className="w-full">
                                    <SelectValue placeholder="Choose a Project" />
                                </SelectTrigger>
                                <SelectContent>
                                    {projects.map((project) => (
                                        <SelectItem key={project.id} value={String(project.id)}>
                                            {project.name}
                                            {project.loom ? ' (Loom itself)' : ''}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        )}
                    </div>
                    <div className="grid gap-1.5">
                        <Label htmlFor={`${id}-title`}>Title</Label>
                        <Input
                            id={`${id}-title`}
                            required
                            autoComplete="off"
                            value={title}
                            onChange={(event) => setTitle(event.target.value)}
                            placeholder="Exporting a Release to CSV fails"
                            aria-invalid={errors.title ? true : undefined}
                        />
                        {errors.title && <p className="text-sm text-destructive">{errors.title}</p>}
                    </div>
                    <BugReportFields value={report} onChange={setReport} idPrefix={`${id}-bug`} error={errors.body} />
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                            Cancel
                        </Button>
                        <Button type="submit" disabled={sending || projectId === null}>
                            File the Bug report
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
