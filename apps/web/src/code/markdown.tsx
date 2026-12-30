// Markdown through react-markdown and remark-gfm; fenced code goes to
// CodeBlock, so it shares Monaco's highlighter and colours. A message and a
// document (a markdown tab) set lists, quotes and tables alike; a message's
// headings are small, all of one kind.

import { linkTargetAt, type LinkTarget } from "@loom/contract";
import { t } from "@loom/language";
import { Checkbox } from "@loom/ui/components/checkbox";
import { cn } from "@loom/ui/lib/class-names";
import {
  Children,
  createContext,
  isValidElement,
  use,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import ReactMarkdown, { type Components, type ExtraProps } from "react-markdown";
import remarkGfm from "remark-gfm";
import { MessageLink } from "../chats/all-projects.tsx";
import { isLoomsPicture, outsideAddress, wordsForPicture } from "../outside-address.ts";
import { LoomLink } from "../pages/page-link.tsx";
import { CodeBlock } from "./code-block.tsx";

type Drawn = NonNullable<ExtraProps["node"]>["children"][number];

const lettersIn = (node: Drawn): number =>
  node.type === "text"
    ? node.value.length
    : node.type === "element"
      ? node.children.reduce((sum, child) => sum + lettersIn(child), 0)
      : 0;

/**
 * How narrow a table's cell may get before the table scrolls instead. A few words, a date
 * or a name in code stay on one line, and a sentence has room for some words in each. Only
 * what is longer than the widest cell breaks within a word: a message breaks one anywhere,
 * which would let a column get as narrow as one letter.
 */
function cellWidth(cell: Drawn | undefined): string {
  const letters = cell ? lettersIn(cell) : 0;
  return cn(
    "max-w-160 wrap-break-word",
    letters <= 20 ? "whitespace-nowrap" : letters <= 60 ? "min-w-32" : "min-w-56",
  );
}

/** A table that scrolls sideways where it is too wide; the arrow keys do that too, once Tab is on it. */
function Table({ children }: { children?: ReactNode }) {
  const [scroller, setScroller] = useState<HTMLElement | null>(null);
  const [scrolls, setScrolls] = useState(false);
  useEffect(() => {
    if (!scroller) return;
    const observer = new ResizeObserver(() =>
      setScrolls(scroller.scrollWidth > scroller.clientWidth),
    );
    observer.observe(scroller);
    // It grows while an answer streams in.
    observer.observe(scroller.firstElementChild!);
    return () => observer.disconnect();
  }, [scroller]);
  return (
    <div
      ref={setScroller}
      {...(scrolls && { role: "group", "aria-label": t("code.table"), tabIndex: 0 })}
      className="overflow-x-auto rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
    >
      <table className="border-collapse text-row">{children}</table>
    </div>
  );
}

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
        aria-label={t(checked ? "code.done" : "code.notDone")}
        className="mr-1.5 align-middle"
      />
    ) : null,
  blockquote: ({ children }) => (
    <blockquote className="flex flex-col gap-3 border-l-2 pl-3 text-muted-foreground">
      {children}
    </blockquote>
  ),
  hr: () => <hr className="border-border" />,
  table: ({ children }) => <Table>{children}</Table>,
  th: ({ children, style, node }) => (
    <th
      style={style}
      className={cn("border px-2 py-1 text-left font-semibold text-strong", cellWidth(node))}
    >
      {children}
    </th>
  ),
  td: ({ children, style, node }) => (
    <td style={style} className={cn("border px-2 py-1", cellWidth(node))}>
      {children}
    </td>
  ),
} satisfies Components;

/** What in this Loom a link leads to, if it leads to anything there. */
function targetOf(href = ""): LinkTarget | null {
  const { origin } = window.location;
  return linkTargetAt(href.startsWith(`${origin}/`) ? href.slice(origin.length) : href);
}

/** Whether what is drawn stands in a link: a link can't hold another. */
const InLink = createContext(false);

/** To load a picture from elsewhere is to send its address there: its words stand for it, and lead to it. */
function PictureFromElsewhere({ src, alt }: { src: string | undefined; alt: string | undefined }) {
  const inLink = use(InLink);
  const address = outsideAddress(src);
  const words = wordsForPicture(alt);
  // A file of a repository has no address here.
  if (inLink || !address || !/^https?:/i.test(address)) {
    return <span className="text-muted-foreground in-[a]:text-inherit">{words}</span>;
  }
  return <MessageLink href={address}>{words}</MessageLink>;
}

// However deep a message starts, its headings come right under the chat's title.
const messageHeading: Components["h2"] = ({ children }) => (
  <h2 className="mt-2 font-semibold text-strong first:mt-0">{children}</h2>
);

const messageComponents: Components = {
  ...shared,
  // Claude names a Page, or what else there is, by a link to it.
  a: (link) => {
    const to = targetOf(link.href);
    return (
      <InLink value>
        {to === null ? (
          <MessageLink href={link.href}>{link.children}</MessageLink>
        ) : (
          <LoomLink to={to}>{link.children}</LoomLink>
        )}
      </InLink>
    );
  },
  img: ({ src, alt }) =>
    isLoomsPicture(src) ? (
      <img src={src} alt={alt ?? ""} className="max-w-full" />
    ) : (
      <PictureFromElsewhere src={src} alt={alt} />
    ),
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
      className={cn(
        "flex flex-col gap-3",
        variant === "document"
          ? "text-document"
          : // Its lines stay readable in a chat of any width; code and tables take what they need.
            "text-chat [&>:is(h2,p,ul,ol,blockquote)]:max-w-208",
      )}
    >
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={own ? { ...base, ...own } : base}>
        {text}
      </ReactMarkdown>
    </div>
  );
}
