import { usePage } from '@inertiajs/react';
import { useEffect, useState, type ReactNode } from 'react';
import { AppSidebar } from '@/components/AppSidebar';
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useAppEvents } from '@/hooks/use-app-events';
import { useFlashToasts } from '@/hooks/use-flash-toasts';
import { withNeedsYouCount } from '@/lib/title';

/** The sidebar component remembers whether it was open in this cookie. */
function sidebarWasOpen(): boolean {
    return typeof document === 'undefined' || !document.cookie.includes('sidebar_state=false');
}

/**
 * The one layout every page shares. It stays mounted across navigation, so the `/events` stream, the
 * sidebar's scroll position and its open state survive.
 */
export default function AppLayout({ children }: { children: ReactNode }) {
    const page = usePage();
    const needsYou = page.props.sidebar?.needs_you ?? 0;
    const [sidebarOpen] = useState(sidebarWasOpen);

    useAppEvents();
    useFlashToasts();

    // Inertia rewrites the title when a page sets one; a reload that only changes the count does not.
    useEffect(() => {
        document.title = withNeedsYouCount(document.title, needsYou);
    }, [needsYou, page.url, page.component]);

    return (
        <TooltipProvider delayDuration={400}>
            <SidebarProvider defaultOpen={sidebarOpen} className="h-svh">
                <AppSidebar />
                <SidebarInset className="h-svh min-w-0 overflow-clip">{children}</SidebarInset>
            </SidebarProvider>
            <Toaster position="bottom-right" />
        </TooltipProvider>
    );
}
