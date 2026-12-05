/** The parts of a bug report, joined into Markdown under these headings. */
export const bugReportParts = [
    { key: 'broken', heading: "What's broken", placeholder: 'Exporting a Release to CSV fails.' },
    { key: 'steps', heading: 'Steps to reproduce', placeholder: '1. Open a Release.\n2. Click Export.' },
    { key: 'expected', heading: 'Expected', placeholder: 'A CSV file downloads.' },
    { key: 'actual', heading: 'Actual', placeholder: 'An error toast, and nothing downloads.' },
] as const;

export type BugReport = Record<(typeof bugReportParts)[number]['key'], string>;

export const emptyBugReport: BugReport = { broken: '', steps: '', expected: '', actual: '' };

/** The bug report as Markdown: a Bug Effort's idea, or a Bug report's Issue body. */
export function bugReportText(report: BugReport): string {
    return bugReportParts.map((part) => `## ${part.heading}\n\n${report[part.key].trim()}`).join('\n\n');
}
