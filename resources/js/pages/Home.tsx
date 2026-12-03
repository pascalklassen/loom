import { Head, Link, router, usePage } from '@inertiajs/react';
import { ArrowUp, Check, Sparkles, X } from 'lucide-react';
import { useState } from 'react';
import { LoomMark } from '@/components/Logo';
import { ModelPicker } from '@/components/ModelPicker';
import { UsageWarning } from '@/components/UsageMeter';
import { PageHeader } from '@/components/PageHeader';
import { PermissionModeSelect, quietTrigger } from '@/components/PermissionModeSelect';
import { commandName, PromptInput } from '@/components/PromptInput';
import { Button } from '@/components/ui/button';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useDraft, usePreference } from '@/hooks/use-stored-state';
import { permissionModes } from '@/lib/labels';
import { defaultReasoningLevel, levelFor } from '@/lib/reasoning';
import { cn } from '@/lib/utils';
import type { ClaudeCommand, ClaudeInfo, PermissionMode } from '@/types';

type HomeProps = {
    projects: { id: number; name: string; path: string }[];
    claude: ClaudeInfo;
};

const noProject = 'none';

function isPermissionMode(value: string): value is PermissionMode {
    return permissionModes.some((mode) => mode.value === value);
}

function SkillPicker({
    commands,
    value,
    onChange,
}: {
    commands: ClaudeCommand[];
    value: string | null;
    onChange: (skill: string | null) => void;
}) {
    const [open, setOpen] = useState(false);

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <Button variant="ghost" size="sm" aria-label={value === null ? 'Pick a Skill' : `Skill: ${value}`}>
                    <Sparkles data-icon="inline-start" />
                    {value === null ? 'Skill' : <span className="font-mono text-xs">/{value}</span>}
                </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-80 p-0">
                <Command>
                    <CommandInput placeholder="Search Skills and commands" />
                    <CommandList>
                        <CommandEmpty>No Skill matches.</CommandEmpty>
                        <CommandGroup>
                            {commands.map((command) => {
                                const name = commandName(command);
                                return (
                                    <CommandItem
                                        key={command.name}
                                        value={name}
                                        keywords={[command.description]}
                                        onSelect={() => {
                                            onChange(value === name ? null : name);
                                            setOpen(false);
                                        }}
                                    >
                                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                                            <span className="font-mono text-xs">/{name}</span>
                                            {command.description && (
                                                <span className="line-clamp-2 text-xs text-muted-foreground">
                                                    {command.description}
                                                </span>
                                            )}
                                        </span>
                                        {value === name && <Check aria-hidden="true" className="size-4 shrink-0" />}
                                    </CommandItem>
                                );
                            })}
                        </CommandGroup>
                    </CommandList>
                </Command>
            </PopoverContent>
        </Popover>
    );
}

