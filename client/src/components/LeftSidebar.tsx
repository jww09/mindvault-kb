import React, { useMemo, useState } from 'react';
import {
  Archive,
  BookOpen,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Download,
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Hash,
  Home,
  Inbox,
  Layers,
  Moon,
  Network,
  PanelLeftClose,
  Pin,
  Plus,
  Search,
  Settings,
  Sparkles,
  Sprout,
  Sun,
  Trees,
  Upload,
} from 'lucide-react';
import type { NoteSummary, ThemeMode, VaultOverview, ViewMode } from '../types';

interface LeftSidebarProps {
  overview: VaultOverview | null;
  kbName: string;
  activeView: ViewMode;
  activeNoteId: string | null;
  selectedTag: string | null;
  theme: ThemeMode;
  isDark: boolean;
  onChangeView: (view: ViewMode) => void;
  onSelectNote: (id: string) => void;
  onSelectTag: (tag: string | null) => void;
  onOpenCommandPalette: () => void;
  onOpenCreateNote: (folder?: string) => void;
  onOpenCreateFolder: () => void;
  onOpenDailyNote: () => void;
  onOpenImport: () => void;
  onOpenSettings: () => void;
  onToggleTheme: () => void;
  onCollapse: () => void;
}

const FOLDER_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  '00-Inbox-灵感收件箱': Inbox,
  '01-Projects-当前项目': Layers,
  '02-Areas-长期领域': BookOpen,
  '03-Resources-知识资源': FileText,
  '04-Zettelkasten-永久卡片': Sparkles,
  '05-Daily-日记复盘': CalendarDays,
  '06-Archives-归档库': Archive,
};

const STATUS_ITEMS = [
  { key: 'seed', label: '萌芽 Seed', Icon: Sprout, color: 'text-amber-500' },
  { key: 'growing', label: '生长 Growing', Icon: Sprout, color: 'text-emerald-500' },
  { key: 'evergreen', label: '常青 Evergreen', Icon: Trees, color: 'text-teal-500' },
  { key: 'archived', label: '归档 Archived', Icon: Archive, color: 'text-gray-400' },
];

