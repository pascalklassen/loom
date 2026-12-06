import { Link, router, usePage } from '@inertiajs/react';
import { ChevronsUpDown, UserRound } from 'lucide-react';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { logIn } from '@/components/Login';
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar';
import { usageSummary } from '@/lib/usage';
import type { SharedProps } from '@/types';

/** Picks the Profile new Sessions start under. Sessions already started keep theirs. */
export function ProfileSwitcher() {
    const { profiles } = usePage<SharedProps>().props;

    if (profiles === undefined || profiles.length === 0) {
        return null;
    }

    const current = profiles.find((profile) => profile.current);

    return (
        <SidebarMenu>
            <SidebarMenuItem>
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <SidebarMenuButton size="sm" aria-label={`Profile: ${current?.name ?? 'none chosen'}`}>
                            <UserRound />
                            <span className="truncate">{current?.name ?? 'Choose a Profile'}</span>
                            <ChevronsUpDown className="ml-auto" />
                        </SidebarMenuButton>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent side="top" align="start" className="w-64">
                        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                            New Sessions start under
                        </DropdownMenuLabel>
                        <DropdownMenuRadioGroup
                            value={current === undefined ? '' : String(current.id)}
                            onValueChange={(id) =>
                                router.put('/current-profile', { profile_id: Number(id) }, { preserveScroll: true })
                            }
                        >
                            {profiles.map((profile) => (
                                <DropdownMenuRadioItem key={profile.id} value={String(profile.id)}>
                                    <span className="truncate">{profile.name}</span>
                                    {profile.login.state === 'logged_out' ? (
                                        <span className="ml-auto pl-2 text-xs text-destructive">Logged out</span>
                                    ) : (
                                        <span className="ml-auto pl-2 text-xs text-muted-foreground tabular-nums">
                                            {usageSummary(profile.usage)}
                                        </span>
                                    )}
                                </DropdownMenuRadioItem>
                            ))}
                        </DropdownMenuRadioGroup>
                        <DropdownMenuSeparator />
                        {current !== undefined && current.login.state === 'logged_out' && (
                            <DropdownMenuItem onSelect={() => logIn(current.id)}>
                                Log in to {current.name}
                            </DropdownMenuItem>
                        )}
                        <DropdownMenuItem asChild>
                            <Link href="/profiles">Manage Profiles</Link>
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </SidebarMenuItem>
        </SidebarMenu>
    );
}
