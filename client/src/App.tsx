import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, PanelLeftOpen } from 'lucide-react';
import type {
  AppSettings,
  ClassificationConflict,
  CustomSpace,
  EditorLayout,
  IssueStatus,
  NoteDetail,
  NoteSummary,
  SavedSearchContext,
  SearchJumpTarget,
  ThemeMode,
  VaultOverview,
  ViewMode,
  WorkFileItem,
} from './types';
import { api } from './api';
import { resolveAllSpaces } from './spaces';
import { buildMarkdownWithFrontmatter, findBestSpaceIdForNote, formatTypeLabel } from './utils/noteLabels';
import { forceClearPersistedDraft } from './utils/draftStore';
import { SpaceRail } from './components/SpaceRail';
import { LeftSidebar } from './components/LeftSidebar';
import { HomeDashboard, type QuickCaptureKind } from './components/HomeDashboard';
import { CrewCodexView } from './components/CrewCodexView';
import { BrookReviewModal, ChopperCheckupModal } from './components/CrewAbilitiesModal';
import { ConflictResolveModal, type ConflictActionMode } from './components/ConflictResolveModal';
import { BackupModal } from './components/BackupModal';
import { WorkFileViewer } from './components/WorkFileViewer';
import { NoteWorkspace } from './components/NoteWorkspace';
import { CommandPalette } from './components/CommandPalette';
import {
  CreateFolderModal,
  CreateNoteModal,
  CreateSpaceModal,
  ImportModal,
  RenameMoveModal,
  SettingsModal,
  TrashModal,
  WeeklyReportModal,
} from './components/Modals';

const GraphView = lazy(() =>
  import('./components/GraphView').then((m) => ({ default: m.GraphView }))
);
const AiVaultView = lazy(() =>
  import('./components/AiVaultView').then((m) => ({ default: m.AiVaultView }))
);

interface NoteTab {
  id: string;
  title: string;
}

