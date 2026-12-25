import React, { useMemo, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  CheckSquare,
  Columns3,
  ExternalLink,
  FolderOpen,
  Hash,
  List,
  Plus,
  Sparkles,
  Square,
  Swords,
  Upload,
} from 'lucide-react';
import type { IssueStatus, NoteSummary, TodoItem, WorkFileItem } from '../types';
import { formatFolderDisplayName, isProjectFolder } from '../spaces';
import { getFileVisual, formatFileSize } from './WorkFileViewer';
import {
  DevilFruitIcon,
  ISSUE_STATUS_META,
  PRIORITY_META,
  SKILL_LEVEL_META,
} from './OnePieceEmblems';
import { CharacterAvatar } from './CharacterAvatar';
import {
  ISSUE_PRIORITY_BOSS,
  SKILL_LEVEL_MASTER,
  getCharacterById,
} from '../data/onePieceCharacters';

/* -------------------- Project Kanban / List View -------------------- */
export const ProjectSpaceView: React.FC<{
  notes: NoteSummary[];
  allNotes: NoteSummary[];
  folders?: string[];
  files?: WorkFileItem[];
  todos?: TodoItem[];
  onSelectNote: (id: string) => void;
  onSelectFile?: (file: WorkFileItem) => void;
  onOpenCreateNoteInFolder?: (folder: string) => void;
  onUploadProjectFiles?: (files: FileList | File[], folder?: string) => Promise<void>;
  onCreateProject: () => void;
  onUpdateProjectStatus: (note: NoteSummary, nextStatus: string) => void;
}> = ({
  notes,
  allNotes,
  folders = [],
  files = [],
  todos = [],
  onSelectNote,
  onSelectFile,
  onOpenCreateNoteInFolder,
  onUploadProjectFiles,
  onCreateProject,
  onUpdateProjectStatus,
}) => {
  const [viewMode, setViewMode] = useState<'board' | 'list'>('board');
  const [uploadPanelOpen, setUploadPanelOpen] = useState(false);
  const [uploadTargetFolder, setUploadTargetFolder] = useState<string>('01-Projects-当前项目');
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  const projectFolders = useMemo(() => {
    const tops = new Set<string>();
    for (const f of folders) {
      if (isProjectFolder(f)) tops.add(f.split('/')[0]);
    }
    return Array.from(tops).sort((a, b) => a.localeCompare(b, 'zh-CN'));
  }, [folders]);

  React.useEffect(() => {
    if (projectFolders.length > 0 && !projectFolders.includes(uploadTargetFolder)) {
      setUploadTargetFolder(projectFolders[0]);
    }
  }, [projectFolders, uploadTargetFolder]);

  const issueCountByProject = useMemo(() => {
    const map = new Map<string, { open: number; total: number }>();
    for (const n of allNotes) {
      if ((n.effectiveType || n.type) !== 'issue' || !n.project) continue;
      const curr = map.get(n.project) || { open: 0, total: 0 };
      curr.total += 1;
      const st = n.issueStatus || (n.status === 'evergreen' ? 'resolved' : 'open');
      if (st !== 'resolved' && st !== 'archived') curr.open += 1;
      map.set(n.project, curr);
    }
    return map;
  }, [allNotes]);

  const columns = [
    { key: 'seed', label: '待启动', color: 'border-amber-500/40' },
    { key: 'growing', label: '进行中', color: 'border-sky-500/40' },
    { key: 'verifying', label: '待验证', color: 'border-violet-500/40' },
    { key: 'evergreen', label: '已完成', color: 'border-emerald-500/40' },
  ];

  const renderCard = (n: NoteSummary) => {
    const pct = n.taskStats.total > 0 ? Math.round((n.taskStats.done / n.taskStats.total) * 100) : null;
    const iss = issueCountByProject.get(n.title);
    const prio = n.priority ? PRIORITY_META[n.priority] : null;
    const isOverdue = n.due && n.status !== 'evergreen' && n.due < new Date().toISOString().slice(0, 10);

    return (
      <div
        key={n.id}
        className={`rounded-xl border bg-[var(--bg-elevated)] p-3 hover:border-[var(--accent)] transition-all space-y-2 shadow-2xs ${
          n.blocked ? 'border-rose-500/50' : 'border-[var(--border-subtle)]'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <button
            type="button"
            onClick={() => onSelectNote(n.id)}
            className="text-left text-sm font-semibold text-[var(--text-primary)] hover:text-[var(--accent)] cursor-pointer leading-snug"
          >
            {n.title}
          </button>
          <div className="flex items-center gap-1 shrink-0">
            {n.blocked && (
              <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-600 dark:text-rose-400 font-bold">
                阻塞
              </span>
            )}
            {prio && (
              <span className={`text-[10px] px-1.5 py-0.5 rounded border font-semibold ${prio.badge}`}>
                {prio.short}
              </span>
            )}
          </div>
        </div>

        {n.blocked && n.blockedReason ? (
          <p className="text-[11px] text-rose-600 dark:text-rose-400 line-clamp-2">
            阻塞原因：{n.blockedReason}
          </p>
        ) : n.nextAction ? (
          <p className="text-[11px] text-[var(--text-secondary)] line-clamp-2">
            下一步：{n.nextAction}
          </p>
        ) : n.excerpt ? (
          <p className="text-xs text-[var(--text-muted)] line-clamp-2 leading-relaxed">{n.excerpt}</p>
        ) : null}

        {pct !== null && (
          <div className="space-y-1">
            <div className="flex justify-between text-[11px] text-[var(--text-muted)]">
              <span>任务进度</span>
              <span>
                {n.taskStats.done}/{n.taskStats.total} ({pct}%)
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-[var(--bg-muted)] overflow-hidden">
              <div
                className="h-full rounded-full bg-[var(--accent)] transition-all"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
          <div className="flex items-center gap-2 text-[var(--text-muted)]">
            {n.due && (
              <span className={`inline-flex items-center gap-1 ${isOverdue ? 'text-rose-500 font-semibold' : ''}`}>
                <CalendarClock className="w-3 h-3" />
                {n.due}
              </span>
            )}
            {iss && (
              <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400">
                <Swords className="w-3 h-3" />
                {iss.open > 0 ? `${iss.open} 待解` : `${iss.total} 已清`}
              </span>
            )}
          </div>

          <select
            value={n.status}
            onChange={(e) => onUpdateProjectStatus(n, e.target.value)}
            aria-label="项目阶段"
            className="text-[11px] px-1.5 py-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] text-[var(--text-secondary)] cursor-pointer focus:outline-none"
          >
            <option value="seed">待启动</option>
            <option value="growing">进行中</option>
            <option value="verifying">待验证</option>
            <option value="evergreen">已完成</option>
            <option value="archived">已归档</option>
          </select>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <CharacterAvatar characterId="franky" size="lg" rounded="xl" className="op-portrait-tint" />
          <div>
            <h1 className="text-xl font-bold flex items-center gap-2">
              <span>🗺️ 航路项目看板</span>
              <span className="text-xs font-normal text-[var(--text-muted)]">({notes.length} 个项目)</span>
            </h1>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              船匠弗兰奇监造 · 管理工作项目目标、里程碑与关联问题，完成后悬赏金自动上涨
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex p-0.5 rounded-lg bg-[var(--bg-muted)] border border-[var(--border-subtle)] text-xs">
            <button
              type="button"
              onClick={() => setViewMode('board')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-md cursor-pointer ${
                viewMode === 'board' ? 'bg-[var(--bg-elevated)] font-medium shadow-2xs' : 'text-[var(--text-muted)]'
              }`}
            >
              <Columns3 className="w-3.5 h-3.5" />
              <span>看板</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-md cursor-pointer ${
                viewMode === 'list' ? 'bg-[var(--bg-elevated)] font-medium shadow-2xs' : 'text-[var(--text-muted)]'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>列表</span>
            </button>
          </div>

          {onUploadProjectFiles && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) {
                    void onUploadProjectFiles(e.target.files, uploadTargetFolder);
                    setUploadPanelOpen(false);
                  }
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => setUploadPanelOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] text-xs font-medium cursor-pointer"
                title="先选目标目录，再上传 PDF / Word / 文本 / 脚本"
              >
                <Upload className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                <span>上传文档/脚本</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={onCreateProject}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--accent)] text-white text-xs font-medium cursor-pointer hover:opacity-90"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>立项新项目</span>
          </button>
        </div>
      </div>

      {/* Explicit relation guide (P1-06) & single upload target selector (P1-05) */}
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/60 px-3.5 py-2 text-[11px] text-[var(--text-muted)] flex flex-wrap items-center justify-between gap-2">
        <span>
          说明：项目文件夹存放文档与附件；显式类型为「项目」的笔记会进入下方看板，并汇总关联问题与待办。
        </span>
        {uploadPanelOpen && onUploadProjectFiles && (
          <div className="flex flex-wrap items-center gap-2 text-[var(--text-primary)]">
            <span>上传到：</span>
            <select
              value={uploadTargetFolder}
              onChange={(e) => setUploadTargetFolder(e.target.value)}
              aria-label="选择上传目标目录"
              className="px-2 py-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[11px]"
            >
              {(projectFolders.length > 0 ? projectFolders : ['01-Projects-当前项目']).map((pf) => (
                <option key={pf} value={pf}>
                  {formatFolderDisplayName(pf)}（{pf}）
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-2.5 py-1 rounded-lg bg-[var(--accent)] text-white font-semibold cursor-pointer"
            >
              选择文件
            </button>
          </div>
        )}
      </div>

      {/* Real Project Folders Hub (e.g. 华数数据采集, 实用新型, 航路项目) */}
      {projectFolders.length > 0 && (
        <div className="space-y-2.5">
          <div className="text-xs font-bold text-[var(--text-secondary)]">
            常用项目目录（点击右上角「上传文档/脚本」可先选目录再上传附件）
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {projectFolders.map((pf) => {
              const pNotes = allNotes.filter((n) => n.folder === pf || n.folder.startsWith(`${pf}/`));
              const pFiles = files.filter((f) => f.folder === pf || f.folder.startsWith(`${pf}/`));
              const pPending = todos.filter(
                (t) => !t.done && (t.folder === pf || t.folder.startsWith(`${pf}/`))
              ).length;
              return (
                <div
                  key={pf}
                  className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3.5 hover:border-[var(--accent)] transition-all space-y-2 shadow-2xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <FolderOpen className="w-4 h-4 shrink-0 text-[var(--ocean)]" />
                      <span className="text-sm font-bold text-[var(--text-primary)] truncate">
                        {formatFolderDisplayName(pf)}
                      </span>
                    </div>
                    <span className="text-[10.5px] text-[var(--text-muted)] shrink-0">
                      {pNotes.length} 篇文档 · {pFiles.length} 个文件{pPending > 0 ? ` · ${pPending} 项待办` : ''}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 pt-0.5 text-[11px]">
                    {onOpenCreateNoteInFolder && (
                      <button
                        type="button"
                        onClick={() => onOpenCreateNoteInFolder(pf)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] font-medium hover:opacity-85 cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        <span>在此新建</span>
                      </button>
                    )}
                    {onUploadProjectFiles && (
                      <button
                        type="button"
                        onClick={() => {
                          setUploadTargetFolder(pf);
                          setUploadPanelOpen(true);
                        }}
                        className="text-[11px] text-[var(--text-muted)] hover:text-[var(--accent)] cursor-pointer"
                        title={`将上传目标切换为 ${formatFolderDisplayName(pf)}`}
                      >
                        设为上传目录
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {viewMode === 'board' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
          {columns.map((col) => {
            const colItems = notes.filter((n) => n.status === col.key || (col.key === 'evergreen' && n.status === 'archived'));
            return (
              <div
                key={col.key}
                className={`rounded-2xl border-t-2 ${col.color} border-x border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/65 p-3 space-y-3 min-h-[260px]`}
              >
                <div className="flex items-center justify-between px-1">
                  <span className="text-xs font-semibold text-[var(--text-primary)]">{col.label}</span>
                  <span className="text-[11px] text-[var(--text-muted)]">{colItems.length}</span>
                </div>
                <div className="space-y-2.5">
                  {colItems.map(renderCard)}
                  {colItems.length === 0 && (
                    <div className="py-8 text-center text-xs text-[var(--text-muted)]">暂无此阶段项目</div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">{notes.map(renderCard)}</div>
      )}

      {/* Project Files Section (PDF / Word / Text / Scripts) */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              项目资料与脚本库 ({files.length} 个文件)
            </h2>
            <p className="text-[11px] text-[var(--text-muted)]">
              支持 PDF、Word (.docx/.doc)、表格、纯文本、Shell/Python/PS1/SQL 脚本；拖拽文件到左侧目录即可归档
            </p>
          </div>
        </div>
        {files.length === 0 ? (
          <div className="py-5 text-center text-xs text-[var(--text-muted)] border border-dashed border-[var(--border-strong)] rounded-xl">
            暂无项目附件，点击右上角「上传文档/脚本」或直接把电脑文件拖到左侧任意项目文件夹即可归档。
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {files.map((f) => {
              const { Icon, color, label } = getFileVisual(f.kind);
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => onSelectFile?.(f)}
                  className="flex items-center gap-2.5 p-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/60 hover:border-[var(--accent)] text-left transition-colors cursor-pointer min-w-0"
                >
                  <Icon className={`w-4 h-4 shrink-0 ${color}`} />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                      {f.fileName}
                    </div>
                    <div className="text-[10.5px] text-[var(--text-muted)] truncate">
                      {label} · {formatFileSize(f.size)}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

/* -------------------- Dedicated Todo Hub View (待办事项中心) -------------------- */
export const TodoSpaceView: React.FC<{
  todos: TodoItem[];
  folders: string[];
  onToggleTodo: (todo: TodoItem) => Promise<void>;
  onAddTodo: (text: string, folder: string) => Promise<void>;
  onSelectNote: (noteId: string) => void;
}> = ({ todos, folders, onToggleTodo, onAddTodo, onSelectNote }) => {
  const [newText, setNewText] = useState('');
  const [targetFolder, setTargetFolder] = useState<string>(folders[0] || '01-Projects-当前项目');
  const [statusFilter, setStatusFilter] = useState<'pending' | 'done' | 'all'>('pending');
  const [folderFilter, setFolderFilter] = useState<string>('ALL');
  const [submitting, setSubmitting] = useState(false);

  const pendingCount = todos.filter((t) => !t.done).length;
  const doneCount = todos.filter((t) => t.done).length;

  const filtered = useMemo(() => {
    return todos.filter((t) => {
      if (statusFilter === 'pending' && t.done) return false;
      if (statusFilter === 'done' && !t.done) return false;
      if (folderFilter !== 'ALL' && t.folder !== folderFilter && !t.folder.startsWith(`${folderFilter}/`)) {
        return false;
      }
      return true;
    });
  }, [todos, statusFilter, folderFilter]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newText.trim();
    if (!clean || submitting) return;
    setSubmitting(true);
    try {
      await onAddTodo(clean, targetFolder);
      setNewText('');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <CharacterAvatar characterId="nami" size="lg" rounded="xl" className="op-portrait-tint" />
          <div>
            <h1 className="text-xl font-bold flex items-center gap-2">
              <CheckSquare className="w-5 h-5 text-amber-600 dark:text-amber-400" />
              <span>工作待办事项</span>
              <span className="text-xs font-normal text-[var(--text-muted)]">
                ({pendingCount} 待完成 · {doneCount} 已完成)
              </span>
            </h1>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              自动汇总全库所有项目与复盘笔记里的 `- [ ]` 待办，点击勾选直接写回本地 `.md` 文件
            </p>
          </div>
        </div>
      </div>

      {/* Quick Add Todo Form */}
      <form
        onSubmit={handleAdd}
        className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3.5 shadow-sm flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
      >
        <input
          value={newText}
          onChange={(e) => setNewText(e.target.value)}
          placeholder="写下要推进的工作待办，回车立即添加..."
          className="flex-1 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-xs focus:outline-none focus:border-[var(--accent)]"
        />
        <select
          value={targetFolder}
          onChange={(e) => setTargetFolder(e.target.value)}
          aria-label="所属项目"
          className="px-2.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] text-xs focus:outline-none"
        >
          <option value="">根目录待办清单</option>
          {folders.map((f) => (
            <option key={f} value={f}>
              归入：{formatFolderDisplayName(f)}
            </option>
          ))}
        </select>
        <button
          type="submit"
          disabled={!newText.trim() || submitting}
          className="inline-flex items-center justify-center gap-1 px-4 py-2 rounded-xl bg-[var(--accent)] text-white text-xs font-semibold disabled:opacity-40 cursor-pointer shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>添加待办</span>
        </button>
      </form>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <div className="flex p-0.5 rounded-lg bg-[var(--bg-muted)] border border-[var(--border-subtle)]">
          {[
            { id: 'pending', label: `待完成 (${pendingCount})` },
            { id: 'done', label: `已完成 (${doneCount})` },
            { id: 'all', label: `全部 (${todos.length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id as 'pending' | 'done' | 'all')}
              className={`px-2.5 py-1 rounded-md cursor-pointer ${
                statusFilter === tab.id ? 'bg-[var(--bg-elevated)] font-medium shadow-2xs' : 'text-[var(--text-muted)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <select
          value={folderFilter}
          onChange={(e) => setFolderFilter(e.target.value)}
          className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] focus:outline-none"
        >
          <option value="ALL">全部项目 / 目录</option>
          {folders.map((f) => (
            <option key={f} value={f}>
              {formatFolderDisplayName(f)}
            </option>
          ))}
        </select>
      </div>

      {/* Todo List */}
      <div className="space-y-2">
        {filtered.map((todo) => (
          <div
            key={todo.id}
            className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] transition-colors"
          >
            <button
              type="button"
              onClick={() => void onToggleTodo(todo)}
              className="flex items-start gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
            >
              {todo.done ? (
                <CheckSquare className="w-4 h-4 mt-0.5 shrink-0 text-emerald-500" />
              ) : (
                <Square className="w-4 h-4 mt-0.5 shrink-0 text-[var(--text-muted)]" />
              )}
              <span
                className={`text-sm leading-snug ${
                  todo.done ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text-primary)]'
                }`}
              >
                {todo.text}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onSelectNote(todo.noteId)}
              title="打开来源笔记"
              className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--bg-muted)] text-[var(--text-secondary)] hover:text-[var(--accent)] shrink-0 max-w-[180px] truncate cursor-pointer"
            >
              {todo.folder ? `${formatFolderDisplayName(todo.folder)} · ` : ''}
              {todo.noteTitle}
            </button>
          </div>
        ))}

        {filtered.length === 0 && (
          <div className="rounded-2xl border border-dashed border-[var(--border-strong)] py-12 text-center text-xs text-[var(--text-muted)]">
            {statusFilter === 'pending' ? '当前没有待办事项，航路畅通！' : '暂无匹配记录'}
          </div>
        )}
      </div>
    </div>
  );
};

/* -------------------- Bounty Issue Tracker View -------------------- */
export const BountyIssuesView: React.FC<{
  notes: NoteSummary[];
  projectsList: string[];
  onSelectNote: (id: string) => void;
  onCreateIssue: () => void;
  onUpdateIssueStatus: (note: NoteSummary, nextStatus: IssueStatus) => void;
  onPromoteToSkill: (issueId: string) => void;
}> = ({ notes, projectsList, onSelectNote, onCreateIssue, onUpdateIssueStatus, onPromoteToSkill }) => {
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [prioFilter, setPrioFilter] = useState<string>('ALL');
  const [projectFilter, setProjectFilter] = useState<string>('ALL');

  const prioWeight: Record<string, number> = { P0: 0, P1: 1, P2: 2, P3: 3 };

  const filtered = useMemo(() => {
    return notes
      .filter((n) => {
        const st = n.issueStatus || (n.status === 'evergreen' ? 'resolved' : 'open');
        if (statusFilter !== 'ALL' && st !== statusFilter) return false;
        if (prioFilter !== 'ALL' && (n.priority || 'P2') !== prioFilter) return false;
        if (projectFilter !== 'ALL' && (n.project || '') !== projectFilter) return false;
        return true;
      })
      .sort((a, b) => {
        const wa = prioWeight[a.priority || 'P2'] ?? 2;
        const wb = prioWeight[b.priority || 'P2'] ?? 2;
        if (wa !== wb) return wa - wb;
        return b.mtimeMs - a.mtimeMs;
      });
  }, [notes, statusFilter, prioFilter, projectFilter]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <CharacterAvatar characterId="zoro" size="lg" rounded="xl" className="op-portrait-tint" />
          <div>
            <h1 className="text-xl font-bold flex items-center gap-2">
              <Swords className="w-5 h-5 text-red-600 dark:text-red-400" />
              <span>悬赏问题台账（WANTED）</span>
            </h1>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              剑士索隆坐镇 · 斩断每一个线上疑难杂症，解决后可一键「沉淀为技能」形成闭环经验库
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onCreateIssue}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-red-600 text-white text-xs font-medium cursor-pointer hover:bg-red-700"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>张贴新悬赏问题</span>
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <div className="flex p-0.5 rounded-lg bg-[var(--bg-muted)] border border-[var(--border-subtle)]">
          {[
            { id: 'ALL', label: '全部' },
            { id: 'open', label: '待排查' },
            { id: 'investigating', label: '排查中' },
            { id: 'verifying', label: '待验证' },
            { id: 'resolved', label: '已解决' },
          ].map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setStatusFilter(s.id)}
              className={`px-2.5 py-1 rounded-md cursor-pointer ${
                statusFilter === s.id ? 'bg-[var(--bg-elevated)] font-medium shadow-2xs' : 'text-[var(--text-muted)]'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        <select
          value={prioFilter}
          onChange={(e) => setPrioFilter(e.target.value)}
          className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] focus:outline-none"
        >
          <option value="ALL">全部悬赏等级</option>
          <option value="P0">P0 极危 (10亿 ฿)</option>
          <option value="P1">P1 高危 (3亿 ฿)</option>
          <option value="P2">P2 中危 (1亿 ฿)</option>
          <option value="P3">P3 低危 (3000万 ฿)</option>
        </select>

        {projectsList.length > 0 && (
          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] focus:outline-none"
          >
            <option value="ALL">全部所属项目</option>
            {projectsList.map((p) => (
              <option key={p} value={p}>
                项目：{p}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Issue Bounty Cards */}
      <div className="space-y-2.5">
        {filtered.map((n) => {
          const prio = PRIORITY_META[n.priority || 'P2'] || PRIORITY_META.P2;
          const bossId = ISSUE_PRIORITY_BOSS[n.priority || 'P2'] || 'crocodile';
          const stKey = (n.issueStatus || (n.status === 'evergreen' ? 'resolved' : 'open')) as IssueStatus;
          const stMeta = ISSUE_STATUS_META[stKey] || ISSUE_STATUS_META.open;

          return (
            <div
              key={n.id}
              className="group rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 hover:border-[var(--accent)] transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <CharacterAvatar
                  characterId={bossId}
                  size="md"
                  rounded="poster"
                  className="op-portrait-tint hidden sm:inline-flex"
                  title={`${prio.label} · 对应悬赏强敌`}
                />
                <div className="min-w-0 space-y-1.5 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`px-2 py-0.5 rounded border text-[11px] font-bold tracking-tight ${prio.badge}`}>
                    {prio.short} · {prio.belly}
                  </span>
                  <button
                    type="button"
                    onClick={() => onSelectNote(n.id)}
                    className="text-sm font-semibold text-[var(--text-primary)] hover:text-[var(--accent)] cursor-pointer text-left truncate"
                  >
                    {n.title}
                  </button>
                  {n.project && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] bg-[var(--bg-muted)] text-[var(--text-secondary)]">
                      项目：{n.project}
                    </span>
                  )}
                  {n.device && (
                    <span className="px-2 py-0.5 rounded-full text-[10.5px] bg-sky-500/10 text-sky-700 dark:text-sky-300">
                      设备：{n.device}
                    </span>
                  )}
                  {n.verifiedStatus === 'hardware' && (
                    <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-medium">
                      ✓ 实机已验证
                    </span>
                  )}
                  {n.verifiedStatus === 'offline' && (
                    <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-sky-500/15 text-sky-700 dark:text-sky-300 font-medium">
                      离线已验证
                    </span>
                  )}
                </div>

                <p className="text-xs text-[var(--text-muted)] line-clamp-1">
                  {n.outcome ? `结论：${n.outcome}` : n.excerpt || '点击补充排查过程与根因'}
                </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <select
                  value={stKey}
                  onChange={(e) => onUpdateIssueStatus(n, e.target.value as IssueStatus)}
                  aria-label="问题状态"
                  className={`px-2 py-1 rounded-lg text-xs font-medium cursor-pointer focus:outline-none ${stMeta.badge}`}
                >
                  <option value="open">待排查</option>
                  <option value="investigating">排查中</option>
                  <option value="verifying">待验证</option>
                  <option value="resolved">已解决</option>
                  <option value="archived">已沉淀</option>
                </select>

                <button
                  type="button"
                  onClick={() => onPromoteToSkill(n.id)}
                  title="把该问题自动提炼成技能沉淀 SOP 卡片"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] hover:border-violet-500 text-xs text-violet-600 dark:text-violet-400 font-medium cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>沉淀技能</span>
                </button>
              </div>
            </div>
          );
        })}

        {filtered.length === 0 && (
          <div className="rounded-2xl border border-dashed border-[var(--border-strong)] py-12 text-center text-xs text-[var(--text-muted)] space-y-2">
            <p>当前筛选下暂无悬赏问题。</p>
            <button
              type="button"
              onClick={onCreateIssue}
              className="text-[var(--accent)] hover:underline cursor-pointer"
            >
              + 记录第一个工作中遇到的问题
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

/* -------------------- Skill Matrix View (三色霸气修炼树) -------------------- */
export const SkillMatrixView: React.FC<{
  notes: NoteSummary[];
  onSelectNote: (id: string) => void;
  onCreateSkill: () => void;
}> = ({ notes, onSelectNote, onCreateSkill }) => {
  const [levelFilter, setLevelFilter] = useState<string>('ALL');
  const [tagFilter, setTagFilter] = useState<string>('ALL');

  const skillTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const n of notes) {
      for (const t of n.tags) {
        counts.set(t, (counts.get(t) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12);
  }, [notes]);

  const countsByLevel = useMemo(() => {
    const c = { kenbun: 0, buso: 0, haoshoku: 0 };
    for (const n of notes) {
      const lvl =
        n.skillLevel || (n.status === 'evergreen' ? 'haoshoku' : n.status === 'growing' ? 'buso' : 'kenbun');
      if (lvl in c) c[lvl as keyof typeof c] += 1;
    }
    return c;
  }, [notes]);

  const filtered = useMemo(() => {
    return notes.filter((n) => {
      const lvl =
        n.skillLevel || (n.status === 'evergreen' ? 'haoshoku' : n.status === 'growing' ? 'buso' : 'kenbun');
      if (levelFilter !== 'ALL' && lvl !== levelFilter) return false;
      if (tagFilter !== 'ALL' && !n.tags.includes(tagFilter)) return false;
      return true;
    });
  }, [notes, levelFilter, tagFilter]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <CharacterAvatar characterId="robin" size="lg" rounded="xl" className="op-portrait-tint" />
          <div>
            <h1 className="text-xl font-bold flex items-center gap-2">
              <DevilFruitIcon className="w-5 h-5 text-violet-600 dark:text-violet-400" />
              <span>恶魔果实 · 个人技能库</span>
            </h1>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              考古学家罗宾典藏 · 把项目经验与踩坑排查固化成你的「三色霸气」可复用技能体系
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onCreateSkill}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-violet-600 text-white text-xs font-medium cursor-pointer hover:bg-violet-700"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>沉淀新技能</span>
        </button>
      </div>

      {/* Three Haki Level Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {(['kenbun', 'buso', 'haoshoku'] as const).map((lvl) => {
          const meta = SKILL_LEVEL_META[lvl];
          const master = getCharacterById(SKILL_LEVEL_MASTER[lvl]);
          const active = levelFilter === lvl;
          return (
            <button
              key={lvl}
              type="button"
              onClick={() => setLevelFilter(active ? 'ALL' : lvl)}
              className={`group text-left p-4 rounded-2xl border transition-all cursor-pointer flex items-center gap-3 ${
                active
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] shadow-sm'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)]'
              }`}
            >
              <CharacterAvatar character={master} size="lg" rounded="full" className="op-portrait-tint" />
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold" style={{ color: meta.color }}>
                    {meta.label}
                  </span>
                  <span className="text-xl font-bold text-[var(--text-primary)]">{countsByLevel[lvl]}</span>
                </div>
                <div className="text-xs text-[var(--text-muted)] mt-0.5 truncate">{meta.desc}</div>
                <div className="text-[10.5px] text-[var(--text-muted)]/80 mt-0.5 truncate">
                  代表：{master.name}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Skill Tag Filter */}
      {skillTags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setTagFilter('ALL')}
            className={`px-2.5 py-1 rounded-full text-xs border cursor-pointer ${
              tagFilter === 'ALL'
                ? 'bg-[var(--text-primary)] text-[var(--bg-app)] border-transparent'
                : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
            }`}
          >
            全部技能标签
          </button>
          {skillTags.map(([tag, count]) => (
            <button
              key={tag}
              type="button"
              onClick={() => setTagFilter(tagFilter === tag ? 'ALL' : tag)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs border cursor-pointer ${
                tagFilter === tag
                  ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--accent)]'
              }`}
            >
              <Hash className="w-3 h-3 opacity-70" />
              <span>{tag}</span>
              <span className="opacity-70">{count}</span>
            </button>
          ))}
        </div>
      )}

      {/* Skill Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {filtered.map((n) => {
          const lvl =
            n.skillLevel || (n.status === 'evergreen' ? 'haoshoku' : n.status === 'growing' ? 'buso' : 'kenbun');
          const meta = SKILL_LEVEL_META[lvl] || SKILL_LEVEL_META.kenbun;
          return (
            <button
              key={n.id}
              type="button"
              onClick={() => onSelectNote(n.id)}
              className="text-left p-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] transition-all cursor-pointer flex flex-col justify-between gap-2.5"
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <span className="text-sm font-semibold text-[var(--text-primary)] leading-snug">
                    {n.title}
                  </span>
                  <span className={`text-[10px] px-2 py-0.5 rounded-full border shrink-0 font-semibold ${meta.badge}`}>
                    {meta.label}
                  </span>
                </div>
                <p className="text-xs text-[var(--text-muted)] line-clamp-2 leading-relaxed">
                  {n.outcome || n.excerpt || '点击补充 SOP 与代码片段'}
                </p>
              </div>

              <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] pt-1 border-t border-[var(--border-subtle)]/60">
                <span className="inline-flex items-center gap-1">
                  {n.taskStats.total > 0 ? (
                    <>
                      <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                      {n.taskStats.done}/{n.taskStats.total} 检查项
                    </>
                  ) : (
                    <span>{n.charCount} 字</span>
                  )}
                </span>
                <span className="inline-flex items-center gap-1 text-[var(--accent)]">
                  <span>查看</span>
                  <ExternalLink className="w-3 h-3" />
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
