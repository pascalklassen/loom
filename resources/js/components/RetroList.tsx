import { Link } from '@inertiajs/react';
import { attentionText } from '@/components/SessionStateBadge';
import { plural, timeAgo } from '@/lib/labels';
import type { Retro } from '@/types';

/** The Retros that looked back on a Chat or an Effort, newest first, each linking to its Session. */
export function RetroList({ retros }: { retros: Retro[] }) {
    return (
        <div className="flex shrink-0 flex-wrap items-baseline gap-x-1 border-b px-4 py-1.5 text-xs text-muted-foreground">
            <span>Retros:</span>
            {retros.map((retro, index) => (
                <span key={retro.id}>
                    <Link
                        href={`/sessions/${retro.session_id}`}
                        title={new Date(retro.created_at).toLocaleString()}
                        className="text-foreground underline underline-offset-3"
                    >
                        {timeAgo(retro.created_at)}
                    </Link>{' '}
                    {retro.needs_you ? (
                        <span className={attentionText}>(needs you)</span>
                    ) : (
                        `(${retro.filed === 0 ? 'nothing filed' : `${plural(retro.filed, 'Issue')} filed`})`
                    )}
                    {index < retros.length - 1 ? ',' : ''}
                </span>
            ))}
        </div>
    );
}
