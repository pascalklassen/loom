// How a chat's agent works, picked where its first message is written: its
// model, how much it reasons, and what it may do without asking. How much it reasons
// can be picked again with every message after.

import type { PermissionMode, Reasoning } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@loom/ui/components/dropdown-menu";
import { cn } from "@loom/ui/lib/class-names";
import { Check, ChevronDown } from "lucide-react";

/** How a chat's agent works. */
export interface AgentWay {
  /** An alias the agent knows; null for its own default. */
  model: string | null;
  /** Null for what the agent's own settings say. */
  reasoning: Reasoning | null;
  permissionMode: PermissionMode;
}

export const defaultAgentWay: AgentWay = {
  model: null,
  reasoning: null,
  permissionMode: "ask",
};

interface Option<T> {
  value: T;
  label: string;
  /** On the button, where the menu's own word says too little beside the others. */
  picked?: string;
  /** On the button where the message box has little room: on a phone, beside a page. */
  short?: string;
}

/** The models offered, by the agent's own aliases; null is the agent's default. */
const models = (): Option<string | null>[] => [
  { value: null, label: t("chats.way.defaultModel"), short: t("chats.way.model") },
  { value: "opus", label: "Opus" },
  { value: "sonnet", label: "Sonnet" },
  { value: "haiku", label: "Haiku" },
];

/** A model that lacks a level runs at the next lower one it has. */
const levels = ["low", "medium", "high", "xhigh", "max"] as const satisfies Reasoning[];
const reasonings = (): Option<Reasoning | null>[] => [
  { value: null, label: t("chats.way.defaultReasoning"), short: t("chats.way.reasoning") },
  ...levels.map((value) => ({
    value,
    label: t(`chats.way.levels.${value}`),
    picked: t(`chats.way.reasons.${value}`),
  })),
];

const modes = [
  "ask",
  "accept-edits",
  "auto",
  "full-access",
  "own",
] as const satisfies PermissionMode[];
const permissionModes = (): Option<PermissionMode>[] =>
  modes.map((value) => ({ value, label: t(`chats.way.modes.${value}`) }));

/**
 * The model, the reasoning and the permissions as quiet menus in a message's bar. A chat across
 * all Projects has no permissions to pick: whatever it can do, it does without asking.
 */
export function AgentChoice({
  choice,
  permissions = true,
  onChange,
}: {
  choice: AgentWay;
  permissions?: boolean;
  onChange: (change: Partial<AgentWay>) => void;
}) {
  return (
    <>
      <Choice
        label={t("chats.way.model")}
        options={models()}
        value={choice.model}
        onChange={(model) => onChange({ model })}
      />
      <ReasoningChoice
        reasoning={choice.reasoning}
        onChange={(reasoning) => onChange({ reasoning })}
      />
      {permissions && (
        <Choice
          label={t("chats.way.permissions")}
          options={permissionModes()}
          value={choice.permissionMode}
          onChange={(permissionMode) => onChange({ permissionMode })}
        />
      )}
    </>
  );
}

/** How much the agent reasons, as a quiet menu: alone in the message box of a chat that is there. */
export function ReasoningChoice({
  reasoning,
  onChange,
}: {
  reasoning: Reasoning | null;
  onChange: (reasoning: Reasoning | null) => void;
}) {
  return (
    <Choice
      label={t("chats.way.reasoning")}
      options={reasonings()}
      value={reasoning}
      onChange={onChange}
    />
  );
}

function Choice<T extends string | null>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly Option<T>[];
  value: T;
  onChange: (value: T) => void;
}) {
  // A model picked elsewhere may have no name here; it shows as it is.
  const picked = options.find((option) => option.value === value);
  const current = picked?.label ?? value ?? "";
  const shown = picked?.picked ?? current;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="min-w-0 shrink"
          aria-label={`${label}: ${shown}`}
        >
          <span className={cn("truncate", picked?.short && "@max-sm/choices:hidden")}>{shown}</span>
          {picked?.short && <span className="truncate @sm/choices:hidden">{picked.short}</span>}
          <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {options.map((option) => (
          <DropdownMenuItem key={option.label} onSelect={() => onChange(option.value)}>
            <span className="flex-1">{option.label}</span>
            {option.value === value && <Check aria-hidden />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
