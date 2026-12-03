import { cn } from '@/lib/utils';

/** The Loom mark, in its own colours. Geometry is that of `public/brand/icon.svg`. */
function Mark() {
    return (
        <g fill="none" strokeWidth="8" strokeLinecap="round">
            <path stroke="#2d5a47" d="M6 20H34 M54 20H58 M6 44H10 M30 44H58" />
            <path stroke="#4a7563" d="M20 6V10 M20 30V58 M44 6V34 M44 54V58" />
        </g>
    );
}

export function LoomMark({ className }: { className?: string }) {
    return (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 64 64"
            aria-hidden="true"
            className={cn('size-5', className)}
        >
            <Mark />
        </svg>
    );
}

/** Mark and wordmark, as in `public/brand/logo.svg`, with the wordmark in the text colour so it holds up in dark mode. */
export function LoomLogo({ className }: { className?: string }) {
    return (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 215 64"
            role="img"
            aria-label="Loom"
            className={cn('h-5 w-auto', className)}
        >
            <Mark />
            <g fill="none" stroke="currentColor" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round">
                <path d="M83 13V43Q83 49 89 49" />
                <rect x="99" y="25" width="24" height="24" rx="12" />
                <rect x="133" y="25" width="24" height="24" rx="12" />
                <path d="M167 49V25 M167 35Q167 25 177 25Q187 25 187 35V49 M187 35Q187 25 197 25Q207 25 207 35V49" />
            </g>
        </svg>
    );
}
