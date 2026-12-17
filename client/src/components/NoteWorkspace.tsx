import React, { useEffect, useRef, useState } from 'react';
import {
  Archive,
  ArrowUpRight,
  Columns2,
  Download,
  Edit3,
  Eye,
  FolderInput,
  Hash,
  Link2,
  ListTree,
  Loader2,
  PanelRightClose,
  PanelRightOpen,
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
import { MarkdownEditor } from './MarkdownEditor';
import { MarkdownPreview } from './MarkdownPreview';

interface NoteWorkspaceProps {
  note: NoteDetail;
  notes: NoteSummary[];
  isDark: boolean;
  layout: EditorLayout;
  onChangeLayout: (layout: EditorLayout) => void;
  onNoteUpdated: (updated: NoteDetail) => void;
  onOpenNote: (id: string) => void;
  onOpenWikiLink: (target: string) => void;
  onSelectTag: (tag: string) => void;
  onOpenRenameModal: () => void;
  onDeleteNote: (id: string) => void;
  onToast: (msg: string) => void;
}

const STATUS_OPTIONS = [
  { value: 'seed', label: '🌱 萌芽', badge: 'bg-amber-500/12 text-amber-600 dark:text-amber-400' },
  { value: 'growing', label: '🌿 生长', badge: 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400' },
  { value: 'evergreen', label: '🌲 常青', badge: 'bg-teal-500/12 text-teal-600 dark:text-teal-400' },
  { value: 'archived', label: '📦 归档', badge: 'bg-gray-500/12 text-gray-500' },
];

export const NoteWorkspace: React.FC<NoteWorkspaceProps> = ({
  note,
  notes,
  isDark,
  layout,
  onChangeLayout,
  onNoteUpdated,
  onOpenNote,
  onOpenWikiLink,
  onSelectTag,
  onOpenRenameModal,
  onDeleteNote,
  onToast,
}) => {
  const [bodyDraft, setBodyDraft] = useState(note.body);
  const [saveState, setSaveState] = useState<'saved' | 'dirty' | 'saving'>('saved');
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [inspectorTab, setInspectorTab] = useState<'links' | 'ai'>('links');
  const [addingTag, setAddingTag] = useState(false);
  const [newTagInput, setNewTagInput] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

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

  // Reset local draft when opening a different note or when external reload updates body while clean
  useEffect(() => {
    setBodyDraft(note.body);
    setSaveState('saved');
    setConfirmDelete(false);
    setAiActionResult(null);
    setAiMessages([]);
  }, [note.id]);

  // Keep bodyDraft synced if external disk modification happens while not dirty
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
    }, 650);
  };

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, []);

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
      onToast('已归档到 06-Archives-归档库');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '归档失败');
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
      const res = await api.aiChat({
        messages: nextMsgs,
        currentNoteId: note.id,
        scope: 'note',
      });
      setAiMessages([...nextMsgs, { role: 'assistant', content: res.reply }]);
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
    } else if (layout === 'edit') {
      onChangeLayout('split');
    }
  };

  const currentStatusObj =
    STATUS_OPTIONS.find((s) => s.value === note.status) || STATUS_OPTIONS[0];

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Top Action Bar */}
      <header className="h-12 px-4 border-b border-[var(--border-subtle)] bg-[var(--bg-app)] flex items-center justify-between gap-3 shrink-0">
        {/* Left Breadcrumb & Title */}
        <div className="flex items-center gap-2 min-w-0">
          <span className="hidden sm:inline-block text-xs text-[var(--text-muted)] truncate max-w-[180px]">
            {note.folder || '根目录'}
          </span>
          <span className="hidden sm:inline-block text-[var(--text-muted)]">/</span>
          <button
            type="button"
            onClick={onOpenRenameModal}
            title="点击重命名或移动笔记（会自动更新全库双向链接）"
            className="text-sm font-semibold text-[var(--text-primary)] hover:text-[var(--accent)] truncate cursor-pointer text-left"
          >
            {note.title}
          </button>

          <span
            className={`text-[11px] px-2 py-0.5 rounded-full shrink-0 ${
              saveState === 'saved'
                ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10'
                : saveState === 'saving'
                  ? 'text-blue-600 dark:text-blue-400 bg-blue-500/10'
                  : 'text-amber-600 dark:text-amber-400 bg-amber-500/10'
            }`}
          >
            {saveState === 'saved' ? '已保存' : saveState === 'saving' ? '保存中...' : '未保存'}
          </span>
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-1.5 shrink-0">
          {/* Layout Switcher */}
          <div className="flex items-center p-0.5 rounded-lg bg-[var(--bg-muted)] border border-[var(--border-subtle)] text-xs">
            <button
              type="button"
              onClick={() => onChangeLayout('edit')}
              title="仅编辑"
              className={`flex items-center gap-1 px-2 py-1 rounded-md cursor-pointer ${
                layout === 'edit'
                  ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-2xs font-medium'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span className="hidden md:inline">编辑</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeLayout('split')}
              title="双栏实时预览"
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
              title="专注阅读"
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

          {saveState === 'dirty' && (
            <button
              type="button"
              onClick={() => void persistBody(bodyDraft)}
              title="立即保存 (Ctrl+S)"
              className="p-1.5 rounded-lg bg-[var(--accent)] text-white hover:opacity-90 cursor-pointer"
            >
              <Save className="w-4 h-4" />
            </button>
          )}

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

          <button
            type="button"
            onClick={onOpenRenameModal}
            title="重命名或移动文件夹"
            className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <FolderInput className="w-4 h-4" />
          </button>

          {note.folder !== '06-Archives-归档库' && (
            <button
              type="button"
              onClick={() => void handleArchiveNote()}
              title="归档到 06-Archives"
              className="hidden sm:inline-flex p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <Archive className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            onClick={handleExportSingleMd}
            title="导出为 .md 文件"
            className="hidden sm:inline-flex p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <Download className="w-4 h-4" />
          </button>

          {confirmDelete ? (
            <div className="flex items-center gap-1 bg-rose-500/10 border border-rose-500/30 rounded-lg px-2 py-1">
              <button
                type="button"
                onClick={() => onDeleteNote(note.id)}
                className="text-xs font-medium text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
              >
                确认删除
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                取消
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              title="删除笔记"
              className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            onClick={() => setInspectorOpen((o) => !o)}
            title={inspectorOpen ? '收起右侧信息栏' : '展开大纲、双链与 AI 助手'}
            className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            {inspectorOpen ? (
              <PanelRightClose className="w-4 h-4" />
            ) : (
              <PanelRightOpen className="w-4 h-4" />
            )}
          </button>
        </div>
      </header>

      {/* Metadata Strip (Status + Tags + Stats) */}
      <div className="px-4 py-2 border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/40 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={note.status}
            onChange={(e) => void handleFrontmatterUpdate({ status: e.target.value })}
            aria-label="笔记成熟度状态"
            className={`px-2 py-0.5 rounded-full font-medium border border-transparent cursor-pointer focus:outline-none ${currentStatusObj.badge}`}
          >
            {STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value} className="bg-[var(--bg-elevated)] text-[var(--text-primary)]">
                {opt.label}
              </option>
            ))}
          </select>

          <div className="flex flex-wrap items-center gap-1.5">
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
          </div>
        </div>

        <div className="flex items-center gap-3 text-[11px] text-[var(--text-muted)]">
          <span>{note.charCount} 字</span>
          <span>双向链接 {note.backlinkCount + note.outgoingCount}</span>
          <span>更新于 {note.updated || note.mtimeIso.slice(0, 10)}</span>
        </div>
      </div>

      {/* Main Editor + Preview + Right Inspector */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Editor & Reader Container */}
        <div className="flex-1 min-w-0 flex overflow-hidden">
          {layout !== 'read' && (
            <div
              className={`min-w-0 h-full overflow-hidden ${
                layout === 'split'
                  ? 'w-1/2 border-r border-[var(--border-subtle)]'
                  : 'w-full max-w-4xl mx-auto'
              }`}
            >
              <MarkdownEditor
                noteId={note.id}
                value={bodyDraft}
                onChange={handleBodyChange}
                onSaveShortcut={() => void persistBody(bodyDraft)}
                isDark={isDark}
                notes={notes}
                onStatusToast={onToast}
                scrollRef={editorScrollRef}
              />
            </div>
          )}

          {layout !== 'edit' && (
            <div
              ref={previewScrollRef}
              className={`min-w-0 h-full overflow-y-auto px-6 py-6 md:px-10 ${
                layout === 'split' ? 'w-1/2' : 'w-full'
              }`}
            >
              <div className={layout === 'read' ? 'max-w-3xl mx-auto pb-16' : 'pb-16'}>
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

        {/* Right Inspector Panel */}
        {inspectorOpen && (
          <aside className="w-[310px] shrink-0 h-full border-l border-[var(--border-subtle)] bg-[var(--bg-sidebar)] flex flex-col">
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
                {/* Outline / TOC */}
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

                {/* Backlinks */}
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

                {/* Outgoing Links */}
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
                          title={ol.resolved ? '跳转' : '尚未创建，点击立即新建'}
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

                {/* Unlinked Mentions */}
                {note.unlinkedMentions.length > 0 && (
                  <section>
                    <div className="font-semibold text-[var(--text-muted)] uppercase tracking-wider text-[11px] mb-2">
                      潜在未链接提及 ({note.unlinkedMentions.length})
                    </div>
                    <div className="space-y-1.5">
                      {note.unlinkedMentions.map((um) => (
                        <button
                          key={um.sourceId}
                          type="button"
                          onClick={() => onOpenNote(um.sourceId)}
                          className="w-full text-left p-2 rounded-lg border border-dashed border-[var(--border-subtle)] hover:border-[var(--accent)] cursor-pointer"
                        >
                          <div className="font-medium text-[var(--text-primary)]">{um.sourceTitle}</div>
                          <div className="text-[11px] text-[var(--text-muted)] line-clamp-2 mt-0.5">
                            {um.snippet}
                          </div>
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                {/* Related by tags */}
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
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-violet-600 dark:text-violet-400">
                          AI 分析结果
                        </span>
                        {aiActionResult.action === 'polish' && (
                          <button
                            type="button"
                            onClick={() => {
                              handleBodyChange(aiActionResult.text);
                              onToast('已将润色结果填入编辑区，请确认后保存');
                            }}
                            className="px-2 py-0.5 rounded bg-violet-600 text-white text-[11px] cursor-pointer"
                          >
                            应用到正文
                          </button>
                        )}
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
                          content={m.content}
                          isDark={isDark}
                          notes={notes}
                          onOpenWikiLink={onOpenWikiLink}
                          onSelectTag={onSelectTag}
                          className="!text-xs"
                        />
                      )}
                    </div>
                  ))}

                  {!aiActionResult && aiMessages.length === 0 && !aiBusy && (
                    <p className="text-[var(--text-muted)] leading-relaxed">
                      点击上方按钮一键总结当前笔记、发现关联双链，或在下方直接针对当前笔记提问。
                    </p>
                  )}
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
