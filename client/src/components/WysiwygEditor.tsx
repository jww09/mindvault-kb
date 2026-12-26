import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  EditorContent,
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  useEditor,
} from '@tiptap/react';
import { mergeAttributes, Node } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import CodeBlock from '@tiptap/extension-code-block';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import Image from '@tiptap/extension-image';
import Placeholder from '@tiptap/extension-placeholder';
import { Markdown } from 'tiptap-markdown';
import {
  Bold,
  Calendar,
  CheckSquare,
  Code2,
  FileCode2,
  GitBranch,
  Heading1,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  Lightbulb,
  Link,
  Link2,
  List,
  ListOrdered,
  Loader2,
  Minus,
  Quote,
  Sparkles,
  Strikethrough,
  Table2,
  Trash2,
  Wand2,
} from 'lucide-react';
import type { NoteSummary, SearchJumpTarget } from '../types';
import { api } from '../api';
import { splitDuplicateLeadingH1 } from '../utils/noteLabels';

interface WysiwygEditorProps {
  noteId: string;
  title?: string;
  value: string;
  jumpTarget?: SearchJumpTarget | null;
  onChange: (nextMarkdown: string) => void;
  onToggleTaskIndex?: (idx: number) => void;
  onSaveShortcut?: () => void;
  onOpenWikiLink?: (target: string) => void;
  isDark: boolean;
  notes: NoteSummary[];
  onStatusToast?: (msg: string) => void;
  headerSlot?: React.ReactNode;
}

interface PopupState {
  open: boolean;
  from: number;
  to: number;
  query: string;
  top: number;
  left: number;
}

interface SelectionBubbleState {
  open: boolean;
  text: string;
  top: number;
  left: number;
}

/**
 * Safely encode [[target]] and [[target|alias]] outside code blocks/inline code
 * into HTML span markers before TipTap Markdown parses the document.
 */
function encodeWikiLinksForEditor(markdown: string): string {
  const parts = String(markdown || '').split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  return parts
    .map((part, idx) => {
      if (idx % 2 === 1) return part;
      return part.replace(
        /\[\[([^\]|\n]+?)(?:\|([^\]\n]+?))?\]\]/g,
        (_full, target: string, alias?: string) => {
          const cleanTarget = target.trim().replace(/"/g, '&quot;');
          const cleanAlias = alias ? alias.trim().replace(/"/g, '&quot;') : '';
          const label = cleanAlias || cleanTarget;
          return `<span data-wikilink="${cleanTarget}"${cleanAlias ? ` data-alias="${cleanAlias}"` : ''}>${label}</span>`;
        }
      );
    })
    .join('');
}

function createWikiLinkExtension(
  notesRef: React.MutableRefObject<NoteSummary[]>,
  onOpenWikiRef: React.MutableRefObject<((t: string) => void) | undefined>
) {
  return Node.create({
    name: 'wikiLink',
    group: 'inline',
    inline: true,
    atom: true,
    selectable: true,

    addAttributes() {
      return {
        target: {
          default: '',
          parseHTML: (el) => el.getAttribute('data-wikilink') || '',
          renderHTML: (attrs) => ({ 'data-wikilink': attrs.target }),
        },
        alias: {
          default: null,
          parseHTML: (el) => el.getAttribute('data-alias') || null,
          renderHTML: (attrs) => (attrs.alias ? { 'data-alias': attrs.alias } : {}),
        },
      };
    },

    parseHTML() {
      return [{ tag: 'span[data-wikilink]' }];
    },

    renderHTML({ node, HTMLAttributes }) {
      const target = String(node.attrs.target || '');
      const alias = node.attrs.alias ? String(node.attrs.alias) : '';
      const label = alias || target;
      const normalized = target.replace(/\\/g, '/').replace(/\.md$/i, '').toLowerCase();
      const exists = notesRef.current.some(
        (n) =>
          n.id.replace(/\.md$/i, '').toLowerCase() === normalized ||
          n.baseName.toLowerCase() === normalized ||
          n.title.toLowerCase() === normalized
      );

      return [
        'span',
        mergeAttributes(HTMLAttributes, {
          class: exists ? 'kb-wiki-pill' : 'kb-wiki-pill kb-wiki-pill-missing',
          title: exists ? `点击打开：${target}` : `点击创建并打开：${target}`,
          contenteditable: 'false',
        }),
        label,
      ];
    },

    addNodeView() {
      return ({ node }) => {
        const target = String(node.attrs.target || '');
        const alias = node.attrs.alias ? String(node.attrs.alias) : '';
        const label = alias || target;
        const normalized = target.replace(/\\/g, '/').replace(/\.md$/i, '').toLowerCase();
        const exists = notesRef.current.some(
          (n) =>
            n.id.replace(/\.md$/i, '').toLowerCase() === normalized ||
            n.baseName.toLowerCase() === normalized ||
            n.title.toLowerCase() === normalized
        );

        const dom = document.createElement('span');
        dom.className = exists ? 'kb-wiki-pill' : 'kb-wiki-pill kb-wiki-pill-missing';
        dom.contentEditable = 'false';
        dom.title = exists ? `点击打开：${target}` : `点击创建并打开：${target}`;
        dom.textContent = label;
        dom.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          onOpenWikiRef.current?.(target);
        });
        return { dom };
      };
    },

    addStorage() {
      return {
        markdown: {
          serialize(state: { write: (text: string) => void }, node: { attrs: { target?: string; alias?: string } }) {
            const target = node.attrs.target || '';
            const alias = node.attrs.alias;
            state.write(alias ? `[[${target}|${alias}]]` : `[[${target}]]`);
          },
          parse: {},
        },
      };
    },
  });
}

