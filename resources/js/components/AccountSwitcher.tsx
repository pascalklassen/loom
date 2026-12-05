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

/** Picks the Account new Sessions start under. Sessions already started keep theirs. */
export function AccountSwitcher() {
    const { accounts } = usePage<SharedProps>().props;

    if (accounts === undefined || accounts.length === 0) {
        return null;
    }

    const current = accounts.find((account) => account.current);

    return (
        <SidebarMenu>
            <SidebarMenuItem>
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <SidebarMenuButton size="sm" aria-label={`Account: ${current?.name ?? 'none chosen'}`}>
                            <UserRound />
                            <span className="truncate">{current?.name ?? 'Choose an Account'}</span>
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
                                router.put('/current-account', { account_id: Number(id) }, { preserveScroll: true })
                            }
                        >
                            {accounts.map((account) => (
                                <DropdownMenuRadioItem key={account.id} value={String(account.id)}>
                                    <span className="truncate">{account.name}</span>
                                    {account.login.state === 'logged_out' ? (
                                        <span className="ml-auto pl-2 text-xs text-destructive">Logged out</span>
                                    ) : (
                                        <span className="ml-auto pl-2 text-xs text-muted-foreground tabular-nums">
                                            {usageSummary(account.usage)}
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
                            <Link href="/accounts">Manage Accounts</Link>
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </SidebarMenuItem>
        </SidebarMenu>
    );
}
