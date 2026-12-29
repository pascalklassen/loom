// How a chat's agent works, picked where its first message is written: its
// model, and what it may do without asking.

import type { PermissionMode } from "@loom/contract";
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
  permissionMode: PermissionMode;
}

export const defaultAgentWay: AgentWay = { model: null, permissionMode: "ask" };

interface Option<T> {
  value: T;
  label: string;
  /** On the button on a phone, which has little room. */
  short?: string;
}

/** The models offered, by the agent's own aliases; null is the agent's default. */
const models: readonly Option<string | null>[] = [
  { value: null, label: "Default model", short: "Default" },
  { value: "opus", label: "Opus" },
  { value: "sonnet", label: "Sonnet" },
  { value: "haiku", label: "Haiku" },
];

const permissionModes: readonly Option<PermissionMode>[] = [
  { value: "ask", label: "Ask first" },
  { value: "accept-edits", label: "Accept edits" },
  { value: "auto", label: "Auto" },
  { value: "full-access", label: "Full access" },
  { value: "own", label: "Agent's settings" },
];

/**
 * The model and the permissions as two quiet menus in a message's bar. A chat across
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
        label="Model"
        options={models}
        value={choice.model}
        onChange={(model) => onChange({ model })}
      />
      {permissions && (
        <Choice
          label="Permissions"
          options={permissionModes}
          value={choice.permissionMode}
          onChange={(permissionMode) => onChange({ permissionMode })}
        />
      )}
    </>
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
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="min-w-0 shrink"
          aria-label={`${label}: ${current}`}
        >
          <span className={cn("truncate", picked?.short && "max-sm:hidden")}>{current}</span>
          {picked?.short && <span className="truncate sm:hidden">{picked.short}</span>}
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
