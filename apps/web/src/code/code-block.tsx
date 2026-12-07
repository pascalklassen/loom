// A highlighted block of code, as markdown renders it. Colours come from the
// shared highlighter as per-theme CSS variables, so a theme switch is CSS only
// (the `.shiki` rules in the kit's globals.css).

import { cn } from "@loom/ui/lib/class-names";
import { toJsxRuntime } from "hast-util-to-jsx-runtime";
import { type ComponentProps, Fragment, Suspense, use } from "react";
import { jsx, jsxs } from "react/jsx-runtime";
import { knownLanguage, loadHighlighter, peekHighlighter } from "./highlighter.ts";
import { loomThemeNames } from "./loom-themes.ts";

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
  const highlighter = peekHighlighter() ?? use(loadHighlighter());
  const tree = highlighter.codeToHast(code, {
    lang: knownLanguage(highlighter, lang),
    themes: loomThemeNames,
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
