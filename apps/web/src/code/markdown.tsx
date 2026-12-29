// Markdown through react-markdown and remark-gfm; fenced code goes to
// CodeBlock, so it shares Monaco's highlighter and colours. A message and a
// document (a markdown tab) set lists, quotes and tables alike; a message's
// headings are small, all of one kind.

import { attachmentIdFrom, pageIdFrom } from "@loom/contract";
import { Checkbox } from "@loom/ui/components/checkbox";
import { cn } from "@loom/ui/lib/class-names";
import { Children, isValidElement, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { PageLink } from "../pages/page-link.tsx";
import { CodeBlock } from "./code-block.tsx";

const shared = {
  pre: ({ children }) => {
    const code = Children.only(children);
    if (!isValidElement<{ className?: string; children?: ReactNode }>(code))
      return <pre>{children}</pre>;
    const lang = /language-(\S+)/.exec(code.props.className ?? "")?.[1];
    return <CodeBlock code={String(code.props.children ?? "").replace(/\n$/, "")} lang={lang} />;
  },
  code: ({ children }) => (
    <code className="rounded-sm bg-muted px-1 py-0.5 font-mono text-code">{children}</code>
  ),
  a: ({ children, href }) => (
    <a href={href} className="text-link underline underline-offset-4">
      {children}
    </a>
  ),
  ul: ({ children, className }) => (
    <ul
      className={
        className?.includes("contains-task-list")
          ? "flex flex-col gap-1"
          : "flex list-disc flex-col gap-1 pl-6"
      }
    >
      {children}
    </ul>
  ),
  ol: ({ children, start }) => (
    <ol start={start} className="flex list-decimal flex-col gap-1 pl-6">
      {children}
    </ol>
  ),
  // A task's box says whether it is done; it can't be ticked here.
  input: ({ type, checked }) =>
    type === "checkbox" ? (
      <Checkbox
        checked={checked ?? false}
        readOnly
        aria-label={checked ? "Done" : "Not done"}
        className="mr-1.5 align-middle"
      />
    ) : null,
  blockquote: ({ children }) => (
    <blockquote className="flex flex-col gap-3 border-l-2 pl-3 text-muted-foreground">
      {children}
    </blockquote>
  ),
  hr: () => <hr className="border-border" />,
  table: ({ children }) => (
    <div className="overflow-x-auto">
      <table className="border-collapse text-row">{children}</table>
    </div>
  ),
  th: ({ children, style }) => (
    <th style={style} className="border px-2 py-1 text-left font-semibold text-strong">
      {children}
    </th>
  ),
  td: ({ children, style }) => (
    <td style={style} className="border px-2 py-1">
      {children}
    </td>
  ),
} satisfies Components;

const isLooms = (address: string): boolean =>
  address.startsWith("/") || address.startsWith(`${window.location.origin}/`);

/** The Page a link leads to, if it leads to one of this Loom's. */
const linkedPage = (href = ""): string | null => (isLooms(href) ? pageIdFrom(href) : null);

// However deep a message starts, its headings come right under the chat's title.
const messageHeading: Components["h2"] = ({ children }) => (
  <h2 className="mt-2 font-semibold text-strong first:mt-0">{children}</h2>
);

const messageComponents: Components = {
  ...shared,
  // Claude names a Page by a link to it.
  a: (link) => {
    const pageId = linkedPage(link.href);
    if (pageId === null) return shared.a(link);
    return <PageLink id={pageId}>{link.children}</PageLink>;
  },
  // Only Loom's own can show (the CSP allows no other). A website's is a link, as it is
  // in a Page; a file of a repository has no address here.
  img: ({ src, alt }) => {
    const address = typeof src === "string" ? src : "";
    if (isLooms(address) && attachmentIdFrom(address)) {
      return <img src={address} alt={alt} className="max-w-full" />;
    }
    if (/^https?:/i.test(address)) return shared.a({ href: address, children: alt || address });
    return <span className="text-muted-foreground">[{alt || address || "image"}]</span>;
  },
  h1: messageHeading,
  h2: messageHeading,
  h3: messageHeading,
  h4: messageHeading,
  h5: messageHeading,
  h6: messageHeading,
};

const documentComponents: Components = {
  ...shared,
  h1: ({ children }) => (
    <h1 className="mt-2 border-b pb-2 text-page-title text-strong first:mt-0">{children}</h1>
  ),
  h2: ({ children }) => (
    <h2 className="mt-3 border-b pb-1.5 text-section text-strong first:mt-0">{children}</h2>
  ),
  h3: ({ children }) => <h3 className="mt-2 font-semibold text-strong first:mt-0">{children}</h3>,
  h4: ({ children }) => <h4 className="font-semibold text-strong">{children}</h4>,
  h5: ({ children }) => <h5 className="font-semibold text-strong">{children}</h5>,
  h6: ({ children }) => <h6 className="font-semibold text-muted-foreground">{children}</h6>,
};

export function Markdown({
  text,
  variant = "message",
  components: own,
}: {
  text: string;
  /** A message in the Transcript, or a document in a markdown tab. */
  variant?: "message" | "document";
  /** Elements drawn differently here, such as a document's links and images. */
  components?: Components;
}) {
  const base = variant === "document" ? documentComponents : messageComponents;
  return (
    <div
      className={cn("flex flex-col gap-3", variant === "document" ? "text-document" : "text-chat")}
    >
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={own ? { ...base, ...own } : base}>
        {text}
      </ReactMarkdown>
    </div>
  );
}
