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
import { markdown, markdownKeymap, markdownLanguage } from '@codemirror/lang-markdown';
import { languages } from '@codemirror/language-data';
import { searchKeymap } from '@codemirror/search';
import { oneDark } from '@codemirror/theme-one-dark';
import { defaultHighlightStyle, syntaxHighlighting } from '@codemirror/language';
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
  Sigma,
  Sparkles,
  Strikethrough,
  Table2,
  Wand2,
} from 'lucide-react';
import type { NoteSummary } from '../types';
import { api } from '../api';
import { createLivePreviewExtension } from './livePreviewPlugin';

interface MarkdownEditorProps {
  noteId: string;
  value: string;
  onChange: (next: string) => void;
  onSaveShortcut?: () => void;
  onOpenWikiLink?: (target: string) => void;
  isDark: boolean;
  livePreview?: boolean;
  notes: NoteSummary[];
  onStatusToast?: (msg: string) => void;
  scrollRef?: React.MutableRefObject<HTMLElement | null>;
  headerSlot?: React.ReactNode;
}

interface WikiSuggestState {
  open: boolean;
  from: number;
  to: number;
  query: string;
  top: number;
  left: number;
}

interface SlashMenuState {
  open: boolean;
  from: number;
  to: number;
  query: string;
  top: number;
  left: number;
}

interface SelectionMenuState {
  open: boolean;
  from: number;
  to: number;
  text: string;
  top: number;
  left: number;
}

interface SlashItem {
  id: string;
  label: string;
  keywords: string;
  hint: string;
  Icon: React.ComponentType<{ className?: string }>;
  apply: (view: EditorView, from: number, to: number) => void;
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
      paddingRight: '8px',
    },
    '.cm-activeLine': {
      backgroundColor: 'rgba(37, 99, 235, 0.035)',
    },
    '.cm-activeLineGutter': {
      backgroundColor: 'transparent',
      color: '#4b5563',
    },
    '.cm-cursor': {
      borderLeftColor: '#2563eb',
      borderLeftWidth: '2px',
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
      paddingRight: '8px',
    },
    '.cm-activeLine': {
      backgroundColor: 'rgba(96, 165, 250, 0.05)',
    },
    '.cm-activeLineGutter': {
      backgroundColor: 'transparent',
      color: '#9ca3af',
    },
    '.cm-cursor': {
      borderLeftColor: '#60a5fa',
      borderLeftWidth: '2px',
    },
  },
  { dark: true }
);

