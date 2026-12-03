import { LineCounts } from '@/components/changes/PatchDiff';
import type { ChangedFileSummary } from '@/types';

const statusLabels: Record<ChangedFileSummary['status'], string> = {
    added: 'Added',
    modified: 'Modified',
};

/** The files of a Change, each with its status and the lines it adds and removes. Clicking one opens it. */
export function ChangedFiles({ files, onOpen }: { files: ChangedFileSummary[]; onOpen: (path: string) => void }) {
    return (
        <ul className="-mx-1.5 flex flex-col text-xs">
            {files.map((file) => (
                <li key={file.path}>
                    <button
                        type="button"
                        onClick={() => onOpen(file.path)}
                        title={`Show the Changes from ${file.path}`}
                        className="flex w-full min-w-0 items-center gap-2 rounded-md px-1.5 py-1 text-left outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
                    >
                        <span
                            className="w-4 shrink-0 text-center font-mono font-medium text-muted-foreground"
                            aria-label={statusLabels[file.status]}
                        >
                            {file.status === 'added' ? 'A' : 'M'}
                        </span>
                        <span className="min-w-0 flex-1 truncate font-mono">{file.path}</span>
                        {file.too_large ? (
                            <span className="shrink-0 text-muted-foreground">Too large to show</span>
                        ) : (
                            <LineCounts added={file.added} removed={file.removed} />
                        )}
                    </button>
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
