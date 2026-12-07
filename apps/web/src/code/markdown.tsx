// Markdown through react-markdown and remark-gfm; fenced code goes to
// CodeBlock, so it shares Monaco's highlighter and colours.

import { Children, isValidElement, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { CodeBlock } from "./code-block.tsx";

const components: Components = {
  pre: ({ children }) => {
    const code = Children.only(children);
    if (!isValidElement<{ className?: string; children?: ReactNode }>(code))
      return <pre>{children}</pre>;
    const lang = /language-(\S+)/.exec(code.props.className ?? "")?.[1];
    return <CodeBlock code={String(code.props.children ?? "").replace(/\n$/, "")} lang={lang} />;
  },
  code: ({ children }) => (
    <code className="rounded-sm bg-muted px-1 py-0.5 font-mono text-[0.9em]">{children}</code>
  ),
  a: ({ children, href }) => (
    <a href={href} className="text-primary underline-offset-4 hover:underline">
      {children}
    </a>
  ),
};

export function Markdown({ text }: { text: string }) {
  return (
    <div className="flex flex-col gap-3 text-sm leading-6">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  );
}
