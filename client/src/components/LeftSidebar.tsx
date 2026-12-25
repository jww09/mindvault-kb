import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  FolderOutput,
  FolderPlus,
  Hash,
  MonitorDown,
  PanelLeftClose,
  Pencil,
  Pin,
  Plus,
  Search,
  Sprout,
  Target,
  Trash2,
  Trees,
  Upload,
  X,
} from 'lucide-react';
import type { NoteSummary, VaultOverview, ViewMode, WorkFileItem } from '../types';
import { formatFileSize, getFileVisual } from './WorkFileViewer';
import {
  formatFolderDisplayName,
  noteMatchesSpace,
  type ResolvedSpace,
} from '../spaces';
import { formatSpaceCountLabel } from '../utils/noteLabels';
import { CharacterAvatar } from './CharacterAvatar';
import { SPACE_MASCOT_MAP } from '../data/onePieceCharacters';

interface LeftSidebarProps {
  overview: VaultOverview | null;
  activeSpace: ResolvedSpace;
  allSpaces: ResolvedSpace[];
  activeView: ViewMode;
  activeNoteId: string | null;
  activeFileId?: string | null;
  selectedTag: string | null;
  onSelectSpace: (spaceId: string) => void;
  onChangeView: (view: ViewMode) => void;
  onSelectNote: (id: string) => void;
  onSelectFile?: (file: WorkFileItem) => void;
  onSelectTag: (tag: string | null) => void;
  onOpenCommandPalette: () => void;
  onOpenCreateNote: (folder?: string) => void;
  onOpenCreateFolder: () => void;
  onOpenDailyNote: () => void;
  onOpenImport: () => void;
  onOpenBackup?: () => void;
  onDuplicateNote: (id: string) => void;
  onDeleteNote: (id: string) => void;
  onTogglePinNote: (note: NoteSummary) => void;
  onRenameNote?: (note: NoteSummary) => void;
  onRenameFolder?: (folderPath: string, newName: string) => Promise<void>;
  onDeleteFolder?: (folderPath: string, noteCount: number) => Promise<void>;
  onCreateSubfolder?: (parentFolder: string, subName: string) => Promise<void>;
  onUploadFiles?: (files: FileList | File[], folder: string) => Promise<void>;
  onCreateTextFile?: (folder: string, fileName: string) => Promise<void>;
  onRenameFile?: (id: string, newName: string) => Promise<void>;
  onDeleteFile?: (id: string) => Promise<void>;
  onOpenFileExternal?: (id: string) => void;
  onRevealPath?: (relPath: string, selectFile?: boolean) => void;
  onToast?: (msg: string) => void;
  onDeleteCustomSpace?: (spaceId: string) => void;
  onCollapse: () => void;
}

const STATUS_ITEMS = [
  { key: 'seed', label: '萌芽 Seed', Icon: Sprout, color: 'text-amber-500' },
  { key: 'growing', label: '生长 Growing', Icon: Sprout, color: 'text-emerald-500' },
  { key: 'evergreen', label: '常青 Evergreen', Icon: Trees, color: 'text-teal-500' },
  { key: 'archived', label: '归档 Archived', Icon: Archive, color: 'text-gray-400' },
];

