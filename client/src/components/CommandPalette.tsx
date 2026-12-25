import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  Code2,
  FilePlus2,
  FileText,
  Hash,
  Moon,
  Network,
  Search,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import type {
  SavedSearchContext,
  SearchFileResult,
  SearchResult,
  ViewMode,
  WorkFileItem,
} from '../types';
import { api } from '../api';
import { formatFolderDisplayName } from '../spaces';
import { formatTypeLabel } from '../utils/noteLabels';
import { getFileVisual } from './WorkFileViewer';

interface CommandPaletteProps {
  open: boolean;
  isDark: boolean;
  currentSpaceFolder?: string;
  currentSpaceName?: string;
  initialSearch?: SavedSearchContext | null;
  onClose: () => void;
  onSelectNote: (
    id: string,
    meta?: { matchLine?: number | null; matchQuery?: string; fromSearch?: SavedSearchContext }
  ) => void;
  onSelectFile?: (file: WorkFileItem) => void;
  onChangeView: (view: ViewMode) => void;
  onOpenCreateNote: () => void;
  onOpenDailyNote: () => void;
  onToggleTheme: () => void;
}

function renderHighlighted(text: string, query: string): React.ReactNode {
  const q = query.trim();
  if (!q) return text;
  const idx = text.toLowerCase().indexOf(q.toLowerCase());
  if (idx === -1) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="bg-amber-300/60 dark:bg-amber-400/35 text-inherit rounded px-0.5">
        {text.slice(idx, idx + q.length)}
      </mark>
      {text.slice(idx + q.length)}
    </>
  );
}

