import type { SharedProps } from '@/types';

declare module '@inertiajs/core' {
    export interface InertiaConfig {
        /**
         * Optional on purpose: the Error page receives only the shared props that resolved, and `status`
         * is the session notice the backend sets when a page expired.
         */
        sharedPageProps: Partial<SharedProps> & { status?: string | null };
    }
}
