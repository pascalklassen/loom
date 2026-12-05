import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { bugReportParts, type BugReport } from '@/lib/bug-report';

/** The four parts of a bug report: what's broken, how to get there, and what should and did happen. */
export function BugReportFields({
    value,
    onChange,
    idPrefix,
    error,
}: {
    value: BugReport;
    onChange: (report: BugReport) => void;
    idPrefix: string;
    error?: string;
}) {
    return (
        <fieldset className="grid gap-3">
            <legend className="mb-1.5 text-sm font-medium">Bug report</legend>
            {bugReportParts.map((part) => (
                <div key={part.key} className="grid gap-1.5">
                    <Label htmlFor={`${idPrefix}-${part.key}`}>{part.heading}</Label>
                    <Textarea
                        id={`${idPrefix}-${part.key}`}
                        required
                        value={value[part.key]}
                        onChange={(event) => onChange({ ...value, [part.key]: event.target.value })}
                        placeholder={part.placeholder}
                        className="max-h-48 min-h-16"
                    />
                </div>
            ))}
            {error && <p className="text-sm text-destructive">{error}</p>}
        </fieldset>
    );
}
