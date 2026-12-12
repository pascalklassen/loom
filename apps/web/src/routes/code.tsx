import { createFileRoute } from "@tanstack/react-router";
import { sampleMarkdown, sampleModified, sampleOriginal } from "../code/code-samples.ts";
import { FileView } from "../code/file-view.tsx";
import { Markdown } from "../code/markdown.tsx";
import { ReviewDiff } from "../code/review-diff.tsx";
import { PageFrame } from "../workbench/page-frame.tsx";
import { PlaceholderPage } from "../workbench/placeholder-page.tsx";

// Diagnostics: the three code surfaces on one sample, in the real app, so the
// CSP and the shared colours can be checked (e2e/code.spec.ts).
export const Route = createFileRoute("/code")({ component: CodeViews });

function CodeViews() {
  return (
    <PageFrame>
      <PlaceholderPage
        title="Code views"
        note="One sample in the file view, the review diff and a markdown code block. Their colours come from one highlighter."
      >
        <h2 className="text-row font-medium">File view</h2>
        <div className="h-48 overflow-hidden rounded-lg border">
          <FileView path="src/count-lines.ts" language="typescript" code={sampleModified} />
        </div>
        <h2 className="text-row font-medium">Review diff</h2>
        <div className="h-56 overflow-hidden rounded-lg border">
          <ReviewDiff
            path="src/count-lines.ts"
            language="typescript"
            original={sampleOriginal}
            modified={sampleModified}
            sideBySide={false}
          />
        </div>
        <h2 className="text-row font-medium">Markdown</h2>
        <Markdown text={sampleMarkdown} />
      </PlaceholderPage>
    </PageFrame>
  );
}
