import { Link } from '@inertiajs/react';
import { Fragment, type ReactNode } from 'react';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { cn } from '@/lib/utils';

export type Crumb = { label: string; href: string };

type PageHeaderProps = {
    title: string;
    /** Where this page sits: links shown before the title. */
    crumbs?: Crumb[];
    /** Badges and other facts shown right after the title. */
    meta?: ReactNode;
    /** Actions, right-aligned. */
    children?: ReactNode;
};

export function PageHeader({ title, crumbs = [], meta, children }: PageHeaderProps) {
    return (
        <header className="flex h-12 shrink-0 items-center gap-2 border-b px-3">
            <SidebarTrigger aria-label="Toggle sidebar" title="Toggle sidebar (Ctrl+B)" className="-ml-1" />
            <span aria-hidden="true" className="mr-1 h-4 w-px shrink-0 bg-border" />
            <div className="flex min-w-0 flex-1 items-center gap-2 text-sm">
                {crumbs.map((crumb) => (
                    <Fragment key={crumb.href}>
                        <Link
                            href={crumb.href}
                            className="max-w-48 shrink truncate rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
                        >
                            {crumb.label}
                        </Link>
                        <span aria-hidden="true" className="text-muted-foreground/60">
                            /
                        </span>
                    </Fragment>
                ))}
                <h1 className="min-w-0 truncate font-medium" title={title}>
                    {title}
                </h1>
                {meta}
            </div>
            {children && <div className="flex shrink-0 items-center gap-1.5">{children}</div>}
        </header>
    );
}

/** The scrolling body of a page. `scroll-region` lets Inertia reset and restore its scroll position. */
export function PageBody({ children, className }: { children: ReactNode; className?: string }) {
    return (
        <div scroll-region="" className="relative min-h-0 flex-1 overflow-y-auto">
            <div className={cn('mx-auto flex w-full max-w-4xl flex-col gap-8 px-6 py-8', className)}>{children}</div>
        </div>
    );
}

export function Section({
    title,
    description,
    action,
    children,
}: {
    title: string;
    description?: ReactNode;
    action?: ReactNode;
    children: ReactNode;
}) {
    return (
        <section className="flex flex-col gap-3">
            <div className="flex items-end justify-between gap-4">
                <div className="flex min-w-0 flex-col gap-0.5">
                    <h2 className="text-sm font-medium">{title}</h2>
                    {description && <p className="text-sm text-muted-foreground">{description}</p>}
                </div>
                {action}
            </div>
            {children}
        </section>
    );
}
