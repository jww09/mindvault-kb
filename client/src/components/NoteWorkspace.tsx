import React, { useEffect, useRef, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Columns2,
  Copy,
  Download,
  Eye,
  FolderInput,
  Hash,
  Link2,
  ListTree,
  Loader2,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  PanelRightClose,
  PanelRightOpen,
  PenLine,
  Pin,
  Plus,
  Save,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { EditorLayout, NoteDetail, NoteSummary } from '../types';
import { api } from '../api';
import { formatFolderDisplayName } from '../spaces';
import { MarkdownEditor } from './MarkdownEditor';
import { WysiwygEditor } from './WysiwygEditor';
import { MarkdownPreview } from './MarkdownPreview';
import { CharacterAvatar } from './CharacterAvatar';
import {
  LAW_ROOM_BREAKDOWN_TEMPLATE,
  ZORO_THREE_SWORD_TEMPLATE,
  formatMarkdownWithSanji,
} from './CrewAbilitiesModal';

interface NoteTab {
  id: string;
  title: string;
}

interface NoteWorkspaceProps {
  note: NoteDetail;
  notes: NoteSummary[];
  openTabs: NoteTab[];
  canGoBack: boolean;
  canGoForward: boolean;
  focusMode: boolean;
  isDark: boolean;
  layout: EditorLayout;
  onChangeLayout: (layout: EditorLayout) => void;
  onToggleFocusMode: () => void;
  onGoBack: () => void;
  onGoForward: () => void;
  onCloseTab: (id: string) => void;
  onNoteUpdated: (updated: NoteDetail) => void;
  onOpenNote: (id: string) => void;
  onOpenWikiLink: (target: string) => void;
  onSelectTag: (tag: string) => void;
  onOpenRenameModal: () => void;
  onDuplicateNote: (id: string) => void;
  onDeleteNote: (id: string) => void;
  onPromoteIssueToSkill?: (issueId: string) => void;
  projectsList?: string[];
  onToast: (msg: string) => void;
}

const STATUS_OPTIONS = [
  { value: 'seed', label: '🧭 筹备/萌芽', badge: 'bg-amber-500/12 text-amber-700 dark:text-amber-300' },
  { value: 'growing', label: '⛵ 进行/攻坚', badge: 'bg-sky-500/12 text-sky-700 dark:text-sky-300' },
  { value: 'evergreen', label: '🏆 完成/常青', badge: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300' },
  { value: 'archived', label: '📦 归档', badge: 'bg-gray-500/12 text-gray-500' },
];

const TYPE_OPTIONS = [
  { value: 'project', label: '🗺️ 航路项目' },
  { value: 'issue', label: '⚔️ 悬赏问题' },
  { value: 'skill', label: '🍇 技能沉淀' },
  { value: 'daily', label: '⚓ 航海日志' },
  { value: 'fleeting', label: '🐚 电话虫速记' },
  { value: 'permanent', label: '💎 历史正文' },
  { value: 'resource', label: '📚 手册资源' },
  { value: 'area', label: '🧭 长期领域' },
  { value: 'moc', label: '🗺️ 索引' },
  { value: 'note', label: '📝 笔记' },
];

export const NoteWorkspace: React.FC<NoteWorkspaceProps> = ({
  note,
  notes,
  openTabs,
  canGoBack,
  canGoForward,
  focusMode,
  isDark,
  layout,
  onChangeLayout,
  onToggleFocusMode,
  onGoBack,
  onGoForward,
  onCloseTab,
  onNoteUpdated,
  onOpenNote,
  onOpenWikiLink,
  onSelectTag,
  onOpenRenameModal,
  onDuplicateNote,
  onDeleteNote,
  onPromoteIssueToSkill,
  projectsList = [],
  onToast,
}) => {
  const [bodyDraft, setBodyDraft] = useState(note.body);
  const [inlineTitle, setInlineTitle] = useState(note.title);
  const [saveState, setSaveState] = useState<'saved' | 'dirty' | 'saving'>('saved');
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<'links' | 'ai'>('links');
  const [addingTag, setAddingTag] = useState(false);
  const [newTagInput, setNewTagInput] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);

  // AI Copilot state for current note
  const [aiBusy, setAiBusy] = useState(false);
  const [aiActionResult, setAiActionResult] = useState<{ action: string; text: string } | null>(null);
  const [aiInput, setAiInput] = useState('');
  const [aiMessages, setAiMessages] = useState<Array<{ role: 'user' | 'assistant'; content: string }>>([]);

  const editorScrollRef = useRef<HTMLElement | null>(null);
  const previewScrollRef = useRef<HTMLDivElement | null>(null);
  const syncingScrollRef = useRef(false);
  const saveTimerRef = useRef<number | null>(null);
  const latestNoteRef = useRef(note);
  latestNoteRef.current = note;

  useEffect(() => {
    setBodyDraft(note.body);
    setInlineTitle(note.title);
    setSaveState('saved');
    setMenuOpen(false);
    setAiActionResult(null);
    setAiMessages([]);
  }, [note.id]);

  useEffect(() => {
    setInlineTitle(note.title);
  }, [note.title]);

  useEffect(() => {
    if (saveState === 'saved' && note.body !== bodyDraft) {
      setBodyDraft(note.body);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note.body]);

  const persistBody = async (nextBody: string, fmPatch?: Record<string, unknown>) => {
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    setSaveState('saving');
    try {
      const target = latestNoteRef.current;
      const updated = await api.updateNote({
        id: target.id,
        frontmatter: {
          ...target.frontmatter,
          ...(fmPatch || {}),
        },
        body: nextBody,
      });
      onNoteUpdated(updated);
      setSaveState('saved');
    } catch (err) {
      setSaveState('dirty');
      onToast(err instanceof Error ? err.message : '保存失败');
    }
  };

  const handleBodyChange = (next: string) => {
    setBodyDraft(next);
    setSaveState('dirty');
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      void persistBody(next);
    }, 600);
  };

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, []);

  const commitInlineTitle = async () => {
    const trimmed = inlineTitle.trim();
    if (!trimmed || trimmed === note.title) {
      setInlineTitle(note.title);
      return;
    }
    try {
      if (saveState === 'dirty') {
        await persistBody(bodyDraft);
      }
      const res = await api.renameNote({ id: note.id, newTitle: trimmed });
      onNoteUpdated(res.note);
      if (res.updatedLinksCount > 0) {
        onToast(`已重命名为「${trimmed}」，并更新 ${res.updatedLinksCount} 处双向链接`);
      } else {
        onToast(`已重命名为「${trimmed}」`);
      }
    } catch (err) {
      setInlineTitle(note.title);
      onToast(err instanceof Error ? err.message : '重命名失败');
    }
  };

  // Proportional scroll sync in split view
  useEffect(() => {
    if (layout !== 'split') return;
    const editorEl = editorScrollRef.current;
    const previewEl = previewScrollRef.current;
    if (!editorEl || !previewEl) return;

    const handleEditorScroll = () => {
      if (syncingScrollRef.current) return;
      syncingScrollRef.current = true;
      const maxEd = editorEl.scrollHeight - editorEl.clientHeight;
      const maxPr = previewEl.scrollHeight - previewEl.clientHeight;
      if (maxEd > 0 && maxPr > 0) {
        previewEl.scrollTop = (editorEl.scrollTop / maxEd) * maxPr;
      }
      requestAnimationFrame(() => {
        syncingScrollRef.current = false;
      });
    };

    const handlePreviewScroll = () => {
      if (syncingScrollRef.current) return;
      syncingScrollRef.current = true;
      const maxEd = editorEl.scrollHeight - editorEl.clientHeight;
      const maxPr = previewEl.scrollHeight - previewEl.clientHeight;
      if (maxEd > 0 && maxPr > 0) {
        editorEl.scrollTop = (previewEl.scrollTop / maxPr) * maxEd;
      }
      requestAnimationFrame(() => {
        syncingScrollRef.current = false;
      });
    };

    editorEl.addEventListener('scroll', handleEditorScroll);
    previewEl.addEventListener('scroll', handlePreviewScroll);
    return () => {
      editorEl.removeEventListener('scroll', handleEditorScroll);
      previewEl.removeEventListener('scroll', handlePreviewScroll);
    };
  }, [layout, note.id]);

  const handleFrontmatterUpdate = async (patch: Record<string, unknown>) => {
    await persistBody(bodyDraft, patch);
  };

  const handleAddTag = async (e: React.FormEvent) => {
    e.preventDefault();
    const tag = newTagInput.trim().replace(/^#/, '');
    if (!tag) {
      setAddingTag(false);
      return;
    }
    const existingFmTags = Array.isArray(note.frontmatter?.tags)
      ? note.frontmatter.tags.map(String)
      : [];
    if (!existingFmTags.includes(tag)) {
      await handleFrontmatterUpdate({ tags: [...existingFmTags, tag] });
    }
    setNewTagInput('');
    setAddingTag(false);
  };

  const handleRemoveTag = async (tag: string) => {
    const existingFmTags = Array.isArray(note.frontmatter?.tags)
      ? note.frontmatter.tags.map(String)
      : [];
    if (existingFmTags.includes(tag)) {
      await handleFrontmatterUpdate({ tags: existingFmTags.filter((t) => t !== tag) });
    } else {
      onToast('该标签来自正文中的 #标签，可在正文编辑删除');
    }
  };

  const handleExportSingleMd = () => {
    const blob = new Blob([note.rawContent], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = note.fileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleArchiveNote = async () => {
    try {
      const res = await api.renameNote({
        id: note.id,
        newFolder: '06-Archives-归档库',
      });
      const updated = await api.updateNote({
        id: res.note.id,
        frontmatter: { ...res.note.frontmatter, status: 'archived' },
        body: res.note.body,
      });
      onNoteUpdated(updated);
      onToast('已归档到 归档库');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '归档失败');
    }
  };

  const handleConvertUnlinkedMention = async (sourceId: string) => {
    try {
      await api.linkMention(sourceId, note.title);
      const fresh = await api.getNote(note.id);
      onNoteUpdated(fresh);
      onToast('已成功转为 [[双向链接]]');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '转换失败');
    }
  };

  const runAiAction = async (action: 'summarize' | 'suggest' | 'polish' | 'flashcards') => {
    setAiBusy(true);
    try {
      if (saveState === 'dirty') {
        await persistBody(bodyDraft);
      }
      const res = await api.aiNoteAction({ noteId: note.id, action });
      setAiActionResult({ action, text: res.reply });
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'AI 分析失败');
    } finally {
      setAiBusy(false);
    }
  };

  const sendNoteChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = aiInput.trim();
    if (!q || aiBusy) return;
    const nextMsgs = [...aiMessages, { role: 'user' as const, content: q }];
    setAiMessages(nextMsgs);
    setAiInput('');
    setAiBusy(true);
    try {
      let streamed = '';
      setAiMessages([...nextMsgs, { role: 'assistant', content: '' }]);
      await api.aiChatStream(
        { messages: nextMsgs, currentNoteId: note.id, scope: 'note' },
        {
          onDelta: (delta) => {
            streamed += delta;
            setAiMessages([...nextMsgs, { role: 'assistant', content: streamed }]);
          },
          onError: (err) => onToast(err),
        }
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'AI 对话失败');
    } finally {
      setAiBusy(false);
    }
  };

  const scrollToHeading = (slug: string) => {
    const el = document.getElementById(slug);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else if (layout === 'live') {
      onChangeLayout('read');
    }
  };

  const currentStatusObj =
    STATUS_OPTIONS.find((s) => s.value === note.status) || STATUS_OPTIONS[0];

  const notionPageHeader = (
    <div className="space-y-2.5 pb-3 border-b border-[var(--border-subtle)]/70">
      <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
        <span>{note.folder ? formatFolderDisplayName(note.folder) : '根目录'}</span>
        <span>·</span>
        <span>{note.charCount} 字</span>
        {note.taskStats.total > 0 && (
          <>
            <span>·</span>
            <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="w-3 h-3" />
              {note.taskStats.done}/{note.taskStats.total}
            </span>
          </>
        )}
        <span>·</span>
        <span>更新于 {note.updated || note.mtimeIso.slice(0, 10)}</span>
      </div>

      <input
        value={inlineTitle}
        onChange={(e) => setInlineTitle(e.target.value)}
        onBlur={() => void commitInlineTitle()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            void commitInlineTitle();
            (e.target as HTMLInputElement).blur();
          } else if (e.key === 'Escape') {
            setInlineTitle(note.title);
          }
        }}
        placeholder="输入笔记标题..."
        className="w-full bg-transparent text-2xl sm:text-[26px] font-bold tracking-tight text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
      />

      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <select
          value={note.type || 'note'}
          onChange={(e) => void handleFrontmatterUpdate({ type: e.target.value })}
          aria-label="笔记类型"
          className="px-2 py-0.5 rounded-full bg-[var(--bg-muted)] text-[var(--text-secondary)] border border-[var(--border-subtle)] cursor-pointer focus:outline-none"
        >
          {TYPE_OPTIONS.map((t) => (
            <option key={t.value} value={t.value} className="bg-[var(--bg-elevated)] text-[var(--text-primary)]">
              {t.label}
            </option>
          ))}
        </select>

        <select
          value={note.status}
          onChange={(e) => void handleFrontmatterUpdate({ status: e.target.value })}
          aria-label="笔记成熟度状态"
          className={`px-2 py-0.5 rounded-full font-medium cursor-pointer focus:outline-none ${currentStatusObj.badge}`}
        >
          {STATUS_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value} className="bg-[var(--bg-elevated)] text-[var(--text-primary)]">
              {opt.label}
            </option>
          ))}
        </select>

        {/* Project / Issue Priority */}
        {(note.type === 'issue' || note.type === 'project' || note.topCategory === '07-Issues-悬赏问题' || note.topCategory === '01-Projects-当前项目') && (
          <select
            value={note.priority || 'P2'}
            onChange={(e) => void handleFrontmatterUpdate({ priority: e.target.value })}
            aria-label="悬赏优先级"
            className="px-2 py-0.5 rounded-full bg-red-500/10 text-red-700 dark:text-red-300 border border-red-500/25 font-semibold cursor-pointer focus:outline-none"
          >
            <option value="P0">P0 极危 (10亿฿)</option>
            <option value="P1">P1 高危 (3亿฿)</option>
            <option value="P2">P2 中危 (1亿฿)</option>
            <option value="P3">P3 低危 (3000万฿)</option>
          </select>
        )}

        {/* Issue Status + Project Link + Promote to Skill */}
        {(note.type === 'issue' || note.topCategory === '07-Issues-悬赏问题') && (
          <>
            <select
              value={note.issueStatus || 'open'}
              onChange={(e) => void handleFrontmatterUpdate({ issueStatus: e.target.value })}
              aria-label="问题处理状态"
              className="px-2 py-0.5 rounded-full bg-[var(--bg-muted)] text-[var(--text-primary)] border border-[var(--border-subtle)] cursor-pointer focus:outline-none"
            >
              <option value="open">待排查</option>
              <option value="investigating">攻坚中</option>
              <option value="resolved">已捕获</option>
              <option value="archived">已沉淀</option>
            </select>

            <input
              list="mv-projects-datalist"
              defaultValue={note.project || ''}
              onBlur={(e) => {
                const v = e.target.value.trim();
                if (v !== (note.project || '')) {
                  void handleFrontmatterUpdate({ project: v || undefined });
                }
              }}
              placeholder="关联项目..."
              className="w-28 px-2 py-0.5 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)] focus:outline-none focus:border-[var(--accent)]"
            />
            <datalist id="mv-projects-datalist">
              {projectsList.map((p) => (
                <option key={p} value={p} />
              ))}
            </datalist>

            {onPromoteIssueToSkill && (
              <button
                type="button"
                onClick={() => onPromoteIssueToSkill(note.id)}
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-violet-500/15 text-violet-700 dark:text-violet-300 border border-violet-500/30 font-medium cursor-pointer hover:opacity-85"
              >
                <Sparkles className="w-3 h-3" />
                <span>沉淀为技能</span>
              </button>
            )}
          </>
        )}

        {/* Project Due Date */}
        {(note.type === 'project' || note.topCategory === '01-Projects-当前项目') && (
          <input
            type="date"
            value={note.due || ''}
            onChange={(e) => void handleFrontmatterUpdate({ due: e.target.value || undefined })}
            title="项目目标截止日期"
            className="px-2 py-0.5 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)] focus:outline-none"
          />
        )}

        {/* Skill Haki Level */}
        {(note.type === 'skill' || note.topCategory === '08-Skills-技能沉淀') && (
          <select
            value={note.skillLevel || 'buso'}
            onChange={(e) => void handleFrontmatterUpdate({ skillLevel: e.target.value })}
            aria-label="霸气熟练度"
            className="px-2 py-0.5 rounded-full bg-violet-500/12 text-violet-700 dark:text-violet-300 border border-violet-500/30 font-semibold cursor-pointer focus:outline-none"
          >
            <option value="kenbun">见闻色 · 入门</option>
            <option value="buso">武装色 · 熟练</option>
            <option value="haoshoku">霸王色 · 精通</option>
          </select>
        )}

        {note.tags.map((tag) => (
          <span
            key={tag}
            className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-full bg-[var(--bg-muted)] text-[var(--text-secondary)] border border-[var(--border-subtle)]"
          >
            <button
              type="button"
              onClick={() => onSelectTag(tag)}
              className="hover:text-[var(--accent)] flex items-center gap-0.5 cursor-pointer"
            >
              <Hash className="w-3 h-3 opacity-60" />
              <span>{tag}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleRemoveTag(tag)}
              className="p-0.5 rounded-full hover:bg-[var(--bg-hover)] text-[var(--text-muted)] cursor-pointer"
              title="移除标签"
            >
              <X className="w-2.5 h-2.5" />
            </button>
          </span>
        ))}

        {addingTag ? (
          <form onSubmit={handleAddTag} className="inline-flex items-center">
            <input
              autoFocus
              value={newTagInput}
              onChange={(e) => setNewTagInput(e.target.value)}
              onBlur={() => setAddingTag(false)}
              placeholder="输入标签回车"
              className="w-28 px-2 py-0.5 rounded-full text-xs border border-[var(--accent)] bg-[var(--bg-elevated)] focus:outline-none"
            />
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setAddingTag(true)}
            className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full border border-dashed border-[var(--border-strong)] text-[var(--text-muted)] hover:text-[var(--accent)] hover:border-[var(--accent)] cursor-pointer"
          >
            <Plus className="w-3 h-3" />
            <span>标签</span>
          </button>
        )}

        {/* Character Ability Quick Actions (Real Markdown tools!) */}
        <span className="h-3.5 w-px bg-[var(--border-subtle)] mx-0.5 hidden sm:inline-block" />
        <button
          type="button"
          onClick={() => {
            const next = `${bodyDraft.trimEnd()}${ZORO_THREE_SWORD_TEMPLATE}`;
            setBodyDraft(next);
            void persistBody(next);
            onToast('⚔️ 已插入索隆「三刀流排查清单」');
          }}
          title="索隆 · 三刀流：插入结构化问题排查清单"
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-emerald-600 text-[var(--text-secondary)] cursor-pointer"
        >
          <CharacterAvatar characterId="zoro" size="xs" ring={false} className="!w-4 !h-4" />
          <span>三刀排查</span>
        </button>
        <button
          type="button"
          onClick={() => {
            const next = `${bodyDraft.trimEnd()}${LAW_ROOM_BREAKDOWN_TEMPLATE}`;
            setBodyDraft(next);
            void persistBody(next);
            onToast('✂️ 已插入罗「ROOM 手术拆解模板」');
          }}
          title="特拉法尔加·罗 · ROOM：将大问题拆解为原子子任务"
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-amber-500 text-[var(--text-secondary)] cursor-pointer"
        >
          <CharacterAvatar characterId="law" size="xs" ring={false} className="!w-4 !h-4" />
          <span>ROOM 拆解</span>
        </button>
        <button
          type="button"
          onClick={() => {
            const formatted = formatMarkdownWithSanji(bodyDraft);
            if (formatted === bodyDraft) {
              onToast('🍳 山治已检验：当前排版火候刚好，无需改动');
              return;
            }
            setBodyDraft(formatted);
            void persistBody(formatted);
            onToast('🍳 山治排版料理完成：已规整标题、列表与多余空行');
          }}
          title="山治 · 排版料理：自动清理多余空行、修复标题空格与列表格式"
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-amber-600 text-[var(--text-secondary)] cursor-pointer"
        >
          <CharacterAvatar characterId="sanji" size="xs" ring={false} className="!w-4 !h-4" />
          <span>山治排版</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Clean Top Bar: Back/Forward + Tabs + Mode + Focus */}
      <header className="h-11 px-3 border-b border-[var(--border-subtle)] bg-[var(--bg-app)] flex items-center justify-between gap-2 shrink-0">
        {/* Left: Back/Forward + Open Tabs */}
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              disabled={!canGoBack}
              onClick={onGoBack}
              title="后退上一篇 (Alt+←)"
              className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-30 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!canGoForward}
              onClick={onGoForward}
              title="前进下一篇 (Alt+→)"
              className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-30 cursor-pointer"
            >
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Compact Open Note Tabs */}
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar min-w-0">
            {openTabs.map((tab) => {
              const active = tab.id === note.id;
              return (
                <div
                  key={tab.id}
                  className={`group flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-lg text-xs max-w-[170px] shrink-0 transition-colors ${
                    active
                      ? 'bg-[var(--bg-muted)] text-[var(--text-primary)] font-medium border border-[var(--border-subtle)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onOpenNote(tab.id)}
                    className="truncate text-left cursor-pointer"
                  >
                    {tab.title}
                  </button>
                  {openTabs.length > 1 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onCloseTab(tab.id);
                      }}
                      className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-[var(--bg-elevated)] cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className={`hidden sm:inline-block text-[11px] px-2 py-0.5 rounded-full ${
              saveState === 'saved'
                ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10'
                : saveState === 'saving'
                  ? 'text-blue-600 dark:text-blue-400 bg-blue-500/10'
                  : 'text-amber-600 dark:text-amber-400 bg-amber-500/10'
            }`}
          >
            {saveState === 'saved' ? '已保存' : saveState === 'saving' ? '保存中...' : '未保存'}
          </span>

          {saveState === 'dirty' && (
            <button
              type="button"
              onClick={() => void persistBody(bodyDraft)}
              title="立即保存 (Ctrl+S)"
              className="p-1.5 rounded-lg bg-[var(--accent)] text-white hover:opacity-90 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Layout Mode Switcher */}
          <div className="flex items-center p-0.5 rounded-lg bg-[var(--bg-muted)] border border-[var(--border-subtle)] text-xs">
            <button
              type="button"
              onClick={() => onChangeLayout('live')}
              title="所见即所得舒适写作"
              className={`flex items-center gap-1 px-2 py-1 rounded-md cursor-pointer ${
                layout === 'live'
                  ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-2xs font-medium'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <PenLine className="w-3.5 h-3.5" />
              <span className="hidden md:inline">写作</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeLayout('split')}
              title="双栏源码对照"
              className={`flex items-center gap-1 px-2 py-1 rounded-md cursor-pointer ${
                layout === 'split'
                  ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-2xs font-medium'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Columns2 className="w-3.5 h-3.5" />
              <span className="hidden md:inline">双栏</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeLayout('read')}
              title="纯阅读视图"
              className={`flex items-center gap-1 px-2 py-1 rounded-md cursor-pointer ${
                layout === 'read'
                  ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-2xs font-medium'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span className="hidden md:inline">阅读</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onToggleFocusMode}
            title={focusMode ? '退出专注写作' : '沉浸专注写作（隐藏边栏）'}
            className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
              focusMode
                ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            {focusMode ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => void handleFrontmatterUpdate({ pinned: !note.pinned })}
            title={note.pinned ? '取消置顶' : '置顶此笔记'}
            className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
              note.pinned
                ? 'text-amber-500 bg-amber-500/10'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <Pin className="w-4 h-4" />
          </button>

          {/* More Actions Menu */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              title="更多操作"
              className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>
            {menuOpen && (
              <div
                onMouseLeave={() => setMenuOpen(false)}
                className="absolute right-0 mt-1 w-44 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] shadow-xl p-1 z-40 text-xs"
              >
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenRenameModal();
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer text-left"
                >
                  <FolderInput className="w-3.5 h-3.5" />
                  <span>重命名 / 移动目录</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onDuplicateNote(note.id);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer text-left"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>创建副本</span>
                </button>
                {note.folder !== '06-Archives-归档库' && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      void handleArchiveNote();
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer text-left"
                  >
                    <Archive className="w-3.5 h-3.5" />
                    <span>归档到 归档库</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    handleExportSingleMd();
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer text-left"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>导出为 .md</span>
                </button>
                <div className="my-1 h-px bg-[var(--border-subtle)]" />
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onDeleteNote(note.id);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-rose-500/10 text-rose-500 cursor-pointer text-left"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>移至回收站</span>
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setInspectorOpen((o) => !o)}
            title={inspectorOpen ? '收起右侧信息栏' : '展开大纲、双链与 AI 助手'}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs cursor-pointer transition-colors ${
              inspectorOpen
                ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            {inspectorOpen ? <PanelRightClose className="w-4 h-4" /> : <PanelRightOpen className="w-4 h-4" />}
            <span className="hidden lg:inline">
              大纲·双链{(note.backlinks.length + note.outgoingLinks.length) > 0 ? ` (${note.backlinks.length + note.outgoingLinks.length})` : ''}
            </span>
          </button>
        </div>
      </header>

      {/* Main Editor + Preview + Right Inspector */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <div className="flex-1 min-w-0 flex overflow-hidden">
          {layout === 'live' && (
            <div className="min-w-0 h-full w-full overflow-hidden">
              <WysiwygEditor
                noteId={note.id}
                value={bodyDraft}
                onChange={handleBodyChange}
                onSaveShortcut={() => void persistBody(bodyDraft)}
                onOpenWikiLink={onOpenWikiLink}
                isDark={isDark}
                notes={notes}
                onStatusToast={onToast}
                headerSlot={notionPageHeader}
              />
            </div>
          )}

          {layout === 'split' && (
            <div className="min-w-0 h-full w-1/2 overflow-hidden border-r border-[var(--border-subtle)]">
              <MarkdownEditor
                noteId={note.id}
                value={bodyDraft}
                onChange={handleBodyChange}
                onSaveShortcut={() => void persistBody(bodyDraft)}
                onOpenWikiLink={onOpenWikiLink}
                isDark={isDark}
                livePreview={false}
                notes={notes}
                onStatusToast={onToast}
                scrollRef={editorScrollRef}
                headerSlot={notionPageHeader}
              />
            </div>
          )}

          {layout !== 'live' && (
            <div
              ref={previewScrollRef}
              className={`min-w-0 h-full overflow-y-auto px-6 py-6 md:px-10 ${
                layout === 'split' ? 'w-1/2' : 'w-full'
              }`}
            >
              <div className={layout === 'read' ? 'max-w-[780px] mx-auto pb-20 space-y-5' : 'pb-20'}>
                {layout === 'read' && notionPageHeader}
                <MarkdownPreview
                  content={bodyDraft}
                  isDark={isDark}
                  notes={notes}
                  onOpenWikiLink={onOpenWikiLink}
                  onSelectTag={onSelectTag}
                  onToggleTask={(nextBody) => {
                    setBodyDraft(nextBody);
                    void persistBody(nextBody);
                  }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Right Inspector Panel (Toggleable) */}
        {inspectorOpen && (
          <aside className="w-[300px] shrink-0 h-full border-l border-[var(--border-subtle)] bg-[var(--bg-sidebar)] flex flex-col">
            <div className="p-2 border-b border-[var(--border-subtle)] shrink-0">
              <div className="grid grid-cols-2 p-0.5 rounded-lg bg-[var(--bg-muted)] text-xs">
                <button
                  type="button"
                  onClick={() => setInspectorTab('links')}
                  className={`flex items-center justify-center gap-1.5 py-1.5 rounded-md font-medium cursor-pointer ${
                    inspectorTab === 'links'
                      ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-2xs'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                  }`}
                >
                  <ListTree className="w-3.5 h-3.5" />
                  <span>大纲与双链</span>
                </button>
                <button
                  type="button"
                  onClick={() => setInspectorTab('ai')}
                  className={`flex items-center justify-center gap-1.5 py-1.5 rounded-md font-medium cursor-pointer ${
                    inspectorTab === 'ai'
                      ? 'bg-[var(--bg-elevated)] text-violet-600 dark:text-violet-400 shadow-2xs'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>AI 副驾驶</span>
                </button>
              </div>
            </div>

            {inspectorTab === 'links' ? (
              <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-5 text-xs">
                {note.linkedIssues && note.linkedIssues.length > 0 && (
                  <section>
                    <div className="font-semibold text-red-600 dark:text-red-400 uppercase tracking-wider text-[11px] mb-2">
                      关联悬赏问题 ({note.linkedIssues.length})
                    </div>
                    <div className="space-y-1.5">
                      {note.linkedIssues.map((iss) => (
                        <button
                          key={iss.id}
                          type="button"
                          onClick={() => onOpenNote(iss.id)}
                          className="w-full text-left p-2 rounded-xl border border-red-500/25 bg-[var(--bg-elevated)] hover:border-red-500/60 flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <span className="truncate font-medium text-[var(--text-primary)]">
                            [{iss.priority}] {iss.title}
                          </span>
                          <span className="text-[10px] text-[var(--text-muted)] shrink-0">
                            {iss.issueStatus === 'resolved' ? '已捕获' : iss.issueStatus === 'investigating' ? '攻坚中' : '待排查'}
                          </span>
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                <section>
                  <div className="font-semibold text-[var(--text-muted)] uppercase tracking-wider text-[11px] mb-2">
                    文档大纲 ({note.headings.length})
                  </div>
                  {note.headings.length > 0 ? (
                    <div className="space-y-1">
                      {note.headings.map((h, i) => (
                        <button
                          key={`${h.slug}-${i}`}
                          type="button"
                          onClick={() => scrollToHeading(h.slug)}
                          style={{ paddingLeft: `${(h.level - 1) * 10 + 6}px` }}
                          className="w-full text-left py-1 pr-2 rounded-md text-[var(--text-secondary)] hover:text-[var(--accent)] hover:bg-[var(--bg-hover)] truncate cursor-pointer"
                        >
                          {h.text}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[var(--text-muted)]">暂无标题大纲</p>
                  )}
                </section>

                <section>
                  <div className="font-semibold text-[var(--text-muted)] uppercase tracking-wider text-[11px] mb-2">
                    反向链接 / 被引用 ({note.backlinks.length})
                  </div>
                  {note.backlinks.length > 0 ? (
                    <div className="space-y-2">
                      {note.backlinks.map((bl, idx) => (
                        <button
                          key={`${bl.sourceId}-${idx}`}
                          type="button"
                          onClick={() => onOpenNote(bl.sourceId)}
                          className="w-full text-left p-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] transition-colors cursor-pointer"
                        >
                          <div className="font-medium text-[var(--text-primary)] flex items-center justify-between gap-1">
                            <span className="truncate">{bl.sourceTitle}</span>
                            <ArrowUpRight className="w-3.5 h-3.5 shrink-0 text-[var(--text-muted)]" />
                          </div>
                          <p className="text-[11px] text-[var(--text-muted)] mt-1 line-clamp-2">
                            {bl.snippet}
                          </p>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[var(--text-muted)]">暂无其它笔记引用当前页面</p>
                  )}
                </section>

                <section>
                  <div className="font-semibold text-[var(--text-muted)] uppercase tracking-wider text-[11px] mb-2">
                    本文出链 ({note.outgoingLinks.length})
                  </div>
                  {note.outgoingLinks.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {note.outgoingLinks.map((ol, idx) => (
                        <button
                          key={`${ol.target}-${idx}`}
                          type="button"
                          onClick={() => onOpenWikiLink(ol.target)}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] cursor-pointer ${
                            ol.resolved
                              ? 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--accent)] hover:border-[var(--accent)]'
                              : 'border-dashed border-rose-500/40 bg-rose-500/5 text-rose-500 hover:bg-rose-500/15'
                          }`}
                        >
                          <Link2 className="w-3 h-3" />
                          <span>{ol.alias || ol.target}</span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[var(--text-muted)]">输入 [[笔记名]] 即可建立双向连接</p>
                  )}
                </section>

                {note.unlinkedMentions.length > 0 && (
                  <section>
                    <div className="font-semibold text-[var(--text-muted)] uppercase tracking-wider text-[11px] mb-2">
                      潜在未链接提及 ({note.unlinkedMentions.length})
                    </div>
                    <div className="space-y-1.5">
                      {note.unlinkedMentions.map((um) => (
                        <div
                          key={um.sourceId}
                          className="p-2 rounded-lg border border-dashed border-[var(--border-subtle)] bg-[var(--bg-elevated)] space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => onOpenNote(um.sourceId)}
                              className="font-medium text-[var(--text-primary)] hover:text-[var(--accent)] truncate cursor-pointer"
                            >
                              {um.sourceTitle}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleConvertUnlinkedMention(um.sourceId)}
                              className="px-1.5 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent)] text-[10px] font-medium shrink-0 cursor-pointer"
                            >
                              转为双链
                            </button>
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)] line-clamp-2">
                            {um.snippet}
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {note.relatedNotes.length > 0 && (
                  <section>
                    <div className="font-semibold text-[var(--text-muted)] uppercase tracking-wider text-[11px] mb-2">
                      同标签关联笔记
                    </div>
                    <div className="space-y-1">
                      {note.relatedNotes.map((rn) => (
                        <button
                          key={rn.id}
                          type="button"
                          onClick={() => onOpenNote(rn.id)}
                          className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-hover)] flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <span className="truncate text-[var(--text-secondary)]">{rn.title}</span>
                          <span className="text-[10px] text-[var(--text-muted)] shrink-0">
                            #{rn.sharedTags[0]}
                          </span>
                        </button>
                      ))}
                    </div>
                  </section>
                )}
              </div>
            ) : (
              /* AI Copilot Tab */
              <div className="flex-1 min-h-0 flex flex-col">
                <div className="p-3 border-b border-[var(--border-subtle)] grid grid-cols-2 gap-1.5 shrink-0">
                  {[
                    { id: 'summarize', label: '提炼摘要' },
                    { id: 'suggest', label: '推荐双链与标签' },
                    { id: 'polish', label: '卡片化润色' },
                    { id: 'flashcards', label: '生成回忆问答卡' },
                  ].map((act) => (
                    <button
                      key={act.id}
                      type="button"
                      disabled={aiBusy}
                      onClick={() =>
                        void runAiAction(act.id as 'summarize' | 'suggest' | 'polish' | 'flashcards')
                      }
                      className="px-2 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-violet-500 text-[11px] font-medium text-[var(--text-primary)] disabled:opacity-50 cursor-pointer text-center"
                    >
                      {act.label}
                    </button>
                  ))}
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3 text-xs">
                  {aiBusy && (
                    <div className="flex items-center gap-2 text-violet-500 py-2">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>AI 正在阅读当前笔记并思考...</span>
                    </div>
                  )}

                  {aiActionResult && (
                    <div className="rounded-xl border border-violet-500/30 bg-[var(--bg-elevated)] p-3 space-y-2">
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-semibold text-violet-600 dark:text-violet-400">
                          AI 分析结果
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              handleBodyChange(`${bodyDraft.trimEnd()}\n\n${aiActionResult.text}\n`);
                              onToast('已追加到笔记末尾');
                            }}
                            className="px-2 py-0.5 rounded bg-[var(--bg-muted)] text-[11px] cursor-pointer"
                          >
                            追加文末
                          </button>
                          {aiActionResult.action === 'polish' && (
                            <button
                              type="button"
                              onClick={() => {
                                handleBodyChange(aiActionResult.text);
                                onToast('已应用润色结果');
                              }}
                              className="px-2 py-0.5 rounded bg-violet-600 text-white text-[11px] cursor-pointer"
                            >
                              替换正文
                            </button>
                          )}
                        </div>
                      </div>
                      <MarkdownPreview
                        content={aiActionResult.text}
                        isDark={isDark}
                        notes={notes}
                        onOpenWikiLink={onOpenWikiLink}
                        onSelectTag={onSelectTag}
                        className="!text-xs"
                      />
                    </div>
                  )}

                  {aiMessages.map((m, idx) => (
                    <div
                      key={idx}
                      className={`p-2.5 rounded-xl ${
                        m.role === 'user'
                          ? 'bg-[var(--accent-soft)] text-[var(--text-primary)] ml-4'
                          : 'bg-[var(--bg-elevated)] border border-[var(--border-subtle)] mr-2'
                      }`}
                    >
                      {m.role === 'user' ? (
                        <div className="whitespace-pre-wrap">{m.content}</div>
                      ) : (
                        <MarkdownPreview
                          content={m.content || '...'}
                          isDark={isDark}
                          notes={notes}
                          onOpenWikiLink={onOpenWikiLink}
                          onSelectTag={onSelectTag}
                          className="!text-xs"
                        />
                      )}
                    </div>
                  ))}
                </div>

                <form
                  onSubmit={sendNoteChat}
                  className="p-2.5 border-t border-[var(--border-subtle)] flex items-center gap-1.5 shrink-0"
                >
                  <input
                    value={aiInput}
                    onChange={(e) => setAiInput(e.target.value)}
                    placeholder="针对这篇笔记提问..."
                    className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs focus:outline-none focus:border-violet-500"
                  />
                  <button
                    type="submit"
                    disabled={aiBusy || !aiInput.trim()}
                    className="p-1.5 rounded-lg bg-violet-600 text-white disabled:opacity-40 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                  </button>
                </form>
              </div>
            )}
          </aside>
        )}
      </div>
    </div>
  );
};
