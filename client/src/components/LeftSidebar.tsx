import React, { useMemo, useState } from 'react';
import {
  Archive,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Hash,
  MonitorDown,
  PanelLeftClose,
  Pin,
  Plus,
  Search,
  Sprout,
  Trash2,
  Trees,
  Upload,
  X,
} from 'lucide-react';
import type { NoteSummary, VaultOverview, ViewMode } from '../types';
import {
  formatFolderDisplayName,
  noteMatchesSpace,
  type ResolvedSpace,
} from '../spaces';
import { CharacterAvatar } from './CharacterAvatar';
import { SPACE_MASCOT_MAP } from '../data/onePieceCharacters';

interface LeftSidebarProps {
  overview: VaultOverview | null;
  activeSpace: ResolvedSpace;
  allSpaces: ResolvedSpace[];
  activeView: ViewMode;
  activeNoteId: string | null;
  selectedTag: string | null;
  onSelectSpace: (spaceId: string) => void;
  onChangeView: (view: ViewMode) => void;
  onSelectNote: (id: string) => void;
  onSelectTag: (tag: string | null) => void;
  onOpenCommandPalette: () => void;
  onOpenCreateNote: (folder?: string) => void;
  onOpenCreateFolder: () => void;
  onOpenDailyNote: () => void;
  onOpenImport: () => void;
  onDuplicateNote: (id: string) => void;
  onDeleteNote: (id: string) => void;
  onTogglePinNote: (note: NoteSummary) => void;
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
  selectedTag,
  onSelectSpace,
  onChangeView,
  onSelectNote,
  onSelectTag,
  onOpenCommandPalette,
  onOpenCreateNote,
  onOpenCreateFolder,
  onOpenDailyNote,
  onOpenImport,
  onDuplicateNote,
  onDeleteNote,
  onTogglePinNote,
  onDeleteCustomSpace,
  onCollapse,
}) => {
  const [sidebarTab, setSidebarTab] = useState<'tree' | 'tags' | 'status'>('tree');
  const [filterText, setFilterText] = useState('');
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<string | null>(null);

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

  const renderNoteRow = (note: NoteSummary, indentPx = 10) => {
    const isActive = activeView === 'note' && activeNoteId === note.id;
    return (
      <div
        key={note.id}
        style={{ paddingLeft: `${indentPx}px` }}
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

  return (
    <aside className="w-[248px] shrink-0 h-full flex flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)] select-none">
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
          <span className="font-semibold text-[13.5px] truncate text-[var(--text-primary)] group-hover:text-[var(--accent)]">
            {activeSpace.name}
          </span>
          <span className="text-[11px] text-[var(--text-muted)] shrink-0">
            {scopedNotes.length}
          </span>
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
              title="打开全库命令搜索面板 (Ctrl+K)"
              className="absolute right-1.5 px-1.5 py-0.5 text-[10px] rounded bg-[var(--bg-muted)] border border-[var(--border-subtle)] font-mono text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              ⌘K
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
      <div className="flex-1 min-h-0 overflow-y-auto px-2 py-1.5">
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
                      </div>
                    );
                  }
                  const isOpen = isFolderExpanded(folder);
                  const subName = folder.split('/').pop() || folder;
                  return (
                    <div key={folder} className="pt-1">
                      <div className="group flex items-center justify-between px-2 py-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-xs text-[var(--text-secondary)]">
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
                        <button
                          type="button"
                          onClick={() => onOpenCreateNote(folder)}
                          className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-[var(--bg-muted)] cursor-pointer"
                          title="新建子笔记"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {isOpen && (
                        <div className="space-y-0.5 mt-0.5">
                          {notesInFolder.map((n) => renderNoteRow(n, 22))}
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
                  <button
                    type="button"
                    onClick={onOpenCreateFolder}
                    title="新建文件夹"
                    className="p-0.5 rounded hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <FolderPlus className="w-3.5 h-3.5" />
                  </button>
                </div>

                {scopedFolders.map((folder) => {
                  const isOpen = isFolderExpanded(folder);
                  const folderNotes = notesByFolder.get(folder) || [];
                  const depth = folder.split('/').length - 1;
                  const cleanName = formatFolderDisplayName(folder);
                  const targetSpaceId = findSpaceIdForFolder(folder);

                  return (
                    <div key={folder}>
                      <div
                        style={{ paddingLeft: `${8 + depth * 12}px` }}
                        className="group flex items-center justify-between pr-1.5 py-1.5 rounded-lg hover:bg-[var(--bg-hover)] text-[12.5px] text-[var(--text-secondary)]"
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
                          {isOpen ? (
                            <FolderOpen className="w-3.5 h-3.5 shrink-0 text-[var(--accent)] opacity-85" />
                          ) : (
                            <Folder className="w-3.5 h-3.5 shrink-0 text-[var(--accent)] opacity-85" />
                          )}
                          <span className="truncate font-medium">{cleanName}</span>
                        </button>
                        <div className="flex items-center gap-1 shrink-0">
                          <span className="text-[11px] text-[var(--text-muted)] px-1 group-hover:hidden">
                            {folderNotes.length}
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

                      {isOpen && folderNotes.length > 0 && (
                        <div className="space-y-0.5 mt-0.5 mb-1">
                          {folderNotes.map((note) => renderNoteRow(note, 24 + depth * 12))}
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
          <a
            href="/api/export/zip"
            title="导出整库 .zip 备份"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md hover:bg-[var(--bg-hover)]"
          >
            <Download className="w-3.5 h-3.5" />
            <span>备份</span>
          </a>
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
    </aside>
  );
};
