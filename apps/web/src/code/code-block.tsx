// A highlighted block of code, as markdown renders it. Colours come from the
// shared highlighter as per-side CSS variables, so a switch of the Appearance is CSS only
// (the `.shiki` rules in the kit's globals.css).

import { cn } from "@loom/ui/lib/class-names";
import { useShownTheme } from "@loom/ui/lib/document-theme";
import { toJsxRuntime } from "hast-util-to-jsx-runtime";
import { type ComponentProps, Fragment, Suspense, use } from "react";
import { jsx, jsxs } from "react/jsx-runtime";
import { knownLanguage, loadHighlighter, taughtThemes } from "./highlighter.ts";

const blockClasses = "overflow-x-auto rounded-lg border p-3 font-mono text-row";

export function CodeBlock({ code, lang }: { code: string; lang?: string }) {
  return (
    <Suspense
      fallback={
        <pre aria-busy="true" className={cn(blockClasses, "text-foreground")}>
          <code>{code}</code>
        </pre>
      }
    >
      <HighlightedCode code={code} lang={lang} />
    </Suspense>
  );
}

function HighlightedCode({ code, lang }: { code: string; lang?: string }) {
  // Suspends only while the highlighter is first loading.
  const highlighter = use(loadHighlighter());
  const theme = useShownTheme();
  const tree = highlighter.codeToHast(code, {
    lang: knownLanguage(highlighter, lang),
    themes: taughtThemes(highlighter, theme),
    defaultColor: false,
  });
  return toJsxRuntime(tree, {
    Fragment,
    jsx,
    jsxs,
    components: {
      pre: ({ className, ...props }: ComponentProps<"pre">) => (
        <pre
          {...props}
          data-code-surface="code-block"
          data-language={lang}
          className={cn(className, blockClasses)}
        />
      ),
    },
  });
}