export default function App() {
  const [overview, setOverview] = useState<VaultOverview | null>(null);
  const [vaultKey, setVaultKey] = useState<string>('default');
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [systemDark, setSystemDark] = useState(() =>
    window.matchMedia('(prefers-color-scheme: dark)').matches
  );

  // Space & Standalone Client URL support (?space=projects&standalone=1)
  const [activeSpaceId, setActiveSpaceId] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('space') || 'all';
  });
  const isStandaloneWindow = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('standalone') === '1';
  }, []);

  const [activeView, setActiveView] = useState<ViewMode>('dashboard');
  const [activeNote, setActiveNote] = useState<NoteDetail | null>(null);
  const [activeFile, setActiveFile] = useState<WorkFileItem | null>(null);
  const [recentNoteIds, setRecentNoteIds] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('kb-recent-note-ids') || '[]');
      return Array.isArray(saved) ? saved.slice(0, 12) : [];
    } catch {
      return [];
    }
  });
  const [editorLayout, setEditorLayout] = useState<EditorLayout>('live');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [selectedTag, setSelectedTag] = useState<string | null>(null);

  // Open Tabs & Navigation History
  const [openTabs, setOpenTabs] = useState<NoteTab[]>([]);
  const [historyStack, setHistoryStack] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState<number>(-1);

  // Modals & Cross-Space Navigation Context
  const [commandOpen, setCommandOpen] = useState(false);
  const [lastSearchCtx, setLastSearchCtx] = useState<SavedSearchContext | null>(null);
  const [jumpTarget, setJumpTarget] = useState<SearchJumpTarget | null>(null);
  const [conflictModal, setConflictModal] = useState<{
    conflict: ClassificationConflict;
    mode: ConflictActionMode;
  } | null>(null);
  const [createNoteState, setCreateNoteState] = useState<{
    open: boolean;
    folder?: string;
    templateId?: string;
  }>({ open: false });
  const [renameOpen, setRenameOpen] = useState(false);
  const [createFolderOpen, setCreateFolderOpen] = useState(false);
  const [createSpaceOpen, setCreateSpaceOpen] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  const [weeklyReportOpen, setWeeklyReportOpen] = useState(false);
  const [chopperOpen, setChopperOpen] = useState(false);
  const [brookOpen, setBrookOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [backupOpen, setBackupOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [toast, setToast] = useState<string | null>(null);
  const [vaultEpoch, setVaultEpoch] = useState(0);
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [noteDirty, setNoteDirty] = useState(false);
  const [noteSaving, setNoteSaving] = useState(false);
  const [fileDirty, setFileDirty] = useState(false);
  const [fileSaving, setFileSaving] = useState(false);
  const [noteReloadError, setNoteReloadError] = useState<{ noteId: string; message: string } | null>(null);
  const [fileReloadError, setFileReloadError] = useState<{ fileId: string; message: string } | null>(null);
  const workFileSaveRef = useRef<(() => Promise<{ ok: boolean; error?: string }>) | null>(null);
  const noteSaveRef = useRef<(() => Promise<{ ok: boolean; error?: string }>) | null>(null);
  const vaultEpochRef = useRef(0);
  const openSeqRef = useRef(0);
  const restoreBusyRef = useRef(false);
  const activeNoteRef = useRef<NoteDetail | null>(null);
  activeNoteRef.current = activeNote;
  const activeFileRef = useRef<WorkFileItem | null>(null);
  activeFileRef.current = activeFile;
  const lastRestoreNoteIdRef = useRef<string | null>(null);
  const lastRestoreFileIdRef = useRef<string | null>(null);
  const vaultKeyRef = useRef(vaultKey);
  vaultKeyRef.current = vaultKey;

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2800);
    return () => window.clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  const themeMode: ThemeMode = settings?.theme || 'system';
  const isDark = themeMode === 'dark' || (themeMode === 'system' && systemDark);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
  }, [isDark]);

  const allSpaces = useMemo(
    () => resolveAllSpaces(settings?.customSpaces || []),
    [settings?.customSpaces]
  );

  const activeSpace = useMemo(
    () => allSpaces.find((s) => s.id === activeSpaceId) || allSpaces[0],
    [allSpaces, activeSpaceId]
  );

  useEffect(() => {
    const baseName = settings?.kbName || '伟大航路 · 航海志';
    document.title =
      activeSpace.id !== 'all' ? `${activeSpace.name} · ${baseName}` : baseName;
  }, [activeSpace, settings?.kbName]);

  const refreshOverview = useCallback(async () => {
    const data = await api.getOverview();
    setOverview(data);
    return data;
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const [ov, st, hl] = await Promise.all([
          api.getOverview(),
          api.getSettings(),
          api.getHealth().catch(() => null),
        ]);
        setOverview(ov);
        setSettings(st);
        if (hl?.vaultKey) setVaultKey(hl.vaultKey);
      } catch (err) {
        showToast(err instanceof Error ? err.message : '加载知识库失败');
      }
    })();

    const unsubscribe = api.subscribeVaultEvents(() => {
      if (restoreBusyRef.current) return;
      const myEpoch = vaultEpochRef.current;
      void refreshOverview();
      setActiveNote((curr) => {
        if (!curr) return null;
        const currId = curr.id;
        void api
          .getNote(currId)
          .then((fresh) => {
            if (restoreBusyRef.current || myEpoch !== vaultEpochRef.current) return;
            setActiveNote((latest) => (latest && latest.id === currId ? fresh : latest));
          })
          .catch(() => {
            if (restoreBusyRef.current || myEpoch !== vaultEpochRef.current) return;
            setActiveNote((latest) => (latest && latest.id === currId ? null : latest));
          });
        return curr;
      });
    });
    return unsubscribe;
  }, [refreshOverview, showToast]);

  const registerNoteInTabsAndHistory = useCallback(
    (detail: NoteDetail, pushHistory = true) => {
      setOpenTabs((prev) => {
        const exists = prev.some((t) => t.id === detail.id);
        if (exists) {
          return prev.map((t) => (t.id === detail.id ? { id: detail.id, title: detail.title } : t));
        }
        return [...prev.slice(-5), { id: detail.id, title: detail.title }];
      });
      if (pushHistory) {
        setHistoryStack((prev) => {
          const sliced = prev.slice(0, historyIdx + 1);
          if (sliced[sliced.length - 1] === detail.id) return sliced;
          const next = [...sliced, detail.id];
          setHistoryIdx(next.length - 1);
          return next;
        });
      }
    },
    [historyIdx]
  );

  const openNoteById = useCallback(
    async (
      id: string,
      options?:
        | boolean
        | {
            pushHistory?: boolean;
            matchLine?: number | null;
            matchQuery?: string;
            fromSearch?: SavedSearchContext;
          }
    ) => {
      const pushHistory = typeof options === 'boolean' ? options : (options?.pushHistory ?? true);
      const opts = typeof options === 'object' ? options : undefined;
      const mySeq = ++openSeqRef.current;
      const myEpoch = vaultEpochRef.current;
      try {
        const detail = await api.getNote(id);
        // Ignore stale open requests if another note was selected or backup restore committed
        if (mySeq !== openSeqRef.current || myEpoch !== vaultEpochRef.current) return;
        setNoteReloadError(null);
        // P0-1: Route activeSpace to a view that actually contains this note (never strand LeftSidebar in an empty space!)
        const nextSpaceId = findBestSpaceIdForNote(
          detail,
          activeSpaceId,
          settings?.customSpaces || []
        );
        if (nextSpaceId !== activeSpaceId) {
          setActiveSpaceId(nextSpaceId);
        }
        setActiveNote(detail);
        setActiveView('note');
        registerNoteInTabsAndHistory(detail, pushHistory);
        if (opts?.fromSearch) {
          setLastSearchCtx(opts.fromSearch);
        }
        if (opts?.matchQuery || opts?.matchLine) {
          setJumpTarget({
            noteId: detail.id,
            line: opts.matchLine ?? null,
            query: opts.matchQuery,
            token: Date.now(),
          });
        } else {
          setJumpTarget(null);
        }
        setRecentNoteIds((prev) => {
          const next = [detail.id, ...prev.filter((x) => x !== detail.id)].slice(0, 12);
          try {
            localStorage.setItem('kb-recent-note-ids', JSON.stringify(next));
          } catch {}
          return next;
        });
      } catch (err) {
        showToast(err instanceof Error ? err.message : '打开笔记失败');
      }
    },
    [activeSpaceId, settings?.customSpaces, registerNoteInTabsAndHistory, showToast]
  );

  const handleDismissConflict = useCallback(
    async (conflict: ClassificationConflict) => {
      const nextDismissed = {
        ...(settings?.dismissedConflicts || {}),
        [conflict.id]: {
          currentType: conflict.currentType,
          folder: conflict.folder,
          dismissedAt: new Date().toISOString(),
        },
      };
      const saved = await api.saveSettings({ dismissedConflicts: nextDismissed });
      setSettings(saved);
      showToast(`已记住对《${conflict.title}》保留现状（类型或目录再次变更后会重新提醒）`);
    },
    [settings?.dismissedConflicts, showToast]
  );

  const handleRestoreConflict = useCallback(
    async (noteId: string) => {
      const nextDismissed = { ...(settings?.dismissedConflicts || {}) };
      delete nextDismissed[noteId];
      const saved = await api.saveSettings({ dismissedConflicts: nextDismissed });
      setSettings(saved);
      showToast('已恢复该笔记的分类提醒');
    },
    [settings?.dismissedConflicts, showToast]
  );

  const handleConfirmRetypeConflict = useCallback(
    async (conflict: ClassificationConflict, newType: string) => {
      const updated = await api.patchNoteMetadata({
        id: conflict.id,
        patch: { type: newType },
        expectedFields: {
          type: conflict.rawType !== undefined ? conflict.rawType : undefined,
        },
        expectedDocToken: conflict.docToken,
      });
      if (activeNote?.id === conflict.id) setActiveNote(updated);
      await refreshOverview();
      showToast(`已将《${conflict.title}》类型修改为「${formatTypeLabel(newType)}」`);
    },
    [activeNote?.id, refreshOverview, showToast]
  );

  const handleConfirmMoveConflict = useCallback(
    async (conflict: ClassificationConflict, targetFolder: string) => {
      const res = await api.renameNote({ id: conflict.id, newFolder: targetFolder });
      if (activeNote?.id === conflict.id) setActiveNote(res.note);
      await refreshOverview();
      showToast(
        res.updatedLinksCount > 0
          ? `已移动《${conflict.title}》并同步更新 ${res.updatedLinksCount} 处引用`
          : `已将《${conflict.title}》移至目标目录`
      );
    },
    [activeNote?.id, refreshOverview, showToast]
  );

  const canGoBack = historyIdx > 0;
  const canGoForward = historyIdx >= 0 && historyIdx < historyStack.length - 1;

  const handleGoBack = useCallback(() => {
    if (!canGoBack) return;
    const nextIdx = historyIdx - 1;
    setHistoryIdx(nextIdx);
    void openNoteById(historyStack[nextIdx], false);
  }, [canGoBack, historyIdx, historyStack, openNoteById]);

  const handleGoForward = useCallback(() => {
    if (!canGoForward) return;
    const nextIdx = historyIdx + 1;
    setHistoryIdx(nextIdx);
    void openNoteById(historyStack[nextIdx], false);
  }, [canGoForward, historyIdx, historyStack, openNoteById]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((o) => !o);
      } else if ((e.ctrlKey || e.metaKey) && e.key === '\\') {
        e.preventDefault();
        setSidebarCollapsed((c) => !c);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'e') {
        if (activeView === 'note') {
          e.preventDefault();
          setEditorLayout((prev) =>
            prev === 'live' ? 'split' : prev === 'split' ? 'read' : 'live'
          );
        }
      } else if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        handleGoBack();
      } else if (e.altKey && e.key === 'ArrowRight') {
        e.preventDefault();
        handleGoForward();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeView, handleGoBack, handleGoForward]);

  const handleOpenWikiLink = useCallback(
    async (target: string) => {
      const normalized = target.replace(/\\/g, '/').replace(/\.md$/i, '').toLowerCase();
      const notes = overview?.notes || [];
      // Prefer exact ID match, then same folder as current note, then title/baseName
      const exactIdMatch = notes.find(
        (n) => n.id.replace(/\.md$/i, '').toLowerCase() === normalized
      );
      const sameFolderMatch =
        activeNote &&
        notes.find(
          (n) =>
            n.folder === activeNote.folder &&
            (n.baseName.toLowerCase() === normalized || n.title.toLowerCase() === normalized)
        );
      const match =
        exactIdMatch ||
        sameFolderMatch ||
        notes.find(
          (n) =>
            n.baseName.toLowerCase() === normalized ||
            n.title.toLowerCase() === normalized
        );

      if (match) {
        await openNoteById(match.id);
        return;
      }

      const titleOnly = target.split('/').pop() || target;
      const folder = target.includes('/')
        ? target.split('/').slice(0, -1).join('/')
        : activeSpace.defaultFolder || settings?.defaultFolder || '00-Inbox-灵感收件箱';
      try {
        const created = await api.createNote({
          folder,
          title: titleOnly,
          frontmatter: { type: 'permanent', status: 'seed' },
        });
        await refreshOverview();
        setActiveNote(created);
        setActiveView('note');
        registerNoteInTabsAndHistory(created, true);
        showToast(`已创建并打开双链笔记：${created.title}`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : '创建双链笔记失败');
      }
    },
    [
      activeNote,
      overview?.notes,
      openNoteById,
      activeSpace.defaultFolder,
      settings?.defaultFolder,
      refreshOverview,
      registerNoteInTabsAndHistory,
      showToast,
    ]
  );

  const handleOpenDailyNote = useCallback(async () => {
    try {
      const res = await api.ensureDailyNote();
      await refreshOverview();
      setActiveNote(res.note);
      setActiveView('note');
      registerNoteInTabsAndHistory(res.note, true);
      if (res.created) showToast('已为你创建今日日记模板');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '打开今日日记失败');
    }
  }, [refreshOverview, registerNoteInTabsAndHistory, showToast]);

  const handleQuickCapture = useCallback(
    async (text: string, kind: QuickCaptureKind, targetFolder?: string, explicitTitle?: string) => {
      if (kind === 'todo') {
        await api.addTodo({ text, folder: targetFolder || '' });
        await refreshOverview();
        showToast('已添加到待办事项清单');
        return;
      }
      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      const dateStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
      const firstLine = text.split(/\r?\n/)[0].replace(/^#+\s*/, '').slice(0, 28);
      const title = explicitTitle?.trim() || firstLine || `记录-${dateStr}`;

      const kindMap: Record<
        Exclude<QuickCaptureKind, 'todo'>,
        { folder: string; type: string; tags: string[]; extraFm: Record<string, unknown>; templateBody: string }
      > = {
        issue: {
          folder: targetFolder || '07-Issues-悬赏问题',
          type: 'issue',
          tags: ['工作问题', '排障记录'],
          extraFm: { priority: 'P1', issueStatus: 'open' },
          templateBody: `\n# ${title}\n\n## 问题现象\n\n${text}\n\n## 根因定位\n\n- \n\n## 解决方案与复盘\n\n- \n`,
        },
        project: {
          folder: targetFolder || title,
          type: 'project',
          tags: ['工作项目'],
          extraFm: { priority: 'P1' },
          templateBody: `\n# ${title}\n\n## 项目目标\n\n${text}\n\n## 里程碑\n\n- [ ] \n`,
        },
        skill: {
          folder: targetFolder || '08-Skills-技能沉淀',
          type: 'skill',
          tags: ['技能沉淀'],
          extraFm: { skillLevel: 'buso' },
          templateBody: `\n# ${title}\n\n## 核心要点 / SOP\n\n${text}\n`,
        },
        fleeting: {
          folder: targetFolder || '00-Inbox-灵感收件箱',
          type: 'fleeting',
          tags: ['速记'],
          extraFm: {},
          templateBody: `\n# ${title}\n\n${text}\n`,
        },
      };

      const cfg = kindMap[kind] || kindMap.fleeting;
      const fm = {
        title,
        type: cfg.type,
        status: 'seed',
        tags: cfg.tags,
        created: dateStr,
        updated: dateStr,
        ...cfg.extraFm,
      };
      const created = await api.createNote({
        folder: cfg.folder,
        title,
        frontmatter: fm,
        content: buildMarkdownWithFrontmatter(fm, cfg.templateBody),
      });
      await refreshOverview();
      showToast(`已写入${kind === 'issue' ? '悬赏问题' : kind === 'project' ? '航路项目' : kind === 'skill' ? '技能库' : '电话虫速记'}：${created.title}`);
    },
    [refreshOverview, settings?.defaultFolder, showToast]
  );

  const handleUpdateProjectStatus = useCallback(
    async (note: NoteSummary, nextStatus: string) => {
      try {
        const updated = await api.patchNoteMetadata({
          id: note.id,
          patch: { status: nextStatus },
          expectedFields: { status: note.rawFields?.status },
          expectedDocToken: note.docToken,
        });
        if (activeNote?.id === note.id) setActiveNote(updated);
        await refreshOverview();
        showToast(nextStatus === 'evergreen' ? `🎉 项目「${note.title}」已达成！悬赏金已提升` : '项目阶段已更新');
      } catch (err) {
        await refreshOverview();
        showToast(err instanceof Error ? err.message : '更新项目状态失败');
      }
    },
    [activeNote?.id, refreshOverview, showToast]
  );

  const handleUpdateIssueStatus = useCallback(
    async (note: NoteSummary, nextStatus: IssueStatus) => {
      try {
        const updated = await api.patchNoteMetadata({
          id: note.id,
          patch: {
            issueStatus: nextStatus,
            status: nextStatus === 'resolved' || nextStatus === 'archived' ? 'evergreen' : 'growing',
          },
          expectedFields: {
            issueStatus: note.rawFields?.issueStatus,
            status: note.rawFields?.status,
          },
          expectedDocToken: note.docToken,
        });
        if (activeNote?.id === note.id) setActiveNote(updated);
        await refreshOverview();
        showToast(nextStatus === 'resolved' ? `⚔️ 悬赏捕获「${note.title}」！赏金已到账` : '问题状态已更新');
      } catch (err) {
        await refreshOverview();
        showToast(err instanceof Error ? err.message : '更新问题状态失败');
      }
    },
    [activeNote?.id, refreshOverview, showToast]
  );

  const handlePromoteIssueToSkill = useCallback(
    async (issueId: string) => {
      try {
        const res = await api.promoteIssueToSkill(issueId);
        await refreshOverview();
        setActiveNote(res.skillNote);
        setActiveView('note');
        registerNoteInTabsAndHistory(res.skillNote, true);
        showToast(`已沉淀为技能卡片：${res.skillNote.title}`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : '提炼技能失败');
      }
    },
    [refreshOverview, registerNoteInTabsAndHistory, showToast]
  );

  const handleDeleteNote = useCallback(
    async (id: string) => {
      try {
        await api.deleteNote(id);
        await refreshOverview();
        setOpenTabs((prev) => prev.filter((t) => t.id !== id));
        if (activeNote?.id === id) {
          setActiveNote(null);
          setActiveView('dashboard');
        }
        showToast('已移至回收站（可随时恢复）');
      } catch (err) {
        showToast(err instanceof Error ? err.message : '删除失败');
      }
    },
    [activeNote?.id, refreshOverview, showToast]
  );

  const handleDuplicateNote = useCallback(
    async (id: string) => {
      try {
        const copy = await api.duplicateNote(id);
        await refreshOverview();
        setActiveNote(copy);
        setActiveView('note');
        registerNoteInTabsAndHistory(copy, true);
        showToast(`已创建副本：${copy.title}`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : '复制失败');
      }
    },
    [refreshOverview, registerNoteInTabsAndHistory, showToast]
  );

  const handleTogglePinNote = useCallback(
    async (note: NoteSummary) => {
      try {
        const updated = await api.patchNoteMetadata({
          id: note.id,
          patch: { pinned: !note.pinned },
          expectedFields: { pinned: note.rawFields?.pinned },
          expectedDocToken: note.docToken,
        });
        if (activeNote?.id === note.id) setActiveNote(updated);
        await refreshOverview();
      } catch (err) {
        await refreshOverview();
        showToast(err instanceof Error ? err.message : '操作失败');
      }
    },
    [activeNote?.id, refreshOverview, showToast]
  );

  const reloadAfterRestore = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    const myEpoch = vaultEpochRef.current;
    const prevNoteId = lastRestoreNoteIdRef.current || activeNoteRef.current?.id || noteReloadError?.noteId || null;
    const prevFileId = lastRestoreFileIdRef.current || activeFileRef.current?.id || fileReloadError?.fileId || null;
    const errors: string[] = [];

    // 1. Refresh overview independently
    let ov: VaultOverview | null = null;
    try {
      ov = await refreshOverview();
      setOpenTabs((prev) => prev.filter((t) => ov!.notes.some((n) => n.id === t.id)));
    } catch (err) {
      errors.push(`总览刷新失败：${err instanceof Error ? err.message : '未知错误'}`);
    }

    // 2. Refresh settings independently (503 on settings must NOT hide committed restore or block editor reload!)
    try {
      const st = await api.getSettings();
      if (myEpoch === vaultEpochRef.current) setSettings(st);
    } catch (err) {
      errors.push(`设置刷新失败：${err instanceof Error ? err.message : '未知错误'}`);
    }

    // 3. Reload currently open note fresh from disk (NEVER keep stale A or B+C marked as "已保存"!)
    if (prevNoteId) {
      if (ov && !ov.notes.some((n) => n.id === prevNoteId)) {
        lastRestoreNoteIdRef.current = null;
        setActiveNote(null);
        setNoteReloadError(null);
        setActiveView('dashboard');
      } else {
        try {
          const fresh = await api.getNote(prevNoteId);
          if (myEpoch === vaultEpochRef.current) {
            setActiveNote(fresh);
            setNoteReloadError(null);
          }
        } catch (err) {
          if (myEpoch === vaultEpochRef.current) {
            const msg = err instanceof Error ? err.message : '重新加载笔记失败';
            setActiveNote(null);
            setNoteReloadError({ noteId: prevNoteId, message: msg });
            errors.push(`当前笔记重载失败：${msg}`);
          }
        }
      }
    }

    // 4. Reload currently open work file metadata (disable stale editor if overview refresh failed!)
    if (prevFileId) {
      if (!ov) {
        setActiveFile(null);
        setFileReloadError({ fileId: prevFileId, message: '总览刷新失败，无法确认文件当前内容' });
      } else {
        const nextFile = (ov.files || []).find((f) => f.id === prevFileId);
        if (!nextFile) {
          lastRestoreFileIdRef.current = null;
          setActiveFile(null);
          setFileReloadError(null);
          if (activeView === 'file') setActiveView('dashboard');
        } else {
          setActiveFile(nextFile);
          setFileReloadError(null);
        }
      }
    }

    return { ok: errors.length === 0, error: errors.join('；') || undefined };
  }, [activeView, fileReloadError?.fileId, noteReloadError?.noteId, refreshOverview]);

  const handleBeforeRestore = useCallback(() => {
    restoreBusyRef.current = true;
    openSeqRef.current += 1;
    lastRestoreNoteIdRef.current = activeNoteRef.current?.id || null;
    lastRestoreFileIdRef.current = activeFileRef.current?.id || null;
    setRestoreBusy(true);
  }, []);

  const handleRestoreAborted = useCallback(() => {
    restoreBusyRef.current = false;
    lastRestoreNoteIdRef.current = null;
    lastRestoreFileIdRef.current = null;
    setRestoreBusy(false);
  }, []);

  const handleRestoreCommitted = useCallback(async () => {
    const prevNoteId = lastRestoreNoteIdRef.current || activeNoteRef.current?.id;
    // Invalidate all in-flight edits/fetches from pre-restore session
    vaultEpochRef.current += 1;
    openSeqRef.current += 1;
    setVaultEpoch(vaultEpochRef.current);
    setNoteDirty(false);
    setNoteSaving(false);
    setFileDirty(false);
    setFileSaving(false);
    setActiveNote(null); // Prevent flashing stale A / B+C while fresh B is loading
    setActiveFile(null); // Prevent flashing stale work file text while fresh file reloads
    if (prevNoteId) {
      forceClearPersistedDraft(vaultKeyRef.current, prevNoteId);
    }
    const res = await reloadAfterRestore();
    restoreBusyRef.current = false;
    setRestoreBusy(false);
    return res;
  }, [reloadAfterRestore]);

  const handleSaveBeforeRestore = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    if (fileDirty && workFileSaveRef.current) {
      return workFileSaveRef.current();
    }
    if (noteDirty && noteSaveRef.current) {
      return noteSaveRef.current();
    }
    return { ok: true };
  }, [fileDirty, noteDirty]);

  const handleCloseTab = useCallback(
    (tabId: string) => {
      setOpenTabs((prev) => {
        const next = prev.filter((t) => t.id !== tabId);
        if (activeNote?.id === tabId && next.length > 0) {
          void openNoteById(next[next.length - 1].id);
        }
        return next;
      });
    },
    [activeNote?.id, openNoteById]
  );

  const handleSelectSpace = useCallback(
    (spaceId: string) => {
      const targetSpace = allSpaces.find((s) => s.id === spaceId);
      setActiveSpaceId(spaceId);
      setSidebarCollapsed(false);
      setFocusMode(false);
      // P0-2 Fix: never leave a previous space's document editable in an unrelated/empty space
      if (!targetSpace || targetSpace.id === 'all') {
        if (activeView === 'graph' || activeView === 'ai' || activeView === 'codex') {
          setActiveView('dashboard');
        }
        return;
      }
      if (targetSpace.id === 'todos') {
        setActiveView('dashboard');
        return;
      }
      if (activeView === 'note' && activeNote) {
        const eff = activeNote.effectiveType || activeNote.type;
        const belongs =
          targetSpace.id === 'issues'
            ? eff === 'issue' || activeNote.topCategory === '07-Issues-悬赏问题'
            : targetSpace.id === 'skills'
              ? eff === 'skill' || eff === 'resource' || activeNote.topCategory === '08-Skills-技能沉淀'
              : targetSpace.folders.length === 0 ||
                targetSpace.folders.some(
                  (f) => activeNote.folder === f || activeNote.folder.startsWith(`${f}/`)
                ) ||
                (targetSpace.id === 'projects' && eff === 'project');
        if (!belongs) {
          setActiveView('dashboard');
        }
      } else {
        setActiveView('dashboard');
      }
    },
    [allSpaces, activeNote, activeView]
  );

  const handleCreateCustomSpace = useCallback(
    async (space: CustomSpace, openInNewWindow: boolean) => {
      const nextCustom = [...(settings?.customSpaces || []), space];
      const saved = await api.saveSettings({ customSpaces: nextCustom });
      setSettings(saved);
      await refreshOverview();
      setActiveSpaceId(space.id);
      setActiveView('dashboard');
      showToast(`已创建专属空间：${space.name}`);
      if (openInNewWindow) {
        window.open(
          `/?space=${encodeURIComponent(space.id)}&standalone=1`,
          `grandline_${space.id}`,
          'popup=yes,width=1260,height=820'
        );
      }
    },
    [refreshOverview, settings?.customSpaces, showToast]
  );

  const handleDeleteCustomSpace = useCallback(
    async (spaceId: string) => {
      const nextCustom = (settings?.customSpaces || []).filter((s) => s.id !== spaceId);
      const saved = await api.saveSettings({ customSpaces: nextCustom });
      setSettings(saved);
      setActiveSpaceId('all');
      showToast('已移除空间视图（原文件夹与笔记均完整保留）');
    },
    [settings?.customSpaces, showToast]
  );

  const handleToggleTheme = useCallback(async () => {
    const nextTheme: ThemeMode = isDark ? 'light' : 'dark';
    try {
      const saved = await api.saveSettings({ theme: nextTheme });
      setSettings(saved);
    } catch {
      setSettings((prev) => (prev ? { ...prev, theme: nextTheme } : prev));
    }
  }, [isDark]);

  const kbName = settings?.kbName || '伟大航路 · 航海志';
  const kbSubtitle = settings?.kbSubtitle || '记录项目攻坚 · 悬赏问题排障 · 霸气技能沉淀';
  const captainName = settings?.captainName || '草帽船长';
  const captainAvatar = settings?.captainAvatar || 'luffy';
  const aiAvatar = settings?.aiAvatar || 'robin';
  const showSidebar = !sidebarCollapsed && !focusMode;

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-[var(--bg-app)] text-[var(--text-primary)]">
      {/* Slim Left Space Rail (hidden in focusMode or standalone dedicated space) */}
      {!focusMode && !isStandaloneWindow && (
        <SpaceRail
          spaces={allSpaces}
          activeSpaceId={activeSpaceId}
          activeView={activeView}
          trashCount={overview?.stats.trashCount ?? 0}
          isDark={isDark}
          onSelectSpace={handleSelectSpace}
          onOpenCreateSpace={() => setCreateSpaceOpen(true)}
          onChangeView={setActiveView}
          onOpenTrash={() => setTrashOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
          onToggleTheme={() => void handleToggleTheme()}
        />
      )}

      {/* Focused Space Sidebar */}
      {showSidebar && (
        <LeftSidebar
          overview={overview}
          activeSpace={activeSpace}
          allSpaces={allSpaces}
          activeView={activeView}
          activeNoteId={activeNote?.id || null}
          activeFileId={activeFile?.id || null}
          selectedTag={selectedTag}
          onSelectSpace={handleSelectSpace}
          onChangeView={setActiveView}
          onSelectNote={(id) => void openNoteById(id)}
          onSelectFile={(file) => {
            setActiveFile(file);
            setActiveView('file');
          }}
          onSelectTag={(tag) => setSelectedTag(tag)}
          onOpenCommandPalette={() => setCommandOpen(true)}
          onOpenCreateNote={(folder) =>
            setCreateNoteState({
              open: true,
              folder: folder || activeSpace.defaultFolder || settings?.defaultFolder || '00-Inbox-灵感收件箱',
            })
          }
          onOpenCreateFolder={() => setCreateFolderOpen(true)}
          onOpenDailyNote={() => void handleOpenDailyNote()}
          onOpenImport={() => setImportOpen(true)}
          onOpenBackup={() => setBackupOpen(true)}
          onDuplicateNote={(id) => void handleDuplicateNote(id)}
          onDeleteNote={(id) => void handleDeleteNote(id)}
          onTogglePinNote={(note) => void handleTogglePinNote(note)}
          onRenameNote={(note) => {
            void (async () => {
              await openNoteById(note.id);
              setRenameOpen(true);
            })();
          }}
          onRenameFolder={async (folderPath, newName) => {
            try {
              const res = await api.renameFolder(folderPath, newName);
              await refreshOverview();
              const nextSettings = await api.getSettings();
              setSettings(nextSettings);
              if (activeNote && (activeNote.folder === res.oldFolder || activeNote.folder.startsWith(`${res.oldFolder}/`))) {
                const nextId = `${res.newFolder}${activeNote.id.slice(res.oldFolder.length)}`;
                setOpenTabs((prev) =>
                  prev.map((t) =>
                    t.id.startsWith(`${res.oldFolder}/`)
                      ? { ...t, id: `${res.newFolder}${t.id.slice(res.oldFolder.length)}` }
                      : t
                  )
                );
                await openNoteById(nextId);
              } else {
                setOpenTabs((prev) =>
                  prev.map((t) =>
                    t.id.startsWith(`${res.oldFolder}/`)
                      ? { ...t, id: `${res.newFolder}${t.id.slice(res.oldFolder.length)}` }
                      : t
                  )
                );
              }
              showToast(`已重命名文件夹为「${res.newFolder.split('/').pop()}」`);
            } catch (err) {
              showToast(err instanceof Error ? err.message : '重命名文件夹失败');
            }
          }}
          onDeleteFolder={async (folderPath, noteCount) => {
            const name = folderPath.split('/').pop() || folderPath;
            const ok =
              noteCount > 0
                ? window.confirm(
                    `文件夹「${name}」内仍有 ${noteCount} 篇笔记。\n\n确定删除吗？（其中的所有笔记会安全移入回收站，可随时恢复）`
                  )
                : window.confirm(`确定删除空文件夹「${name}」吗？`);
            if (!ok) return;
            try {
              const res = await api.deleteFolder(folderPath, noteCount > 0);
              if (
                activeNote &&
                (activeNote.folder === folderPath || activeNote.folder.startsWith(`${folderPath}/`))
              ) {
                setActiveNote(null);
                setActiveView('dashboard');
              }
              await refreshOverview();
              showToast(
                res.trashedNotes && res.trashedNotes > 0
                  ? `已删除「${name}」（${res.trashedNotes} 篇笔记已移入回收站）`
                  : `已删除文件夹「${name}」`
              );
            } catch (err) {
              showToast(err instanceof Error ? err.message : '删除文件夹失败');
            }
          }}
          onCreateSubfolder={async (parentFolder, subName) => {
            try {
              await api.createFolder(`${parentFolder}/${subName}`);
              await refreshOverview();
              showToast(`已新建子文件夹「${subName}」`);
            } catch (err) {
              showToast(err instanceof Error ? err.message : '新建子文件夹失败');
            }
          }}
          onUploadFiles={async (files, folder) => {
            try {
              const res = await api.uploadWorkFiles(files, folder);
              await refreshOverview();
              showToast(`已保存 ${res.uploadedCount} 个文档/脚本到「${folder.split('/').pop() || folder}」`);
              if (res.files?.[0]) {
                setActiveFile(res.files[0]);
                setActiveView('file');
              }
            } catch (err) {
              showToast(err instanceof Error ? err.message : '上传文件失败');
            }
          }}
          onCreateTextFile={async (folder, fileName) => {
            try {
              const created = await api.createTextFile({ folder, fileName, content: '' });
              await refreshOverview();
              setActiveFile(created);
              setActiveView('file');
              showToast(`已新建文件「${created.fileName}」`);
            } catch (err) {
              showToast(err instanceof Error ? err.message : '新建文件失败');
            }
          }}
          onRenameFile={async (id, newName) => {
            try {
              const updated = await api.renameFile({ id, newName });
              await refreshOverview();
              if (activeFile?.id === id) setActiveFile(updated);
              showToast(`已重命名为「${updated.fileName}」`);
            } catch (err) {
              showToast(err instanceof Error ? err.message : '重命名文件失败');
            }
          }}
          onDeleteFile={async (id) => {
            try {
              await api.deleteFile(id, false);
              if (activeFile?.id === id) {
                setActiveFile(null);
                setActiveView('dashboard');
              }
              await refreshOverview();
              showToast('文件已移入回收站');
            } catch (err) {
              showToast(err instanceof Error ? err.message : '删除文件失败');
            }
          }}
          onOpenFileExternal={(id) => {
            void api
              .openWithDefaultApp(id)
              .catch((err) => showToast(err instanceof Error ? err.message : '打开失败'));
          }}
          onRevealPath={(relPath, selectFile) => {
            void api
              .revealInExplorer(relPath, selectFile)
              .catch((err) => showToast(err instanceof Error ? err.message : '打开资源管理器失败'));
          }}
          onToast={showToast}
          onDeleteCustomSpace={(id) => void handleDeleteCustomSpace(id)}
          onCollapse={() => setSidebarCollapsed(true)}
        />
      )}

      {/* Main Content Workspace */}
      <main className="relative flex-1 min-w-0 h-full overflow-hidden">
        {!showSidebar && (
          <button
            type="button"
            onClick={() => {
              setFocusMode(false);
              setSidebarCollapsed(false);
            }}
            title="展开侧边栏 (Ctrl+\)"
            className="fixed left-3 bottom-3 z-30 p-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-md hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <PanelLeftOpen className="w-4 h-4" />
          </button>
        )}

        {activeView === 'dashboard' && (
          <HomeDashboard
            overview={overview}
            activeSpace={activeSpace}
            kbName={kbName}
            kbSubtitle={kbSubtitle}
            captainName={captainName}
            captainAvatar={captainAvatar}
            recentNoteIds={recentNoteIds}
            dismissedConflicts={settings?.dismissedConflicts}
            onQuickCapture={handleQuickCapture}
            onResolveConflict={(conflict, mode) => setConflictModal({ conflict, mode })}
            onDismissConflict={(conflict) => void handleDismissConflict(conflict)}
            onOpenFolder={(folder) => {
              setActiveSpaceId('all');
              setActiveView('dashboard');
              setSidebarCollapsed(false);
              const firstInFolder = overview?.notes.find(
                (n) => n.folder === folder || n.folder.startsWith(`${folder}/`)
              );
              if (firstInFolder) {
                void openNoteById(firstInFolder.id);
              }
            }}
            onToggleTodo={async (todo) => {
              try {
                if (!todo.rawHash) {
                  await refreshOverview();
                  showToast('待办列表已刷新，请重新确认勾选');
                  return;
                }
                await api.toggleTodo({
                  noteId: todo.noteId,
                  line: todo.line,
                  done: !todo.done,
                  expectedHash: todo.rawHash,
                  expectedText: todo.text,
                  expectedDone: todo.done,
                });
                await refreshOverview();
                if (activeNote?.id === todo.noteId) {
                  const fresh = await api.getNote(todo.noteId);
                  setActiveNote(fresh);
                }
                showToast(!todo.done ? '已完成待办，悬赏金已上涨！' : '已重新打开待办');
              } catch (err) {
                await refreshOverview();
                showToast(err instanceof Error ? err.message : '任务已变化，请重新确认');
              }
            }}
            onAddTodo={async (text, folder) => {
              try {
                await api.addTodo({ text, folder });
                await refreshOverview();
                showToast('已添加待办事项');
              } catch (err) {
                showToast(err instanceof Error ? err.message : '添加待办失败');
              }
            }}
            onSelectNote={(id) => void openNoteById(id)}
            onSelectFile={(file) => {
              setActiveFile(file);
              setActiveView('file');
            }}
            onUploadFiles={async (files, folder) => {
              try {
                const res = await api.uploadWorkFiles(files, folder);
                await refreshOverview();
                showToast(`已归档 ${res.uploadedCount} 个项目文件`);
                if (res.files?.[0]) {
                  setActiveFile(res.files[0]);
                  setActiveView('file');
                }
              } catch (err) {
                showToast(err instanceof Error ? err.message : '上传失败');
              }
            }}
            onSelectSpace={handleSelectSpace}
            onOpenCreateNote={(folder, templateId) =>
              setCreateNoteState({
                open: true,
                folder: folder || activeSpace.defaultFolder || settings?.defaultFolder || '00-Inbox-灵感收件箱',
                templateId,
              })
            }
            onOpenDailyNote={() => void handleOpenDailyNote()}
            onOpenWeeklyReport={() => setWeeklyReportOpen(true)}
            onOpenChopperCheckup={() => setChopperOpen(true)}
            onOpenBrookReview={() => setBrookOpen(true)}
            onOpenBackup={() => setBackupOpen(true)}
            onOpenCommandPalette={() => setCommandOpen(true)}
            onUpdateProjectStatus={(note, nextStatus) => void handleUpdateProjectStatus(note, nextStatus)}
            onUpdateIssueStatus={(note, nextStatus) => void handleUpdateIssueStatus(note, nextStatus)}
            onPromoteIssueToSkill={(id) => void handlePromoteIssueToSkill(id)}
            onChangeView={setActiveView}
            onRefreshOverview={() => void refreshOverview()}
          />
        )}

        {activeView === 'note' && noteReloadError && !activeNote && (
          <div className="h-full flex items-center justify-center p-6">
            <div className="max-w-md w-full rounded-2xl border border-rose-500/35 bg-[var(--bg-elevated)] p-5 shadow-sm space-y-3 text-xs">
              <div className="font-bold text-rose-700 dark:text-rose-300 text-sm">当前笔记重载失败，已停用旧编辑区</div>
              <p className="text-[var(--text-muted)] leading-relaxed break-all">
                路径：{noteReloadError.noteId}
                <br />
                原因：{noteReloadError.message}
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setNoteReloadError(null);
                    setActiveView('dashboard');
                  }}
                  className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  返回首页
                </button>
                <button
                  type="button"
                  onClick={() => void reloadAfterRestore()}
                  className="px-3.5 py-1.5 rounded-lg bg-[var(--ocean)] text-white font-semibold cursor-pointer"
                >
                  重新加载
                </button>
              </div>
            </div>
          </div>
        )}

        {activeView === 'note' && activeNote && (
          <NoteWorkspace
            key={`${activeNote.id}:${vaultEpoch}`}
            note={activeNote}
            vaultKey={vaultKey}
            restoreBusy={restoreBusy}
            notes={overview?.notes || []}
            openTabs={openTabs}
            canGoBack={canGoBack}
            canGoForward={canGoForward}
            focusMode={focusMode}
            isDark={isDark}
            layout={editorLayout}
            jumpTarget={jumpTarget}
            lastSearchContext={lastSearchCtx}
            onReturnToSearch={() => setCommandOpen(true)}
            onChangeLayout={setEditorLayout}
            onToggleFocusMode={() => setFocusMode((f) => !f)}
            onGoBack={handleGoBack}
            onGoForward={handleGoForward}
            onCloseTab={handleCloseTab}
            onNoteUpdated={(updated) => {
              setActiveNote(updated);
              setOpenTabs((prev) =>
                prev.map((t) => (t.id === updated.id ? { id: updated.id, title: updated.title } : t))
              );
              void refreshOverview();
            }}
            onNotePersisted={(updated) => {
              // P0-2: ALWAYS refresh overview/todo stats even if NoteWorkspace already switched or unmounted!
              setOpenTabs((prev) =>
                prev.map((t) => (t.id === updated.id ? { id: updated.id, title: updated.title } : t))
              );
              setActiveNote((curr) => (curr && curr.id === updated.id ? updated : curr));
              void refreshOverview();
            }}
            onOpenNote={(id) => void openNoteById(id)}
            onOpenWikiLink={(target) => void handleOpenWikiLink(target)}
            onSelectTag={(tag) => {
              setActiveSpaceId('all');
              setSelectedTag(tag);
              setSidebarCollapsed(false);
              setFocusMode(false);
            }}
            onOpenRenameModal={() => setRenameOpen(true)}
            onDuplicateNote={(id) => void handleDuplicateNote(id)}
            onDeleteNote={(id) => void handleDeleteNote(id)}
            onPromoteIssueToSkill={(id) => void handlePromoteIssueToSkill(id)}
            onDirtyChange={setNoteDirty}
            onSavingChange={setNoteSaving}
            saveControllerRef={noteSaveRef}
            projectsList={overview?.stats.workStats?.projectsList || []}
            onToast={showToast}
          />
        )}

        {activeView === 'file' && fileReloadError && !activeFile && (
          <div className="h-full flex items-center justify-center p-6">
            <div className="max-w-md w-full rounded-2xl border border-rose-500/35 bg-[var(--bg-elevated)] p-5 shadow-sm space-y-3 text-xs">
              <div className="font-bold text-rose-700 dark:text-rose-300 text-sm">当前工作文件重载失败，已停用旧预览</div>
              <p className="text-[var(--text-muted)] leading-relaxed break-all">
                路径：{fileReloadError.fileId}
                <br />
                原因：{fileReloadError.message}
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setFileReloadError(null);
                    setActiveView('dashboard');
                  }}
                  className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  返回首页
                </button>
                <button
                  type="button"
                  onClick={() => void reloadAfterRestore()}
                  className="px-3.5 py-1.5 rounded-lg bg-[var(--ocean)] text-white font-semibold cursor-pointer"
                >
                  重新加载
                </button>
              </div>
            </div>
          </div>
        )}

        {activeView === 'file' && activeFile && (
          <WorkFileViewer
            key={`${activeFile.id}:${vaultEpoch}`}
            file={activeFile}
            restoreBusy={restoreBusy}
            onDirtyChange={setFileDirty}
            onSavingChange={setFileSaving}
            saveControllerRef={workFileSaveRef}
            onFileUpdated={(updated) => {
              setActiveFile(updated);
              void refreshOverview();
            }}
            onDeleteFile={(id) => {
              void (async () => {
                try {
                  await api.deleteFile(id, false);
                  setActiveFile(null);
                  setActiveView('dashboard');
                  await refreshOverview();
                  showToast('文件已移入回收站');
                } catch (err) {
                  showToast(err instanceof Error ? err.message : '删除失败');
                }
              })();
            }}
            onToast={showToast}
          />
        )}

        {activeView === 'codex' && (
          <CrewCodexView
            captainAvatar={captainAvatar}
            aiAvatar={aiAvatar}
            onSelectCaptainAvatar={(charId) => {
              void (async () => {
                const saved = await api.saveSettings({ captainAvatar: charId });
                setSettings(saved);
                showToast('已更新悬赏令船长头像！');
              })();
            }}
            onSelectAiAvatar={(charId) => {
              void (async () => {
                const saved = await api.saveSettings({ aiAvatar: charId });
                setSettings(saved);
                showToast('已更新 AI 副船长头像！');
              })();
            }}
          />
        )}

        {activeView === 'graph' && (
          <Suspense
            fallback={
              <div className="h-full flex items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>正在加载知识图谱引擎...</span>
              </div>
            }
          >
            <GraphView
              isDark={isDark}
              onOpenNote={(id) => void openNoteById(id)}
              onCreateMissingNote={(title) => void handleOpenWikiLink(title)}
            />
          </Suspense>
        )}

        {activeView === 'ai' && (
          <Suspense
            fallback={
              <div className="h-full flex items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>正在加载 AI 知识库助手...</span>
              </div>
            }
          >
            <AiVaultView
              isDark={isDark}
              notes={overview?.notes || []}
              settings={settings}
              onOpenNote={(id) => void openNoteById(id)}
              onOpenWikiLink={(target) => void handleOpenWikiLink(target)}
              onSelectTag={(tag) => {
                setActiveSpaceId('all');
                setSelectedTag(tag);
                setSidebarCollapsed(false);
                setFocusMode(false);
              }}
              onOpenSettings={() => setSettingsOpen(true)}
            />
          </Suspense>
        )}
      </main>

      {/* Modals & Command Palette */}
      <CommandPalette
        open={commandOpen}
        isDark={isDark}
        currentSpaceFolder={activeSpace.id !== 'all' ? activeSpace.defaultFolder : undefined}
        currentSpaceName={activeSpace.name}
        initialSearch={lastSearchCtx}
        onClose={() => setCommandOpen(false)}
        onSelectNote={(id, meta) => void openNoteById(id, { ...meta, pushHistory: true })}
        onSelectFile={(file) => {
          setActiveFile(file);
          setActiveView('file');
        }}
        onChangeView={setActiveView}
        onOpenCreateNote={() =>
          setCreateNoteState({
            open: true,
            folder: activeSpace.defaultFolder || settings?.defaultFolder || '00-Inbox-灵感收件箱',
          })
        }
        onOpenDailyNote={() => void handleOpenDailyNote()}
        onToggleTheme={() => void handleToggleTheme()}
      />

      <CreateNoteModal
        open={createNoteState.open}
        folders={overview?.folders || []}
        templates={overview?.templates || []}
        defaultFolder={createNoteState.folder || activeSpace.defaultFolder || '00-Inbox-灵感收件箱'}
        defaultTemplateId={createNoteState.templateId}
        onClose={() => setCreateNoteState({ open: false })}
        onCreated={(created) => {
          void refreshOverview();
          setActiveNote(created);
          setActiveView('note');
          registerNoteInTabsAndHistory(created, true);
          showToast(`已创建笔记：${created.title}`);
        }}
      />

      <RenameMoveModal
        open={renameOpen}
        note={activeNote}
        folders={overview?.folders || []}
        onClose={() => setRenameOpen(false)}
        onRenamed={(updated, updatedLinksCount) => {
          setActiveNote(updated);
          registerNoteInTabsAndHistory(updated, false);
          void refreshOverview();
          showToast(
            updatedLinksCount > 0
              ? `已更新名称/目录，并同步修复 ${updatedLinksCount} 处双向链接`
              : '笔记名称与目录已更新'
          );
        }}
      />

      <CreateFolderModal
        open={createFolderOpen}
        onClose={() => setCreateFolderOpen(false)}
        onCreated={() => {
          void refreshOverview();
          showToast('文件夹已创建');
        }}
      />

      <CreateSpaceModal
        open={createSpaceOpen}
        onClose={() => setCreateSpaceOpen(false)}
        onCreateSpace={handleCreateCustomSpace}
      />

      <TrashModal
        open={trashOpen}
        onClose={() => setTrashOpen(false)}
        onRestored={(note) => {
          setActiveNote(note);
          setActiveView('note');
          registerNoteInTabsAndHistory(note, true);
          showToast(`已恢复笔记：${note.title}`);
        }}
        onRestoredFile={(file) => {
          setActiveFile(file);
          setActiveView('file');
          void refreshOverview();
          showToast(`已恢复文件：${file.fileName}`);
        }}
        onChanged={() => void refreshOverview()}
      />

      <ImportModal
        open={importOpen}
        folders={overview?.folders || []}
        onClose={() => setImportOpen(false)}
        onImported={(count) => {
          void refreshOverview();
          showToast(`成功导入 ${count} 篇 Markdown 笔记`);
        }}
      />

      <BackupModal
        open={backupOpen}
        hasUnsavedChanges={noteDirty || fileDirty}
        hasSavingInFlight={noteSaving || fileSaving}
        unsavedLabel={fileDirty || fileSaving ? activeFile?.fileName : activeNote?.title}
        onSaveBeforeRestore={handleSaveBeforeRestore}
        onClose={() => setBackupOpen(false)}
        onBeforeRestore={handleBeforeRestore}
        onRestoreAborted={handleRestoreAborted}
        onRestoreCommitted={handleRestoreCommitted}
        onReloadAfterRestore={reloadAfterRestore}
        onToast={showToast}
      />

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        onClose={() => setSettingsOpen(false)}
        onSaved={(next) => {
          setSettings(next);
          showToast('设置已保存');
        }}
      />

      <WeeklyReportModal
        open={weeklyReportOpen}
        onClose={() => setWeeklyReportOpen(false)}
        onSavedNote={(note) => {
          void refreshOverview();
          setActiveNote(note);
          setActiveView('note');
          registerNoteInTabsAndHistory(note, true);
          showToast(`已保存周报：${note.title}`);
        }}
        onToast={showToast}
      />

      <ChopperCheckupModal
        open={chopperOpen}
        notes={overview?.notes || []}
        conflicts={overview?.stats.conflicts || []}
        dismissedConflicts={settings?.dismissedConflicts}
        onClose={() => setChopperOpen(false)}
        onSelectNote={(id) => void openNoteById(id)}
        onResolveConflict={(conflict, mode) => {
          setChopperOpen(false);
          setConflictModal({ conflict, mode });
        }}
        onDismissConflict={(conflict) => void handleDismissConflict(conflict)}
        onRestoreConflict={(noteId) => void handleRestoreConflict(noteId)}
      />

      <ConflictResolveModal
        conflict={conflictModal?.conflict || null}
        mode={conflictModal?.mode || 'retype'}
        folders={overview?.folders || []}
        notes={overview?.notes || []}
        onClose={() => setConflictModal(null)}
        onConfirmRetype={handleConfirmRetypeConflict}
        onConfirmMove={handleConfirmMoveConflict}
      />

      <BrookReviewModal
        open={brookOpen}
        notes={overview?.notes || []}
        onClose={() => setBrookOpen(false)}
        onSelectNote={(id) => void openNoteById(id)}
      />

      {toast && (
        <div className="fixed right-5 bottom-5 z-50 px-4 py-2.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-xs font-medium text-[var(--text-primary)] shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
}