export const LeftSidebar: React.FC<LeftSidebarProps> = ({
  overview,
  kbName,
  activeView,
  activeNoteId,
  selectedTag,
  isDark,
  onChangeView,
  onSelectNote,
  onSelectTag,
  onOpenCommandPalette,
  onOpenCreateNote,
  onOpenCreateFolder,
  onOpenDailyNote,
  onOpenImport,
  onOpenSettings,
  onToggleTheme,
  onCollapse,
}) => {
  const [sidebarTab, setSidebarTab] = useState<'tree' | 'tags' | 'status'>('tree');
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({
    '00-Inbox-灵感收件箱': true,
    '01-Projects-当前项目': true,
    '02-Areas-长期领域': true,
    '03-Resources-知识资源': true,
    '04-Zettelkasten-永久卡片': true,
    '05-Daily-日记复盘': true,
    '06-Archives-归档库': false,
  });
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<string | null>(null);

  const notesByFolder = useMemo(() => {
    const map = new Map<string, NoteSummary[]>();
    if (!overview) return map;
    for (const folder of overview.folders) {
      map.set(folder, []);
    }
    for (const note of overview.notes) {
      const key = note.folder || '';
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(note);
    }
    return map;
  }, [overview]);

  const toggleFolder = (folder: string) => {
    setExpandedFolders((prev) => ({ ...prev, [folder]: !prev[folder] }));
  };

  const tagFilteredNotes = useMemo(() => {
    if (!overview || !selectedTag) return [];
    return overview.notes.filter((n) => n.tags.includes(selectedTag));
  }, [overview, selectedTag]);

  const statusFilteredNotes = useMemo(() => {
    if (!overview) return [];
    if (!selectedStatusFilter) return overview.notes.filter((n) => n.pinned);
    return overview.notes.filter((n) => n.status === selectedStatusFilter);
  }, [overview, selectedStatusFilter]);

  const rootNotes = notesByFolder.get('') || [];
  const allFolders = overview?.folders || [];

  return (
    <aside className="w-[272px] shrink-0 h-full flex flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)] select-none">
      {/* Top Brand Header */}
      <div className="h-12 px-3 flex items-center justify-between border-b border-[var(--border-subtle)] shrink-0">
        <button
          type="button"
          onClick={() => onChangeView('dashboard')}
          className="flex items-center gap-2 min-w-0 text-left cursor-pointer group"
        >
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-blue-600 to-indigo-600 text-white flex items-center justify-center text-xs font-bold shadow-sm shrink-0">
            知
          </div>
          <span className="font-semibold text-[13.5px] truncate text-[var(--text-primary)] group-hover:text-[var(--accent)] transition-colors">
            {kbName}
          </span>
        </button>
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => onOpenCreateNote()}
            title="新建笔记"
            className="p-1.5 rounded-md text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <FilePlus2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onCollapse}
            title="收起侧边栏"
            className="p-1.5 rounded-md text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Quick Search Button */}
      <div className="px-3 pt-2.5 pb-1.5 shrink-0">
        <button
          type="button"
          onClick={onOpenCommandPalette}
          className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-secondary)] transition-colors text-xs cursor-pointer shadow-2xs"
        >
          <span className="flex items-center gap-2">
            <Search className="w-3.5 h-3.5" />
            <span>搜索笔记、标签或命令...</span>
          </span>
          <kbd className="px-1.5 py-0.5 text-[10px] rounded bg-[var(--bg-muted)] border border-[var(--border-subtle)] font-mono">
            Ctrl K
          </kbd>
        </button>
      </div>

      {/* Primary Workspace Nav */}
      <div className="px-2.5 py-1 space-y-0.5 shrink-0">
        <button
          type="button"
          onClick={() => onChangeView('dashboard')}
          className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] font-medium transition-colors cursor-pointer ${
            activeView === 'dashboard'
              ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
          }`}
        >
          <Home className="w-4 h-4 shrink-0" />
          <span>工作台概览</span>
        </button>

        <button
          type="button"
          onClick={onOpenDailyNote}
          className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-2.5">
            <CalendarDays className="w-4 h-4 shrink-0 text-cyan-500" />
            <span>今日日记与复盘</span>
          </span>
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg-muted)] text-[var(--text-muted)]">
            Daily
          </span>
        </button>

        <button
          type="button"
          onClick={() => onChangeView('graph')}
          className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[13px] font-medium transition-colors cursor-pointer ${
            activeView === 'graph'
              ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
          }`}
        >
          <span className="flex items-center gap-2.5">
            <Network className="w-4 h-4 shrink-0 text-pink-500" />
            <span>知识关系图谱</span>
          </span>
          <span className="text-[11px] text-[var(--text-muted)]">
            {overview?.stats.totalLinks ?? 0} 连线
          </span>
        </button>

        <button
          type="button"
          onClick={() => onChangeView('ai')}
          className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[13px] font-medium transition-colors cursor-pointer ${
            activeView === 'ai'
              ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
          }`}
        >
          <span className="flex items-center gap-2.5">
            <Sparkles className="w-4 h-4 shrink-0 text-violet-500" />
            <span>AI 知识库问答</span>
          </span>
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-violet-500/10 text-violet-600 dark:text-violet-400">
            RAG
          </span>
        </button>
      </div>

      {/* Explorer Mode Switcher */}
      <div className="px-3 pt-2 pb-1 shrink-0">
        <div className="grid grid-cols-3 p-0.5 rounded-lg bg-[var(--bg-muted)] border border-[var(--border-subtle)] text-xs">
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
      </div>

      {/* Scrollable Explorer Body */}
      <div className="flex-1 min-h-0 overflow-y-auto px-2 py-1.5">
        {sidebarTab === 'tree' && (
          <div className="space-y-0.5">
            <div className="flex items-center justify-between px-2 py-1 text-[11px] font-medium text-[var(--text-muted)]">
              <span>PARA 笔记目录 ({overview?.stats.totalNotes ?? 0})</span>
              <button
                type="button"
                onClick={onOpenCreateFolder}
                title="新建文件夹"
                className="p-0.5 rounded hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5" />
              </button>
            </div>

            {allFolders.map((folder) => {
              const isOpen = Boolean(expandedFolders[folder]);
              const folderNotes = notesByFolder.get(folder) || [];
              const depth = folder.split('/').length - 1;
              const displayName = folder.split('/').pop() || folder;
              const FolderIcon = FOLDER_ICONS[folder] || (isOpen ? FolderOpen : Folder);

              return (
                <div key={folder}>
                  <div
                    style={{ paddingLeft: `${8 + depth * 12}px` }}
                    className="group flex items-center justify-between pr-1.5 py-1 rounded-lg hover:bg-[var(--bg-hover)] text-[12.5px] text-[var(--text-secondary)]"
                  >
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
                      <FolderIcon className="w-3.5 h-3.5 shrink-0 text-[var(--accent)] opacity-85" />
                      <span className="truncate font-medium">{displayName}</span>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="text-[11px] text-[var(--text-muted)] px-1">
                        {folderNotes.length}
                      </span>
                      <button
                        type="button"
                        onClick={() => onOpenCreateNote(folder)}
                        title={`在 ${displayName} 中新建笔记`}
                        className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-[var(--bg-muted)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer transition-opacity"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {isOpen && folderNotes.length > 0 && (
                    <div className="space-y-0.5 mt-0.5 mb-1">
                      {folderNotes.map((note) => {
                        const isActive = activeView === 'note' && activeNoteId === note.id;
                        return (
                          <button
                            key={note.id}
                            type="button"
                            onClick={() => onSelectNote(note.id)}
                            style={{ paddingLeft: `${26 + depth * 12}px` }}
                            className={`w-full flex items-center justify-between pr-2 py-1.5 rounded-lg text-left text-[12.5px] transition-colors cursor-pointer ${
                              isActive
                                ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            <span className="flex items-center gap-1.5 min-w-0">
                              <FileText className="w-3.5 h-3.5 shrink-0 opacity-60" />
                              <span className="truncate">{note.title}</span>
                            </span>
                            {note.pinned && (
                              <Pin className="w-3 h-3 shrink-0 text-amber-500 rotate-45" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}

            {rootNotes.length > 0 && (
              <div className="pt-1 space-y-0.5">
                {rootNotes.map((note) => {
                  const isActive = activeView === 'note' && activeNoteId === note.id;
                  return (
                    <button
                      key={note.id}
                      type="button"
                      onClick={() => onSelectNote(note.id)}
                      className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-left text-[12.5px] transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <FileText className="w-3.5 h-3.5 shrink-0 opacity-60" />
                        <span className="truncate">{note.title}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {sidebarTab === 'tags' && (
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
              {overview?.tags.length === 0 && (
                <p className="text-xs text-[var(--text-muted)] p-2">暂无标签，在笔记中使用 #标签 即可自动归集。</p>
              )}
            </div>

            {selectedTag && (
              <div className="pt-2 border-t border-[var(--border-subtle)] space-y-1">
                <div className="text-[11px] font-medium text-[var(--text-muted)] px-1">
                  标签「#{selectedTag}」下的笔记 ({tagFilteredNotes.length})
                </div>
                {tagFilteredNotes.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => onSelectNote(n.id)}
                    className={`w-full text-left px-2 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                      activeNoteId === n.id && activeView === 'note'
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                        : 'hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]'
                    }`}
                  >
                    <div className="truncate font-medium">{n.title}</div>
                    <div className="truncate text-[10px] text-[var(--text-muted)]">{n.folder}</div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {sidebarTab === 'status' && (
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
                <span>{overview?.notes.filter((n) => n.pinned).length ?? 0}</span>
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
              {statusFilteredNotes.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => onSelectNote(n.id)}
                  className={`w-full text-left px-2 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                    activeNoteId === n.id && activeView === 'note'
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                      : 'hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]'
                  }`}
                >
                  <div className="truncate font-medium">{n.title}</div>
                  <div className="truncate text-[10px] text-[var(--text-muted)]">{n.folder}</div>
                </button>
              ))}
              {statusFilteredNotes.length === 0 && (
                <p className="text-xs text-[var(--text-muted)] px-2 py-2">该筛选下暂无笔记</p>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Utilities Footer */}
      <div className="p-2 border-t border-[var(--border-subtle)] flex items-center justify-between gap-1 shrink-0">
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={onOpenImport}
            title="批量导入 Markdown (.md)"
            className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <Upload className="w-4 h-4" />
          </button>
          <a
            href="/api/export/zip"
            title="一键打包备份整个知识库 (.zip)"
            className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
          >
            <Download className="w-4 h-4" />
          </a>
          <button
            type="button"
            onClick={onOpenSettings}
            title="知识库与 AI 设置"
            className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          title={isDark ? '切换到浅色模式' : '切换到深色模式'}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
        >
          {isDark ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5" />}
          <span>{isDark ? '浅色' : '深色'}</span>
        </button>
      </div>
    </aside>
  );
};
