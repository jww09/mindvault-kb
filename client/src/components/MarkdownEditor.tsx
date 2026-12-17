import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Compartment, EditorState, Prec } from '@codemirror/state';
import {
  EditorView,
  highlightActiveLine,
  keymap,
  lineNumbers,
  placeholder as cmPlaceholder,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { languages } from '@codemirror/language-data';
import { searchKeymap } from '@codemirror/search';
import { oneDark } from '@codemirror/theme-one-dark';
import { syntaxHighlighting, defaultHighlightStyle } from '@codemirror/language';
import {
  Bold,
  CheckSquare,
  Code2,
  FileCode2,
  GitBranch,
  Heading1,
  Heading2,
  ImagePlus,
  Italic,
  Link2,
  List,
  Quote,
  Sigma,
  Table2,
} from 'lucide-react';
import type { NoteSummary } from '../types';
import { api } from '../api';

interface MarkdownEditorProps {
  noteId: string;
  value: string;
  onChange: (next: string) => void;
  onSaveShortcut?: () => void;
  isDark: boolean;
  notes: NoteSummary[];
  onStatusToast?: (msg: string) => void;
  scrollRef?: React.MutableRefObject<HTMLElement | null>;
}

interface WikiSuggestState {
  open: boolean;
  from: number;
  to: number;
  query: string;
  top: number;
  left: number;
}

const lightEditorTheme = EditorView.theme(
  {
    '&': {
      backgroundColor: 'transparent',
      color: '#111827',
    },
    '.cm-gutters': {
      backgroundColor: 'transparent',
      color: '#9ca3af',
      border: 'none',
      paddingRight: '6px',
    },
    '.cm-activeLine': {
      backgroundColor: 'rgba(37, 99, 235, 0.045)',
    },
    '.cm-activeLineGutter': {
      backgroundColor: 'transparent',
      color: '#4b5563',
    },
    '.cm-cursor': {
      borderLeftColor: '#2563eb',
    },
    '.cm-selectionBackground, ::selection': {
      backgroundColor: 'rgba(37, 99, 235, 0.16) !important',
    },
  },
  { dark: false }
);

const darkEditorTheme = EditorView.theme(
  {
    '&': {
      backgroundColor: 'transparent',
      color: '#e5e7eb',
    },
    '.cm-gutters': {
      backgroundColor: 'transparent',
      color: '#4b5563',
      border: 'none',
      paddingRight: '6px',
    },
    '.cm-activeLine': {
      backgroundColor: 'rgba(96, 165, 250, 0.06)',
    },
    '.cm-activeLineGutter': {
      backgroundColor: 'transparent',
      color: '#9ca3af',
    },
  },
  { dark: true }
);

export const MarkdownEditor: React.FC<MarkdownEditorProps> = ({
  noteId,
  value,
  onChange,
  onSaveShortcut,
  isDark,
  notes,
  onStatusToast,
  scrollRef,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const themeCompartmentRef = useRef(new Compartment());
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const onSaveRef = useRef(onSaveShortcut);
  onSaveRef.current = onSaveShortcut;

  const [suggest, setSuggest] = useState<WikiSuggestState>({
    open: false,
    from: 0,
    to: 0,
    query: '',
    top: 0,
    left: 0,
  });
  const [activeIdx, setActiveIdx] = useState(0);

  const filteredNotes = useMemo(() => {
    if (!suggest.open) return [];
    const q = suggest.query.trim().toLowerCase();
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
  }, [notes, noteId, suggest.open, suggest.query]);

  const suggestRef = useRef({
    open: false,
    items: [] as NoteSummary[],
    activeIdx: 0,
    from: 0,
    to: 0,
  });
  suggestRef.current = {
    open: suggest.open && filteredNotes.length > 0,
    items: filteredNotes,
    activeIdx: Math.min(activeIdx, Math.max(0, filteredNotes.length - 1)),
    from: suggest.from,
    to: suggest.to,
  };

  const applyWikiSuggestion = (note: NoteSummary) => {
    const view = viewRef.current;
    if (!view) return;
    const { from, to } = suggestRef.current;
    const after = view.state.sliceDoc(to, to + 2);
    const insertText = after === ']]' ? `[[${note.title}` : `[[${note.title}]]`;
    view.dispatch({
      changes: { from, to, insert: insertText },
      selection: { anchor: from + insertText.length + (after === ']]' ? 2 : 0) },
    });
    setSuggest((prev) => ({ ...prev, open: false }));
    view.focus();
  };

  const applyWikiSuggestionRef = useRef(applyWikiSuggestion);
  applyWikiSuggestionRef.current = applyWikiSuggestion;

  const uploadAndInsertImage = async (file: File) => {
    const view = viewRef.current;
    if (!view) return;
    try {
      onStatusToast?.('正在上传图片到本地 vault/_assets...');
      const { url } = await api.uploadAsset(file);
      const pos = view.state.selection.main.head;
      const mdImg = `![${file.name || 'image'}](${url})`;
      view.dispatch({
        changes: { from: pos, to: pos, insert: mdImg },
        selection: { anchor: pos + mdImg.length },
      });
      onStatusToast?.('图片已保存到本地附件目录');
      view.focus();
    } catch (err) {
      onStatusToast?.(err instanceof Error ? err.message : '图片上传失败');
    }
  };

  const uploadImgRef = useRef(uploadAndInsertImage);
  uploadImgRef.current = uploadAndInsertImage;

  useEffect(() => {
    if (!hostRef.current) return;

    const wikiKeymap = Prec.highest(
      keymap.of([
        {
          key: 'ArrowDown',
          run: () => {
            if (!suggestRef.current.open) return false;
            setActiveIdx((i) => (i + 1) % suggestRef.current.items.length);
            return true;
          },
        },
        {
          key: 'ArrowUp',
          run: () => {
            if (!suggestRef.current.open) return false;
            setActiveIdx(
              (i) => (i - 1 + suggestRef.current.items.length) % suggestRef.current.items.length
            );
            return true;
          },
        },
        {
          key: 'Enter',
          run: () => {
            if (!suggestRef.current.open) return false;
            const chosen = suggestRef.current.items[suggestRef.current.activeIdx];
            if (chosen) applyWikiSuggestionRef.current(chosen);
            return true;
          },
        },
        {
          key: 'Tab',
          run: () => {
            if (!suggestRef.current.open) return false;
            const chosen = suggestRef.current.items[suggestRef.current.activeIdx];
            if (chosen) applyWikiSuggestionRef.current(chosen);
            return true;
          },
        },
        {
          key: 'Escape',
          run: () => {
            if (!suggestRef.current.open) return false;
            setSuggest((prev) => ({ ...prev, open: false }));
            return true;
          },
        },
        {
          key: 'Mod-s',
          run: () => {
            onSaveRef.current?.();
            return true;
          },
        },
      ])
    );

    const updateListener = EditorView.updateListener.of((update) => {
      if (update.docChanged) {
        onChangeRef.current(update.state.doc.toString());
      }
      if (update.docChanged || update.selectionSet) {
        const pos = update.state.selection.main.head;
        const line = update.state.doc.lineAt(pos);
        const beforeCursor = line.text.slice(0, pos - line.from);
        const match = /\[\[([^\]\n]*)$/.exec(beforeCursor);
        if (match && hostRef.current) {
          const from = line.from + (match.index ?? 0);
          const coords = update.view.coordsAtPos(pos);
          const hostRect = hostRef.current.getBoundingClientRect();
          if (coords) {
            setSuggest({
              open: true,
              from,
              to: pos,
              query: match[1] || '',
              top: Math.max(8, coords.bottom - hostRect.top + 6),
              left: Math.min(Math.max(12, coords.left - hostRect.left), Math.max(12, hostRect.width - 290)),
            });
            setActiveIdx(0);
            return;
          }
        }
        setSuggest((prev) => (prev.open ? { ...prev, open: false } : prev));
      }
    });

    const domHandlers = EditorView.domEventHandlers({
      paste(event) {
        const items = event.clipboardData?.items;
        if (!items) return false;
        for (const item of Array.from(items)) {
          if (item.type.startsWith('image/')) {
            const file = item.getAsFile();
            if (file) {
              event.preventDefault();
              void uploadImgRef.current(file);
              return true;
            }
          }
        }
        return false;
      },
      drop(event) {
        const files = event.dataTransfer?.files;
        if (!files || files.length === 0) return false;
        const imageFile = Array.from(files).find((f) => f.type.startsWith('image/'));
        if (imageFile) {
          event.preventDefault();
          void uploadImgRef.current(imageFile);
          return true;
        }
        return false;
      },
    });

    const state = EditorState.create({
      doc: value,
      extensions: [
        wikiKeymap,
        lineNumbers(),
        highlightActiveLine(),
        history(),
        EditorView.lineWrapping,
        cmPlaceholder('开始书写你的思考... 输入 [[ 可快速插入双向链接，支持粘贴或拖拽图片'),
        markdown({ base: markdownLanguage, codeLanguages: languages }),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, indentWithTab]),
        themeCompartmentRef.current.of(isDark ? [oneDark, darkEditorTheme] : [lightEditorTheme]),
        updateListener,
        domHandlers,
      ],
    });

    const view = new EditorView({
      state,
      parent: hostRef.current,
    });
    viewRef.current = view;

    if (scrollRef) {
      scrollRef.current = view.scrollDOM;
    }

    return () => {
      view.destroy();
      viewRef.current = null;
      if (scrollRef) scrollRef.current = null;
    };
    // Re-create editor cleanly when switching noteId
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteId]);

  // Dynamic theme update without resetting editor state
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: themeCompartmentRef.current.reconfigure(
        isDark ? [oneDark, darkEditorTheme] : [lightEditorTheme]
      ),
    });
  }, [isDark]);

  // Sync external edits (e.g. checkbox toggled in preview, AI polish applied, or external file change)
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (value !== current) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
      });
    }
  }, [value]);

  const wrapSelection = (before: string, after = '', placeholderText = '') => {
    const view = viewRef.current;
    if (!view) return;
    const sel = view.state.selection.main;
    const selected = view.state.sliceDoc(sel.from, sel.to) || placeholderText;
    const replacement = `${before}${selected}${after}`;
    view.dispatch({
      changes: { from: sel.from, to: sel.to, insert: replacement },
      selection: {
        anchor: sel.from + before.length,
        head: sel.from + before.length + selected.length,
      },
    });
    view.focus();
  };

  const insertLinePrefix = (prefix: string) => {
    const view = viewRef.current;
    if (!view) return;
    const sel = view.state.selection.main;
    const line = view.state.doc.lineAt(sel.from);
    view.dispatch({
      changes: { from: line.from, to: line.from, insert: prefix },
    });
    view.focus();
  };

  const insertSnippet = (snippet: string) => {
    const view = viewRef.current;
    if (!view) return;
    const pos = view.state.selection.main.head;
    view.dispatch({
      changes: { from: pos, to: pos, insert: snippet },
      selection: { anchor: pos + snippet.length },
    });
    view.focus();
  };

  const toolbarButtons = [
    { icon: Heading1, title: '一级标题', onClick: () => insertLinePrefix('# ') },
    { icon: Heading2, title: '二级标题', onClick: () => insertLinePrefix('## ') },
    { icon: Bold, title: '加粗', onClick: () => wrapSelection('**', '**', '加粗文本') },
    { icon: Italic, title: '斜体', onClick: () => wrapSelection('*', '*', '斜体文本') },
    { icon: Code2, title: '行内代码', onClick: () => wrapSelection('`', '`', 'code') },
    {
      icon: FileCode2,
      title: '代码块',
      onClick: () => insertSnippet('\n```typescript\n// 代码片段\n```\n'),
    },
    { icon: Quote, title: '引用 / Callout', onClick: () => insertLinePrefix('> ') },
    { icon: List, title: '无序列表', onClick: () => insertLinePrefix('- ') },
    { icon: CheckSquare, title: '待办清单', onClick: () => insertLinePrefix('- [ ] ') },
    {
      icon: Table2,
      title: '插入表格',
      onClick: () =>
        insertSnippet('\n| 列 1 | 列 2 | 列 3 |\n| :--- | :--- | :--- |\n| 内容 | 内容 | 内容 |\n'),
    },
    {
      icon: Sigma,
      title: '数学公式',
      onClick: () => insertSnippet('\n$$\nE = mc^2\n$$\n'),
    },
    {
      icon: GitBranch,
      title: 'Mermaid 流程图',
      onClick: () =>
        insertSnippet('\n```mermaid\nflowchart LR\n    A[想法] --> B[卡片]\n    B --> C[知识网络]\n```\n'),
    },
    {
      icon: Link2,
      title: '插入双向链接 [[...]]',
      onClick: () => {
        const view = viewRef.current;
        if (!view) return;
        const pos = view.state.selection.main.head;
        view.dispatch({
          changes: { from: pos, to: pos, insert: '[[' },
          selection: { anchor: pos + 2 },
        });
        view.focus();
      },
    },
  ];

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Formatting Toolbar */}
      <div className="flex items-center gap-0.5 px-3 py-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/60 overflow-x-auto shrink-0">
        {toolbarButtons.map((btn, idx) => {
          const Icon = btn.icon;
          return (
            <button
              key={idx}
              type="button"
              title={btn.title}
              onClick={btn.onClick}
              className="p-1.5 rounded-md text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer shrink-0"
            >
              <Icon className="w-3.5 h-3.5" />
            </button>
          );
        })}
        <div className="w-px h-4 bg-[var(--border-subtle)] mx-1 shrink-0" />
        <button
          type="button"
          title="上传本地图片（也支持直接粘贴截图或拖拽）"
          onClick={() => fileInputRef.current?.click()}
          className="flex items-center gap-1 px-2 py-1 rounded-md text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer shrink-0"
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
            const file = e.target.files?.[0];
            if (file) void uploadAndInsertImage(file);
            e.target.value = '';
          }}
        />
      </div>

      {/* CodeMirror Host + Floating [[ Autocomplete */}
      <div ref={hostRef} className="relative flex-1 min-h-0 overflow-hidden px-2 py-2">
        {suggest.open && filteredNotes.length > 0 && (
          <div
            style={{ top: suggest.top, left: suggest.left }}
            className="absolute z-40 w-72 max-h-64 overflow-y-auto rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] shadow-xl p-1.5"
          >
            <div className="px-2 py-1 text-[11px] font-medium text-[var(--text-muted)] flex items-center justify-between">
              <span>插入双向链接</span>
              <span>↑↓ 选择 · Enter 确认</span>
            </div>
            {filteredNotes.map((n, idx) => (
              <button
                key={n.id}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  applyWikiSuggestion(n);
                }}
                className={`w-full text-left px-2.5 py-1.5 rounded-lg flex flex-col gap-0.5 transition-colors cursor-pointer ${
                  idx === activeIdx
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'hover:bg-[var(--bg-hover)] text-[var(--text-primary)]'
                }`}
              >
                <span className="text-xs font-medium truncate">{n.title}</span>
                <span className="text-[11px] text-[var(--text-muted)] truncate">
                  {n.folder || '根目录'}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