export const MarkdownEditor: React.FC<MarkdownEditorProps> = ({
  noteId,
  value,
  onChange,
  onSaveShortcut,
  onOpenWikiLink,
  isDark,
  livePreview = true,
  notes,
  onStatusToast,
  scrollRef,
  headerSlot,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const themeCompartmentRef = useRef(new Compartment());
  const modeCompartmentRef = useRef(new Compartment());
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const onSaveRef = useRef(onSaveShortcut);
  onSaveRef.current = onSaveShortcut;

  const onOpenWikiRef = useRef(onOpenWikiLink);
  onOpenWikiRef.current = onOpenWikiLink;

  const [suggest, setSuggest] = useState<WikiSuggestState>({
    open: false,
    from: 0,
    to: 0,
    query: '',
    top: 0,
    left: 0,
  });
  const [activeWikiIdx, setActiveWikiIdx] = useState(0);

  const [slashMenu, setSlashMenu] = useState<SlashMenuState>({
    open: false,
    from: 0,
    to: 0,
    query: '',
    top: 0,
    left: 0,
  });
  const [activeSlashIdx, setActiveSlashIdx] = useState(0);

  const [selectionMenu, setSelectionMenu] = useState<SelectionMenuState>({
    open: false,
    from: 0,
    to: 0,
    text: '',
    top: 0,
    left: 0,
  });
  const [aiRewriting, setAiRewriting] = useState(false);

  const slashItems: SlashItem[] = useMemo(() => {
    const insertBlock = (view: EditorView, from: number, to: number, text: string, cursorBack = 0) => {
      view.dispatch({
        changes: { from, to, insert: text },
        selection: { anchor: from + text.length - cursorBack },
      });
      view.focus();
    };
    const todayStr = new Date().toISOString().slice(0, 10);

    return [
      {
        id: 'h1',
        label: '一级标题',
        keywords: 'h1 title biaoti 标题',
        hint: '# 标题',
        Icon: Heading1,
        apply: (v, f, t) => insertBlock(v, f, t, '# '),
      },
      {
        id: 'h2',
        label: '二级标题',
        keywords: 'h2 heading 标题',
        hint: '## 标题',
        Icon: Heading2,
        apply: (v, f, t) => insertBlock(v, f, t, '## '),
      },
      {
        id: 'h3',
        label: '三级标题',
        keywords: 'h3 标题',
        hint: '### 标题',
        Icon: Heading3,
        apply: (v, f, t) => insertBlock(v, f, t, '### '),
      },
      {
        id: 'todo',
        label: '待办清单',
        keywords: 'todo task check 待办 任务',
        hint: '- [ ]',
        Icon: CheckSquare,
        apply: (v, f, t) => insertBlock(v, f, t, '- [ ] '),
      },
      {
        id: 'ul',
        label: '无序列表',
        keywords: 'list bullet 列表',
        hint: '- 列表',
        Icon: List,
        apply: (v, f, t) => insertBlock(v, f, t, '- '),
      },
      {
        id: 'ol',
        label: '有序列表',
        keywords: 'ol number 序号 列表',
        hint: '1. 列表',
        Icon: ListOrdered,
        apply: (v, f, t) => insertBlock(v, f, t, '1. '),
      },
      {
        id: 'quote',
        label: '引用块',
        keywords: 'quote 引用',
        hint: '> 引用',
        Icon: Quote,
        apply: (v, f, t) => insertBlock(v, f, t, '> '),
      },
      {
        id: 'callout',
        label: '提示块 (Callout)',
        keywords: 'tip note callout 提示',
        hint: '> [!TIP]',
        Icon: Lightbulb,
        apply: (v, f, t) => insertBlock(v, f, t, '> [!TIP] 核心提示\n> '),
      },
      {
        id: 'wiki',
        label: '插入双向链接',
        keywords: 'link wikilink 双链 笔记',
        hint: '[[笔记]]',
        Icon: Link2,
        apply: (v, f, t) => insertBlock(v, f, t, '[['),
      },
      {
        id: 'code',
        label: '代码块',
        keywords: 'code block 代码',
        hint: '```',
        Icon: FileCode2,
        apply: (v, f, t) => insertBlock(v, f, t, '```typescript\n\n```', 4),
      },
      {
        id: 'table',
        label: 'Markdown 表格',
        keywords: 'table 表格',
        hint: '| 列 |',
        Icon: Table2,
        apply: (v, f, t) =>
          insertBlock(v, f, t, '| 项目 | 说明 | 状态 |\n| :--- | :--- | :--- |\n|  |  |  |', 10),
      },
      {
        id: 'math',
        label: '数学公式块',
        keywords: 'math latex formula 公式',
        hint: '$$',
        Icon: Sigma,
        apply: (v, f, t) => insertBlock(v, f, t, '$$\n\n$$', 3),
      },
      {
        id: 'mermaid',
        label: 'Mermaid 流程图',
        keywords: 'mermaid diagram 流程图',
        hint: 'mermaid',
        Icon: GitBranch,
        apply: (v, f, t) =>
          insertBlock(v, f, t, '```mermaid\nflowchart LR\n    A[想法] --> B[卡片]\n```', 4),
      },
      {
        id: 'hr',
        label: '分割线',
        keywords: 'hr divider 分割线',
        hint: '---',
        Icon: Minus,
        apply: (v, f, t) => insertBlock(v, f, t, '---\n'),
      },
      {
        id: 'date',
        label: '插入今日日期',
        keywords: 'date today 日期 今天',
        hint: todayStr,
        Icon: Calendar,
        apply: (v, f, t) => insertBlock(v, f, t, todayStr),
      },
    ];
  }, []);

  const filteredWikiNotes = useMemo(() => {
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

  const filteredSlashItems = useMemo(() => {
    if (!slashMenu.open) return [];
    const q = slashMenu.query.trim().toLowerCase();
    if (!q) return slashItems;
    return slashItems.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.keywords.toLowerCase().includes(q) ||
        item.hint.toLowerCase().includes(q)
    );
  }, [slashItems, slashMenu.open, slashMenu.query]);

  const wikiRef = useRef({
    open: false,
    items: [] as NoteSummary[],
    activeIdx: 0,
    from: 0,
    to: 0,
  });
  wikiRef.current = {
    open: suggest.open && filteredWikiNotes.length > 0,
    items: filteredWikiNotes,
    activeIdx: Math.min(activeWikiIdx, Math.max(0, filteredWikiNotes.length - 1)),
    from: suggest.from,
    to: suggest.to,
  };

  const slashRef = useRef({
    open: false,
    items: [] as SlashItem[],
    activeIdx: 0,
    from: 0,
    to: 0,
  });
  slashRef.current = {
    open: slashMenu.open && filteredSlashItems.length > 0,
    items: filteredSlashItems,
    activeIdx: Math.min(activeSlashIdx, Math.max(0, filteredSlashItems.length - 1)),
    from: slashMenu.from,
    to: slashMenu.to,
  };

  const applyWikiSuggestion = (note: NoteSummary) => {
    const view = viewRef.current;
    if (!view) return;
    const { from, to } = wikiRef.current;
    const after = view.state.sliceDoc(to, to + 2);
    const insertText = after === ']]' ? `[[${note.title}` : `[[${note.title}]]`;
    view.dispatch({
      changes: { from, to, insert: insertText },
      selection: { anchor: from + insertText.length + (after === ']]' ? 2 : 0) },
    });
    setSuggest((prev) => ({ ...prev, open: false }));
    view.focus();
  };

  const applyWikiRef = useRef(applyWikiSuggestion);
  applyWikiRef.current = applyWikiSuggestion;

  const applySlashItem = (item: SlashItem) => {
    const view = viewRef.current;
    if (!view) return;
    const { from, to } = slashRef.current;
    setSlashMenu((prev) => ({ ...prev, open: false }));
    item.apply(view, from, to);
  };

  const applySlashRef = useRef(applySlashItem);
  applySlashRef.current = applySlashItem;

  const uploadAndInsertImage = async (file: File) => {
    const view = viewRef.current;
    if (!view) return;
    try {
      onStatusToast?.('正在保存图片到本地 vault/_assets...');
      const { url } = await api.uploadAsset(file);
      const pos = view.state.selection.main.head;
      const mdImg = `![${file.name || 'image'}](${url})\n`;
      view.dispatch({
        changes: { from: pos, to: pos, insert: mdImg },
        selection: { anchor: pos + mdImg.length },
      });
      onStatusToast?.('图片已保存并内联显示');
      view.focus();
    } catch (err) {
      onStatusToast?.(err instanceof Error ? err.message : '图片上传失败');
    }
  };

  const uploadImgRef = useRef(uploadAndInsertImage);
  uploadImgRef.current = uploadAndInsertImage;

  const wrapRange = (from: number, to: number, before: string, after = '', fallback = '') => {
    const view = viewRef.current;
    if (!view) return;
    const selected = view.state.sliceDoc(from, to) || fallback;
    const replacement = `${before}${selected}${after}`;
    view.dispatch({
      changes: { from, to, insert: replacement },
      selection: {
        anchor: from + before.length,
        head: from + before.length + selected.length,
      },
    });
    setSelectionMenu((prev) => ({ ...prev, open: false }));
    view.focus();
  };

  const wrapSelection = (before: string, after = '', placeholderText = '') => {
    const view = viewRef.current;
    if (!view) return;
    const sel = view.state.selection.main;
    wrapRange(sel.from, sel.to, before, after, placeholderText);
  };

  const wrapSelectionRef = useRef(wrapSelection);
  wrapSelectionRef.current = wrapSelection;

  const buildModeExtensions = (isLive: boolean) => {
    if (isLive) {
      return [
        createLivePreviewExtension({
          onOpenWikiLink: (target) => onOpenWikiRef.current?.(target),
        }),
      ];
    }
    return [lineNumbers()];
  };

  useEffect(() => {
    if (!hostRef.current) return;

    const customKeymap = Prec.highest(
      keymap.of([
        {
          key: 'ArrowDown',
          run: () => {
            if (wikiRef.current.open) {
              setActiveWikiIdx((i) => (i + 1) % wikiRef.current.items.length);
              return true;
            }
            if (slashRef.current.open) {
              setActiveSlashIdx((i) => (i + 1) % slashRef.current.items.length);
              return true;
            }
            return false;
          },
        },
        {
          key: 'ArrowUp',
          run: () => {
            if (wikiRef.current.open) {
              setActiveWikiIdx(
                (i) => (i - 1 + wikiRef.current.items.length) % wikiRef.current.items.length
              );
              return true;
            }
            if (slashRef.current.open) {
              setActiveSlashIdx(
                (i) => (i - 1 + slashRef.current.items.length) % slashRef.current.items.length
              );
              return true;
            }
            return false;
          },
        },
        {
          key: 'Enter',
          run: () => {
            if (wikiRef.current.open) {
              const chosen = wikiRef.current.items[wikiRef.current.activeIdx];
              if (chosen) applyWikiRef.current(chosen);
              return true;
            }
            if (slashRef.current.open) {
              const chosen = slashRef.current.items[slashRef.current.activeIdx];
              if (chosen) applySlashRef.current(chosen);
              return true;
            }
            return false;
          },
        },
        {
          key: 'Tab',
          run: () => {
            if (wikiRef.current.open) {
              const chosen = wikiRef.current.items[wikiRef.current.activeIdx];
              if (chosen) applyWikiRef.current(chosen);
              return true;
            }
            if (slashRef.current.open) {
              const chosen = slashRef.current.items[slashRef.current.activeIdx];
              if (chosen) applySlashRef.current(chosen);
              return true;
            }
            return false;
          },
        },
        {
          key: 'Escape',
          run: () => {
            let handled = false;
            if (wikiRef.current.open) {
              setSuggest((prev) => ({ ...prev, open: false }));
              handled = true;
            }
            if (slashRef.current.open) {
              setSlashMenu((prev) => ({ ...prev, open: false }));
              handled = true;
            }
            setSelectionMenu((prev) => (prev.open ? { ...prev, open: false } : prev));
            return handled;
          },
        },
        {
          key: 'Mod-s',
          run: () => {
            onSaveRef.current?.();
            return true;
          },
        },
        {
          key: 'Mod-b',
          run: () => {
            wrapSelectionRef.current('**', '**', '加粗文本');
            return true;
          },
        },
        {
          key: 'Mod-i',
          run: () => {
            wrapSelectionRef.current('*', '*', '斜体文本');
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
        const sel = update.state.selection.main;
        const pos = sel.head;
        const line = update.state.doc.lineAt(pos);
        const beforeCursor = line.text.slice(0, pos - line.from);
        const hostRect = hostRef.current?.getBoundingClientRect();

        // 1. Check [[ WikiLink popup
        const wikiMatch = /\[\[([^\]\n]*)$/.exec(beforeCursor);
        if (wikiMatch && hostRect && sel.empty) {
          const from = line.from + (wikiMatch.index ?? 0);
          const coords = update.view.coordsAtPos(pos);
          if (coords) {
            setSuggest({
              open: true,
              from,
              to: pos,
              query: wikiMatch[1] || '',
              top: Math.max(8, coords.bottom - hostRect.top + 6),
              left: Math.min(Math.max(12, coords.left - hostRect.left), Math.max(12, hostRect.width - 290)),
            });
            setActiveWikiIdx(0);
            setSlashMenu((prev) => (prev.open ? { ...prev, open: false } : prev));
            setSelectionMenu((prev) => (prev.open ? { ...prev, open: false } : prev));
            return;
          }
        } else {
          setSuggest((prev) => (prev.open ? { ...prev, open: false } : prev));
        }

        // 2. Check / Slash Command popup (at start of line or after space)
        const slashMatch = /(?:^|\s)\/([a-zA-Z0-9\u4e00-\u9fff]*)$/.exec(beforeCursor);
        if (slashMatch && hostRect && sel.empty) {
          const slashOffset = slashMatch[0].indexOf('/');
          const from = line.from + (slashMatch.index ?? 0) + slashOffset;
          const coords = update.view.coordsAtPos(pos);
          if (coords) {
            setSlashMenu({
              open: true,
              from,
              to: pos,
              query: slashMatch[1] || '',
              top: Math.max(8, coords.bottom - hostRect.top + 6),
              left: Math.min(Math.max(12, coords.left - hostRect.left), Math.max(12, hostRect.width - 260)),
            });
            setActiveSlashIdx(0);
            setSelectionMenu((prev) => (prev.open ? { ...prev, open: false } : prev));
            return;
          }
        } else {
          setSlashMenu((prev) => (prev.open ? { ...prev, open: false } : prev));
        }

        // 3. Check Floating Selection Toolbar
        if (!sel.empty && hostRect) {
          const selectedText = update.state.sliceDoc(sel.from, sel.to);
          if (selectedText.trim().length > 0 && selectedText.length < 3000) {
            const coords = update.view.coordsAtPos(sel.from);
            if (coords) {
              setSelectionMenu({
                open: true,
                from: sel.from,
                to: sel.to,
                text: selectedText,
                top: Math.max(8, coords.top - hostRect.top - 46),
                left: Math.min(
                  Math.max(12, coords.left - hostRect.left),
                  Math.max(12, hostRect.width - 330)
                ),
              });
              return;
            }
          }
        }
        setSelectionMenu((prev) => (prev.open ? { ...prev, open: false } : prev));
      }
    });

    const domHandlers = EditorView.domEventHandlers({
      paste(event, view) {
        const items = event.clipboardData?.items;
        if (items) {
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
        }

        const pasted = event.clipboardData?.getData('text/plain')?.trim();
        const sel = view.state.selection.main;
        if (pasted && /^https?:\/\/\S+$/i.test(pasted) && !sel.empty) {
          const selectedText = view.state.sliceDoc(sel.from, sel.to);
          if (!selectedText.includes('\n')) {
            event.preventDefault();
            const linkMd = `[${selectedText}](${pasted})`;
            view.dispatch({
              changes: { from: sel.from, to: sel.to, insert: linkMd },
              selection: { anchor: sel.from + linkMd.length },
            });
            return true;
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
        customKeymap,
        highlightActiveLine(),
        history(),
        EditorView.lineWrapping,
        cmPlaceholder('直接开始记录想法... 输入 / 唤出快捷插入，输入 [[ 关联其他笔记，Ctrl+V 粘贴图片'),
        markdown({ base: markdownLanguage, codeLanguages: languages }),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        keymap.of([...markdownKeymap, ...defaultKeymap, ...historyKeymap, ...searchKeymap, indentWithTab]),
        themeCompartmentRef.current.of(isDark ? [oneDark, darkEditorTheme] : [lightEditorTheme]),
        modeCompartmentRef.current.of(buildModeExtensions(livePreview)),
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteId]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: themeCompartmentRef.current.reconfigure(
        isDark ? [oneDark, darkEditorTheme] : [lightEditorTheme]
      ),
    });
  }, [isDark]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: modeCompartmentRef.current.reconfigure(buildModeExtensions(livePreview)),
    });
  }, [livePreview]);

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

  const handleSelectionAi = async (action: 'rewrite_selection' | 'expand_selection') => {
    const view = viewRef.current;
    if (!view || !selectionMenu.open || aiRewriting) return;
    const { from, to, text } = selectionMenu;
    setAiRewriting(true);
    try {
      const res = await api.aiNoteAction({ noteId, action, selectedText: text });
      const replacement = action === 'expand_selection' ? `${text}\n\n${res.reply}` : res.reply;
      view.dispatch({
        changes: { from, to, insert: replacement },
        selection: { anchor: from, head: from + replacement.length },
      });
      setSelectionMenu((prev) => ({ ...prev, open: false }));
      onStatusToast?.(
        `${action === 'rewrite_selection' ? 'AI 已润色替换选中内容' : 'AI 已在下方补充扩写'}${
          res.fallbackUsed && res.model ? `（已自动切至 ${res.model}）` : ''
        }`
      );
      view.focus();
    } catch (err) {
      onStatusToast?.(err instanceof Error ? err.message : 'AI 处理失败');
    } finally {
      setAiRewriting(false);
    }
  };

  const toolbarButtons = [
    { icon: Heading1, title: '一级标题', onClick: () => insertLinePrefix('# ') },
    { icon: Heading2, title: '二级标题', onClick: () => insertLinePrefix('## ') },
    { icon: Bold, title: '加粗 (Ctrl+B)', onClick: () => wrapSelection('**', '**', '加粗文本') },
    { icon: Italic, title: '斜体 (Ctrl+I)', onClick: () => wrapSelection('*', '*', '斜体文本') },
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
    { icon: Sigma, title: '数学公式', onClick: () => insertSnippet('\n$$\nE = mc^2\n$$\n') },
    {
      icon: GitBranch,
      title: 'Mermaid 流程图',
      onClick: () =>
        insertSnippet('\n```mermaid\nflowchart LR\n    A[想法] --> B[卡片]\n```\n'),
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
    <div className={`flex flex-col h-full min-h-0 ${livePreview ? 'kb-live-editor' : ''}`}>
      {/* Slim Formatting Bar */}
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/40 shrink-0">
        <div className="flex items-center gap-0.5 overflow-x-auto">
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
            title="上传图片（支持 Ctrl+V 粘贴或拖拽）"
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
        <span className="hidden lg:inline text-[11px] text-[var(--text-muted)] shrink-0">
          输入 <kbd className="px-1 py-0.2 rounded bg-[var(--bg-muted)]">/</kbd> 插入模块 ·{' '}
          <kbd className="px-1 py-0.2 rounded bg-[var(--bg-muted)]">[[</kbd> 双链
        </span>
      </div>

      {/* Main Writing Canvas */}
      <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
        {headerSlot && (
          <div
            className={
              livePreview
                ? 'w-full max-w-[800px] mx-auto px-6 md:px-10 pt-5 pb-1 shrink-0'
                : 'px-4 pt-3 shrink-0'
            }
          >
            {headerSlot}
          </div>
        )}

        <div
          ref={hostRef}
          className={`relative flex-1 min-h-0 overflow-hidden ${
            livePreview ? 'w-full max-w-[800px] mx-auto px-4 md:px-8' : 'px-2 py-2'
          }`}
        >
          {/* Floating Selection Bubble Toolbar */}
          {selectionMenu.open && (
            <div
              style={{ top: selectionMenu.top, left: selectionMenu.left }}
              onMouseDown={(e) => e.preventDefault()}
              className="absolute z-40 flex items-center gap-0.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] shadow-xl px-1.5 py-1"
            >
              <button
                type="button"
                title="加粗"
                onClick={() => wrapRange(selectionMenu.from, selectionMenu.to, '**', '**')}
                className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Bold className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="斜体"
                onClick={() => wrapRange(selectionMenu.from, selectionMenu.to, '*', '*')}
                className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Italic className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="删除线"
                onClick={() => wrapRange(selectionMenu.from, selectionMenu.to, '~~', '~~')}
                className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Strikethrough className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="行内代码"
                onClick={() => wrapRange(selectionMenu.from, selectionMenu.to, '`', '`')}
                className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Code2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="转为双向链接"
                onClick={() => wrapRange(selectionMenu.from, selectionMenu.to, '[[', ']]')}
                className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--accent)] cursor-pointer"
              >
                <Link2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="转为超链接"
                onClick={() => wrapRange(selectionMenu.from, selectionMenu.to, '[', '](https://)')}
                className="p-1.5 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Link className="w-3.5 h-3.5" />
              </button>
              <div className="w-px h-4 bg-[var(--border-subtle)] mx-0.5" />
              <button
                type="button"
                disabled={aiRewriting}
                onClick={() => void handleSelectionAi('rewrite_selection')}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-violet-600 dark:text-violet-400 hover:bg-violet-500/10 cursor-pointer disabled:opacity-50"
              >
                {aiRewriting ? <Loader2 className="w-3 h-3 animate-spin" /> : <Wand2 className="w-3 h-3" />}
                <span>润色</span>
              </button>
              <button
                type="button"
                disabled={aiRewriting}
                onClick={() => void handleSelectionAi('expand_selection')}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-violet-600 dark:text-violet-400 hover:bg-violet-500/10 cursor-pointer disabled:opacity-50"
              >
                <Sparkles className="w-3 h-3" />
                <span>扩写</span>
              </button>
            </div>
          )}

          {/* [[ WikiLink Autocomplete Popup */}
          {suggest.open && filteredWikiNotes.length > 0 && (
            <div
              style={{ top: suggest.top, left: suggest.left }}
              className="absolute z-40 w-72 max-h-64 overflow-y-auto rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] shadow-xl p-1.5"
            >
              <div className="px-2 py-1 text-[11px] font-medium text-[var(--text-muted)] flex items-center justify-between">
                <span>链接到笔记</span>
                <span>↑↓ · Enter</span>
              </div>
              {filteredWikiNotes.map((n, idx) => (
                <button
                  key={n.id}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    applyWikiSuggestion(n);
                  }}
                  className={`w-full text-left px-2.5 py-1.5 rounded-lg flex flex-col gap-0.5 transition-colors cursor-pointer ${
                    idx === activeWikiIdx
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

          {/* / Slash Command Menu */}
          {slashMenu.open && filteredSlashItems.length > 0 && (
            <div
              style={{ top: slashMenu.top, left: slashMenu.left }}
              className="absolute z-40 w-64 max-h-72 overflow-y-auto rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] shadow-xl p-1.5"
            >
              <div className="px-2 py-1 text-[11px] font-medium text-[var(--text-muted)] flex items-center justify-between">
                <span>快捷插入模块</span>
                <span>↑↓ · Enter</span>
              </div>
              {filteredSlashItems.map((item, idx) => {
                const Icon = item.Icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      applySlashItem(item);
                    }}
                    className={`w-full text-left px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      idx === activeSlashIdx
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'hover:bg-[var(--bg-hover)] text-[var(--text-primary)]'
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