/* Custom CodeBlock NodeView with live Mermaid diagram preview right inside the editor! */
const SmartCodeBlockView: React.FC<{
  node: { attrs: { language?: string }; textContent: string };
  updateAttributes: (attrs: Record<string, unknown>) => void;
  isDark: boolean;
}> = ({ node, updateAttributes, isDark }) => {
  const language = node.attrs.language || '';
  const isMermaid = language.toLowerCase() === 'mermaid';
  const [editingCode, setEditingCode] = useState(false);
  const [svg, setSvg] = useState('');
  const [err, setErr] = useState('');
  const uid = useId().replace(/:/g, '_');

  useEffect(() => {
    if (!isMermaid) return;
    let cancelled = false;
    const render = async () => {
      try {
        const { default: mermaid } = await import('mermaid');
        mermaid.initialize({
          startOnLoad: false,
          theme: isDark ? 'dark' : 'default',
          securityLevel: 'strict',
        });
        const { svg: rendered } = await mermaid.render(`mmd_ed_${uid}_${Date.now()}`, node.textContent || 'flowchart LR\nA-->B');
        if (!cancelled) {
          setSvg(rendered);
          setErr('');
        }
      } catch (e) {
        if (!cancelled) setErr(e instanceof Error ? e.message : '语法预览中');
      }
    };
    void render();
    return () => {
      cancelled = true;
    };
  }, [isMermaid, node.textContent, isDark, uid]);

  return (
    <NodeViewWrapper className="my-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--code-bg)] overflow-hidden">
      <div
        contentEditable={false}
        className="flex items-center justify-between px-3 py-1.5 border-b border-[var(--border-subtle)]/70 bg-[var(--bg-muted)]/50 text-[11px] text-[var(--text-muted)] select-none"
      >
        <input
          value={language}
          onChange={(e) => updateAttributes({ language: e.target.value })}
          placeholder="语言 (如 ts / python / mermaid)"
          className="bg-transparent font-mono text-[11px] text-[var(--text-secondary)] focus:outline-none w-44"
        />
        {isMermaid && (
          <button
            type="button"
            onClick={() => setEditingCode((v) => !v)}
            className="px-2 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--accent)] cursor-pointer"
          >
            {editingCode ? '完成并预览图表' : '编辑图表源码'}
          </button>
        )}
      </div>

      {isMermaid && !editingCode && (
        <div
          contentEditable={false}
          onClick={() => setEditingCode(true)}
          className="p-4 flex justify-center overflow-x-auto bg-[var(--bg-elevated)] cursor-pointer"
          title="点击编辑 Mermaid 代码"
        >
          {err ? (
            <span className="text-xs text-amber-500">{err}</span>
          ) : (
            <div dangerouslySetInnerHTML={{ __html: svg }} />
          )}
        </div>
      )}

      <pre
        className={`!m-0 !border-0 !rounded-none !bg-transparent ${
          isMermaid && !editingCode ? 'hidden' : 'block'
        }`}
      >
        <code className="font-mono block">
          <NodeViewContent />
        </code>
      </pre>
    </NodeViewWrapper>
  );
};

