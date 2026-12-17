import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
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
import type { SearchResult, ViewMode } from '../types';
import { api } from '../api';

interface CommandPaletteProps {
  open: boolean;
  isDark: boolean;
  onClose: () => void;
  onSelectNote: (id: string) => void;
  onChangeView: (view: ViewMode) => void;
  onOpenCreateNote: () => void;
  onOpenDailyNote: () => void;
  onToggleTheme: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  isDark,
  onClose,
  onSelectNote,
  onChangeView,
  onOpenCreateNote,
  onOpenDailyNote,
  onToggleTheme,
}) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setActiveIndex(0);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const res = await api.search({ q: query });
        if (!cancelled) {
          setResults(res.results.slice(0, 12));
          setActiveIndex(0);
        }
      } catch {
        // ignore search failures
      }
    }, 80);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, query]);

  const quickCommands = useMemo(() => {
    const q = query.trim().toLowerCase();
    const cmds = [
      {
        id: 'cmd-new',
        label: '新建笔记',
        hint: 'Create Note',
        Icon: FilePlus2,
        action: () => onOpenCreateNote(),
      },
      {
        id: 'cmd-daily',
        label: '打开今日日记与复盘',
        hint: 'Daily Note',
        Icon: CalendarDays,
        action: () => onOpenDailyNote(),
      },
      {
        id: 'cmd-graph',
        label: '打开知识关系图谱',
        hint: 'Graph View',
        Icon: Network,
        action: () => onChangeView('graph'),
      },
      {
        id: 'cmd-ai',
        label: '打开 AI 知识库问答',
        hint: 'AI RAG',
        Icon: Sparkles,
        action: () => onChangeView('ai'),
      },
      {
        id: 'cmd-theme',
        label: isDark ? '切换到浅色主题' : '切换到深色主题',
        hint: 'Toggle Theme',
        Icon: isDark ? Sun : Moon,
        action: () => onToggleTheme(),
      },
    ];
    if (!q) return cmds;
    return cmds.filter(
      (c) => c.label.toLowerCase().includes(q) || c.hint.toLowerCase().includes(q)
    );
  }, [query, isDark, onOpenCreateNote, onOpenDailyNote, onChangeView, onToggleTheme]);

  const totalItems = results.length + quickCommands.length;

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
        onSelectNote(results[activeIndex].id);
        onClose();
      } else {
        const cmd = quickCommands[activeIndex - results.length];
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
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-start justify-center pt-[12vh] px-4"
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
            placeholder="全文检索笔记标题、正文、#标签 或输入命令..."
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
                        onSelectNote(item.id);
                        onClose();
                      }}
                      className={`w-full text-left px-3 py-2 rounded-xl transition-colors cursor-pointer ${
                        active ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2 text-sm font-medium text-[var(--text-primary)] truncate">
                          <FileText className="w-4 h-4 shrink-0 text-[var(--accent)]" />
                          <span className="truncate">{item.title}</span>
                        </span>
                        <span className="text-[11px] text-[var(--text-muted)] shrink-0">
                          {item.folder || '根目录'}
                        </span>
                      </div>
                      {item.matchSnippet && (
                        <p className="text-xs text-[var(--text-muted)] truncate mt-1 pl-6">
                          {item.matchSnippet}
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

          {quickCommands.length > 0 && (
            <div>
              <div className="px-2.5 py-1 text-[11px] font-medium text-[var(--text-muted)]">
                快捷命令
              </div>
              <div className="space-y-0.5">
                {quickCommands.map((cmd, idx) => {
                  const globalIdx = results.length + idx;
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
              未找到匹配的笔记或命令
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
