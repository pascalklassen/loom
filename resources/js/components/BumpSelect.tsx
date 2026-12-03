import { quietTrigger } from '@/components/PermissionModeSelect';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { bumpLabels, bumps } from '@/lib/labels';
import { cn } from '@/lib/utils';
import type { Bump } from '@/types';

type BumpSelectProps = {
    value: Bump | null;
    onChange: (bump: Bump) => void;
    disabled?: boolean;
    /** Shown while no Bump is set. */
    placeholder?: string;
    quiet?: boolean;
    className?: string;
};

/** Picks how far a change moves the Project's Version. */
export function BumpSelect({ value, onChange, disabled, placeholder = 'No Bump', quiet, className }: BumpSelectProps) {
    return (
        <Select value={value ?? ''} onValueChange={(bump) => onChange(bump as Bump)} disabled={disabled}>
            <SelectTrigger size="sm" aria-label="Bump" className={cn(quiet && quietTrigger, className)}>
                <SelectValue placeholder={placeholder}>
                    {value === null ? undefined : `Bump: ${bumpLabels[value]}`}
                </SelectValue>
            </SelectTrigger>
            <SelectContent position="popper" align="end">
                {bumps.map((bump) => (
                    <SelectItem key={bump.value} value={bump.value} textValue={bump.label}>
                        <span className="flex flex-col gap-0.5">
                            <span>{bump.label}</span>
                            <span className="text-xs text-muted-foreground">{bump.hint}</span>
                        </span>
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}
