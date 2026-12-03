import { Head, Link } from '@inertiajs/react';
import { LoomLogo } from '@/components/Logo';
import { Button } from '@/components/ui/button';

type ErrorProps = {
    error: {
        status: number;
        message: string;
    };
};

const hints: Record<number, string> = {
    403: 'Loom will not do that.',
    404: 'There is nothing at this address. It may have been removed.',
    419: 'The page sat open too long. Reload it and try again.',
    500: 'Something went wrong inside Loom. The server log has the details.',
    503: 'Loom is not ready yet. Try again in a moment.',
};

/** Rendered without the app layout: shared props may be missing when an error is what is being shown. */
export default function Error({ error }: ErrorProps) {
    return (
        <>
            <Head title={`${error.status} ${error.message}`} />
            <main className="flex min-h-svh flex-col items-center justify-center gap-8 bg-background px-6 text-foreground">
                <LoomLogo className="h-6" />
                <div className="flex max-w-sm flex-col items-center gap-2 text-center">
                    <p className="font-mono text-sm text-muted-foreground">{error.status}</p>
                    <h1 className="text-lg font-medium tracking-tight">{error.message}</h1>
                    {hints[error.status] && <p className="text-sm text-muted-foreground">{hints[error.status]}</p>}
                </div>
                <div className="flex items-center gap-2">
                    <Button asChild>
                        <Link href="/">Go to new chat</Link>
                    </Button>
                    <Button variant="outline" onClick={() => window.location.reload()}>
                        Reload
                    </Button>
                </div>
            </main>
        </>
    );
}
