import { Link } from '@inertiajs/react';
import { CircleAlert } from 'lucide-react';
import { attentionText } from '@/components/SessionStateBadge';
import { cn } from '@/lib/utils';

/** Says that Loom left the checkout's Base branch behind the remote after this landed, and where to Pull. */
export function FastForwardFailed({
    reason,
    projectId,
    className,
}: {
    reason: string;
    projectId: number;
    className?: string;
}) {
    const sentence = /[.!?]$/.test(reason.trim()) ? reason.trim() : `${reason.trim()}.`;

    return (
        <p role="status" className={cn('flex items-start gap-2 text-xs', className)}>
            <CircleAlert aria-hidden="true" className={cn('mt-0.5 size-3.5 shrink-0', attentionText)} />
            <span className="wrap-break-word">
                Merged. Your checkout&apos;s Base branch wasn&apos;t brought up to date: {sentence}{' '}
                <Link href={`/projects/${projectId}`} className="underline underline-offset-3">
                    Pull from the Project page.
                </Link>
            </span>
        </p>
    );
}
