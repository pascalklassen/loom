/** A Mermaid diagram as a card shows it: drawn, or its source when Mermaid can't parse it. */
export type DrawnDiagram = { kind: 'rendered'; svg: string } | { kind: 'source'; source: string };

/** Draws a Mermaid source with `render`, falling back to the source so one bad diagram doesn't hide the rest. */
export async function drawDiagram(source: string, render: (source: string) => Promise<string>): Promise<DrawnDiagram> {
    try {
        return { kind: 'rendered', svg: await render(source) };
    } catch {
        return { kind: 'source', source };
    }
}
