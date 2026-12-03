import { memo } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { cn } from '@/lib/utils';

const plugins = [remarkGfm];

const components: Components = {
    a: ({ node: _node, ...props }) => <a {...props} target="_blank" rel="noreferrer noopener" />,
    table: ({ node: _node, ...props }) => (
        <div className="table-scroll">
            <table {...props} />
        </div>
    ),
};

/**
 * GitHub-flavoured markdown. Raw HTML in the source is shown as text, never rendered.
 * Memoised on its text: a Transcript holds thousands of these.
 */
export const Markdown = memo(function Markdown({ children, className }: { children: string; className?: string }) {
    return (
        <div className={cn('markdown', className)}>
            <ReactMarkdown remarkPlugins={plugins} components={components}>
                {children}
            </ReactMarkdown>
        </div>
    );
});
