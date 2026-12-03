import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { permissionModes } from '@/lib/labels';
import { cn } from '@/lib/utils';
import type { PermissionMode } from '@/types';

/** A Select trigger that reads as text until hovered: for pickers that sit inside a composer. */
export const quietTrigger =
    'border-transparent bg-transparent shadow-none hover:bg-muted dark:border-transparent dark:bg-transparent dark:hover:bg-muted/50';

type PermissionModeSelectProps = {
    value: PermissionMode;
    onChange: (mode: PermissionMode) => void;
    disabled?: boolean;
    className?: string;
};

export function PermissionModeSelect({ value, onChange, disabled, className }: PermissionModeSelectProps) {
    return (
        <Select value={value} onValueChange={(mode) => onChange(mode as PermissionMode)} disabled={disabled}>
            <SelectTrigger size="sm" aria-label="Permission mode" className={cn(quietTrigger, className)}>
                <SelectValue>{permissionModes.find((mode) => mode.value === value)?.label}</SelectValue>
            </SelectTrigger>
            <SelectContent position="popper" align="start">
                {permissionModes.map((mode) => (
                    <SelectItem key={mode.value} value={mode.value} textValue={mode.label}>
                        <span className="flex flex-col gap-0.5">
                            <span>{mode.label}</span>
                            <span className="text-xs text-muted-foreground">{mode.hint}</span>
                        </span>
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}