export const LeftSidebar: React.FC<LeftSidebarProps> = ({
  overview,
  activeSpace,
  allSpaces,
  activeView,
  activeNoteId,
  activeFileId,
  selectedTag,
  onSelectSpace,
  onChangeView,
  onSelectNote,
  onSelectFile,
  onSelectTag,
  onOpenCommandPalette,
  onOpenCreateNote,
  onOpenCreateFolder,
  onOpenDailyNote,
  onOpenImport,
  onOpenBackup,
  onDuplicateNote,
  onDeleteNote,
  onTogglePinNote,
  onRenameNote,
  onRenameFolder,
  onDeleteFolder,
  onCreateSubfolder,
  onUploadFiles,
  onCreateTextFile,
  onRenameFile,
  onDeleteFile,
  onOpenFileExternal,
  onRevealPath,
  onToast,
  onDeleteCustomSpace,
  onCollapse,
}) => {
  const [sidebarTab, setSidebarTab] = useState<'tree' | 'tags' | 'status'>('tree');
  const [filterText, setFilterText] = useState('');
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<string | null>(null);
  const noteRowRefs = useRef<Record<string, HTMLDivElement | null>>({});

  // Auto-expand the active note's folder (and parents) and scroll row into view
  useEffect(() => {
    if (!activeNoteId || !overview) return;
    const hit = overview.notes.find((n) => n.id === activeNoteId);
    if (!hit) return;
    if (hit.folder) {
      const parts = hit.folder.split('/');
      setExpandedFolders((prev) => {
        let changed = false;
        const next = { ...prev };
        for (let i = 0; i < parts.length; i++) {
          const p = parts.slice(0, i + 1).join('/');
          if (!next[p]) {
            next[p] = true;
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }
    const timer = window.setTimeout(() => {
      noteRowRefs.current[activeNoteId]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [activeNoteId, overview]);
  const [ctxMenu, setCtxMenu] = useState<
    | { kind: 'folder'; x: number; y: number; folder: string; displayName: string; noteCount: number }
    | { kind: 'note'; x: number; y: number; note: NoteSummary }
    | { kind: 'file'; x: number; y: number; file: WorkFileItem }
    | { kind: 'empty'; x: number; y: number }
    | null
  >(null);
  const [renamingFolder, setRenamingFolder] = useState<string | null>(null);
  const [renameFolderInput, setRenameFolderInput] = useState('');
  const [creatingSubParent, setCreatingSubParent] = useState<string | null>(null);
  const [subFolderInput, setSubFolderInput] = useState('');
  const [creatingScriptFolder, setCreatingScriptFolder] = useState<string | null>(null);
  const [scriptNameInput, setScriptNameInput] = useState('');
  const [renamingFileId, setRenamingFileId] = useState<string | null>(null);
  const [renameFileInput, setRenameFileInput] = useState('');
  const [dragFolder, setDragFolder] = useState<string | null>(null);
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('kb-sidebar-width'));
      if (saved >= 200 && saved <= 420) return saved;
    } catch {}
    return 252;
  });
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);
  const searchHotkey = isMac ? '⌘K' : 'Ctrl+K';
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  const startResizeSidebar = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = sidebarWidth;
    let latestW = startW;
    const onMove = (ev: MouseEvent) => {
      latestW = Math.max(200, Math.min(420, startW + (ev.clientX - startX)));
      setSidebarWidth(latestW);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      try {
        localStorage.setItem('kb-sidebar-width', String(latestW));
      } catch {}
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };
  const uploadTargetFolderRef = useRef<string>('');

  useEffect(() => {
    if (!ctxMenu) return;
    const close = () => setCtxMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('click', close);
    window.addEventListener('resize', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('resize', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [ctxMenu]);

  const clampMenuPos = (clientX: number, clientY: number) => ({
    x: Math.min(clientX, Math.max(8, window.innerWidth - 216)),
    y: Math.min(clientY, Math.max(8, window.innerHeight - 280)),
  });

  const openFolderContextMenu = (e: React.MouseEvent, folder: string, displayName: string) => {
    e.preventDefault();
    e.stopPropagation();
    const nCount = (overview?.notes || []).filter(
      (n) => n.folder === folder || n.folder.startsWith(`${folder}/`)
    ).length;
    const fCount = (overview?.files || []).filter(
      (f) => f.folder === folder || f.folder.startsWith(`${folder}/`)
    ).length;
    const { x, y } = clampMenuPos(e.clientX, e.clientY);
    setCtxMenu({ kind: 'folder', x, y, folder, displayName, noteCount: nCount + fCount });
  };

  const openFileContextMenu = (e: React.MouseEvent, file: WorkFileItem) => {
    e.preventDefault();
    e.stopPropagation();
    const { x, y } = clampMenuPos(e.clientX, e.clientY);
    setCtxMenu({ kind: 'file', x, y, file });
  };

  const triggerUploadToFolder = (folder: string) => {
    uploadTargetFolderRef.current = folder || activeSpace.defaultFolder || '01-Projects-当前项目';
    uploadInputRef.current?.click();
  };

  const commitCreateScript = async (folder: string) => {
    const fn = scriptNameInput.trim();
    setCreatingScriptFolder(null);
    setScriptNameInput('');
    if (!fn || !onCreateTextFile) return;
    await onCreateTextFile(folder, fn);
    setExpandedFolders((prev) => ({ ...prev, [folder]: true }));
  };

  const commitRenameFile = async (file: WorkFileItem) => {
    const next = renameFileInput.trim();
    setRenamingFileId(null);
    if (!next || next === file.fileName || !onRenameFile) return;
    await onRenameFile(file.id, next);
  };

  const openNoteContextMenu = (e: React.MouseEvent, note: NoteSummary) => {
    e.preventDefault();
    e.stopPropagation();
    const { x, y } = clampMenuPos(e.clientX, e.clientY);
    setCtxMenu({ kind: 'note', x, y, note });
  };

  const startInlineRenameFolder = (folder: string) => {
    const rawSegment = folder.split('/').pop() || folder;
    setRenamingFolder(folder);
    setRenameFolderInput(rawSegment);
    setCtxMenu(null);
  };

  const commitInlineRenameFolder = async (folder: string) => {
    const nextName = renameFolderInput.trim();
    const oldSegment = folder.split('/').pop() || folder;
    setRenamingFolder(null);
    if (!nextName || nextName === oldSegment || !onRenameFolder) return;
    await onRenameFolder(folder, nextName);
  };

  const commitCreateSubfolder = async (parent: string) => {
    const sub = subFolderInput.trim();
    setCreatingSubParent(null);
    setSubFolderInput('');
    if (!sub || !onCreateSubfolder) return;
    await onCreateSubfolder(parent, sub);
    setExpandedFolders((prev) => ({ ...prev, [parent]: true }));
  };

  const isSingleSpaceMode = activeSpace.id !== 'all';

  const scopedNotes = useMemo(() => {
    if (!overview) return [];
    let list = overview.notes.filter((n) => noteMatchesSpace(n.folder, activeSpace));
    const q = filterText.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (n) =>
          n.title.toLowerCase().includes(q) ||
          n.tags.some((t) => t.toLowerCase().includes(q)) ||
          n.excerpt.toLowerCase().includes(q)
      );
    }
    return list;
  }, [overview, activeSpace, filterText]);

  const scopedFolders = useMemo(() => {
    if (!overview) return [];
    return overview.folders.filter((f) => noteMatchesSpace(f, activeSpace));
  }, [overview, activeSpace]);

  const notesByFolder = useMemo(() => {
    const map = new Map<string, NoteSummary[]>();
    for (const folder of scopedFolders) {
      map.set(folder, []);
    }
    for (const note of scopedNotes) {
      const key = note.folder || '';
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(note);
    }
    return map;
  }, [scopedFolders, scopedNotes]);

  const toggleFolder = (folder: string) => {
    setExpandedFolders((prev) => ({
      ...prev,
      [folder]: !(prev[folder] ?? (isSingleSpaceMode || folder.startsWith('00-') || folder.startsWith('01-'))),
    }));
  };

  const isFolderExpanded = (folder: string) => {
    if (filterText.trim()) return true;
    if (folder in expandedFolders) return expandedFolders[folder];
    return isSingleSpaceMode || folder.startsWith('00-') || folder.startsWith('01-');
  };

  const findSpaceIdForFolder = (folder: string): string | null => {
    const top = folder.split('/')[0];
    const found = allSpaces.find((s) => s.id !== 'all' && s.folders.includes(top));
    return found?.id || null;
  };

  const openStandaloneWindow = () => {
    const url = `/?space=${encodeURIComponent(activeSpace.id)}&standalone=1`;
    window.open(url, `grandline_${activeSpace.id}`, 'popup=yes,width=1260,height=820');
  };

  const tagFilteredNotes = useMemo(() => {
    if (!selectedTag) return [];
    return scopedNotes.filter((n) => n.tags.includes(selectedTag));
  }, [scopedNotes, selectedTag]);

  const statusFilteredNotes = useMemo(() => {
    if (!selectedStatusFilter) return scopedNotes.filter((n) => n.pinned);
    return scopedNotes.filter((n) => n.status === selectedStatusFilter);
  }, [scopedNotes, selectedStatusFilter]);

  const scopedFiles = useMemo(() => {
    if (!overview?.files) return [];
    let list = overview.files.filter((f) => noteMatchesSpace(f.folder, activeSpace));
    const q = filterText.trim().toLowerCase();
    if (q) {
      list = list.filter((f) => f.fileName.toLowerCase().includes(q) || f.ext.toLowerCase().includes(q));
    }
    return list;
  }, [overview?.files, activeSpace, filterText]);

  const filesByFolder = useMemo(() => {
    const map = new Map<string, WorkFileItem[]>();
    for (const folder of scopedFolders) map.set(folder, []);
    for (const file of scopedFiles) {
      const key = file.folder || '';
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(file);
    }
    return map;
  }, [scopedFolders, scopedFiles]);

  const renderFileRow = (file: WorkFileItem, indentPx = 10) => {
    const isActive = activeView === 'file' && activeFileId === file.id;
    const { Icon, color } = getFileVisual(file.kind);
    return (
      <div
        key={`file:${file.id}`}
        style={{ paddingLeft: `${indentPx}px` }}
        onContextMenu={(e) => openFileContextMenu(e, file)}
        className={`group flex items-center justify-between pr-1.5 py-1.5 rounded-lg transition-colors ${
          isActive
            ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
        }`}
      >
        {renamingFileId === file.id ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void commitRenameFile(file);
            }}
            className="flex items-center gap-1.5 flex-1 min-w-0"
          >
            <Icon className={`w-3.5 h-3.5 shrink-0 ${color}`} />
            <input
              autoFocus
              value={renameFileInput}
              onChange={(e) => setRenameFileInput(e.target.value)}
              onBlur={() => void commitRenameFile(file)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setRenamingFileId(null);
              }}
              className="flex-1 min-w-0 px-1.5 py-0.5 rounded border border-[var(--accent)] bg-[var(--bg-elevated)] text-xs text-[var(--text-primary)] focus:outline-none"
            />
          </form>
        ) : (
          <button
            type="button"
            onClick={() => onSelectFile?.(file)}
            title={`${file.fileName} (${formatFileSize(file.size)})`}
            className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
          >
            <Icon className={`w-3.5 h-3.5 shrink-0 ${color}`} />
            <span className="truncate text-[12.5px]">{file.fileName}</span>
          </button>
        )}
        <span className="text-[9.5px] uppercase text-[var(--text-muted)] shrink-0 ml-1 opacity-75">
          {file.ext.replace('.', '') || 'file'}
        </span>
      </div>
    );
  };

  const renderNoteRow = (note: NoteSummary, indentPx = 10) => {
    const isActive = activeView === 'note' && activeNoteId === note.id;
    return (
      <div
        key={note.id}
        ref={(el) => {
          noteRowRefs.current[note.id] = el;
        }}
        style={{ paddingLeft: `${indentPx}px` }}
        onContextMenu={(e) => openNoteContextMenu(e, note)}
        title={note.folder ? `${note.folder}/${note.fileName}` : note.fileName}
        className={`group flex items-center justify-between pr-1.5 py-1.5 rounded-lg transition-colors ${
          isActive
            ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
        }`}
      >
        <button
          type="button"
          onClick={() => onSelectNote(note.id)}
          className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
        >
          <FileText className="w-3.5 h-3.5 shrink-0 opacity-60" />
          <span className="truncate text-[13px]">{note.title}</span>
        </button>

        <div className="flex items-center gap-0.5 shrink-0">
          {note.pinned && (
            <Pin className="w-3 h-3 text-amber-500 rotate-45 group-hover:hidden mr-1" />
          )}
          <div className="hidden group-hover:flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => onTogglePinNote(note)}
              title={note.pinned ? '取消置顶' : '置顶'}
              className="p-1 rounded hover:bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-amber-500 cursor-pointer"
            >
              <Pin className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => onDuplicateNote(note.id)}
              title="创建副本"
              className="p-1 rounded hover:bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <Copy className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => onDeleteNote(note.id)}
              title="移至回收站"
              className="p-1 rounded hover:bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:text-rose-500 cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        </div>
      </div>
    );
  };

  const headerCountLabel = useMemo(() => {
    const ws = overview?.stats.workStats;
    const pendingTodos = overview?.stats.pendingTodos ?? (overview?.todos || []).filter((t) => !t.done).length;
    return formatSpaceCountLabel(activeSpace.id, {
      totalNotes: overview?.stats.totalNotes ?? 0,
      scopedNotes: scopedNotes.length,
      activeProjects: ws?.activeProjects ?? 0,
      openIssues: (ws?.openIssues ?? 0) + (ws?.investigatingIssues ?? 0),
      pendingTodos,
      skillsCount: ws?.skillsCount ?? 0,
    });
  }, [overview, activeSpace.id, scopedNotes.length]);

  return (
    <aside
      style={{ width: `${sidebarWidth}px` }}
      className="relative shrink-0 h-full flex flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)] select-none"
    >
      <div
        onMouseDown={startResizeSidebar}
        title="拖动调整侧栏宽度"
        className="absolute right-0 top-0 bottom-0 w-1 cursor-col-resize hover:bg-[var(--accent)]/40 z-20 transition-colors"
      />
      {/* Focused Space Header */}
      <div className="h-12 px-3 flex items-center justify-between border-b border-[var(--border-subtle)] shrink-0">
        <button
          type="button"
          onClick={() => onChangeView('dashboard')}
          className="flex items-center gap-2 min-w-0 text-left cursor-pointer group"
        >
          <CharacterAvatar
            characterId={SPACE_MASCOT_MAP[activeSpace.id] || 'luffy'}
            size="xs"
            rounded="full"
            className="op-portrait-tint"
          />
          <div className="min-w-0">
            <div className="font-semibold text-[13.5px] truncate text-[var(--text-primary)] group-hover:text-[var(--accent)]">
              {activeSpace.name}
            </div>
            <div className="text-[10.5px] text-[var(--text-muted)] truncate leading-tight">
              {headerCountLabel}
            </div>
          </div>
        </button>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => onOpenCreateNote(activeSpace.defaultFolder)}
            title={`在「${activeSpace.name}」新建笔记`}
            className="p-1.5 rounded-md text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <FilePlus2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={openStandaloneWindow}
            title={`以独立客户端窗口打开「${activeSpace.name}」`}
            className="p-1.5 rounded-md text-[var(--text-secondary)] hover:text-[var(--accent)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onCollapse}
            title="收起侧边栏 (Ctrl+\)"
            className="p-1.5 rounded-md text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Inline Filter + Global Command Trigger */}
      <div className="px-2.5 pt-2.5 pb-1.5 space-y-2 shrink-0">
        <div className="relative flex items-center">
          <Search className="w-3.5 h-3.5 absolute left-2.5 text-[var(--text-muted)] pointer-events-none" />
          <input
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder={isSingleSpaceMode ? `筛选 ${activeSpace.shortName} 笔记...` : '筛选目录或笔记...'}
            className="w-full pl-8 pr-7 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
          />
          {filterText ? (
            <button
              type="button"
              onClick={() => setFilterText('')}
              className="absolute right-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenCommandPalette}
              title={`打开全库搜索 (${searchHotkey})`}
              className="absolute right-1.5 px-1.5 py-0.5 text-[10px] rounded bg-[var(--bg-muted)] border border-[var(--border-subtle)] font-mono text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {searchHotkey}
            </button>
          )}
        </div>

        {/* Daily Space Quick Action OR All-Space Filter Tabs */}
        {activeSpace.id === 'daily' ? (
          <button
            type="button"
            onClick={onOpenDailyNote}
            className="w-full py-1.5 px-3 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-medium hover:opacity-90 flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <CalendarDays className="w-3.5 h-3.5" />
            <span>打开 / 新建今日日记</span>
          </button>
        ) : !isSingleSpaceMode ? (
          <div className="grid grid-cols-3 p-0.5 rounded-lg bg-[var(--bg-muted)] border border-[var(--border-subtle)] text-[11px]">
            {[
              { id: 'tree', label: '目录' },
              { id: 'tags', label: `标签 (${overview?.tags.length ?? 0})` },
              { id: 'status', label: '状态' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSidebarTab(tab.id as 'tree' | 'tags' | 'status')}
                className={`py-1 rounded-md font-medium transition-colors cursor-pointer ${
                  sidebarTab === tab.id
                    ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-2xs'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {/* Scrollable Note List */}
      <div
        className="flex-1 min-h-0 overflow-y-auto px-2 py-1.5"
        onScroll={() => ctxMenu && setCtxMenu(null)}
        onContextMenu={(e) => {
          if (e.target === e.currentTarget) {
            e.preventDefault();
            const { x, y } = clampMenuPos(e.clientX, e.clientY);
            setCtxMenu({ kind: 'empty', x, y });
          }
        }}
      >
        {(isSingleSpaceMode || sidebarTab === 'tree') && (
          <div className="space-y-1">
            {isSingleSpaceMode ? (
              <div className="space-y-1">
                {scopedFolders.map((folder) => {
                  const notesInFolder = notesByFolder.get(folder) || [];
                  const isTopLevelOfSpace = activeSpace.folders.includes(folder);
                  if (isTopLevelOfSpace) {
                    return (
                    <div key={folder} className="space-y-0.5">
                      {notesInFolder.map((n) => renderNoteRow(n, 8))}
                      {(filesByFolder.get(folder) || []).map((f) => renderFileRow(f, 8))}
                    </div>
                    );
                  }
                  const isOpen = isFolderExpanded(folder);
                  const subName = folder.split('/').pop() || folder;
                  return (
                    <div key={folder} className="pt-1">
                      <div
                        onContextMenu={(e) => openFolderContextMenu(e, folder, subName)}
                        className="group flex items-center justify-between px-2 py-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-xs text-[var(--text-secondary)]"
                      >
                        {renamingFolder === folder ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              void commitInlineRenameFolder(folder);
                            }}
                            className="flex items-center gap-1.5 flex-1 min-w-0"
                          >
                            <Folder className="w-3.5 h-3.5 shrink-0 text-[var(--accent)]" />
                            <input
                              autoFocus
                              value={renameFolderInput}
                              onChange={(e) => setRenameFolderInput(e.target.value)}
                              onBlur={() => void commitInlineRenameFolder(folder)}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') {
                                  e.preventDefault();
                                  setRenamingFolder(null);
                                }
                              }}
                              className="flex-1 min-w-0 px-1.5 py-0.5 rounded border border-[var(--accent)] bg-[var(--bg-elevated)] text-xs text-[var(--text-primary)] focus:outline-none"
                            />
                          </form>
                        ) : (
                          <button
                            type="button"
                            onClick={() => toggleFolder(folder)}
                            className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer font-medium"
                          >
                            {isOpen ? (
                              <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                            )}
                            {isOpen ? (
                              <FolderOpen className="w-3.5 h-3.5 text-[var(--accent)]" />
                            ) : (
                              <Folder className="w-3.5 h-3.5 text-[var(--accent)]" />
                            )}
                            <span className="truncate">{subName}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenCreateNote(folder)}
                          className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-[var(--bg-muted)] cursor-pointer"
                          title="新建子笔记"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {creatingSubParent === folder && (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void commitCreateSubfolder(folder);
                          }}
                          className="pl-6 pr-2 py-1"
                        >
                          <input
                            autoFocus
                            value={subFolderInput}
                            onChange={(e) => setSubFolderInput(e.target.value)}
                            onBlur={() => void commitCreateSubfolder(folder)}
                            onKeyDown={(e) => {
                              if (e.key === 'Escape') {
                                setCreatingSubParent(null);
                                setSubFolderInput('');
                              }
                            }}
                            placeholder="输入子文件夹名回车..."
                            className="w-full px-2 py-1 rounded border border-[var(--accent)] bg-[var(--bg-elevated)] text-xs focus:outline-none"
                          />
                        </form>
                      )}
                      {isOpen && (
                        <div className="space-y-0.5 mt-0.5">
                          {notesInFolder.map((n) => renderNoteRow(n, 22))}
                          {(filesByFolder.get(folder) || []).map((f) => renderFileRow(f, 22))}
                        </div>
                      )}
                    </div>
                  );
                })}

                {scopedNotes.length === 0 && (
                  <div className="px-3 py-8 text-center space-y-3">
                    <p className="text-xs text-[var(--text-muted)]">
                      {filterText ? '没有匹配的笔记' : `「${activeSpace.name}」暂时空空如也`}
                    </p>
                    {!filterText && (
                      <button
                        type="button"
                        onClick={() => onOpenCreateNote(activeSpace.defaultFolder)}
                        className="px-3 py-1.5 rounded-lg bg-[var(--accent)] text-white text-xs font-medium cursor-pointer"
                      >
                        + 写第一篇笔记
                      </button>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-1">
                <div className="flex items-center justify-between px-2 py-1 text-[11px] font-medium text-[var(--text-muted)]">
                  <span>全部目录</span>
                  <div className="flex items-center gap-1">
                    {onUploadFiles && (
                      <button
                        type="button"
                        onClick={() => triggerUploadToFolder(activeSpace.defaultFolder || '01-Projects-当前项目')}
                        title="上传工作文档 / PDF / Word / 脚本"
                        className="p-0.5 rounded hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onOpenCreateFolder}
                      title="新建文件夹"
                      className="p-0.5 rounded hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <FolderPlus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {scopedFolders.map((folder) => {
                  const isOpen = isFolderExpanded(folder);
                  const folderNotes = notesByFolder.get(folder) || [];
                  const folderFiles = filesByFolder.get(folder) || [];
                  const depth = folder.split('/').length - 1;
                  const cleanName = formatFolderDisplayName(folder);
                  const targetSpaceId = findSpaceIdForFolder(folder);
                  const isDragTarget = dragFolder === folder;

                  return (
                    <div
                      key={folder}
                      onDragOver={(e) => {
                        if (e.dataTransfer.types.includes('Files')) {
                          e.preventDefault();
                          setDragFolder(folder);
                        }
                      }}
                      onDragLeave={() => dragFolder === folder && setDragFolder(null)}
                      onDrop={(e) => {
                        if (e.dataTransfer.files?.length && onUploadFiles) {
                          e.preventDefault();
                          setDragFolder(null);
                          setExpandedFolders((prev) => ({ ...prev, [folder]: true }));
                          void onUploadFiles(e.dataTransfer.files, folder);
                        }
                      }}
                      className={isDragTarget ? 'rounded-lg ring-2 ring-[var(--accent)] bg-[var(--accent-soft)]' : ''}
                    >
                      <div
                        style={{ paddingLeft: `${8 + depth * 12}px` }}
                        onContextMenu={(e) => openFolderContextMenu(e, folder, cleanName)}
                        className="group flex items-center justify-between pr-1.5 py-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[12.5px] text-[var(--text-secondary)]"
                      >
                        {renamingFolder === folder ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              void commitInlineRenameFolder(folder);
                            }}
                            className="flex items-center gap-1.5 flex-1 min-w-0"
                          >
                            <Folder className="w-3.5 h-3.5 shrink-0 text-[var(--accent)]" />
                            <input
                              autoFocus
                              value={renameFolderInput}
                              onChange={(e) => setRenameFolderInput(e.target.value)}
                              onBlur={() => void commitInlineRenameFolder(folder)}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') {
                                  e.preventDefault();
                                  setRenamingFolder(null);
                                }
                              }}
                              className="flex-1 min-w-0 px-1.5 py-0.5 rounded border border-[var(--accent)] bg-[var(--bg-elevated)] text-xs text-[var(--text-primary)] focus:outline-none"
                            />
                          </form>
                        ) : (
                          <button
                            type="button"
                            onClick={() => toggleFolder(folder)}
                            className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer"
                          >
                            {isOpen ? (
                              <ChevronDown className="w-3.5 h-3.5 shrink-0 text-[var(--text-muted)]" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5 shrink-0 text-[var(--text-muted)]" />
                            )}
                            {isOpen ? (
                              <FolderOpen className="w-3.5 h-3.5 shrink-0 text-[var(--accent)] opacity-85" />
                            ) : (
                              <Folder className="w-3.5 h-3.5 shrink-0 text-[var(--accent)] opacity-85" />
                            )}
                            <span className="truncate font-medium">{cleanName}</span>
                          </button>
                        )}
                        <div className="flex items-center gap-1 shrink-0">
                          <span className="text-[11px] text-[var(--text-muted)] px-1 group-hover:hidden">
                            {folderNotes.length + folderFiles.length}
                          </span>
                          <div className="hidden group-hover:flex items-center gap-0.5">
                            {targetSpaceId && (
                              <button
                                type="button"
                                onClick={() => onSelectSpace(targetSpaceId)}
                                title="只看此空间（隐藏其它目录）"
                                className="px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] text-[10px] text-[var(--accent)] border border-[var(--border-subtle)] cursor-pointer"
                              >
                                聚焦
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onOpenCreateNote(folder)}
                              title={`在 ${cleanName} 新建笔记`}
                              className="p-0.5 rounded hover:bg-[var(--bg-muted)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>

                      {creatingSubParent === folder && (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void commitCreateSubfolder(folder);
                          }}
                          style={{ paddingLeft: `${26 + depth * 12}px` }}
                          className="pr-2 py-1"
                        >
                          <input
                            autoFocus
                            value={subFolderInput}
                            onChange={(e) => setSubFolderInput(e.target.value)}
                            onBlur={() => void commitCreateSubfolder(folder)}
                            onKeyDown={(e) => {
                              if (e.key === 'Escape') {
                                setCreatingSubParent(null);
                                setSubFolderInput('');
                              }
                            }}
                            placeholder="输入子文件夹名回车..."
                            className="w-full px-2 py-1 rounded border border-[var(--accent)] bg-[var(--bg-elevated)] text-xs focus:outline-none"
                          />
                        </form>
                      )}

                      {creatingScriptFolder === folder && (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void commitCreateScript(folder);
                          }}
                          style={{ paddingLeft: `${26 + depth * 12}px` }}
                          className="pr-2 py-1"
                        >
                          <input
                            autoFocus
                            value={scriptNameInput}
                            onChange={(e) => setScriptNameInput(e.target.value)}
                            onBlur={() => void commitCreateScript(folder)}
                            onKeyDown={(e) => {
                              if (e.key === 'Escape') {
                                setCreatingScriptFolder(null);
                                setScriptNameInput('');
                              }
                            }}
                            placeholder="如 deploy.sh / note.txt / fix.py"
                            className="w-full px-2 py-1 rounded border border-[var(--accent)] bg-[var(--bg-elevated)] text-xs focus:outline-none"
                          />
                        </form>
                      )}

                      {isOpen && (folderNotes.length > 0 || folderFiles.length > 0) && (
                        <div className="space-y-0.5 mt-0.5 mb-1">
                          {folderNotes.map((note) => renderNoteRow(note, 24 + depth * 12))}
                          {folderFiles.map((file) => renderFileRow(file, 24 + depth * 12))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {!isSingleSpaceMode && sidebarTab === 'tags' && (
          <div className="space-y-2 px-1">
            <div className="flex flex-wrap gap-1.5 pt-1">
              {(overview?.tags || []).map((t) => {
                const active = selectedTag === t.name;
                return (
                  <button
                    key={t.name}
                    type="button"
                    onClick={() => onSelectTag(active ? null : t.name)}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                        : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:border-[var(--accent)]'
                    }`}
                  >
                    <Hash className="w-3 h-3 opacity-75" />
                    <span>{t.name}</span>
                    <span className="opacity-70 text-[10px]">{t.count}</span>
                  </button>
                );
              })}
            </div>

            {selectedTag && (
              <div className="pt-2 border-t border-[var(--border-subtle)] space-y-1">
                <div className="text-[11px] font-medium text-[var(--text-muted)] px-1">
                  #{selectedTag} ({tagFilteredNotes.length})
                </div>
                {tagFilteredNotes.map((n) => renderNoteRow(n, 8))}
              </div>
            )}
          </div>
        )}

        {!isSingleSpaceMode && sidebarTab === 'status' && (
          <div className="space-y-2 px-1">
            <div className="space-y-1 pt-1">
              <button
                type="button"
                onClick={() => setSelectedStatusFilter(null)}
                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs cursor-pointer ${
                  selectedStatusFilter === null
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Pin className="w-3.5 h-3.5 text-amber-500" />
                  <span>置顶收藏</span>
                </span>
                <span>{scopedNotes.filter((n) => n.pinned).length}</span>
              </button>

              {STATUS_ITEMS.map((item) => {
                const Icon = item.Icon;
                const count = overview?.stats.statusCounts[item.key] ?? 0;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setSelectedStatusFilter(item.key)}
                    className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs cursor-pointer ${
                      selectedStatusFilter === item.key
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <Icon className={`w-3.5 h-3.5 ${item.color}`} />
                      <span>{item.label}</span>
                    </span>
                    <span>{count}</span>
                  </button>
                );
              })}
            </div>

            <div className="pt-2 border-t border-[var(--border-subtle)] space-y-1">
              {statusFilteredNotes.map((n) => renderNoteRow(n, 8))}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Utilities Footer */}
      <div className="px-2.5 py-2 border-t border-[var(--border-subtle)] flex items-center justify-between gap-1 shrink-0 text-[11px] text-[var(--text-secondary)]">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onOpenImport}
            title="批量导入 .md"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>导入</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenBackup?.()}
            title="导出笔记与附件 / 完整备份与安全恢复"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>备份/恢复</span>
          </button>
        </div>

        <div className="flex items-center gap-1">
          <a
            href={`/api/spaces/launcher?space=${encodeURIComponent(activeSpace.id)}&name=${encodeURIComponent(activeSpace.name)}`}
            title={`下载「${activeSpace.name}」Windows 独立客户端启动器 (.bat)`}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md hover:bg-[var(--bg-hover)] text-[var(--accent)]"
          >
            <MonitorDown className="w-3.5 h-3.5" />
            <span>客户端</span>
          </a>
          {activeSpace.isCustom && onDeleteCustomSpace && (
            <button
              type="button"
              onClick={() => onDeleteCustomSpace(activeSpace.id)}
              title="移除此自定义空间（保留笔记文件）"
              className="p-1 rounded-md hover:bg-rose-500/10 text-[var(--text-muted)] hover:text-rose-500 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
      {/* Windows-style Right-Click Context Menu */}
      {ctxMenu && (
        <div
          style={{ left: ctxMenu.x, top: ctxMenu.y }}
          onClick={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.preventDefault()}
          className="fixed z-50 min-w-[200px] rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] py-1.5 shadow-2xl text-xs text-[var(--text-primary)] select-none"
        >
          {ctxMenu.kind === 'folder' && (
            <>
              <div className="px-3 py-1 text-[10.5px] font-semibold text-[var(--text-muted)] truncate border-b border-[var(--border-subtle)] mb-1">
                📁 {ctxMenu.displayName}
              </div>
              <button
                type="button"
                onClick={() => {
                  onOpenCreateNote(ctxMenu.folder);
                  setCtxMenu(null);
                }}
                className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--bg-hover)] cursor-pointer text-left"
              >
                <FilePlus2 className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                <span>新建笔记</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setCreatingSubParent(ctxMenu.folder);
                  setSubFolderInput('');
                  setExpandedFolders((prev) => ({ ...prev, [ctxMenu.folder]: true }));
                  setCtxMenu(null);
                }}
                className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--bg-hover)] cursor-pointer text-left"
              >
                <FolderPlus className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                <span>新建子文件夹</span>
              </button>
              {onCreateTextFile && (
                <button
                  type="button"
                  onClick={() => {
                    setCreatingScriptFolder(ctxMenu.folder);
                    setScriptNameInput('');
                    setExpandedFolders((prev) => ({ ...prev, [ctxMenu.folder]: true }));
                    setCtxMenu(null);
                  }}
                  className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--bg-hover)] cursor-pointer text-left"
                >
                  <FileCode2 className="w-3.5 h-3.5 text-violet-500" />
                  <span>新建脚本 / 文本文件</span>
                </button>
              )}
              {onUploadFiles && (
                <button
                  type="button"
                  onClick={() => {
                    const f = ctxMenu.folder;
                    setCtxMenu(null);
                    triggerUploadToFolder(f);
                  }}
                  className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--bg-hover)] cursor-pointer text-left"
                >
                  <Upload className="w-3.5 h-3.5 text-sky-500" />
                  <span>上传文档 (PDF/Word/脚本)</span>
                </button>
              )}
              {findSpaceIdForFolder(ctxMenu.folder) && (
                <button
                  type="button"
                  onClick={() => {
                    const sid = findSpaceIdForFolder(ctxMenu.folder);
                    if (sid) onSelectSpace(sid);
                    setCtxMenu(null);
                  }}
                  className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--bg-hover)] cursor-pointer text-left"
                >
                  <Target className="w-3.5 h-3.5 text-[var(--accent)]" />
                  <span>聚焦此空间</span>
                </button>
              )}
              <div className="my-1 h-px bg-[var(--border-subtle)]" />
              {onRevealPath && (
                <button
                  type="button"
                  onClick={() => {
                    onRevealPath(ctxMenu.folder, false);
                    setCtxMenu(null);
                  }}
                  className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--bg-hover)] cursor-pointer text-left"
                >
                  <FolderOutput className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                  <span>在资源管理器中打开</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(ctxMenu.folder.split('/').pop() || ctxMenu.folder);
                  onToast?.('已复制文件夹名称');
                  setCtxMenu(null);
                }}
                className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--bg-hover)] cursor-pointer text-left"
              >
                <Copy className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                <span>复制名称</span>
              </button>
              <div className="my-1 h-px bg-[var(--border-subtle)]" />
              <button
                type="button"
                onClick={() => startInlineRenameFolder(ctxMenu.folder)}
                className="w-full px-3 py-1.5 flex items-center justify-between gap-2 hover:bg-[var(--bg-hover)] cursor-pointer text-left"
              >
                <span className="flex items-center gap-2">
                  <Pencil className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                  <span>重命名</span>
                </span>
                <span className="text-[10px] text-[var(--text-muted)]">F2</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const targetFolder = ctxMenu.folder;
                  const count = ctxMenu.noteCount;
                  setCtxMenu(null);
                  void onDeleteFolder?.(targetFolder, count);
                }}
                className="w-full px-3 py-1.5 flex items-center justify-between gap-2 hover:bg-rose-500/12 text-rose-600 dark:text-rose-400 cursor-pointer text-left"
              >
                <span className="flex items-center gap-2">
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>删除</span>
                </span>
                <span className="text-[10px] opacity-70">Del</span>
              </button>
            </>
          )}

          {ctxMenu.kind === 'note' && (
            <>
              <div className="px-3 py-1 text-[10.5px] font-semibold text-[var(--text-muted)] truncate border-b border-[var(--border-subtle)] mb-1">
                📄 {ctxMenu.note.title}
              </div>
              <button
                type="button"
                onClick={() => {
                  onSelectNote(ctxMenu.note.id);
                  setCtxMenu(null);
                }}
                className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--bg-hover)] cursor-pointer text-left"
              >
                <FileText className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                <span>打开</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onTogglePinNote(ctxMenu.note);
                  setCtxMenu(null);
                }}
                className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--bg-hover)] cursor-pointer text-left"
              >
                <Pin className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                <span>{ctxMenu.note.pinned ? '取消置顶' : '置顶笔记'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onDuplicateNote(ctxMenu.note.id);
                  setCtxMenu(null);
                }}
                className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--bg-hover)] cursor-pointer text-left"
              >
                <Copy className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                <span>创建副本</span>
              </button>
              <div className="my-1 h-px bg-[var(--border-subtle)]" />
              {onRevealPath && (
                <button
                  type="button"
                  onClick={() => {
                    onRevealPath(ctxMenu.note.id, true);
                    setCtxMenu(null);
                  }}
                  className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--bg-hover)] cursor-pointer text-left"
                >
                  <FolderOutput className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                  <span>在资源管理器中显示</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(ctxMenu.note.title);
                  onToast?.('已复制笔记标题');
                  setCtxMenu(null);
                }}
                className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--bg-hover)] cursor-pointer text-left"
              >
                <Copy className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                <span>复制标题</span>
              </button>
              <div className="my-1 h-px bg-[var(--border-subtle)]" />
              {onRenameNote && (
                <button
                  type="button"
                  onClick={() => {
                    onRenameNote(ctxMenu.note);
                    setCtxMenu(null);
                  }}
                  className="w-full px-3 py-1.5 flex items-center justify-between gap-2 hover:bg-[var(--bg-hover)] cursor-pointer text-left"
                >
                  <span className="flex items-center gap-2">
                    <Pencil className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                    <span>重命名 / 移动</span>
                  </span>
                  <span className="text-[10px] text-[var(--text-muted)]">F2</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  onDeleteNote(ctxMenu.note.id);
                  setCtxMenu(null);
                }}
                className="w-full px-3 py-1.5 flex items-center justify-between gap-2 hover:bg-rose-500/12 text-rose-600 dark:text-rose-400 cursor-pointer text-left"
              >
                <span className="flex items-center gap-2">
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>删除（移入回收站）</span>
                </span>
                <span className="text-[10px] opacity-70">Del</span>
              </button>
            </>
          )}

          {ctxMenu.kind === 'file' && (
            <>
              <div className="px-3 py-1 text-[10.5px] font-semibold text-[var(--text-muted)] truncate border-b border-[var(--border-subtle)] mb-1">
                📎 {ctxMenu.file.fileName}
              </div>
              <button
                type="button"
                onClick={() => {
                  onSelectFile?.(ctxMenu.file);
                  setCtxMenu(null);
                }}
                className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--bg-hover)] cursor-pointer text-left"
              >
                <FileText className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                <span>{ctxMenu.file.editable ? '查看 / 编辑' : '打开预览'}</span>
              </button>
              {onOpenFileExternal && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenFileExternal(ctxMenu.file.id);
                    setCtxMenu(null);
                  }}
                  className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--bg-hover)] cursor-pointer text-left"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                  <span>用本机程序打开</span>
                </button>
              )}
              <a
                href={`/api/files/download?id=${encodeURIComponent(ctxMenu.file.id)}`}
                onClick={() => setCtxMenu(null)}
                className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--bg-hover)] text-left"
              >
                <Download className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                <span>下载副本</span>
              </a>
              {onRevealPath && (
                <button
                  type="button"
                  onClick={() => {
                    onRevealPath(ctxMenu.file.id, true);
                    setCtxMenu(null);
                  }}
                  className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--bg-hover)] cursor-pointer text-left"
                >
                  <FolderOutput className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                  <span>在资源管理器中显示</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(ctxMenu.file.fileName);
                  onToast?.('已复制文件名');
                  setCtxMenu(null);
                }}
                className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--bg-hover)] cursor-pointer text-left"
              >
                <Copy className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                <span>复制文件名</span>
              </button>
              <div className="my-1 h-px bg-[var(--border-subtle)]" />
              <button
                type="button"
                onClick={() => {
                  setRenamingFileId(ctxMenu.file.id);
                  setRenameFileInput(ctxMenu.file.fileName);
                  setCtxMenu(null);
                }}
                className="w-full px-3 py-1.5 flex items-center justify-between gap-2 hover:bg-[var(--bg-hover)] cursor-pointer text-left"
              >
                <span className="flex items-center gap-2">
                  <Pencil className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                  <span>重命名</span>
                </span>
                <span className="text-[10px] text-[var(--text-muted)]">F2</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = ctxMenu.file.id;
                  setCtxMenu(null);
                  void onDeleteFile?.(id);
                }}
                className="w-full px-3 py-1.5 flex items-center justify-between gap-2 hover:bg-rose-500/12 text-rose-600 dark:text-rose-400 cursor-pointer text-left"
              >
                <span className="flex items-center gap-2">
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>删除（移入回收站）</span>
                </span>
                <span className="text-[10px] opacity-70">Del</span>
              </button>
            </>
          )}

          {ctxMenu.kind === 'empty' && (
            <>
              <button
                type="button"
                onClick={() => {
                  onOpenCreateFolder();
                  setCtxMenu(null);
                }}
                className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--bg-hover)] cursor-pointer text-left"
              >
                <FolderPlus className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                <span>新建文件夹</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onOpenCreateNote(activeSpace.defaultFolder);
                  setCtxMenu(null);
                }}
                className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--bg-hover)] cursor-pointer text-left"
              >
                <FilePlus2 className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                <span>新建笔记</span>
              </button>
              {onRevealPath && (
                <>
                  <div className="my-1 h-px bg-[var(--border-subtle)]" />
                  <button
                    type="button"
                    onClick={() => {
                      onRevealPath('', false);
                      setCtxMenu(null);
                    }}
                    className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-[var(--bg-hover)] cursor-pointer text-left"
                  >
                    <FolderOutput className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                    <span>在资源管理器中打开目录</span>
                  </button>
                </>
              )}
            </>
          )}
        </div>
      )}
      {/* Hidden multi-file uploader for PDF, Word, Excel, txt, scripts, etc. */}
      <input
        ref={uploadInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          const list = e.target.files;
          if (list && list.length > 0 && onUploadFiles) {
            void onUploadFiles(list, uploadTargetFolderRef.current || activeSpace.defaultFolder || '01-Projects-当前项目');
          }
          e.target.value = '';
        }}
      />
    </aside>
  );
};