const TYPE_CHIPS = [
  { id: '', label: '全部' },
  { id: 'project', label: '项目' },
  { id: 'issue', label: '问题' },
  { id: 'skill', label: '技能' },
];

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  isDark,
  currentSpaceFolder,
  currentSpaceName,
  initialSearch,
  onClose,
  onSelectNote,
  onSelectFile,
  onChangeView,
  onOpenCreateNote,
  onOpenDailyNote,
  onToggleTheme,
}) => {
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<'all' | 'space'>('all');
  const [typeFilter, setTypeFilter] = useState('');
  const [includeArchived, setIncludeArchived] = useState(false);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [fileResults, setFileResults] = useState<SearchFileResult[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (open && initialSearch) {
      setQuery(initialSearch.query);
      setScope(initialSearch.scope === 'space' && currentSpaceFolder ? 'space' : 'all');
      setTypeFilter(initialSearch.typeFilter);
      setIncludeArchived(initialSearch.includeArchived);
    } else if (!open) {
      setActiveIndex(0);
    }
  }, [open, initialSearch, currentSpaceFolder]);

  const currentSearchCtx: SavedSearchContext = useMemo(
    () => ({ query, scope, typeFilter, includeArchived }),
    [query, scope, typeFilter, includeArchived]
  );

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const res = await api.search({
          q: query,
          folder: scope === 'space' && currentSpaceFolder ? currentSpaceFolder : undefined,
          type: typeFilter || undefined,
          includeArchived,
        });
        if (!cancelled) {
          setResults(res.results.slice(0, 12));
          setFileResults((res.fileResults || []).slice(0, 6));
          setActiveIndex(0);
        }
      } catch {
        // ignore transient errors
      }
    }, 80);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, query, scope, currentSpaceFolder, typeFilter, includeArchived]);

  const quickCommands = useMemo(() => {
    const q = query.trim().toLowerCase();
    const cmds = [
      { id: 'cmd-new', label: '新建笔记 / 项目', hint: 'New', Icon: FilePlus2, action: () => onOpenCreateNote() },
      { id: 'cmd-daily', label: '打开今日日志与复盘', hint: 'Daily', Icon: CalendarDays, action: () => onOpenDailyNote() },
      { id: 'cmd-graph', label: '打开知识关系图谱', hint: 'Graph', Icon: Network, action: () => onChangeView('graph') },
      { id: 'cmd-ai', label: '打开 AI 问答助手', hint: 'AI', Icon: Sparkles, action: () => onChangeView('ai') },
      {
        id: 'cmd-theme',
        label: isDark ? '切换到浅色主题' : '切换到深色主题',
        hint: 'Theme',
        Icon: isDark ? Sun : Moon,
        action: () => onToggleTheme(),
      },
    ];
    if (!q) return cmds;
    return cmds.filter((c) => c.label.toLowerCase().includes(q) || c.hint.toLowerCase().includes(q));
  }, [query, isDark, onOpenCreateNote, onOpenDailyNote, onChangeView, onToggleTheme]);

  const totalItems = results.length + fileResults.length + quickCommands.length;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (totalItems === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => (i + 1) % totalItems);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => (i - 1 + totalItems) % totalItems);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (activeIndex < results.length) {
        const hit = results[activeIndex];
        onSelectNote(hit.id, {
          matchLine: hit.matchLine,
          matchQuery: query.trim() || undefined,
          fromSearch: currentSearchCtx,
        });
        onClose();
      } else if (activeIndex < results.length + fileResults.length) {
        const f = fileResults[activeIndex - results.length];
        if (f && onSelectFile) onSelectFile(f);
        onClose();
      } else {
        const cmd = quickCommands[activeIndex - results.length - fileResults.length];
        if (cmd) {
          cmd.action();
          onClose();
        }
      }
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-start justify-center pt-[10vh] px-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        className="w-full max-w-2xl rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] shadow-2xl overflow-hidden"
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-[var(--border-subtle)]">
          <Search className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="全文检索标题、正文、代码块、命令、报错、IP、路径或文件..."
            className="flex-1 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search scope & filters */}
        <div className="px-4 py-2 border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/60 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setScope('all')}
              className={`px-2 py-0.5 rounded-md cursor-pointer ${
                scope === 'all' ? 'bg-[var(--accent)] text-white font-medium' : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              全部空间
            </button>
            {currentSpaceFolder && (
              <button
                type="button"
                onClick={() => setScope('space')}
                className={`px-2 py-0.5 rounded-md cursor-pointer ${
                  scope === 'space' ? 'bg-[var(--accent)] text-white font-medium' : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                仅 {currentSpaceName || '当前目录'}
              </button>
            )}
            <span className="h-3 w-px bg-[var(--border-subtle)] mx-0.5" />
            {TYPE_CHIPS.map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setTypeFilter(chip.id)}
                className={`px-2 py-0.5 rounded-md cursor-pointer ${
                  typeFilter === chip.id
                    ? 'bg-[var(--bg-elevated)] border border-[var(--border-strong)] font-medium text-[var(--text-primary)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>

          <label className="inline-flex items-center gap-1.5 text-[var(--text-muted)] cursor-pointer">
            <input
              type="checkbox"
              checked={includeArchived}
              onChange={(e) => setIncludeArchived(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            <span>含归档</span>
          </label>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-2 space-y-3">
          {results.length > 0 && (
            <div>
              <div className="px-2.5 py-1 text-[11px] font-medium text-[var(--text-muted)]">
                匹配笔记 ({results.length})
              </div>
              <div className="space-y-0.5">
                {results.map((item, idx) => {
                  const active = idx === activeIndex;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onSelectNote(item.id, {
                          matchLine: item.matchLine,
                          matchQuery: query.trim() || undefined,
                          fromSearch: currentSearchCtx,
                        });
                        onClose();
                      }}
                      className={`w-full text-left px-3 py-2 rounded-xl transition-colors cursor-pointer ${
                        active ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2 text-sm font-medium text-[var(--text-primary)] truncate">
                          {item.matchSource === 'code' ? (
                            <Code2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <FileText className="w-4 h-4 shrink-0 text-[var(--accent)]" />
                          )}
                          <span className="truncate">{renderHighlighted(item.title, query)}</span>
                          <span className="px-1.5 py-0.5 rounded bg-[var(--bg-muted)] text-[var(--text-muted)] text-[10px] shrink-0">
                            {formatTypeLabel(item.effectiveType || item.type)}
                          </span>
                          {item.matchSource === 'code' ? (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 text-[10px] shrink-0">
                              代码块{item.matchLine ? ` L${item.matchLine}` : ''}
                            </span>
                          ) : item.matchLine ? (
                            <span className="px-1.5 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent)] text-[10px] shrink-0">
                              L{item.matchLine}
                            </span>
                          ) : null}
                        </span>
                        <span className="text-[11px] text-[var(--text-muted)] shrink-0">
                          {item.folder ? formatFolderDisplayName(item.folder) : '根目录'}
                        </span>
                      </div>
                      {item.matchSnippet && (
                        <p className="text-xs text-[var(--text-secondary)] font-mono truncate mt-1 pl-6">
                          {renderHighlighted(item.matchSnippet, query)}
                        </p>
                      )}
                      {item.tags.length > 0 && (
                        <div className="flex items-center gap-1.5 mt-1 pl-6">
                          {item.tags.slice(0, 4).map((t) => (
                            <span
                              key={t}
                              className="inline-flex items-center gap-0.5 text-[10px] text-[var(--text-secondary)] bg-[var(--bg-muted)] px-1.5 py-0.5 rounded"
                            >
                              <Hash className="w-2.5 h-2.5" />
                              {t}
                            </span>
                          ))}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {fileResults.length > 0 && (
            <div>
              <div className="px-2.5 py-1 text-[11px] font-medium text-[var(--text-muted)]">
                匹配文档与脚本 ({fileResults.length})
              </div>
              <div className="space-y-0.5">
                {fileResults.map((f, fIdx) => {
                  const globalIdx = results.length + fIdx;
                  const active = globalIdx === activeIndex;
                  const { Icon, color, label } = getFileVisual(f.kind);
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => {
                        onSelectFile?.(f);
                        onClose();
                      }}
                      className={`w-full text-left px-3 py-2 rounded-xl transition-colors cursor-pointer ${
                        active ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2 text-xs font-medium text-[var(--text-primary)] truncate">
                          <Icon className={`w-3.5 h-3.5 shrink-0 ${color}`} />
                          <span className="truncate">{renderHighlighted(f.fileName, query)}</span>
                          <span className="text-[10px] text-[var(--text-muted)]">{label}</span>
                        </span>
                        <span className="text-[11px] text-[var(--text-muted)] shrink-0">
                          {f.folder ? formatFolderDisplayName(f.folder) : '根目录'}
                        </span>
                      </div>
                      {f.snippet && (
                        <p className="text-[11px] text-[var(--text-muted)] font-mono truncate mt-0.5 pl-5">
                          {renderHighlighted(f.snippet, query)}
                        </p>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {quickCommands.length > 0 && (
            <div>
              <div className="px-2.5 py-1 text-[11px] font-medium text-[var(--text-muted)]">
                快捷命令
              </div>
              <div className="space-y-0.5">
                {quickCommands.map((cmd, idx) => {
                  const globalIdx = results.length + fileResults.length + idx;
                  const active = globalIdx === activeIndex;
                  const Icon = cmd.Icon;
                  return (
                    <button
                      key={cmd.id}
                      type="button"
                      onClick={() => {
                        cmd.action();
                        onClose();
                      }}
                      className={`w-full text-left px-3 py-2 rounded-xl flex items-center justify-between transition-colors cursor-pointer ${
                        active ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 text-xs font-medium text-[var(--text-primary)]">
                        <Icon className="w-4 h-4 text-[var(--text-secondary)]" />
                        <span>{cmd.label}</span>
                      </span>
                      <span className="text-[11px] text-[var(--text-muted)]">{cmd.hint}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {totalItems === 0 && (
            <div className="py-10 text-center text-xs text-[var(--text-muted)]">
              未找到匹配的笔记、代码、文档或命令
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
