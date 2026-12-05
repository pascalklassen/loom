import { Link } from '@inertiajs/react';
import { CircleAlert } from 'lucide-react';
import { attentionText } from '@/components/SessionStateBadge';
import { cn } from '@/lib/utils';

/**
 * Says that Loom left the checkout's Base branch behind the remote after work landed there, and
 * where to Pull. `landed` says what landed, in the words of the page it is on.
 */
export function FastForwardFailed({
    landed,
    baseBranch,
    reason,
    projectId,
    className,
}: {
    landed: string;
    baseBranch: string;
    reason: string;
    projectId: number;
    className?: string;
}) {
    const sentence = /[.!?]$/.test(reason.trim()) ? reason.trim() : `${reason.trim()}.`;

    return (
        <p role="status" className={cn('flex items-start gap-2 text-xs', className)}>
            <CircleAlert aria-hidden="true" className={cn('mt-0.5 size-3.5 shrink-0', attentionText)} />
            <span className="wrap-break-word">
                {landed} Your checkout&apos;s <code className="font-mono">{baseBranch}</code> wasn&apos;t brought up to
                date: {sentence}{' '}
                <Link href={`/projects/${projectId}`} className="underline underline-offset-3">
                    Pull from the Project page.
                </Link>
            </span>
        </p>
    );
}
