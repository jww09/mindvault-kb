import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import rehypeHighlight from 'rehype-highlight';
import {
  AlertTriangle,
  Check,
  Copy,
  Info,
  Lightbulb,
  Link2,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import type { NoteSummary } from '../types';

interface MarkdownPreviewProps {
  content: string;
  isDark: boolean;
  notes: NoteSummary[];
  highlightQuery?: string;
  jumpToken?: number;
  onOpenWikiLink: (target: string) => void;
  onSelectTag?: (tag: string) => void;
  onToggleTask?: (nextContent: string) => void;
  className?: string;
}

function slugifyHeading(text: string): string {
  return String(text || '')
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/g, '-');
}

function extractTextFromReactNode(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractTextFromReactNode).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractTextFromReactNode(node.props.children);
  }
  return '';
}

/**
 * Transform [[wikilinks]] and #tags outside code blocks and inline code into clickable links.
 */
function preprocessKnowledgeMarkdown(markdown: string): string {
  const segments = String(markdown || '').split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  return segments
    .map((seg, idx) => {
      if (idx % 2 === 1) return seg;
      // Convert [[target|alias]] or [[target]]
      let next = seg.replace(
        /\[\[([^\]|\n]+?)(?:\|([^\]\n]+?))?\]\]/g,
        (_match, target: string, alias?: string) => {
          const cleanTarget = target.trim();
          const label = (alias || cleanTarget).trim();
          return `[${label}](kb-wikilink://${encodeURIComponent(cleanTarget)})`;
        }
      );

      // Convert inline #tags (not markdown headings at start of line with space, not inside markdown links)
      next = next.replace(
        /(^|[\s(（【\[。，、；：！？「『])#([\p{L}\p{N}_\-/]*[\p{L}\p{N}_\-])/gu,
        (full, prefix: string, tagName: string) => {
          if (/^[0-9]+$/.test(tagName) || /^[0-9a-fA-F]{3,8}$/.test(tagName)) {
            return full;
          }
          return `${prefix}[#${tagName}](kb-tag://${encodeURIComponent(tagName)})`;
        }
      );
      return next;
    })
    .join('');
}

