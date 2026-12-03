import { Check, ChevronDown } from 'lucide-react';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Slider } from '@/components/ui/slider';
import { levelFor } from '@/lib/reasoning';
import { cn } from '@/lib/utils';
import type { ClaudeModel } from '@/types';

export type ModelChoice = { model: string; reasoningLevel: string | null };

type ModelPickerProps = {
    models: ClaudeModel[];
    value: ModelChoice;
    onChange: (choice: ModelChoice) => void;
    disabled?: boolean;
    /** Why the picker is disabled, shown on its trigger. */
    disabledReason?: string;
    className?: string;
};

/** What a choice reads as: "Opus · high". */
export function choiceLabel(models: ClaudeModel[], choice: ModelChoice): string {
    const label = models.find((model) => model.value === choice.model)?.label ?? choice.model;

    return choice.reasoningLevel === null ? label : `${label} · ${choice.reasoningLevel}`;
}

function ModelRow({ model, selected, onSelect }: { model: ClaudeModel; selected: boolean; onSelect: () => void }) {
    return (
        <button
            type="button"
            role="menuitemradio"
            aria-checked={selected}
            onClick={onSelect}
            className={cn(
                'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-hidden hover:bg-muted focus-visible:bg-muted',
                selected && 'font-medium',
            )}
        >
            <span className="flex-1 truncate">{model.label}</span>
            {selected && <Check aria-hidden="true" className="size-4 shrink-0" />}
        </button>
    );
}

/** Picks a model, with a slider underneath for the Reasoning levels that model supports. */
export function ModelPicker({ models, value, onChange, disabled, disabledReason, className }: ModelPickerProps) {
    const [open, setOpen] = useState(false);
    const [showMore, setShowMore] = useState(() => models.some((model) => model.more && model.value === value.model));
    const sliderLabel = useId();

    const current = models.find((model) => model.value === value.model);
    const levels = current?.reasoning_levels ?? [];
    // A Session started before Loom chose levels has none on record: the slider still offers one.
    const level = value.reasoningLevel ?? (current ? levelFor(current, null) : null);
    const main = models.filter((model) => !model.more);
    const more = models.filter((model) => model.more);

    const pick = (model: ClaudeModel) =>
        onChange({ model: model.value, reasoningLevel: levelFor(model, value.reasoningLevel) });

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={disabled}
                    title={disabled ? disabledReason : undefined}
                    aria-label={`Model: ${choiceLabel(models, value)}`}
                    className={className}
                >
                    {choiceLabel(models, value)}
                    <ChevronDown data-icon="inline-end" className="opacity-50" />
                </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-64 gap-3">
                <div role="menu" aria-label="Model" className="flex flex-col">
                    {main.map((model) => (
                        <ModelRow
                            key={model.value}
                            model={model}
                            selected={model.value === value.model}
                            onSelect={() => pick(model)}
                        />
                    ))}
                    {more.length > 0 && (
                        <>
                            <button
                                type="button"
                                aria-expanded={showMore}
                                onClick={() => setShowMore(!showMore)}
                                className="flex items-center gap-1 rounded-md px-2 py-1.5 text-left text-xs text-muted-foreground hover:bg-muted"
                            >
                                More models
                                <ChevronDown
                                    aria-hidden="true"
                                    className={cn('size-3.5 transition-transform', showMore && 'rotate-180')}
                                />
                            </button>
                            {showMore &&
                                more.map((model) => (
                                    <ModelRow
                                        key={model.value}
                                        model={model}
                                        selected={model.value === value.model}
                                        onSelect={() => pick(model)}
                                    />
                                ))}
                        </>
                    )}
                </div>

                {levels.length > 1 && level !== null && (
                    <div className="flex flex-col gap-2 border-t pt-3">
                        <div className="flex items-baseline justify-between text-xs">
                            <span id={sliderLabel} className="text-muted-foreground">
                                Reasoning level
                            </span>
                            <span className="font-medium">{level}</span>
                        </div>
                        <Slider
                            aria-labelledby={sliderLabel}
                            min={0}
                            max={levels.length - 1}
                            step={1}
                            value={[Math.max(0, levels.indexOf(level))]}
                            onValueChange={([index]) =>
                                onChange({ model: value.model, reasoningLevel: levels[index] ?? level })
                            }
                        />
                        <div aria-hidden="true" className="flex justify-between text-[0.65rem] text-muted-foreground">
                            {levels.map((level) => (
                                <span key={level}>{level}</span>
                            ))}
                        </div>
                    </div>
                )}
            </PopoverContent>
        </Popover>
    );
}
