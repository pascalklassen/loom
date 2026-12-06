import '../css/app.css';
import { createInertiaApp, router } from '@inertiajs/react';
import AppLayout from '@/layouts/AppLayout';
import { withAppName, withNeedsYouCount } from '@/lib/title';
import type { SharedProps } from '@/types';

void createInertiaApp({
    serverHead: true,
    // The Error and SignIn pages stand alone: they may be rendered without the shared props the layout needs.
    layout: (name) => (name === 'Error' || name === 'SignIn' ? undefined : AppLayout),
    title: (title, page) => {
        const shared: Partial<SharedProps> = page.props;
        return withNeedsYouCount(withAppName(title), shared.sidebar?.needs_you ?? 0);
    },
    progress: {
        color: '#737373',
    },
});

if (import.meta.env.DEV && typeof document !== 'undefined') {
    document.addEventListener('laravel:restarted', (event) => {
        event.preventDefault();
        router.reload();
    });
}