const MermaidDiagram: React.FC<{ chart: string; isDark: boolean }> = ({ chart, isDark }) => {
  const uniqueId = useId().replace(/:/g, '_');
  const [svg, setSvg] = useState<string>('');
  const [error, setError] = useState<string>('');

  useEffect(() => {
    let cancelled = false;
    const render = async () => {
      try {
        const { default: mermaid } = await import('mermaid');
        mermaid.initialize({
          startOnLoad: false,
          theme: isDark ? 'dark' : 'default',
          securityLevel: 'strict',
        });
        const { svg: renderedSvg } = await mermaid.render(`mmd_${uniqueId}_${Date.now()}`, chart);
        if (!cancelled) {
          setSvg(renderedSvg);
          setError('');
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Mermaid 语法解析中...');
        }
      }
    };
    render();
    return () => {
      cancelled = true;
    };
  }, [chart, isDark, uniqueId]);

  if (error) {
    return (
      <div className="my-4 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-600 dark:text-amber-300">
        <div className="font-medium mb-1">Mermaid 图表预览提示</div>
        <pre className="!m-0 !p-2 !text-xs opacity-80">{chart}</pre>
      </div>
    );
  }

  return (
    <div
      className="my-4 flex justify-center overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
};

const CodeBlockWrapper: React.FC<{
  children: React.ReactNode;
  className?: string;
  isDark: boolean;
}> = ({ children, className, isDark }) => {
  const [copied, setCopied] = useState(false);

  const codeChild = React.Children.toArray(children).find((c) =>
    React.isValidElement(c)
  ) as React.ReactElement<{ className?: string; children?: React.ReactNode }> | undefined;

  const langClass = codeChild?.props?.className || className || '';
  const isMermaid = /\blanguage-mermaid\b/.test(langClass);
  const rawCode = extractTextFromReactNode(codeChild?.props?.children ?? children).replace(/\n$/, '');

  if (isMermaid) {
    return <MermaidDiagram chart={rawCode} isDark={isDark} />;
  }

  const langMatch = /language-([\w-]+)/.exec(langClass);
  const langLabel = langMatch ? langMatch[1] : '';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(rawCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard restrictions
    }
  };

  return (
    <div className="group relative my-4">
      <div className="absolute right-2.5 top-2.5 z-10 flex items-center gap-1.5 opacity-0 transition-opacity group-hover:opacity-100">
        {langLabel && (
          <span className="rounded bg-[var(--bg-muted)] px-1.5 py-0.5 text-[11px] font-mono text-[var(--text-muted)] border border-[var(--border-subtle)]">
            {langLabel}
          </span>
        )}
        <button
          type="button"
          onClick={handleCopy}
          className="flex items-center gap-1 rounded-md bg-[var(--bg-elevated)] px-2 py-1 text-[11px] text-[var(--text-secondary)] border border-[var(--border-subtle)] shadow-sm hover:bg-[var(--bg-hover)] cursor-pointer"
          title="复制代码"
        >
          {copied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
          {copied ? '已复制' : '复制'}
        </button>
      </div>
      <pre>{children}</pre>
    </div>
  );
};

const CALLOUT_STYLES: Record<
  string,
  { border: string; bg: string; titleColor: string; Icon: React.ComponentType<{ className?: string }> }
> = {
  NOTE: {
    border: 'border-blue-500/40',
    bg: 'bg-blue-500/8',
    titleColor: 'text-blue-600 dark:text-blue-400',
    Icon: Info,
  },
  TIP: {
    border: 'border-emerald-500/40',
    bg: 'bg-emerald-500/8',
    titleColor: 'text-emerald-600 dark:text-emerald-400',
    Icon: Lightbulb,
  },
  IMPORTANT: {
    border: 'border-violet-500/40',
    bg: 'bg-violet-500/8',
    titleColor: 'text-violet-600 dark:text-violet-400',
    Icon: Sparkles,
  },
  WARNING: {
    border: 'border-amber-500/40',
    bg: 'bg-amber-500/8',
    titleColor: 'text-amber-600 dark:text-amber-400',
    Icon: AlertTriangle,
  },
  CAUTION: {
    border: 'border-rose-500/40',
    bg: 'bg-rose-500/8',
    titleColor: 'text-rose-600 dark:text-rose-400',
    Icon: ShieldAlert,
  },
};

export const MarkdownPreview: React.FC<MarkdownPreviewProps> = ({
  content,
  isDark,
  notes,
  highlightQuery,
  jumpToken,
  onOpenWikiLink,
  onSelectTag,
  onToggleTask,
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const processed = useMemo(() => preprocessKnowledgeMarkdown(content), [content]);

  useEffect(() => {
    const q = (highlightQuery || '').trim().toLowerCase();
    if (!q || !jumpToken || !containerRef.current) return;
    const timer = window.setTimeout(() => {
      const root = containerRef.current;
      if (!root) return;
      const blocks = root.querySelectorAll('p, li, pre, code, h1, h2, h3, h4, td, th, blockquote');
      let best: HTMLElement | null = null;
      for (const el of Array.from(blocks)) {
        if ((el.textContent || '').toLowerCase().includes(q)) {
          best = el as HTMLElement;
        }
      }
      if (best) {
        best.scrollIntoView({ behavior: 'smooth', block: 'center' });
        best.classList.add('ring-2', 'ring-amber-400', 'bg-amber-300/25', 'rounded-md');
        window.setTimeout(() => {
          best?.classList.remove('ring-2', 'ring-amber-400', 'bg-amber-300/25', 'rounded-md');
        }, 2600);
      }
    }, 100);
    return () => window.clearTimeout(timer);
  }, [highlightQuery, jumpToken, content]);

  // Build quick resolution set for coloring resolved vs unresolved wikilinks
  const resolvedSet = useMemo(() => {
    const s = new Set<string>();
    for (const n of notes) {
      s.add(n.id.replace(/\.md$/i, '').toLowerCase());
      s.add(n.baseName.toLowerCase());
      s.add(n.title.toLowerCase());
    }
    return s;
  }, [notes]);

  // Track checkbox render index to support interactive toggling
  const checkboxIndexRef = useRef(0);
  checkboxIndexRef.current = 0;

  const toggleCheckboxAtIndex = (targetIdx: number) => {
    if (!onToggleTask) return;
    let currentIdx = 0;
    const lines = content.split(/\r?\n/);
    let inCode = false;
    const nextLines = lines.map((line) => {
      if (/^\s*```/.test(line)) {
        inCode = !inCode;
        return line;
      }
      if (inCode) return line;
      const m = /^(\s*[-*+]\s+\[)([ xX])(\].*)$/.exec(line);
      if (m) {
        if (currentIdx === targetIdx) {
          currentIdx += 1;
          const nextMark = m[2] === ' ' ? 'x' : ' ';
          return `${m[1]}${nextMark}${m[3]}`;
        }
        currentIdx += 1;
      }
      return line;
    });
    onToggleTask(nextLines.join('\n'));
  };

  return (
    <div ref={containerRef} className={`kb-prose ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex, rehypeHighlight]}
        urlTransform={(url) => {
          if (url.startsWith('kb-wikilink://') || url.startsWith('kb-tag://')) return url;
          if (/^(https?:|mailto:|tel:|\/|#)/i.test(url)) return url;
          return '';
        }}
        components={{
          h1: ({ children }) => {
            const text = extractTextFromReactNode(children);
            return <h1 id={slugifyHeading(text)}>{children}</h1>;
          },
          h2: ({ children }) => {
            const text = extractTextFromReactNode(children);
            return <h2 id={slugifyHeading(text)}>{children}</h2>;
          },
          h3: ({ children }) => {
            const text = extractTextFromReactNode(children);
            return <h3 id={slugifyHeading(text)}>{children}</h3>;
          },
          h4: ({ children }) => {
            const text = extractTextFromReactNode(children);
            return <h4 id={slugifyHeading(text)}>{children}</h4>;
          },
          pre: ({ children, className: preClass }) => (
            <CodeBlockWrapper className={preClass} isDark={isDark}>
              {children}
            </CodeBlockWrapper>
          ),
          blockquote: ({ children }) => {
            const nonEmpty = React.Children.toArray(children).filter(
              (c) => !(typeof c === 'string' && !c.trim())
            );
            const rawText = extractTextFromReactNode(nonEmpty[0] ?? children).trim();
            const calloutMatch = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*([^\n]*)(?:\n([\s\S]*))?$/i.exec(
              rawText
            );
            if (calloutMatch) {
              const kind = calloutMatch[1].toUpperCase();
              const style = CALLOUT_STYLES[kind] || CALLOUT_STYLES.NOTE;
              const IconComp = style.Icon;
              const headerText = calloutMatch[2]?.trim() || kind;
              const firstPara = nonEmpty[0];

              // Strip only the leading `[!KIND] Title\n?` prefix from the first text leaf while preserving bold/code/link JSX
              let strippedFirst = false;
              const stripLeadingLine = (node: React.ReactNode): React.ReactNode => {
                if (strippedFirst) return node;
                if (typeof node === 'string') {
                  strippedFirst = true;
                  return node.replace(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][^\n]*\n?/i, '');
                }
                if (Array.isArray(node)) {
                  return node.map((item, i) => (i === 0 || !strippedFirst ? stripLeadingLine(item) : item));
                }
                if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
                  return React.cloneElement(node, {
                    children: stripLeadingLine(node.props.children),
                  });
                }
                return node;
              };

              const cleanedFirst = firstPara ? stripLeadingLine(firstPara) : null;
              const firstHasContent = extractTextFromReactNode(cleanedFirst).trim().length > 0;
              const bodyNodes = [
                ...(firstHasContent && cleanedFirst ? [cleanedFirst] : []),
                ...nonEmpty.slice(1),
              ];

              return (
                <div className={`my-4 rounded-xl border ${style.border} ${style.bg} px-4 py-3`}>
                  <div className={`flex items-center gap-2 font-semibold text-sm mb-1 ${style.titleColor}`}>
                    <IconComp className="w-4 h-4 shrink-0" />
                    <span>{headerText}</span>
                  </div>
                  {bodyNodes.length > 0 && (
                    <div className="text-[14.5px] text-[var(--text-secondary)] [&>p]:my-1">
                      {bodyNodes}
                    </div>
                  )}
                </div>
              );
            }
            return <blockquote>{children}</blockquote>;
          },
          a: ({ href = '', children }) => {
            if (href.startsWith('kb-wikilink://')) {
              const target = decodeURIComponent(href.slice('kb-wikilink://'.length));
              const normalized = target.replace(/\\/g, '/').replace(/\.md$/i, '').toLowerCase();
              const isResolved = resolvedSet.has(normalized);
              return (
                <button
                  type="button"
                  onClick={() => onOpenWikiLink(target)}
                  title={isResolved ? `跳转到笔记：${target}` : `点击创建并打开新笔记：${target}`}
                  className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[0.92em] font-medium transition-colors cursor-pointer align-baseline ${
                    isResolved
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)] hover:opacity-80'
                      : 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-dashed border-rose-500/40 hover:bg-rose-500/20'
                  }`}
                >
                  <Link2 className="w-3 h-3 shrink-0 opacity-75" />
                  <span>{children}</span>
                </button>
              );
            }
            if (href.startsWith('kb-tag://')) {
              const tag = decodeURIComponent(href.slice('kb-tag://'.length));
              return (
                <button
                  type="button"
                  onClick={() => onSelectTag?.(tag)}
                  className="inline-flex items-center rounded-full bg-[var(--bg-muted)] px-2 py-0.5 text-[0.85em] font-medium text-[var(--text-secondary)] border border-[var(--border-subtle)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors cursor-pointer"
                >
                  {children}
                </button>
              );
            }
            return (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[var(--accent)] underline decoration-[var(--accent)]/40 underline-offset-4 hover:decoration-[var(--accent)]"
              >
                {children}
              </a>
            );
          },
          input: ({ type, checked, ...rest }) => {
            if (type === 'checkbox') {
              const idx = checkboxIndexRef.current;
              checkboxIndexRef.current += 1;
              return (
                <input
                  type="checkbox"
                  checked={Boolean(checked)}
                  onChange={() => toggleCheckboxAtIndex(idx)}
                  disabled={!onToggleTask}
                />
              );
            }
            return <input type={type} checked={checked} {...rest} />;
          },
        }}
      >
        {processed}
      </ReactMarkdown>
    </div>
  );
};