export const WysiwygEditor: React.FC<WysiwygEditorProps> = ({
  noteId,
  title,
  value,
  jumpTarget,
  onChange,
  onToggleTaskIndex,
  onSaveShortcut,
  onOpenWikiLink,
  isDark,
  notes,
  onStatusToast,
  headerSlot,
}) => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const onToggleTaskIndexRef = useRef(onToggleTaskIndex);
  onToggleTaskIndexRef.current = onToggleTaskIndex;
  const initialSplit = useMemo(
    () => splitDuplicateLeadingH1(value, title || ''),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [noteId]
  );
  const hiddenH1PrefixRef = useRef<string>(initialSplit.prefix);
  hiddenH1PrefixRef.current = initialSplit.prefix;
  const lastEmittedRef = useRef<string>(value);
  const notesRef = useRef(notes);
  notesRef.current = notes;
  const onOpenWikiRef = useRef(onOpenWikiLink);
  onOpenWikiRef.current = onOpenWikiLink;
  const isDarkRef = useRef(isDark);
  isDarkRef.current = isDark;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onSaveRef = useRef(onSaveShortcut);
  onSaveRef.current = onSaveShortcut;

  const [wikiPopup, setWikiPopup] = useState<PopupState>({
    open: false,
    from: 0,
    to: 0,
    query: '',
    top: 0,
    left: 0,
  });
  const [activeWikiIdx, setActiveWikiIdx] = useState(0);

  const [slashPopup, setSlashPopup] = useState<PopupState>({
    open: false,
    from: 0,
    to: 0,
    query: '',
    top: 0,
    left: 0,
  });
  const [activeSlashIdx, setActiveSlashIdx] = useState(0);

  const [bubble, setBubble] = useState<SelectionBubbleState>({
    open: false,
    text: '',
    top: 0,
    left: 0,
  });
  const [aiBusy, setAiBusy] = useState(false);

  const wikiExtension = useMemo(
    () => createWikiLinkExtension(notesRef, onOpenWikiRef),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const smartCodeBlockExt = useMemo(
    () =>
      CodeBlock.extend({
        addNodeView() {
          return ReactNodeViewRenderer((props) => (
            <SmartCodeBlockView
              node={props.node as unknown as { attrs: { language?: string }; textContent: string }}
              updateAttributes={props.updateAttributes}
              isDark={isDarkRef.current}
            />
          ));
        },
      }),
    []
  );

  const editor = useEditor(
    {
      extensions: [
        StarterKit.configure({
          codeBlock: false,
          link: {
            openOnClick: false,
            autolink: true,
          },
          heading: { levels: [1, 2, 3, 4] },
        }),
        smartCodeBlockExt,
        TaskList,
        TaskItem.configure({ nested: true }),
        Table.configure({ resizable: false }),
        TableRow,
        TableHeader,
        TableCell,
        Image.configure({ inline: false }),
        Placeholder.configure({
          placeholder: '直接在这里写笔记（所见即所得）… 输入 / 快捷插入，输入 [[ 插入双链，Ctrl+V 粘贴图片',
        }),
        wikiExtension,
        Markdown.configure({
          html: true,
          tightLists: true,
          bulletListMarker: '-',
          linkify: true,
          breaks: true,
          transformPastedText: true,
          transformCopiedText: true,
        }),
      ],
      content: encodeWikiLinksForEditor(initialSplit.displayBody),
      editorProps: {
        attributes: {
          class: 'kb-prose kb-wysiwyg-content focus:outline-none min-h-[60vh]',
        },
        handlePaste(_view, event) {
          const items = event.clipboardData?.items;
          if (!items) return false;
          for (const item of Array.from(items)) {
            if (item.type.startsWith('image/')) {
              const file = item.getAsFile();
              if (file) {
                event.preventDefault();
                void uploadAndInsertImage(file);
                return true;
              }
            }
          }
          return false;
        },
        handleDrop(_view, event) {
          const files = event.dataTransfer?.files;
          if (!files || files.length === 0) return false;
          const img = Array.from(files).find((f) => f.type.startsWith('image/'));
          if (img) {
            event.preventDefault();
            void uploadAndInsertImage(img);
            return true;
          }
          return false;
        },
        handleKeyDown(_view, event) {
          if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
            event.preventDefault();
            onSaveRef.current?.();
            return true;
          }
          return false;
        },
        handleDOMEvents: {
          click(view, event) {
            const target = event.target as HTMLElement | null;
            if (target instanceof HTMLInputElement && target.type === 'checkbox' && onToggleTaskIndexRef.current) {
              const checkboxes = Array.from(view.dom.querySelectorAll('input[type="checkbox"]'));
              const idx = checkboxes.indexOf(target);
              if (idx !== -1) {
                event.preventDefault();
                event.stopPropagation();
                onToggleTaskIndexRef.current(idx);
                return true;
              }
            }
            return false;
          },
        },
      },
      onUpdate({ editor: ed }) {
        const storage = ed.storage as unknown as { markdown: { getMarkdown: () => string } };
        const mdBody = storage.markdown.getMarkdown();
        const combined = hiddenH1PrefixRef.current ? `${hiddenH1PrefixRef.current}${mdBody}` : mdBody;
        lastEmittedRef.current = combined;
        onChangeRef.current(combined);
        checkPopups(ed);
      },
      onSelectionUpdate({ editor: ed }) {
        checkPopups(ed);
      },
    },
    [noteId]
  );

  // Sync external updates (e.g. external disk edit, AI polish replace) without resetting cursor during normal typing
  useEffect(() => {
    if (!editor) return;
    if (value !== lastEmittedRef.current) {
      lastEmittedRef.current = value;
      const nextSplit = splitDuplicateLeadingH1(value, title || '');
      hiddenH1PrefixRef.current = nextSplit.prefix;
      editor.commands.setContent(encodeWikiLinksForEditor(nextSplit.displayBody), { emitUpdate: false });
    }
  }, [value, title, editor]);

  // Scroll to & briefly highlight matched search hit (including code blocks) when opened from global search
  useEffect(() => {
    if (!editor || !jumpTarget || jumpTarget.noteId !== noteId || !wrapRef.current) return;
    const q = (jumpTarget.query || '').trim().toLowerCase();
    if (!q) return;
    const timer = window.setTimeout(() => {
      const root = wrapRef.current?.querySelector('.kb-wysiwyg-content');
      if (!root) return;
      const candidates = root.querySelectorAll('p, li, pre, code, h1, h2, h3, h4, td, th, blockquote');
      let best: HTMLElement | null = null;
      for (const el of Array.from(candidates)) {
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
    }, 120);
    return () => window.clearTimeout(timer);
  }, [editor, jumpTarget, noteId]);

  const checkPopups = (ed: ReturnType<typeof useEditor>) => {
    if (!ed || !wrapRef.current) return;
    const { selection } = ed.state;
    const hostRect = wrapRef.current.getBoundingClientRect();

    if (selection.empty) {
      setBubble((prev) => (prev.open ? { ...prev, open: false } : prev));
      const { $from } = selection;
      const textBefore = $from.parent.textBetween(0, $from.parentOffset, '\ufffc', '\ufffc');
      const coords = ed.view.coordsAtPos(selection.from);

      const wikiMatch = /\[\[([^\]\n]*)$/.exec(textBefore);
      if (wikiMatch) {
        const from = selection.from - wikiMatch[0].length;
        setWikiPopup({
          open: true,
          from,
          to: selection.from,
          query: wikiMatch[1] || '',
          top: Math.max(8, coords.bottom - hostRect.top + 6),
          left: Math.min(Math.max(12, coords.left - hostRect.left), Math.max(12, hostRect.width - 290)),
        });
        setActiveWikiIdx(0);
        setSlashPopup((prev) => (prev.open ? { ...prev, open: false } : prev));
        return;
      } else {
        setWikiPopup((prev) => (prev.open ? { ...prev, open: false } : prev));
      }

      const slashMatch = /(?:^|\s)\/([a-zA-Z0-9\u4e00-\u9fff]*)$/.exec(textBefore);
      if (slashMatch) {
        const offset = slashMatch[0].indexOf('/');
        const len = slashMatch[0].length - offset;
        setSlashPopup({
          open: true,
          from: selection.from - len,
          to: selection.from,
          query: slashMatch[1] || '',
          top: Math.max(8, coords.bottom - hostRect.top + 6),
          left: Math.min(Math.max(12, coords.left - hostRect.left), Math.max(12, hostRect.width - 260)),
        });
        setActiveSlashIdx(0);
        return;
      } else {
        setSlashPopup((prev) => (prev.open ? { ...prev, open: false } : prev));
      }
    } else {
      setWikiPopup((prev) => (prev.open ? { ...prev, open: false } : prev));
      setSlashPopup((prev) => (prev.open ? { ...prev, open: false } : prev));
      const text = ed.state.doc.textBetween(selection.from, selection.to, ' ');
      if (text.trim().length > 0 && text.length < 3000) {
        const coords = ed.view.coordsAtPos(selection.from);
        setBubble({
          open: true,
          text,
          top: Math.max(8, coords.top - hostRect.top - 48),
          left: Math.min(Math.max(12, coords.left - hostRect.left), Math.max(12, hostRect.width - 330)),
        });
      } else {
        setBubble((prev) => (prev.open ? { ...prev, open: false } : prev));
      }
    }
  };

  const uploadAndInsertImage = async (file: File) => {
    if (!editor) return;
    try {
      onStatusToast?.('正在保存图片到本地 vault/_assets...');
      const { url } = await api.uploadAsset(file);
      editor.chain().focus().setImage({ src: url, alt: file.name || 'image' }).run();
      onStatusToast?.('图片已插入');
    } catch (err) {
      onStatusToast?.(err instanceof Error ? err.message : '图片上传失败');
    }
  };

  const filteredWikiNotes = useMemo(() => {
    if (!wikiPopup.open) return [];
    const q = wikiPopup.query.trim().toLowerCase();
    const list = notes.filter((n) => n.id !== noteId);
    if (!q) return list.slice(0, 10);
    return list
      .filter(
        (n) =>
          n.title.toLowerCase().includes(q) ||
          n.folder.toLowerCase().includes(q) ||
          n.tags.some((t) => t.toLowerCase().includes(q))
      )
      .slice(0, 10);
  }, [notes, noteId, wikiPopup.open, wikiPopup.query]);

  const slashActions = useMemo(() => {
    if (!editor) return [];
    const today = new Date().toISOString().slice(0, 10);
    const delRange = (f: number, t: number) => editor.chain().focus().deleteRange({ from: f, to: t });
    return [
      { id: 'h1', label: '一级标题', kw: 'h1 title 标题', hint: 'H1', Icon: Heading1, run: (f: number, t: number) => delRange(f, t).setHeading({ level: 1 }).run() },
      { id: 'h2', label: '二级标题', kw: 'h2 标题', hint: 'H2', Icon: Heading2, run: (f: number, t: number) => delRange(f, t).setHeading({ level: 2 }).run() },
      { id: 'h3', label: '三级标题', kw: 'h3 标题', hint: 'H3', Icon: Heading3, run: (f: number, t: number) => delRange(f, t).setHeading({ level: 3 }).run() },
      { id: 'todo', label: '待办清单', kw: 'todo task check 待办', hint: '☑', Icon: CheckSquare, run: (f: number, t: number) => delRange(f, t).toggleTaskList().run() },
      { id: 'ul', label: '无序列表', kw: 'list bullet 列表', hint: '•', Icon: List, run: (f: number, t: number) => delRange(f, t).toggleBulletList().run() },
      { id: 'ol', label: '有序列表', kw: 'ol number 序号', hint: '1.', Icon: ListOrdered, run: (f: number, t: number) => delRange(f, t).toggleOrderedList().run() },
      { id: 'quote', label: '引用卡片', kw: 'quote 引用', hint: '❝', Icon: Quote, run: (f: number, t: number) => delRange(f, t).toggleBlockquote().run() },
      { id: 'callout', label: '提示块', kw: 'tip note callout 提示', hint: 'TIP', Icon: Lightbulb, run: (f: number, t: number) => delRange(f, t).insertContent({ type: 'blockquote', content: [{ type: 'paragraph', content: [{ type: 'text', text: '[!TIP] 提示：' }] }] }).run() },
      { id: 'code', label: '代码块', kw: 'code 代码', hint: '</>', Icon: FileCode2, run: (f: number, t: number) => delRange(f, t).toggleCodeBlock().run() },
      { id: 'mermaid', label: 'Mermaid 流程图', kw: 'mermaid chart 流程图', hint: '图', Icon: GitBranch, run: (f: number, t: number) => delRange(f, t).insertContent({ type: 'codeBlock', attrs: { language: 'mermaid' }, content: [{ type: 'text', text: 'flowchart LR\n    A[想法] --> B[卡片]' }] }).run() },
      { id: 'table', label: '表格 (3×3)', kw: 'table 表格', hint: '田', Icon: Table2, run: (f: number, t: number) => delRange(f, t).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
      { id: 'hr', label: '分割线', kw: 'hr line 分割', hint: '—', Icon: Minus, run: (f: number, t: number) => delRange(f, t).setHorizontalRule().run() },
      { id: 'wiki', label: '插入双向链接', kw: 'link wiki 双链', hint: '[[', Icon: Link2, run: (f: number, t: number) => delRange(f, t).insertContent('[[').run() },
      { id: 'date', label: '今日日期', kw: 'date today 日期', hint: today, Icon: Calendar, run: (f: number, t: number) => delRange(f, t).insertContent(today).run() },
    ];
  }, [editor]);

  const filteredSlash = useMemo(() => {
    if (!slashPopup.open) return [];
    const q = slashPopup.query.trim().toLowerCase();
    if (!q) return slashActions;
    return slashActions.filter((a) => a.label.toLowerCase().includes(q) || a.kw.toLowerCase().includes(q));
  }, [slashActions, slashPopup.open, slashPopup.query]);

  // Keyboard handling for popups
  useEffect(() => {
    if (!wikiPopup.open && !slashPopup.open) return;
    const onKey = (e: KeyboardEvent) => {
      if (wikiPopup.open && filteredWikiNotes.length > 0) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setActiveWikiIdx((i) => (i + 1) % filteredWikiNotes.length);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setActiveWikiIdx((i) => (i - 1 + filteredWikiNotes.length) % filteredWikiNotes.length);
        } else if (e.key === 'Enter' || e.key === 'Tab') {
          e.preventDefault();
          const chosen = filteredWikiNotes[activeWikiIdx] || filteredWikiNotes[0];
          if (chosen && editor) {
            editor
              .chain()
              .focus()
              .deleteRange({ from: wikiPopup.from, to: wikiPopup.to })
              .insertContent({ type: 'wikiLink', attrs: { target: chosen.title } })
              .insertContent(' ')
              .run();
            setWikiPopup((prev) => ({ ...prev, open: false }));
          }
        } else if (e.key === 'Escape') {
          setWikiPopup((prev) => ({ ...prev, open: false }));
        }
      } else if (slashPopup.open && filteredSlash.length > 0) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setActiveSlashIdx((i) => (i + 1) % filteredSlash.length);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setActiveSlashIdx((i) => (i - 1 + filteredSlash.length) % filteredSlash.length);
        } else if (e.key === 'Enter' || e.key === 'Tab') {
          e.preventDefault();
          const item = filteredSlash[activeSlashIdx] || filteredSlash[0];
          if (item) {
            setSlashPopup((prev) => ({ ...prev, open: false }));
            item.run(slashPopup.from, slashPopup.to);
          }
        } else if (e.key === 'Escape') {
          setSlashPopup((prev) => ({ ...prev, open: false }));
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [wikiPopup, slashPopup, filteredWikiNotes, filteredSlash, activeWikiIdx, activeSlashIdx, editor]);

  const handleSelectionAi = async (action: 'rewrite_selection' | 'expand_selection') => {
    if (!editor || !bubble.open || aiBusy) return;
    setAiBusy(true);
    try {
      const res = await api.aiNoteAction({ noteId, action, selectedText: bubble.text });
      const content = action === 'expand_selection' ? `${bubble.text}\n\n${res.reply}` : res.reply;
      editor.chain().focus().insertContent(content).run();
      setBubble((prev) => ({ ...prev, open: false }));
      onStatusToast?.(
        `${action === 'rewrite_selection' ? 'AI 已润色替换' : 'AI 已补充扩写'}${
          res.fallbackUsed && res.model ? `（已自动切至 ${res.model}）` : ''
        }`
      );
    } catch (err) {
      onStatusToast?.(err instanceof Error ? err.message : 'AI 处理失败');
    } finally {
      setAiBusy(false);
    }
  };

  if (!editor) return null;

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Minimal Clean Toolbar */}
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/40 shrink-0">
        <div className="flex items-center gap-0.5 overflow-x-auto">
          {[
            { Icon: Heading1, title: '一级标题', active: editor.isActive('heading', { level: 1 }), fn: () => editor.chain().focus().toggleHeading({ level: 1 }).run() },
            { Icon: Heading2, title: '二级标题', active: editor.isActive('heading', { level: 2 }), fn: () => editor.chain().focus().toggleHeading({ level: 2 }).run() },
            { Icon: Heading3, title: '三级标题', active: editor.isActive('heading', { level: 3 }), fn: () => editor.chain().focus().toggleHeading({ level: 3 }).run() },
            { Icon: Bold, title: '加粗 (Ctrl+B)', active: editor.isActive('bold'), fn: () => editor.chain().focus().toggleBold().run() },
            { Icon: Italic, title: '斜体 (Ctrl+I)', active: editor.isActive('italic'), fn: () => editor.chain().focus().toggleItalic().run() },
            { Icon: Strikethrough, title: '删除线', active: editor.isActive('strike'), fn: () => editor.chain().focus().toggleStrike().run() },
            { Icon: Code2, title: '行内代码', active: editor.isActive('code'), fn: () => editor.chain().focus().toggleCode().run() },
            { Icon: Quote, title: '引用块', active: editor.isActive('blockquote'), fn: () => editor.chain().focus().toggleBlockquote().run() },
            { Icon: List, title: '无序列表', active: editor.isActive('bulletList'), fn: () => editor.chain().focus().toggleBulletList().run() },
            { Icon: ListOrdered, title: '有序列表', active: editor.isActive('orderedList'), fn: () => editor.chain().focus().toggleOrderedList().run() },
            { Icon: CheckSquare, title: '待办清单', active: editor.isActive('taskList'), fn: () => editor.chain().focus().toggleTaskList().run() },
            { Icon: FileCode2, title: '代码块', active: editor.isActive('codeBlock'), fn: () => editor.chain().focus().toggleCodeBlock().run() },
            { Icon: Table2, title: '插入表格', active: editor.isActive('table'), fn: () => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
            { Icon: Link2, title: '插入双向链接', active: false, fn: () => editor.chain().focus().insertContent('[[').run() },
          ].map((btn, i) => {
            const Icon = btn.Icon;
            return (
              <button
                key={i}
                type="button"
                title={btn.title}
                onClick={btn.fn}
                className={`p-1.5 rounded-md transition-colors cursor-pointer shrink-0 ${
                  btn.active
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
              </button>
            );
          })}
          {editor.isActive('table') && (
            <button
              type="button"
              title="删除当前表格"
              onClick={() => editor.chain().focus().deleteTable().run()}
              className="p-1.5 rounded-md text-rose-500 hover:bg-rose-500/10 cursor-pointer shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          <div className="w-px h-4 bg-[var(--border-subtle)] mx-1 shrink-0" />
          <button
            type="button"
            title="插入图片（也可直接 Ctrl+V 粘贴截图）"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1 px-2 py-1 rounded-md text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer shrink-0"
          >
            <ImagePlus className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">图片</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void uploadAndInsertImage(f);
              e.target.value = '';
            }}
          />
        </div>
        <span className="hidden lg:inline text-[11px] text-[var(--text-muted)] shrink-0">
          所见即所得 · 输入 <kbd className="px-1 rounded bg-[var(--bg-muted)]">/</kbd> 插入模块 ·{' '}
          <kbd className="px-1 rounded bg-[var(--bg-muted)]">[[</kbd> 双链
        </span>
      </div>

      {/* Centered Clean Rendered Canvas */}
      <div className="flex-1 min-h-0 overflow-y-auto px-6 py-6 md:px-10">
        <div ref={wrapRef} className="relative max-w-[780px] mx-auto pb-28 space-y-5">
          {headerSlot}
          <EditorContent editor={editor} />

          {/* Floating Selection Bubble Toolbar */}
          {bubble.open && (
            <div
              style={{ top: bubble.top, left: bubble.left }}
              onMouseDown={(e) => e.preventDefault()}
              className="absolute z-40 flex items-center gap-0.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] shadow-xl px-1.5 py-1"
            >
              <button type="button" title="加粗" onClick={() => editor.chain().focus().toggleBold().run()} className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer">
                <Bold className="w-3.5 h-3.5" />
              </button>
              <button type="button" title="斜体" onClick={() => editor.chain().focus().toggleItalic().run()} className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer">
                <Italic className="w-3.5 h-3.5" />
              </button>
              <button type="button" title="删除线" onClick={() => editor.chain().focus().toggleStrike().run()} className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer">
                <Strikethrough className="w-3.5 h-3.5" />
              </button>
              <button type="button" title="行内代码" onClick={() => editor.chain().focus().toggleCode().run()} className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer">
                <Code2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="转为双向链接"
                onClick={() => {
                  editor.chain().focus().insertContent({ type: 'wikiLink', attrs: { target: bubble.text.trim() } }).run();
                  setBubble((p) => ({ ...p, open: false }));
                }}
                className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--accent)] cursor-pointer"
              >
                <Link2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="添加超链接"
                onClick={() => {
                  const url = window.prompt('输入链接地址 (https://...)');
                  if (url) editor.chain().focus().setLink({ href: url }).run();
                  setBubble((p) => ({ ...p, open: false }));
                }}
                className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Link className="w-3.5 h-3.5" />
              </button>
              <div className="w-px h-4 bg-[var(--border-subtle)] mx-0.5" />
              <button
                type="button"
                disabled={aiBusy}
                onClick={() => void handleSelectionAi('rewrite_selection')}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-violet-600 dark:text-violet-400 hover:bg-violet-500/10 cursor-pointer disabled:opacity-50"
              >
                {aiBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Wand2 className="w-3 h-3" />}
                <span>润色</span>
              </button>
              <button
                type="button"
                disabled={aiBusy}
                onClick={() => void handleSelectionAi('expand_selection')}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-violet-600 dark:text-violet-400 hover:bg-violet-500/10 cursor-pointer disabled:opacity-50"
              >
                <Sparkles className="w-3 h-3" />
                <span>扩写</span>
              </button>
            </div>
          )}

          {/* [[ WikiLink Popup */}
          {wikiPopup.open && filteredWikiNotes.length > 0 && (
            <div
              style={{ top: wikiPopup.top, left: wikiPopup.left }}
              className="absolute z-40 w-72 max-h-64 overflow-y-auto rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] shadow-xl p-1.5"
            >
              <div className="px-2 py-1 text-[11px] font-medium text-[var(--text-muted)] flex items-center justify-between">
                <span>插入双向链接</span>
                <span>↑↓ · Enter</span>
              </div>
              {filteredWikiNotes.map((n, idx) => (
                <button
                  key={n.id}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    editor
                      .chain()
                      .focus()
                      .deleteRange({ from: wikiPopup.from, to: wikiPopup.to })
                      .insertContent({ type: 'wikiLink', attrs: { target: n.title } })
                      .insertContent(' ')
                      .run();
                    setWikiPopup((prev) => ({ ...prev, open: false }));
                  }}
                  className={`w-full text-left px-2.5 py-1.5 rounded-lg flex flex-col gap-0.5 cursor-pointer ${
                    idx === activeWikiIdx ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : 'hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <span className="text-xs font-medium truncate">{n.title}</span>
                  <span className="text-[11px] text-[var(--text-muted)] truncate">{n.folder || '根目录'}</span>
                </button>
              ))}
            </div>
          )}

          {/* / Slash Popup */}
          {slashPopup.open && filteredSlash.length > 0 && (
            <div
              style={{ top: slashPopup.top, left: slashPopup.left }}
              className="absolute z-40 w-64 max-h-72 overflow-y-auto rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] shadow-xl p-1.5"
            >
              <div className="px-2 py-1 text-[11px] font-medium text-[var(--text-muted)] flex items-center justify-between">
                <span>快捷插入</span>
                <span>↑↓ · Enter</span>
              </div>
              {filteredSlash.map((item, idx) => {
                const Icon = item.Icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setSlashPopup((prev) => ({ ...prev, open: false }));
                      item.run(slashPopup.from, slashPopup.to);
                    }}
                    className={`w-full text-left px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 cursor-pointer ${
                      idx === activeSlashIdx ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : 'hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <span className="flex items-center gap-2 text-xs font-medium">
                      <Icon className="w-3.5 h-3.5 opacity-80" />
                      <span>{item.label}</span>
                    </span>
                    <span className="text-[10px] font-mono text-[var(--text-muted)]">{item.hint}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
