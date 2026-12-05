import { useEffect, useState } from 'react';
import { useMediaQuery } from '@/hooks/use-media-query';
import { drawDiagram, type DrawnDiagram } from '@/lib/diagram';
import { cn } from '@/lib/utils';

let drawn = 0;

/** Renders with the mermaid package bundled with the app, loaded the first time a diagram is drawn. */
async function renderMermaid(source: string, dark: boolean): Promise<string> {
    const { default: mermaid } = await import('mermaid');
    mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        suppressErrorRendering: true,
        theme: dark ? 'dark' : 'default',
    });
    drawn += 1;
    const { svg } = await mermaid.render(`mermaid-diagram-${drawn}`, source);

    return svg;
}

/** A Mermaid diagram, or its source in a code block when Mermaid can't parse it. */
export function MermaidDiagram({ source, label, className }: { source: string; label: string; className?: string }) {
    const dark = useMediaQuery('(prefers-color-scheme: dark)');
    const [diagram, setDiagram] = useState<DrawnDiagram | null>(null);

    useEffect(() => {
        let current = true;
        void drawDiagram(source, (text) => renderMermaid(text, dark)).then((result) => {
            if (current) {
                setDiagram(result);
            }
        });

        return () => {
            current = false;
        };
    }, [source, dark]);

    if (diagram === null) {
        return (
            <div
                aria-busy="true"
                aria-label={label}
                className={cn('h-24 animate-pulse rounded-md bg-muted/60', className)}
            />
        );
    }

    if (diagram.kind === 'source') {
        return (
            <div className={cn('flex min-w-0 flex-col gap-1', className)}>
                <span className="text-xs text-muted-foreground">This diagram couldn't be drawn. Its source:</span>
                <pre aria-label={label} className="overflow-x-auto rounded-md bg-muted p-2.5 font-mono text-xs">
                    <code>{diagram.source}</code>
                </pre>
            </div>
        );
    }

    return (
        <div
            role="img"
            aria-label={label}
            className={cn('flex min-w-0 justify-center overflow-x-auto rounded-md border bg-background p-2', className)}
            // Mermaid's strict security level sanitises the SVG it returns.
            dangerouslySetInnerHTML={{ __html: diagram.svg }}
        />
    );
}
