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
  History,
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
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type {
  EditorLayout,
  NoteDetail,
  NoteHistoryItem,
  NoteSummary,
  SavedSearchContext,
  SearchJumpTarget,
} from '../types';
import { ApiError, api } from '../api';
import { formatFolderDisplayName } from '../spaces';
import { buildMarkdownWithFrontmatter, splitDuplicateLeadingH1 } from '../utils/noteLabels';
import {
  clearPersistedDraftIfRev,
  forceClearPersistedDraft,
  loadPersistedDraft,
  savePersistedDraft,
} from '../utils/draftStore';
import { toggleTaskLineInMarkdown } from '../utils/markdownPatch';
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
  vaultKey?: string;
  restoreBusy?: boolean;
  notes: NoteSummary[];
  openTabs: NoteTab[];
  canGoBack: boolean;
  canGoForward: boolean;
  focusMode: boolean;
  isDark: boolean;
  layout: EditorLayout;
  jumpTarget?: SearchJumpTarget | null;
  lastSearchContext?: SavedSearchContext | null;
  onReturnToSearch?: () => void;
  onChangeLayout: (layout: EditorLayout) => void;
  onToggleFocusMode: () => void;
  onGoBack: () => void;
  onGoForward: () => void;
  onCloseTab: (id: string) => void;
  onNoteUpdated: (updated: NoteDetail) => void;
  onNotePersisted?: (updated: NoteDetail) => void;
  onOpenNote: (id: string) => void;
  onOpenWikiLink: (target: string) => void;
  onSelectTag: (tag: string) => void;
  onOpenRenameModal: () => void;
  onDuplicateNote: (id: string) => void;
  onDeleteNote: (id: string) => void;
  onPromoteIssueToSkill?: (issueId: string) => void;
  onDirtyChange?: (dirty: boolean) => void;
  onSavingChange?: (saving: boolean) => void;
  saveControllerRef?: React.MutableRefObject<(() => Promise<{ ok: boolean; error?: string }>) | null>;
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
  vaultKey = 'default',
  restoreBusy = false,
  notes,
  openTabs,
  canGoBack,
  canGoForward,
  focusMode,
  isDark,
  layout,
  jumpTarget,
  lastSearchContext,
  onReturnToSearch,
  onChangeLayout,
  onToggleFocusMode,
  onGoBack,
  onGoForward,
  onCloseTab,
  onNoteUpdated,
  onNotePersisted,
  onOpenNote,
  onOpenWikiLink,
  onSelectTag,
  onOpenRenameModal,
  onDuplicateNote,
  onDeleteNote,
  onPromoteIssueToSkill,
  onDirtyChange,
  onSavingChange,
  saveControllerRef,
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
  const [aiActionResult, setAiActionResult] = useState<{
    action: string;
    text: string;
    mode?: string;
    sourceLabel?: string | null;
    version?: string | null;
    model?: string;
    requestedModel?: string | null;
    reportedModel?: string | null;
    fallbackUsed?: boolean;
    fallbackReason?: string;
  } | null>(null);
  const [aiInput, setAiInput] = useState('');
  const [aiMessages, setAiMessages] = useState<
    Array<{
      role: 'user' | 'assistant';
      content: string;
      mode?: string;
      sourceLabel?: string | null;
      version?: string | null;
      model?: string;
      requestedModel?: string | null;
      reportedModel?: string | null;
      fallbackUsed?: boolean;
      fallbackReason?: string;
      interrupted?: boolean;
    }>
  >([]);
  const aiTokenRef = useRef(0);
  const aiAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      aiTokenRef.current += 1;
      aiAbortRef.current?.abort();
      aiAbortRef.current = null;
    };
  }, []);

  // Undo preview for automated formatting / template insertion & local Version History
  const [pendingUndoBody, setPendingUndoBody] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyItems, setHistoryItems] = useState<NoteHistoryItem[]>([]);
  const [historyBaseHash, setHistoryBaseHash] = useState<string>('');
  const [historyPreview, setHistoryPreview] = useState<{ versionId: string; content: string } | null>(null);
  const [conflictState, setConflictState] = useState<{ diskNote: NoteDetail; diskHash: string } | null>(null);
  const [deletedExternally, setDeletedExternally] = useState(false);
  const [draftStorageWarn, setDraftStorageWarn] = useState<string | null>(null);
  const [showConflictDiff, setShowConflictDiff] = useState(false);
  const [pendingRecoveredDraft, setPendingRecoveredDraft] = useState<{
    body: string;
    savedAt: string;
    baseMismatch: boolean;
  } | null>(null);

  const editorScrollRef = useRef<HTMLElement | null>(null);
  const previewScrollRef = useRef<HTMLDivElement | null>(null);
  const syncingScrollRef = useRef(false);
  const saveTimerRef = useRef<number | null>(null);
  const latestNoteRef = useRef(note);
  latestNoteRef.current = note;
  const loadedHashRef = useRef<Map<string, string>>(new Map());
  const revByNoteRef = useRef<Map<string, number>>(new Map());
  const bodyDraftRef = useRef(bodyDraft);
  bodyDraftRef.current = bodyDraft;
  const saveStateRef = useRef(saveState);
  saveStateRef.current = saveState;
  const vaultKeyRef = useRef(vaultKey);
  vaultKeyRef.current = vaultKey;
  const onNotePersistedRef = useRef(onNotePersisted);
  onNotePersistedRef.current = onNotePersisted;
  const onNoteUpdatedRef = useRef(onNoteUpdated);
  onNoteUpdatedRef.current = onNoteUpdated;
  const restoreInvalidatedRef = useRef(false);
  const unmountedRef = useRef(false);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
    };
  }, []);

  useEffect(() => {
    if (restoreBusy) {
      restoreInvalidatedRef.current = true;
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    } else {
      // Restore was aborted/failed without remounting: allow editing & saving again on this instance
      restoreInvalidatedRef.current = false;
    }
  }, [restoreBusy]);

  useEffect(() => {
    onDirtyChange?.(saveState === 'dirty');
    onSavingChange?.(saveState === 'saving');
    return () => {
      if (restoreInvalidatedRef.current) {
        onDirtyChange?.(false);
        onSavingChange?.(false);
      }
    };
  }, [saveState, onDirtyChange, onSavingChange]);

  useEffect(() => {
    if (!saveControllerRef) return;
    saveControllerRef.current = async () => {
      if (restoreInvalidatedRef.current) return { ok: false, error: '当前编辑会话已失效' };
      const ok = await persistBody(bodyDraftRef.current);
      return ok ? { ok: true } : { ok: false, error: '保存笔记失败，请检查顶部冲突或网络提示' };
    };
    return () => {
      saveControllerRef.current = null;
    };
  });

  const bumpNoteRev = (id: string) => {
    const next = (revByNoteRef.current.get(id) || 0) + 1;
    revByNoteRef.current.set(id, next);
    return next;
  };

  useEffect(() => {
    const prevId = latestNoteRef.current.id;
    // Flush any unsaved draft cleanly when switching notes or unmounting (NEVER flush during/after backup restore!)
    return () => {
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      if (restoreInvalidatedRef.current) return;
      if (saveStateRef.current === 'dirty') {
        const unsavedBody = bodyDraftRef.current;
        const rev = revByNoteRef.current.get(prevId) || 1;
        const baseHash = loadedHashRef.current.get(prevId);
        if (!baseHash) {
          onToast('上一篇笔记缺少版本依据，草稿已保留在本地存储');
          return;
        }
        const saveDraftRes = savePersistedDraft(vaultKeyRef.current, prevId, { body: unsavedBody, baseHash, rev });
        if (!saveDraftRes.ok) {
          onToast('浏览器本地草稿存储失败（空间不足或已禁用），请尽快复制正文备份');
        }
        void api
          .updateNote({ id: prevId, body: unsavedBody, expectedHash: baseHash })
          .then((updated) => {
            if (updated.rawHash) loadedHashRef.current.set(prevId, updated.rawHash);
            clearPersistedDraftIfRev(vaultKeyRef.current, prevId, rev);
            // P0-2 Fix: ALWAYS notify parent so overview/todo counts update even after unmounting NoteWorkspace!
            if (onNotePersistedRef.current) onNotePersistedRef.current(updated);
            else onNoteUpdatedRef.current(updated);
          })
          .catch((err) => {
            const msg =
              err instanceof ApiError && err.conflict
                ? '上一篇笔记存在外部修改冲突，本地草稿已持久化保留'
                : '上一篇笔记保存失败，本地草稿已持久化保留';
            onToast(msg);
          });
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note.id]);

  useEffect(() => {
    if (note.rawHash) loadedHashRef.current.set(note.id, note.rawHash);
    setConflictState(null);
    setDeletedExternally(false);
    setDraftStorageWarn(null);
    setShowConflictDiff(false);
    const persisted = loadPersistedDraft(vaultKey, note.id);
    if (persisted && persisted.body !== note.body) {
      const baseMismatch = Boolean(persisted.baseHash && note.rawHash && persisted.baseHash !== note.rawHash);
      setPendingRecoveredDraft({ body: persisted.body, savedAt: persisted.savedAt, baseMismatch });
    } else {
      if (persisted) forceClearPersistedDraft(vaultKey, note.id);
      setPendingRecoveredDraft(null);
    }
    setBodyDraft(note.body);
    setSaveState('saved');
    setInlineTitle(note.title);
    setMenuOpen(false);
    aiTokenRef.current += 1;
    aiAbortRef.current?.abort();
    aiAbortRef.current = null;
    setAiBusy(false);
    setAiActionResult(null);
    setAiMessages([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note.id]);

  useEffect(() => {
    setInlineTitle(note.title);
  }, [note.title]);

  useEffect(() => {
    if (saveState === 'saved' && note.body !== bodyDraft) {
      setBodyDraft(note.body);
      if (note.rawHash) loadedHashRef.current.set(note.id, note.rawHash);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note.body]);

  const persistBody = async (
    nextBody: string,
    fmPatch?: Record<string, unknown>,
    opts?: { overrideExpectedHash?: string; rawContentOverride?: string }
  ): Promise<boolean> => {
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const target = latestNoteRef.current;
    const targetId = target.id;
    if (restoreInvalidatedRef.current) return false;
    const myRev = revByNoteRef.current.get(targetId) || bumpNoteRev(targetId);
    const expectedHash = opts?.overrideExpectedHash ?? loadedHashRef.current.get(targetId) ?? '';

    setSaveState('saving');
    try {
      const payload =
        typeof opts?.rawContentOverride === 'string'
          ? {
              id: targetId,
              rawContent: opts.rawContentOverride,
              expectedHash,
            }
          : {
              id: targetId,
              frontmatter: {
                ...target.frontmatter,
                ...(fmPatch || {}),
              },
              body: nextBody,
              expectedHash,
            };
      const updated = await api.updateNote(payload);
      // Ignore stale responses if this edit session was invalidated by backup restore!
      if (restoreInvalidatedRef.current) return false;
      if (updated.rawHash) loadedHashRef.current.set(targetId, updated.rawHash);
      clearPersistedDraftIfRev(vaultKeyRef.current, targetId, myRev);
      if (onNotePersistedRef.current) onNotePersistedRef.current(updated);
      else onNoteUpdated(updated);

      const currentRev = revByNoteRef.current.get(targetId) || 0;
      if (!unmountedRef.current && latestNoteRef.current.id === targetId && myRev >= currentRev) {
        setConflictState(null);
        setDeletedExternally(false);
        setShowConflictDiff(false);
        setPendingRecoveredDraft(null);
        setSaveState('saved');
      }
      return true;
    } catch (err) {
      if (restoreInvalidatedRef.current) return false;
      const ds = savePersistedDraft(vaultKeyRef.current, targetId, {
        body: nextBody,
        baseHash: loadedHashRef.current.get(targetId),
        rev: myRev,
      });
      if (!ds.ok && latestNoteRef.current.id === targetId) {
        setDraftStorageWarn(
          ds.reason === 'quota'
            ? '浏览器本地存储空间已满，未保存草稿未能持久化！'
            : '浏览器已禁用本地存储，刷新页面将丢失当前草稿！'
        );
      }
      if (latestNoteRef.current.id === targetId) {
        setSaveState('dirty');
      }
      if (err instanceof ApiError && err.deletedExternally) {
        if (latestNoteRef.current.id === targetId) setDeletedExternally(true);
        onToast('原文件已被外部删除或移动，未重建原路径（可点击「另存为新笔记」）');
        return false;
      }
      if (err instanceof ApiError && err.conflict && err.diskNote) {
        if (latestNoteRef.current.id === targetId) {
          setConflictState({ diskNote: err.diskNote, diskHash: err.diskHash || '' });
        }
        onToast('检测到外部修改冲突，已保留双方内容（请处理顶部冲突提示）');
        return false;
      }
      onToast(err instanceof Error ? err.message : '保存失败，请确认草稿状态');
      return false;
    }
  };

  const handleBodyChange = (next: string) => {
    const id = latestNoteRef.current.id;
    const rev = bumpNoteRev(id);
    setBodyDraft(next);
    setSaveState('dirty');
    const ds = savePersistedDraft(vaultKeyRef.current, id, {
      body: next,
      baseHash: loadedHashRef.current.get(id),
      rev,
    });
    if (!ds.ok) {
      setDraftStorageWarn(
        ds.reason === 'quota'
          ? '浏览器本地存储空间已满，未保存草稿未能持久化！'
          : '浏览器已禁用本地存储，刷新页面可能丢失草稿！'
      );
    } else if (draftStorageWarn) {
      setDraftStorageWarn(null);
    }
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      void persistBody(next);
    }, 600);
  };

  const handleSurgicalTaskToggle = (idx: number) => {
    const target = latestNoteRef.current;
    // Patch rawContent directly when possible so original YAML (no unwanted `updated:`), EOL, and `~~~` stay untouched!
    const raw = target.rawContent || '';
    const fmMatch = raw.match(/^(---\r?\n[\s\S]*?\r?\n---\r?\n)/);
    const fmPrefix = fmMatch ? fmMatch[1] : '';
    const bodyForPatch = saveStateRef.current === 'saved' && fmMatch ? raw.slice(fmPrefix.length) : bodyDraftRef.current;
    const patchedBody = toggleTaskLineInMarkdown(bodyForPatch, idx);
    if (patchedBody === null) return;
    bumpNoteRev(target.id);
    setBodyDraft(patchedBody);
    if (saveStateRef.current === 'saved') {
      void persistBody(patchedBody, undefined, { rawContentOverride: `${fmPrefix}${patchedBody}` });
    } else {
      void persistBody(patchedBody);
    }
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
      const res = await api.renameNote({
        id: note.id,
        newTitle: trimmed,
        expectedHash: loadedHashRef.current.get(note.id) || note.rawHash,
      });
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
    if (saveStateRef.current === 'saved') {
      try {
        const target = latestNoteRef.current;
        const updated = await api.patchNoteMetadata({
          id: target.id,
          patch,
          expectedHash: loadedHashRef.current.get(target.id),
        });
        if (updated.rawHash) loadedHashRef.current.set(target.id, updated.rawHash);
        if (onNotePersistedRef.current) onNotePersistedRef.current(updated);
        else onNoteUpdated(updated);
      } catch (err) {
        if (err instanceof ApiError && err.conflict && err.diskNote) {
          setConflictState({ diskNote: err.diskNote, diskHash: err.diskHash || '' });
        }
        onToast(err instanceof Error ? err.message : '更新属性失败');
      }
      return;
    }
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
        expectedHash: loadedHashRef.current.get(note.id) || note.rawHash,
      });
      const updated = await api.patchNoteMetadata({
        id: res.note.id,
        patch: { status: 'archived' },
        expectedHash: res.note.rawHash,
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
    aiTokenRef.current += 1;
    const token = aiTokenRef.current;
    aiAbortRef.current?.abort();
    const controller = new AbortController();
    aiAbortRef.current = controller;
    setAiBusy(true);
    try {
      if (saveState === 'dirty') {
        await persistBody(bodyDraft);
      }
      if (token !== aiTokenRef.current) return;
      const res = await api.aiNoteAction({ noteId: note.id, action }, { signal: controller.signal });
      if (token !== aiTokenRef.current) return;
      setAiActionResult({
        action,
        text: res.reply,
        mode: res.mode,
        sourceLabel: res.sourceLabel ?? null,
        version: res.version ?? null,
        model: res.model,
        requestedModel: res.requestedModel ?? null,
        reportedModel: res.reportedModel !== undefined ? res.reportedModel : undefined,
        fallbackUsed: res.fallbackUsed,
        fallbackReason: res.fallbackReason,
      });
      if (res.fallbackUsed && res.model) {
        onToast(`原模型暂不可用，已自动切换至 ${res.model}`);
      }
    } catch (err) {
      if (token !== aiTokenRef.current) return;
      if (err instanceof DOMException && err.name === 'AbortError') return;
      onToast(err instanceof Error ? err.message : 'AI 分析失败');
    } finally {
      if (token === aiTokenRef.current) {
        aiAbortRef.current = null;
        setAiBusy(false);
      }
    }
  };

  const sendNoteChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = aiInput.trim();
    if (!q || aiBusy) return;
    aiTokenRef.current += 1;
    const token = aiTokenRef.current;
    aiAbortRef.current?.abort();
    const controller = new AbortController();
    aiAbortRef.current = controller;
    const nextMsgs = [...aiMessages, { role: 'user' as const, content: q }];
    setAiMessages(nextMsgs);
    setAiInput('');
    setAiBusy(true);
    try {
      let streamed = '';
      let fallbackMeta: {
        mode?: string;
        sourceLabel?: string | null;
        version?: string | null;
        model?: string;
        requestedModel?: string | null;
        reportedModel?: string | null;
        fallbackUsed?: boolean;
        fallbackReason?: string;
        interrupted?: boolean;
      } = {};
      setAiMessages([...nextMsgs, { role: 'assistant', content: '' }]);
      await api.aiChatStream(
        {
          messages: nextMsgs.map((m) => ({ role: m.role, content: m.content })),
          currentNoteId: note.id,
          scope: 'note',
        },
        {
          onFallback: ({ requestedModel, model, reason }) => {
            if (token !== aiTokenRef.current) return;
            fallbackMeta = { model, requestedModel, fallbackUsed: true, fallbackReason: reason };
            setAiMessages([...nextMsgs, { role: 'assistant', content: streamed, ...fallbackMeta }]);
          },
          onDelta: (delta) => {
            if (token !== aiTokenRef.current) return;
            streamed += delta;
            setAiMessages([...nextMsgs, { role: 'assistant', content: streamed, ...fallbackMeta }]);
          },
          onDone: (mode, model, meta) => {
            if (token !== aiTokenRef.current) return;
            fallbackMeta = {
              ...fallbackMeta,
              mode: mode || fallbackMeta.mode,
              sourceLabel: meta?.sourceLabel ?? fallbackMeta.sourceLabel,
              version: meta?.version ?? fallbackMeta.version,
              model: model || fallbackMeta.model,
              requestedModel: meta?.requestedModel ?? fallbackMeta.requestedModel,
              reportedModel: meta?.reportedModel !== undefined ? meta.reportedModel : fallbackMeta.reportedModel,
              ...(meta?.fallbackUsed
                ? {
                    fallbackUsed: true,
                    fallbackReason: meta.fallbackReason || fallbackMeta.fallbackReason,
                  }
                : {}),
              ...(meta?.interrupted ? { interrupted: true } : {}),
            };
            setAiMessages([...nextMsgs, { role: 'assistant', content: streamed, ...fallbackMeta }]);
          },
          onError: (err, extra) => {
            if (token !== aiTokenRef.current) return;
            const partial = extra?.partialText || streamed;
            setAiMessages([
              ...nextMsgs,
              {
                role: 'assistant',
                content: partial ? `${partial}\n\n> ⚠️ ${err}` : `请求失败：${err}`,
                ...fallbackMeta,
                interrupted: Boolean(partial),
              },
            ]);
            onToast(err);
          },
        },
        { signal: controller.signal }
      );
    } catch (err) {
      if (token !== aiTokenRef.current) return;
      if (err instanceof DOMException && err.name === 'AbortError') return;
      const errMsg = err instanceof Error ? err.message : 'AI 对话失败';
      setAiMessages([...nextMsgs, { role: 'assistant', content: `请求失败：${errMsg}` }]);
      onToast(errMsg);
    } finally {
      if (token === aiTokenRef.current) {
        aiAbortRef.current = null;
        setAiBusy(false);
      }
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

  // Single source of truth: explicit frontmatter `type` always wins over folder fallback
  const effectiveType = note.effectiveType || note.type || 'note';
  const isProjectType = effectiveType === 'project';
  const isIssueType = effectiveType === 'issue';
  const isSkillType = effectiveType === 'skill' || effectiveType === 'resource';

  const openHistoryModal = async () => {
    setHistoryOpen(true);
    setHistoryPreview(null);
    setHistoryBaseHash(loadedHashRef.current.get(note.id) || note.rawHash || '');
    try {
      const res = await api.listNoteHistory(note.id);
      setHistoryItems(res.items);
    } catch {
      setHistoryItems([]);
    }
  };

  const titleDupCount = notes.filter((n) => n.title === note.title).length;

  const notionPageHeader = (
    <div className="space-y-2.5 pb-3 border-b border-[var(--border-subtle)]/70">
      <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
        <span>{note.folder ? formatFolderDisplayName(note.folder) : '根目录'}</span>
        <span>·</span>
        <span
          title={
            note.typeSource === 'folder'
              ? '当前未在 frontmatter 指定 type，系统按目录推导分类'
              : '当前按文档自身属性中的 type 归类'
          }
          className="px-1.5 py-0.5 rounded bg-[var(--bg-muted)] text-[10px]"
        >
          {note.typeSource === 'folder' ? '按目录归类' : '按文档类型归类'}
        </span>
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
        {note.archived && (
          <span className="px-1.5 py-0.5 rounded bg-slate-500/15 text-slate-600 dark:text-slate-300 text-[10px]">
            已归档
          </span>
        )}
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

        {/* Project / Issue Priority (ONLY shown on Project or Issue, never on plain/area notes!) */}
        {(isIssueType || isProjectType) && (
          <select
            value={note.priority || 'P2'}
            onChange={(e) => void handleFrontmatterUpdate({ priority: e.target.value })}
            aria-label="优先级"
            className="px-2 py-0.5 rounded-full bg-red-500/10 text-red-700 dark:text-red-300 border border-red-500/25 font-semibold cursor-pointer focus:outline-none"
          >
            <option value="P0">P0 紧急</option>
            <option value="P1">P1 高</option>
            <option value="P2">P2 中</option>
            <option value="P3">P3 低</option>
          </select>
        )}

        {/* Issue Status + Project Link + Device/Env + Verified + Promote to SOP */}
        {isIssueType && (
          <>
            <select
              value={note.issueStatus || 'open'}
              onChange={(e) => void handleFrontmatterUpdate({ issueStatus: e.target.value })}
              aria-label="问题处理状态"
              className="px-2 py-0.5 rounded-full bg-[var(--bg-muted)] text-[var(--text-primary)] border border-[var(--border-subtle)] cursor-pointer focus:outline-none"
            >
              <option value="open">待排查</option>
              <option value="investigating">排查中</option>
              <option value="verifying">待验证</option>
              <option value="resolved">已解决</option>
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

            <input
              defaultValue={note.device || ''}
              onBlur={(e) => {
                const v = e.target.value.trim();
                if (v !== (note.device || '')) void handleFrontmatterUpdate({ device: v || undefined });
              }}
              placeholder="设备/环境..."
              title="关联设备或运行环境"
              className="w-24 px-2 py-0.5 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)] focus:outline-none focus:border-[var(--accent)]"
            />

            <select
              value={note.verifiedStatus || 'unverified'}
              onChange={(e) =>
                void handleFrontmatterUpdate({
                  verifiedStatus: e.target.value,
                  verifiedAt: e.target.value !== 'unverified' ? new Date().toISOString().slice(0, 10) : undefined,
                })
              }
              aria-label="技术验证状态"
              className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 cursor-pointer focus:outline-none"
            >
              <option value="unverified">未验证</option>
              <option value="offline">离线已验证</option>
              <option value="hardware">实机已验证</option>
              <option value="outdated">可能过期</option>
            </select>

            {onPromoteIssueToSkill && (
              <button
                type="button"
                onClick={() => onPromoteIssueToSkill(note.id)}
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-violet-500/15 text-violet-700 dark:text-violet-300 border border-violet-500/30 font-medium cursor-pointer hover:opacity-85"
              >
                <Sparkles className="w-3 h-3" />
                <span>生成 SOP</span>
              </button>
            )}
          </>
        )}

        {/* Project Due Date + Blocked Toggle + Next Action */}
        {isProjectType && (
          <>
            <input
              type="date"
              value={note.due || ''}
              onChange={(e) => void handleFrontmatterUpdate({ due: e.target.value || undefined })}
              title="项目目标截止日期"
              className="px-2 py-0.5 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)] focus:outline-none"
            />
            <input
              defaultValue={note.nextAction || ''}
              onBlur={(e) => {
                const v = e.target.value.trim();
                if (v !== (note.nextAction || '')) void handleFrontmatterUpdate({ nextAction: v || undefined });
              }}
              placeholder="下一步行动..."
              className="w-36 px-2 py-0.5 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)] focus:outline-none focus:border-[var(--accent)]"
            />
            <button
              type="button"
              onClick={() => void handleFrontmatterUpdate({ blocked: !note.blocked })}
              className={`px-2 py-0.5 rounded-full border cursor-pointer font-medium ${
                note.blocked
                  ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/35'
                  : 'bg-[var(--bg-elevated)] text-[var(--text-muted)] border-[var(--border-subtle)]'
              }`}
              title="标记当前是否阻塞（不会丢失原阶段）"
            >
              {note.blocked ? '⛔ 已阻塞' : '标记阻塞'}
            </button>
          </>
        )}

        {/* Skill Haki Level & Verification Status */}
        {isSkillType && (
          <>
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
            <select
              value={note.verifiedStatus || 'unverified'}
              onChange={(e) =>
                void handleFrontmatterUpdate({
                  verifiedStatus: e.target.value,
                  verifiedAt: e.target.value !== 'unverified' ? new Date().toISOString().slice(0, 10) : undefined,
                })
              }
              aria-label="验证状态"
              className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 cursor-pointer focus:outline-none"
            >
              <option value="unverified">未验证</option>
              <option value="offline">离线已验证</option>
              <option value="hardware">实机已验证</option>
              <option value="outdated">可能过期</option>
            </select>
          </>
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

        {/* P2: Surface context-relevant helpers cleanly per note type */}
        {(isIssueType || isProjectType || bodyDraft.trim().length > 0) && (
          <span className="h-3.5 w-px bg-[var(--border-subtle)] mx-0.5 hidden sm:inline-block" />
        )}
        {isIssueType && (
          <button
            type="button"
            onClick={() => {
              setPendingUndoBody(bodyDraft);
              const next = `${bodyDraft.trimEnd()}${ZORO_THREE_SWORD_TEMPLATE}`;
              setBodyDraft(next);
              void persistBody(next);
              onToast('已插入排查清单（索隆三刀流），可随时一键撤销');
            }}
            title="索隆 · 三刀流：插入结构化问题排查清单"
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-emerald-600 text-[var(--text-secondary)] cursor-pointer"
          >
            <CharacterAvatar characterId="zoro" size="xs" ring={false} className="!w-4 !h-4" />
            <span>排查清单</span>
          </button>
        )}
        {isProjectType && (
          <button
            type="button"
            onClick={() => {
              setPendingUndoBody(bodyDraft);
              const next = `${bodyDraft.trimEnd()}${LAW_ROOM_BREAKDOWN_TEMPLATE}`;
              setBodyDraft(next);
              void persistBody(next);
              onToast('已插入任务拆分模板（罗 ROOM），可随时一键撤销');
            }}
            title="特拉法尔加·罗 · ROOM：将大问题拆解为原子子任务"
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-amber-500 text-[var(--text-secondary)] cursor-pointer"
          >
            <CharacterAvatar characterId="law" size="xs" ring={false} className="!w-4 !h-4" />
            <span>拆分任务</span>
          </button>
        )}
        {bodyDraft.trim().length > 0 && (
          <button
            type="button"
            onClick={() => {
              const formatted = formatMarkdownWithSanji(bodyDraft);
              if (formatted === bodyDraft) {
                onToast('当前排版已非常规整，无需调整');
                return;
              }
              setPendingUndoBody(bodyDraft);
              setBodyDraft(formatted);
              void persistBody(formatted);
              onToast('已规整 Markdown 排版（山治料理），不满意可点右侧「撤销改动」');
            }}
            title="山治 · 排版料理：自动清理多余空行、修复标题空格与列表格式"
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-amber-600 text-[var(--text-secondary)] cursor-pointer"
          >
            <CharacterAvatar characterId="sanji" size="xs" ring={false} className="!w-4 !h-4" />
            <span>规整排版</span>
          </button>
        )}
        {pendingUndoBody !== null && (
          <button
            type="button"
            onClick={() => {
              const restore = pendingUndoBody;
              setPendingUndoBody(null);
              setBodyDraft(restore);
              void persistBody(restore);
              onToast('已撤销刚才的模板/排版改动');
            }}
            className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/35 font-semibold cursor-pointer"
          >
            ↩ 撤销改动
          </button>
        )}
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
              const dup = openTabs.filter((t) => t.title === tab.title).length > 1 || (tab.id === note.id && titleDupCount > 1);
              return (
                <div
                  key={tab.id}
                  title={tab.id}
                  className={`group flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-lg text-xs max-w-[190px] shrink-0 transition-colors ${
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
                    {dup ? `${tab.title} (${tab.id.split('/')[0] || '根'})` : tab.title}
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
          {lastSearchContext && onReturnToSearch && (
            <button
              type="button"
              onClick={onReturnToSearch}
              title={`返回刚才的搜索：「${lastSearchContext.query || '全部'}」`}
              className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] hover:border-[var(--accent)] text-[11px] text-[var(--text-secondary)] cursor-pointer"
            >
              <span>↩ 返回搜索</span>
            </button>
          )}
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

          <button
            type="button"
            onClick={() => void openHistoryModal()}
            title="查看历史版本与一键恢复"
            className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <History className="w-3.5 h-3.5" />
          </button>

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

      {/* Draft Persistence Failure Warning (P1) */}
      {draftStorageWarn && (
        <div className="px-4 py-2 border-b border-orange-500/40 bg-orange-500/10 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
          <span className="font-medium text-orange-800 dark:text-orange-300">{draftStorageWarn}</span>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard
                ?.writeText(bodyDraft)
                .then(() => onToast('已复制当前正文到剪贴板'))
                .catch(() => onToast('请手动全选复制当前正文'));
            }}
            className="px-2.5 py-0.5 rounded-lg bg-orange-600 text-white font-semibold cursor-pointer"
          >
            复制当前草稿
          </button>
        </div>
      )}

      {/* External Delete / Move Banner (P0-2) */}
      {deletedExternally && (
        <div className="px-4 py-2 border-b border-rose-500/40 bg-rose-500/10 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
          <span className="font-semibold text-rose-700 dark:text-rose-300">
            原文件已被外部删除或移动，系统未静默重建原路径。
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                void (async () => {
                  try {
                    const fm = { ...note.frontmatter, title: `${note.title}-恢复草稿` };
                    const created = await api.createNote({
                      folder: note.folder,
                      title: `${note.title}-恢复草稿`,
                      frontmatter: fm,
                      content: buildMarkdownWithFrontmatter(fm, bodyDraft),
                    });
                    forceClearPersistedDraft(vaultKey, note.id);
                    setDeletedExternally(false);
                    onNoteUpdated(created);
                    onToast(`已另存为新笔记：${created.title}`);
                  } catch (err) {
                    onToast(err instanceof Error ? err.message : '另存新笔记失败');
                  }
                })();
              }}
              className="px-2.5 py-0.5 rounded-lg bg-rose-600 text-white font-semibold cursor-pointer"
            >
              另存为新笔记
            </button>
          </div>
        </div>
      )}

      {/* Persistent Draft Recovery Banner (5.1) */}
      {pendingRecoveredDraft && !conflictState && (
        <div className="px-4 py-2 border-b border-amber-500/35 bg-amber-500/10 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
          <span className="text-amber-800 dark:text-amber-300">
            检测到本地草稿（{pendingRecoveredDraft.savedAt.slice(0, 19).replace('T', ' ')}）
            {pendingRecoveredDraft.baseMismatch
              ? '，注意：该草稿基于旧版本或其他同名文件，请先核对再恢复。'
              : '，与当前磁盘内容不同。'}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setBodyDraft(pendingRecoveredDraft.body);
                bumpNoteRev(note.id);
                setSaveState('dirty');
                setPendingRecoveredDraft(null);
              }}
              className="px-2.5 py-0.5 rounded-lg bg-[var(--accent)] text-white font-semibold cursor-pointer"
            >
              恢复草稿
            </button>
            <button
              type="button"
              onClick={() => {
                forceClearPersistedDraft(vaultKey, note.id);
                setPendingRecoveredDraft(null);
              }}
              className="px-2.5 py-0.5 rounded-lg border border-amber-500/35 text-[var(--text-secondary)] cursor-pointer"
            >
              丢弃草稿
            </button>
          </div>
        </div>
      )}

      {/* External Edit Conflict Banner (5.2) */}
      {conflictState && (
        <div className="px-4 py-2.5 border-b border-rose-500/40 bg-rose-500/10 space-y-2 text-xs shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-rose-700 dark:text-rose-300">
              检测到外部修改冲突：磁盘文件已被其他程序或标签页更新，未覆盖磁盘。
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowConflictDiff((v) => !v)}
                className="px-2.5 py-0.5 rounded-lg border border-rose-500/35 bg-[var(--bg-elevated)] cursor-pointer"
              >
                {showConflictDiff ? '收起差异' : '对比差异'}
              </button>
              <button
                type="button"
                onClick={() => {
                  void (async () => {
                    try {
                      const fm = { ...note.frontmatter, title: `${note.title}-冲突副本` };
                      const copy = await api.createNote({
                        folder: note.folder,
                        title: `${note.title}-冲突副本`,
                        frontmatter: fm,
                        content: buildMarkdownWithFrontmatter(fm, bodyDraft),
                      });
                      forceClearPersistedDraft(vaultKey, note.id);
                      setConflictState(null);
                      onToast(`已将本地草稿另存为：${copy.title}`);
                    } catch (err) {
                      onToast(err instanceof Error ? err.message : '另存副本失败');
                    }
                  })();
                }}
                className="px-2.5 py-0.5 rounded-lg border border-rose-500/35 bg-[var(--bg-elevated)] cursor-pointer"
              >
                另存为副本
              </button>
              <button
                type="button"
                onClick={() => {
                  if (conflictState.diskNote.rawHash) {
                    loadedHashRef.current.set(note.id, conflictState.diskNote.rawHash);
                  }
                  forceClearPersistedDraft(vaultKey, note.id);
                  setBodyDraft(conflictState.diskNote.body);
                  setSaveState('saved');
                  setConflictState(null);
                  setShowConflictDiff(false);
                  onNoteUpdated(conflictState.diskNote);
                }}
                className="px-2.5 py-0.5 rounded-lg border border-rose-500/35 bg-[var(--bg-elevated)] cursor-pointer"
              >
                加载磁盘版
              </button>
              <button
                type="button"
                onClick={() =>
                  void persistBody(bodyDraft, undefined, {
                    overrideExpectedHash: conflictState.diskHash,
                  })
                }
                className="px-2.5 py-0.5 rounded-lg bg-rose-600 text-white font-semibold cursor-pointer"
              >
                覆盖磁盘（留存快照）
              </button>
            </div>
          </div>
          {showConflictDiff && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-48 overflow-auto">
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2">
                <div className="font-semibold text-[11px] mb-1 text-[var(--accent)]">我的本地草稿</div>
                <pre className="text-[11px] font-mono whitespace-pre-wrap">{bodyDraft}</pre>
              </div>
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2">
                <div className="font-semibold text-[11px] mb-1 text-emerald-600">磁盘当前版本</div>
                <pre className="text-[11px] font-mono whitespace-pre-wrap">{conflictState.diskNote.body}</pre>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Main Editor + Preview + Right Inspector */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <div className="flex-1 min-w-0 flex overflow-hidden">
          {layout === 'live' && (
            <div className="min-w-0 h-full w-full overflow-hidden">
              <WysiwygEditor
                noteId={note.id}
                title={note.title}
                value={bodyDraft}
                jumpTarget={jumpTarget}
                onChange={handleBodyChange}
                onToggleTaskIndex={handleSurgicalTaskToggle}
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
                  content={splitDuplicateLeadingH1(bodyDraft, note.title).displayBody}
                  highlightQuery={jumpTarget?.noteId === note.id ? jumpTarget.query : undefined}
                  jumpToken={jumpTarget?.noteId === note.id ? jumpTarget.token : undefined}
                  isDark={isDark}
                  notes={notes}
                  onOpenWikiLink={onOpenWikiLink}
                  onSelectTag={onSelectTag}
                  onToggleTask={(nextBody) => {
                    const prefix = splitDuplicateLeadingH1(bodyDraft, note.title).prefix;
                    const merged = prefix ? `${prefix}${nextBody}` : nextBody;
                    setBodyDraft(merged);
                    void persistBody(merged);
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
                      {aiActionResult.fallbackUsed && aiActionResult.model && (
                        <div className="rounded-lg border border-amber-500/30 bg-amber-500/8 px-2 py-1 text-[10.5px] text-amber-700 dark:text-amber-300">
                          已从 {aiActionResult.requestedModel || '原模型'} 自动切换至 <strong>{aiActionResult.model}</strong>
                          {aiActionResult.fallbackReason ? `（${aiActionResult.fallbackReason}）` : ''}
                        </div>
                      )}
                      {aiActionResult.mode === 'codex-app-server' && (aiActionResult.sourceLabel || aiActionResult.requestedModel || aiActionResult.reportedModel !== undefined) && (
                        <div className="flex flex-wrap gap-x-2.5 gap-y-0.5 text-[10px] text-[var(--text-muted)]">
                          {aiActionResult.sourceLabel && <span>{aiActionResult.sourceLabel}{aiActionResult.version ? ` (${aiActionResult.version})` : ''}</span>}
                          <span>请求：{aiActionResult.requestedModel || aiActionResult.model || '默认'}</span>
                          <span>返回：{aiActionResult.reportedModel || '未单独返回'}</span>
                        </div>
                      )}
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
                        <div className="space-y-1.5">
                          {m.fallbackUsed && m.model && (
                            <div className="rounded-md border border-amber-500/30 bg-amber-500/8 px-2 py-1 text-[10.5px] text-amber-700 dark:text-amber-300">
                              已从 {m.requestedModel || '原模型'} 自动切换至 <strong>{m.model}</strong>
                              {m.fallbackReason ? `（${m.fallbackReason}）` : ''}
                            </div>
                          )}
                          {m.interrupted && (
                            <div className="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-500/12 border border-amber-500/30 text-[10px] text-amber-800 dark:text-amber-300">
                              已中断（保留已生成内容）
                            </div>
                          )}
                          {m.mode === 'codex-app-server' && (m.sourceLabel || m.requestedModel || m.reportedModel !== undefined) && (
                            <div className="flex flex-wrap gap-x-2.5 gap-y-0.5 text-[10px] text-[var(--text-muted)]">
                              {m.sourceLabel && <span>{m.sourceLabel}{m.version ? ` (${m.version})` : ''}</span>}
                              <span>请求：{m.requestedModel || m.model || '默认'}</span>
                              <span>返回：{m.reportedModel || '未单独返回'}</span>
                            </div>
                          )}
                          <MarkdownPreview
                            content={m.content || '...'}
                            isDark={isDark}
                            notes={notes}
                            onOpenWikiLink={onOpenWikiLink}
                            onSelectTag={onSelectTag}
                            className="!text-xs"
                          />
                        </div>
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
                  {aiBusy ? (
                    <button
                      type="button"
                      onClick={() => {
                        aiTokenRef.current += 1;
                        aiAbortRef.current?.abort();
                        aiAbortRef.current = null;
                        setAiBusy(false);
                        setAiMessages((prev) => {
                          if (prev.length === 0) return prev;
                          const last = prev[prev.length - 1];
                          if (last.role !== 'assistant') return prev;
                          return [
                            ...prev.slice(0, -1),
                            { ...last, interrupted: true, content: last.content || '（已手动停止生成）' },
                          ];
                        });
                      }}
                      title="停止生成"
                      className="p-1.5 rounded-lg bg-amber-600 text-white cursor-pointer"
                    >
                      <Square className="w-3.5 h-3.5" />
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={!aiInput.trim()}
                      className="p-1.5 rounded-lg bg-violet-600 text-white disabled:opacity-40 cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                    </button>
                  )}
                </form>
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Automatic Local Version History Modal */}
      {historyOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setHistoryOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl max-h-[82vh] rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <History className="w-4 h-4 text-[var(--accent)]" />
                  <span>历史版本快照 · {note.title}</span>
                </h3>
                <p className="text-[11px] text-[var(--text-muted)]">
                  每次保存自动在本地 data/history/ 留存快照（最多保留最近 20 版），点击即可预览并恢复
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                className="p-1 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[var(--border-subtle)] overflow-hidden">
              <div className="overflow-y-auto p-3 space-y-1.5">
                {historyItems.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)] py-8 text-center">
                    暂无历史快照（修改并保存后会自动生成）
                  </p>
                ) : (
                  historyItems.map((item, idx) => (
                    <button
                      key={item.versionId}
                      type="button"
                      onClick={() => {
                        void api.getNoteHistoryContent(note.id, item.versionId).then((snap) => {
                          setHistoryPreview({ versionId: snap.versionId, content: snap.content });
                        });
                      }}
                      className={`w-full text-left px-3 py-2 rounded-xl border text-xs cursor-pointer transition-colors ${
                        historyPreview?.versionId === item.versionId
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                          : 'border-[var(--border-subtle)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <div className="font-semibold">
                        {idx === 0 ? '上一版快照' : `历史版本 #${historyItems.length - idx}`}
                      </div>
                      <div className="text-[10.5px] text-[var(--text-muted)] mt-0.5">
                        {item.savedAt.slice(0, 19).replace('T', ' ')} · {(item.size / 1024).toFixed(1)} KB
                      </div>
                    </button>
                  ))
                )}
              </div>

              <div className="md:col-span-2 flex flex-col min-h-0 bg-[var(--code-bg)]">
                {historyPreview ? (
                  <>
                    <div className="px-4 py-2 border-b border-[var(--border-subtle)] flex items-center justify-between bg-[var(--bg-sidebar)] text-xs">
                      <span className="text-[var(--text-muted)]">只读快照预览</span>
                      <button
                        type="button"
                        onClick={() => {
                          void (async () => {
                            if (saveStateRef.current === 'dirty') {
                              onToast('当前笔记有未保存草稿，请先保存或处理草稿后再恢复历史版本');
                              return;
                            }
                            try {
                              const res = await api.restoreNoteHistory(
                                note.id,
                                historyPreview.versionId,
                                historyBaseHash
                              );
                              if (res.note.rawHash) loadedHashRef.current.set(note.id, res.note.rawHash);
                              setBodyDraft(res.note.body);
                              setInlineTitle(res.note.title);
                              onNoteUpdated(res.note);
                              setHistoryOpen(false);
                              onToast('已成功恢复至所选历史版本');
                            } catch (err) {
                              if (err instanceof ApiError && err.conflict && err.diskNote) {
                                setHistoryOpen(false);
                                setConflictState({ diskNote: err.diskNote, diskHash: err.diskHash || '' });
                                onToast('预览期间外部修改了磁盘文件，已取消恢复并展示冲突对比');
                                return;
                              }
                              onToast(err instanceof Error ? err.message : '恢复失败');
                            }
                          })();
                        }}
                        className="px-3 py-1 rounded-lg bg-[var(--accent)] text-white font-semibold cursor-pointer"
                      >
                        恢复此版本
                      </button>
                    </div>
                    <pre className="flex-1 overflow-auto p-4 text-xs font-mono leading-relaxed whitespace-pre-wrap text-[var(--text-primary)]">
                      {historyPreview.content}
                    </pre>
                  </>
                ) : (
                  <div className="flex-1 flex items-center justify-center text-xs text-[var(--text-muted)] p-6">
                    ← 点击左侧任意版本查看快照内容
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