export default function Home({ projects, claude }: HomeProps) {
    const page = usePage();
    const errors = Object.values(page.props.errors ?? {});
    const requestedProject = new URLSearchParams(page.url.split('?')[1] ?? '').get('project');

    const [prompt, setPrompt] = useDraft('home');
    const [skill, setSkill] = useState<string | null>(null);
    const [rememberedProject, rememberProject] = usePreference('project', noProject);
    const [rememberedModel, rememberModel] = usePreference('model', '');
    const [rememberedLevel, rememberLevel] = usePreference('reasoning-level', defaultReasoningLevel);
    const [rememberedMode, rememberMode] = usePreference('permission-mode', 'default');
    const [pickedProject, setPickedProject] = useState<string | null>(null);
    const [starting, setStarting] = useState(false);

    // A link from a Project page wins over the remembered choice, until the user picks here.
    const wantedProject = pickedProject ?? requestedProject ?? rememberedProject;
    const project = projects.some((candidate) => String(candidate.id) === wantedProject) ? wantedProject : noProject;
    const model = claude.models.find((candidate) => candidate.value === rememberedModel) ?? claude.models[0] ?? null;
    const reasoningLevel = model === null ? null : levelFor(model, rememberedLevel);
    const mode: PermissionMode = isPermissionMode(rememberedMode) ? rememberedMode : 'default';

    const canStart = !starting && (prompt.trim() !== '' || skill !== null);

    const start = () => {
        if (!canStart) {
            return;
        }

        router.post(
            '/chats',
            {
                prompt: prompt.trim(),
                project_id: project === noProject ? null : Number(project),
                model: model?.value ?? null,
                reasoning_level: reasoningLevel,
                permission_mode: mode,
                skill,
            },
            {
                onStart: () => setStarting(true),
                onFinish: () => setStarting(false),
                onSuccess: () => setPrompt(''),
            },
        );
    };

    return (
        <>
            <Head title="New chat" />
            <PageHeader title="New chat" />
            <div scroll-region="" className="relative flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-4">
                <div className="flex w-full max-w-2xl flex-1 flex-col justify-center gap-6 py-10 pb-[12vh]">
                    <div className="flex flex-col items-center gap-3 text-center">
                        <LoomMark className="size-9" />
                        <h2 className="text-xl font-medium tracking-tight">Start a Chat with Claude Code</h2>
                    </div>

                    <form
                        onSubmit={(event) => {
                            event.preventDefault();
                            start();
                        }}
                        className="relative rounded-2xl border bg-background shadow-xs transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/30"
                    >
                        {skill !== null && (
                            <div className="px-3 pt-3">
                                <span className="inline-flex h-6 items-center gap-1 rounded-md bg-muted pr-0.5 pl-2 font-mono text-xs">
                                    /{skill}
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon-xs"
                                        aria-label={`Remove Skill ${skill}`}
                                        onClick={() => setSkill(null)}
                                        className="size-5"
                                    >
                                        <X />
                                    </Button>
                                </span>
                            </div>
                        )}
                        <PromptInput
                            value={prompt}
                            onChange={setPrompt}
                            onSubmit={start}
                            commands={claude.commands}
                            onPickCommand={(command) => {
                                setSkill(commandName(command));
                                setPrompt('');
                            }}
                            completions="below"
                            label="Message Claude Code"
                            autoFocus
                            placeholder={
                                skill === null
                                    ? 'Ask Claude Code anything. Type / for Skills.'
                                    : 'Add what the Skill should work on (optional)'
                            }
                            className="min-h-24"
                        />
                        <div className="flex flex-wrap items-center gap-1 px-2 pb-2">
                            <Select
                                value={project}
                                onValueChange={(value) => {
                                    setPickedProject(value);
                                    rememberProject(value);
                                }}
                            >
                                <SelectTrigger size="sm" aria-label="Project" className={cn(quietTrigger, 'max-w-48')}>
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent position="popper" align="start">
                                    <SelectItem value={noProject}>No project</SelectItem>
                                    {projects.length > 0 && <SelectSeparator />}
                                    {projects.map((candidate) => (
                                        <SelectItem key={candidate.id} value={String(candidate.id)}>
                                            {candidate.name}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>

                            {model !== null && (
                                <ModelPicker
                                    models={claude.models}
                                    value={{ model: model.value, reasoningLevel }}
                                    onChange={(choice) => {
                                        rememberModel(choice.model);
                                        if (choice.reasoningLevel !== null) {
                                            rememberLevel(choice.reasoningLevel);
                                        }
                                    }}
                                />
                            )}

                            <PermissionModeSelect value={mode} onChange={rememberMode} />

                            {claude.commands.length > 0 && (
                                <SkillPicker commands={claude.commands} value={skill} onChange={setSkill} />
                            )}

                            <Button
                                type="submit"
                                size="icon-sm"
                                aria-label="Start Chat"
                                disabled={!canStart}
                                className="ml-auto"
                            >
                                <ArrowUp />
                            </Button>
                        </div>
                    </form>
                    <UsageWarning className="-mt-2 px-1" />

                    {errors.length > 0 && (
                        <div role="alert" className="flex flex-col gap-1 text-sm text-destructive">
                            {errors.map((error) => (
                                <p key={error}>{error}</p>
                            ))}
                        </div>
                    )}

                    <p className="text-center text-xs text-muted-foreground">
                        {claude.version === null
                            ? 'Claude Code was not found on this machine.'
                            : `Claude Code ${claude.version}`}
                        {projects.length === 0 && (
                            <>
                                {' · '}
                                <Link href="/projects" className="underline underline-offset-3 hover:text-foreground">
                                    Register a Project
                                </Link>{' '}
                                to work in a repository
                            </>
                        )}
                    </p>
                </div>
            </div>
        </>
    );
}
