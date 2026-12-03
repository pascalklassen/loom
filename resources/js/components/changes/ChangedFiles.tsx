import { LineCounts } from '@/components/changes/PatchDiff';
import type { ChangedFileSummary } from '@/types';

const statusLabels: Record<ChangedFileSummary['status'], string> = {
    added: 'Added',
    modified: 'Modified',
};

/** The files of a Change, each with its status and the lines it adds and removes. */
export function ChangedFiles({ files }: { files: ChangedFileSummary[] }) {
    return (
        <ul className="flex flex-col gap-1.5 text-xs">
            {files.map((file) => (
                <li key={file.path} className="flex min-w-0 items-center gap-2">
                    <span
                        className="w-4 shrink-0 text-center font-mono font-medium text-muted-foreground"
                        title={statusLabels[file.status]}
                        aria-label={statusLabels[file.status]}
                    >
                        {file.status === 'added' ? 'A' : 'M'}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-mono" title={file.path}>
                        {file.path}
                    </span>
                    {file.too_large ? (
                        <span className="shrink-0 text-muted-foreground">Too large to show</span>
                    ) : (
                        <LineCounts added={file.added} removed={file.removed} />
                    )}
                </li>
            ))}
        </ul>
    );
}

/** `N files +x −y`: the size of a whole Change. */
export function changeTotals(files: ChangedFileSummary[]) {
    return files.reduce(
        (totals, file) => ({ added: totals.added + file.added, removed: totals.removed + file.removed }),
        { added: 0, removed: 0 },
    );
}
