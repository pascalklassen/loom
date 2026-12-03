import type { ClaudeModel } from '@/types';

/** Every Reasoning level Claude Code knows, from least to most. */
export const reasoningLevels = ['low', 'medium', 'high', 'xhigh', 'max'] as const;

export const defaultReasoningLevel = 'high';

const rank = (level: string) => reasoningLevels.indexOf(level as (typeof reasoningLevels)[number]);

/**
 * The Reasoning level to run `model` at, given the one the user wants: kept when the model supports
 * it, otherwise the nearest one below, and null for a model that has none.
 */
export function levelFor(model: ClaudeModel, wanted: string | null): string | null {
    const levels = model.reasoning_levels;

    if (levels.length === 0) {
        return null;
    }

    const target = rank(wanted ?? defaultReasoningLevel);
    const below = levels.filter((level) => rank(level) <= target);

    return below.at(-1) ?? levels[0];
}
