import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Clock,
  ExternalLink,
  FilePlus2,
  Hash,
  Link2,
  Network,
  Pin,
  RefreshCw,
  Send,
  Sparkles,
  Zap,
} from 'lucide-react';
import type { NoteSummary, VaultOverview, ViewMode } from '../types';
import { noteMatchesSpace, type ResolvedSpace } from '../spaces';

interface HomeDashboardProps {
  overview: VaultOverview | null;
  activeSpace: ResolvedSpace;
  kbName: string;
  kbSubtitle: string;
  onQuickCapture: (text: string, folder?: string) => Promise<void>;
  onSelectNote: (id: string) => void;
  onSelectSpace: (spaceId: string) => void;
  onOpenCreateNote: (folder?: string, templateId?: string) => void;
  onOpenDailyNote: () => void;
  onChangeView: (view: ViewMode) => void;
  onRefreshOverview: () => void;
}

export const HomeDashboard: React.FC<HomeDashboardProps> = ({
  overview,
  activeSpace,
  kbName,
  kbSubtitle,
  onQuickCapture,
  onSelectNote,
  onSelectSpace,
  onOpenCreateNote,
  onOpenDailyNote,
  onChangeView,
  onRefreshOverview,
}) => {
  const [quickText, setQuickText] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const isSingleSpace = activeSpace.id !== 'all';

  const scopedNotes = useMemo(() => {
    if (!overview) return [];
    return overview.notes.filter((n) => noteMatchesSpace(n.folder, activeSpace));
  }, [overview, activeSpace]);

  const handleCapture = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickText.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    try {
      await onQuickCapture(trimmed, activeSpace.defaultFolder);
      setQuickText('');
    } finally {
      setSubmitting(false);
    }
  };

  const recentNotes = scopedNotes.slice(0, 8);
  const pinnedNotes = scopedNotes.filter((n) => n.pinned);
  const reviewCard: NoteSummary | null = isSingleSpace
    ? scopedNotes[0] || null
    : overview?.randomReview || null;

  return (
    <div className="h-full overflow-y-auto px-6 py-8 md:px-10">
      <div className="max-w-4xl mx-auto space-y-7">
        {/* Hero Greeting + Quick Actions */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-medium mb-3">
              <Zap className="w-3.5 h-3.5" />
              <span>{isSingleSpace ? `专注空间 · ${activeSpace.name}` : '本地 Markdown 驱动 · PARA + 卡片盒'}</span>
            </div>
            <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
              {isSingleSpace ? activeSpace.name : kbName}
            </h1>
            <p className="text-sm text-[var(--text-muted)] mt-1">
              {isSingleSpace
                ? `当前空间共有 ${scopedNotes.length} 篇笔记，已隐藏其它无关目录干扰`
                : kbSubtitle}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isSingleSpace && (
              <button
                type="button"
                onClick={() =>
                  window.open(
                    `/?space=${encodeURIComponent(activeSpace.id)}&standalone=1`,
                    `mindvault_${activeSpace.id}`,
                    'popup=yes,width=1260,height=820'
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>独立窗口</span>
              </button>
            )}
            <button
              type="button"
              onClick={onOpenDailyNote}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer shadow-2xs"
            >
              <CalendarDays className="w-4 h-4 text-cyan-500" />
              <span>今日日记</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenCreateNote(activeSpace.defaultFolder)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--accent)] text-white text-xs font-medium hover:opacity-90 cursor-pointer shadow-sm"
            >
              <FilePlus2 className="w-4 h-4" />
              <span>新建笔记</span>
            </button>
          </div>
        </div>

        {/* Instant Quick Capture */}
        <form
          onSubmit={handleCapture}
          className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 shadow-sm focus-within:border-[var(--accent)] transition-colors"
        >
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-xl bg-amber-500/10 text-amber-500 shrink-0 mt-0.5">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="flex-1 min-w-0">
              <textarea
                rows={2}
                value={quickText}
                onChange={(e) => setQuickText(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                    e.preventDefault();
                    void handleCapture(e);
                  }
                }}
                placeholder={`速记：随时记下灵感或待办...（直接存入「${activeSpace.name === '全部空间' ? '灵感收件箱' : activeSpace.name}」，Ctrl+Enter 发送）`}
                className="w-full resize-none bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none leading-relaxed"
              />
              <div className="flex items-center justify-between pt-2 border-t border-[var(--border-subtle)] mt-1">
                <span className="text-[11px] text-[var(--text-muted)]">
                  支持 #标签 与 [[双向链接]]
                </span>
                <button
                  type="submit"
                  disabled={!quickText.trim() || submitting}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[var(--text-primary)] text-[var(--bg-app)] text-xs font-medium disabled:opacity-40 hover:opacity-90 cursor-pointer"
                >
                  <Send className="w-3 h-3" />
                  <span>{submitting ? '保存中...' : '立即记录'}</span>
                </button>
              </div>
            </div>
          </div>
        </form>

        {/* Compact Stats Strip (shown in All Space) */}
        {!isSingleSpace && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4">
              <div className="text-xs text-[var(--text-muted)] flex items-center justify-between">
                <span>知识笔记总数</span>
                <FilePlus2 className="w-4 h-4 text-blue-500" />
              </div>
              <div className="text-2xl font-bold mt-2">{overview?.stats.totalNotes ?? 0}</div>
            </div>

            <button
              type="button"
              onClick={() => onChangeView('graph')}
              className="text-left rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 hover:border-[var(--accent)] transition-colors cursor-pointer"
            >
              <div className="text-xs text-[var(--text-muted)] flex items-center justify-between">
                <span>双向链接数</span>
                <Network className="w-4 h-4 text-pink-500" />
              </div>
              <div className="text-2xl font-bold mt-2">{overview?.stats.totalLinks ?? 0}</div>
            </button>

            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4">
              <div className="text-xs text-[var(--text-muted)] flex items-center justify-between">
                <span>标签维度</span>
                <Hash className="w-4 h-4 text-emerald-500" />
              </div>
              <div className="text-2xl font-bold mt-2">{overview?.stats.totalTags ?? 0}</div>
            </div>

            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4">
              <div className="text-xs text-[var(--text-muted)] flex items-center justify-between">
                <span>待办完成</span>
                <CheckCircle2 className="w-4 h-4 text-violet-500" />
              </div>
              <div className="text-2xl font-bold mt-2">
                {overview?.stats.doneTasks ?? 0}
                <span className="text-sm font-normal text-[var(--text-muted)]">
                  {' '}
                  / {overview?.stats.totalTasks ?? 0}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Space Shortcuts + Random Review (in All Space) OR Clean Note Grid (in Single Space) */}
        {isSingleSpace ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pb-6">
            {scopedNotes.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => onSelectNote(n.id)}
                className="text-left p-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] transition-all cursor-pointer space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-[var(--text-primary)] truncate">
                    {n.title}
                  </span>
                  {n.pinned && <Pin className="w-3.5 h-3.5 text-amber-500 shrink-0" />}
                </div>
                <p className="text-xs text-[var(--text-muted)] line-clamp-2 leading-relaxed">
                  {n.excerpt || '空白笔记，点击开始写作'}
                </p>
                <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] pt-1">
                  <span>{n.charCount} 字</span>
                  <span>{n.updated || n.mtimeIso.slice(0, 10)}</span>
                </div>
              </button>
            ))}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              <div className="lg:col-span-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-5">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-sm font-semibold">进入单一空间（只看你想看的部分）</h2>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {(overview?.stats.categories || []).map((cat) => {
                    const spaceMap: Record<string, string> = {
                      '00-Inbox-灵感收件箱': 'inbox',
                      '01-Projects-当前项目': 'projects',
                      '02-Areas-长期领域': 'areas',
                      '03-Resources-知识资源': 'resources',
                      '04-Zettelkasten-永久卡片': 'zettelkasten',
                      '05-Daily-日记复盘': 'daily',
                      '06-Archives-归档库': 'archives',
                    };
                    const targetSpace = spaceMap[cat.key];
                    return (
                      <button
                        key={cat.key}
                        type="button"
                        onClick={() =>
                          targetSpace ? onSelectSpace(targetSpace) : onOpenCreateNote(cat.key)
                        }
                        className="text-left p-3 rounded-xl border border-[var(--border-subtle)] hover:border-[var(--accent)] hover:bg-[var(--bg-hover)]/50 transition-all cursor-pointer"
                      >
                        <div className="flex items-center justify-between">
                          <span
                            className="w-2.5 h-2.5 rounded-full"
                            style={{ backgroundColor: cat.color }}
                          />
                          <span className="text-xs font-semibold text-[var(--text-primary)]">
                            {cat.count} 篇
                          </span>
                        </div>
                        <div className="mt-2 text-xs font-medium text-[var(--text-primary)] truncate">
                          {cat.label}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {overview && overview.templates.length > 0 && (
                  <div className="mt-5 pt-4 border-t border-[var(--border-subtle)]">
                    <div className="text-xs font-medium text-[var(--text-muted)] mb-2.5">
                      常用模板快速起草
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {overview.templates.map((tpl) => (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => onOpenCreateNote(undefined, tpl.id)}
                          className="px-2.5 py-1.5 rounded-lg text-xs border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors cursor-pointer"
                        >
                          + {tpl.name}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-5 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>每日漫步 · 卡片重温</span>
                    </span>
                    <button
                      type="button"
                      onClick={onRefreshOverview}
                      title="换一张回顾"
                      className="p-1 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {reviewCard ? (
                    <div className="space-y-2">
                      <div className="text-base font-semibold text-[var(--text-primary)]">
                        {reviewCard.title}
                      </div>
                      <p className="text-xs text-[var(--text-secondary)] leading-relaxed line-clamp-5">
                        {reviewCard.excerpt || '暂无摘要内容'}
                      </p>
                    </div>
                  ) : (
                    <p className="text-xs text-[var(--text-muted)]">创建几篇笔记后，这里会随机回顾你的核心卡片。</p>
                  )}
                </div>

                {reviewCard && (
                  <button
                    type="button"
                    onClick={() => onSelectNote(reviewCard.id)}
                    className="mt-4 w-full py-2 rounded-xl border border-[var(--border-subtle)] hover:border-[var(--accent)] hover:text-[var(--accent)] text-xs font-medium transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <span>打开继续思考</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pb-6">
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-5">
                <div className="flex items-center gap-2 text-sm font-semibold mb-3">
                  <Pin className="w-4 h-4 text-amber-500" />
                  <span>置顶常驻索引</span>
                </div>
                <div className="space-y-2">
                  {pinnedNotes.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => onSelectNote(n.id)}
                      className="w-full text-left p-3 rounded-xl border border-[var(--border-subtle)] hover:border-[var(--accent)] hover:bg-[var(--bg-hover)]/40 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium text-[var(--text-primary)] truncate">
                          {n.title}
                        </span>
                        <span className="text-[11px] text-[var(--text-muted)] shrink-0 flex items-center gap-1">
                          <Link2 className="w-3 h-3" />
                          {n.backlinkCount + n.outgoingCount}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--text-muted)] truncate mt-1">{n.excerpt}</p>
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-5">
                <div className="flex items-center gap-2 text-sm font-semibold mb-3">
                  <Clock className="w-4 h-4 text-blue-500" />
                  <span>最近编辑</span>
                </div>
                <div className="space-y-1.5">
                  {recentNotes.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => onSelectNote(n.id)}
                      className="w-full text-left px-3 py-2 rounded-xl hover:bg-[var(--bg-hover)] transition-colors flex items-center justify-between gap-3 cursor-pointer"
                    >
                      <span className="text-xs font-medium text-[var(--text-primary)] truncate">
                        {n.title}
                      </span>
                      <span className="text-[11px] text-[var(--text-muted)] shrink-0">
                        {n.updated || n.mtimeIso.slice(0, 10)}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
