import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileWarning,
  HeartPulse,
  Link2Off,
  Music,
  RefreshCw,
  Tag,
  X,
} from 'lucide-react';
import type { ClassificationConflict, DismissedConflict, NoteSummary } from '../types';
import { CharacterAvatar } from './CharacterAvatar';
import { formatConflictSentence, isConflictDismissed } from '../utils/noteLabels';

/* -------------------- Chopper: Knowledge Base Health Checkup -------------------- */
export const ChopperCheckupModal: React.FC<{
  open: boolean;
  notes: NoteSummary[];
  conflicts?: ClassificationConflict[];
  dismissedConflicts?: Record<string, DismissedConflict>;
  onClose: () => void;
  onSelectNote: (id: string) => void;
  onResolveConflict?: (conflict: ClassificationConflict, mode: 'retype' | 'move') => void;
  onDismissConflict?: (conflict: ClassificationConflict) => void;
  onRestoreConflict?: (noteId: string) => void;
}> = ({
  open,
  notes,
  conflicts = [],
  dismissedConflicts,
  onClose,
  onSelectNote,
  onResolveConflict,
  onDismissConflict,
  onRestoreConflict,
}) => {
  const report = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const sevenDaysAgo = Date.now() - 7 * 86400_000;

    const islands = notes.filter(
      (n) => n.backlinkCount === 0 && n.outgoingCount === 0 && (n.effectiveType || n.type) !== 'daily'
    );
    const noTags = notes.filter((n) => n.tags.length === 0);
    const shortDrafts = notes.filter((n) => n.charCount < 50 && (n.effectiveType || n.type) !== 'daily');
    const overdueProjects = notes.filter(
      (n) =>
        (n.effectiveType || n.type) === 'project' &&
        n.status !== 'evergreen' &&
        n.status !== 'archived' &&
        n.due &&
        n.due < today
    );
    const staleIssues = notes.filter((n) => {
      if ((n.effectiveType || n.type) !== 'issue') return false;
      const st = n.issueStatus || (n.status === 'evergreen' ? 'resolved' : 'open');
      if (st === 'resolved' || st === 'archived') return false;
      return n.mtimeMs < sevenDaysAgo;
    });
    const unresolvedOutcome = notes.filter((n) => {
      if ((n.effectiveType || n.type) !== 'issue') return false;
      const st = n.issueStatus || (n.status === 'evergreen' ? 'resolved' : 'open');
      return st === 'resolved' && !n.outcome;
    });
    const activeConflicts = conflicts.filter((c) => !isConflictDismissed(c, dismissedConflicts));
    const keptConflicts = conflicts.filter((c) => isConflictDismissed(c, dismissedConflicts));

    const totalIssues =
      activeConflicts.length * 2 +
      overdueProjects.length * 3 +
      staleIssues.length * 2 +
      unresolvedOutcome.length +
      Math.min(5, islands.length) +
      Math.min(5, shortDrafts.length) +
      Math.min(5, noTags.length);

    const score =
      notes.length === 0 ? 100 : Math.max(20, Math.min(100, 100 - totalIssues * 4));

    return {
      score,
      activeConflicts,
      keptConflicts,
      islands,
      noTags,
      shortDrafts,
      overdueProjects,
      staleIssues,
      unresolvedOutcome,
    };
  }, [notes, conflicts, dismissedConflicts]);

  if (!open) return null;

  const sections = [
    {
      title: '逾期未完成项目',
      icon: AlertTriangle,
      color: 'text-red-600 dark:text-red-400',
      items: report.overdueProjects,
      tip: '已超过截止日期，建议重新排期或推进交付',
    },
    {
      title: '超 7 天未更新的待解悬赏问题',
      icon: FileWarning,
      color: 'text-amber-600 dark:text-amber-400',
      items: report.staleIssues,
      tip: '可能卡壳了，建议用「索隆三刀流排查」拆分根因',
    },
    {
      title: '已捕获但未填结论的问题',
      icon: CheckCircle2,
      color: 'text-violet-600 dark:text-violet-400',
      items: report.unresolvedOutcome,
      tip: '补上「最终结论」后可一键沉淀为技能卡片',
    },
    {
      title: '孤岛笔记（无双链连接）',
      icon: Link2Off,
      color: 'text-sky-600 dark:text-sky-400',
      items: report.islands,
      tip: '建议用 [[双链]] 与相关项目或技能连接起来',
    },
    {
      title: '过短草稿（不足 50 字）',
      icon: HeartPulse,
      color: 'text-pink-600 dark:text-pink-400',
      items: report.shortDrafts,
      tip: '速记沉淀或合并至正式笔记',
    },
    {
      title: '缺失标签的记录',
      icon: Tag,
      color: 'text-slate-600 dark:text-slate-300',
      items: report.noTags,
      tip: '补上 #标签 更方便检索与技能归类',
    },
  ];

  const statusLabel =
    report.score >= 85
      ? '健康良好 · 元气满满！'
      : report.score >= 60
        ? '轻度疲劳 · 建议整理一下'
        : '需要开蓝波球 · 尽快治理隐患';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-5 shadow-2xl space-y-4 max-h-[85vh] overflow-y-auto"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <CharacterAvatar characterId="chopper" size="lg" rounded="xl" className="op-portrait-tint" />
            <div>
              <h3 className="text-base font-bold flex items-center gap-2">
                <span>乔巴 · 知识库健康体检报告</span>
              </h3>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                已全面诊断本地 {notes.length} 篇笔记，点击任意条目可直接跳转修复
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Score Banner */}
        <div className="rounded-2xl border border-pink-500/25 bg-pink-500/6 p-4 flex items-center justify-between gap-4">
          <div>
            <div className="text-xs text-[var(--text-muted)]">当前知识库健康指数</div>
            <div className="text-2xl font-black text-pink-600 dark:text-pink-400 mt-0.5">
              {report.score} <span className="text-xs font-semibold">/ 100 分</span>
            </div>
          </div>
          <div className="text-right text-xs font-semibold text-[var(--text-primary)]">{statusLabel}</div>
        </div>

        {notes.length === 0 ? (
          <div className="py-10 text-center text-xs text-[var(--text-muted)]">
            当前知识库还没有笔记，先去记一个项目或问题，乔巴就能帮你做体检啦！
          </div>
        ) : (
          <div className="space-y-3">
            {(report.activeConflicts.length > 0 || report.keptConflicts.length > 0) && (
              <div className="rounded-xl border border-amber-500/35 bg-amber-500/6 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>目录与类型不一致</span>
                  </span>
                  <span className="text-[11px] font-bold text-[var(--text-muted)]">
                    {report.activeConflicts.length} 项待确认
                    {report.keptConflicts.length > 0 ? ` · ${report.keptConflicts.length} 项已保留` : ''}
                  </span>
                </div>
                <div className="space-y-2">
                  {report.activeConflicts.map((c) => (
                    <div key={c.id} className="rounded-lg border border-amber-500/25 bg-[var(--bg-elevated)] p-2.5 space-y-1.5 text-xs">
                      <div className="text-[var(--text-primary)] leading-snug">{formatConflictSentence(c)}</div>
                      <div className="flex flex-wrap gap-1.5 text-[11px]">
                        <button type="button" onClick={() => { onSelectNote(c.id); onClose(); }} className="px-2 py-0.5 rounded border border-[var(--border-subtle)] hover:border-[var(--accent)] cursor-pointer">查看笔记</button>
                        {onResolveConflict && (
                          <>
                            <button type="button" onClick={() => onResolveConflict(c, 'retype')} className="px-2 py-0.5 rounded border border-[var(--border-subtle)] hover:border-[var(--accent)] cursor-pointer">修改类型</button>
                            <button type="button" onClick={() => onResolveConflict(c, 'move')} className="px-2 py-0.5 rounded border border-[var(--border-subtle)] hover:border-[var(--accent)] cursor-pointer">移动笔记</button>
                          </>
                        )}
                        {onDismissConflict && (
                          <button type="button" onClick={() => onDismissConflict(c)} className="px-2 py-0.5 rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] cursor-pointer">保留现状</button>
                        )}
                      </div>
                    </div>
                  ))}
                  {report.keptConflicts.map((c) => (
                    <div key={`kept-${c.id}`} className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)] px-1">
                      <span className="truncate">已保留现状：{c.title}</span>
                      {onRestoreConflict && (
                        <button type="button" onClick={() => onRestoreConflict(c.id)} className="text-[var(--accent)] hover:underline shrink-0 cursor-pointer">恢复提醒</button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
            {sections.map((sec) => {
              const Icon = sec.icon;
              return (
                <div
                  key={sec.title}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/60 p-3 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${sec.color}`}>
                      <Icon className="w-3.5 h-3.5" />
                      <span>{sec.title}</span>
                    </span>
                    <span className="text-[11px] font-bold text-[var(--text-muted)]">{sec.items.length} 项</span>
                  </div>
                  {sec.items.length === 0 ? (
                    <div className="text-[11px] text-emerald-600 dark:text-emerald-400">✓ 无异常</div>
                  ) : (
                    <>
                      <div className="text-[11px] text-[var(--text-muted)]">{sec.tip}</div>
                      <div className="flex flex-wrap gap-1.5">
                        {sec.items.slice(0, 8).map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => {
                              onSelectNote(n.id);
                              onClose();
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] text-xs text-[var(--text-primary)] cursor-pointer"
                          >
                            <span className="truncate max-w-[200px]">{n.title}</span>
                            <ArrowRight className="w-3 h-3 text-[var(--text-muted)]" />
                          </button>
                        ))}
                        {sec.items.length > 8 && (
                          <span className="text-[11px] text-[var(--text-muted)] self-center">
                            +{sec.items.length - 8} 篇
                          </span>
                        )}
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

/* -------------------- Brook: Soul Echo (Random Active Recall / Review) -------------------- */
export const BrookReviewModal: React.FC<{
  open: boolean;
  notes: NoteSummary[];
  onClose: () => void;
  onSelectNote: (id: string) => void;
}> = ({ open, notes, onClose, onSelectNote }) => {
  const pool = useMemo(() => {
    const preferred = notes.filter(
      (n) =>
        n.type === 'skill' ||
        n.type === 'permanent' ||
        n.topCategory === '08-Skills-技能沉淀' ||
        n.topCategory === '04-Zettelkasten-永久卡片' ||
        n.topCategory === '06-Archives-归档库'
    );
    return preferred.length > 0 ? preferred : notes;
  }, [notes]);

  const [pickIdx, setPickIdx] = useState(0);

  if (!open) return null;

  const note = pool.length > 0 ? pool[pickIdx % pool.length] : null;
  const reroll = () => {
    if (pool.length <= 1) return;
    let next = Math.floor(Math.random() * pool.length);
    if (next === pickIdx % pool.length) next = (next + 1) % pool.length;
    setPickIdx(next);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg op-wanted-card rounded-2xl p-5 shadow-2xl space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <CharacterAvatar characterId="brook" size="lg" rounded="xl" className="op-portrait-tint" />
            <div>
              <h3 className="text-base font-bold flex items-center gap-1.5">
                <Music className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                <span>布鲁克 · 灵魂回音（随机温故）</span>
              </h3>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                哟嚯嚯嚯！趁记忆还没睡着，随机重温一篇老笔记或核心技能吧
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded-lg hover:bg-black/10 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        {note ? (
          <div className="rounded-xl border border-amber-800/20 dark:border-amber-400/25 bg-[var(--bg-elevated)]/90 p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
              <span>{note.topCategory || '知识库'}</span>
              <span>更新于 {note.updated || note.mtimeIso.slice(0, 10)}</span>
            </div>
            <div className="text-base font-bold text-[var(--text-primary)]">{note.title}</div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed line-clamp-4">
              {note.outcome ? `核心结论：${note.outcome}\n` : ''}
              {note.excerpt || '（点击下方打开全文进行主动回忆）'}
            </p>
            {note.tags.length > 0 && (
              <div className="flex flex-wrap gap-1 pt-1">
                {note.tags.map((t) => (
                  <span
                    key={t}
                    className="px-2 py-0.5 rounded-full text-[10.5px] bg-[var(--bg-muted)] text-[var(--text-secondary)]"
                  >
                    #{t}
                  </span>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="py-8 text-center text-xs text-[var(--text-muted)]">
            还没有可回顾的笔记或技能，先写下第一篇吧！
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={reroll}
            disabled={pool.length <= 1}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-xs font-medium cursor-pointer hover:bg-[var(--bg-hover)] disabled:opacity-40"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>换一篇灵魂乐章</span>
          </button>

          {note && (
            <button
              type="button"
              onClick={() => {
                onSelectNote(note.id);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-semibold cursor-pointer"
            >
              <span>打开深度复盘</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

/* -------------------- Sanji: Markdown Formatting Helper -------------------- */
export function formatMarkdownWithSanji(rawBody: string): string {
  const lines = rawBody.replace(/\r\n/g, '\n').split('\n');
  let inCodeFence = false;
  const cleaned: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    if (/^\s*```/.test(line)) {
      inCodeFence = !inCodeFence;
      cleaned.push(line.trimEnd());
      continue;
    }
    if (inCodeFence) {
      cleaned.push(line);
      continue;
    }
    // Trim trailing spaces
    line = line.replace(/[ \t]+$/, '');
    // Ensure space after ATX headings (#Heading -> # Heading)
    line = line.replace(/^(#{1,6})([^\s#])/, '$1 $2');
    // Normalize list marker spacing (*item -> - item)
    line = line.replace(/^(\s*)[*+]\s+/, '$1- ');
    // Normalize task checkboxes (- [] -> - [ ])
    line = line.replace(/^(\s*-\s*)\[\](\s*)/, '$1[ ] ');
    // Avoid 3+ consecutive blank lines
    if (line === '' && cleaned.length > 0 && cleaned[cleaned.length - 1] === '') {
      continue;
    }
    cleaned.push(line);
  }
  return cleaned.join('\n').trim() + '\n';
}

/* -------------------- Zoro & Law Structured Templates -------------------- */
export const ZORO_THREE_SWORD_TEMPLATE = `

## ⚔️ 索隆三刀流 · 问题排查清单

### 一刀流｜现象与现场证据
- 报错信息 / 异常表现：
- 影响范围 / 复现频率：
- 关键日志 / 时间点：

### 二刀流｜根因拆解与定位
- [ ] 已在最小范围复现问题
- [ ] 已排查网络 / 配置 / 权限 / 依赖变更
- 真正根因：

### 三刀流｜斩断修复与防复发
- 修复方案：
- 回滚 / 降级后手（克洛克达尔预案）：
- [ ] 已补齐监控 / 单测 / 文档防止复发
`;

export const LAW_ROOM_BREAKDOWN_TEMPLATE = `

## ✂️ 特拉法尔加·罗 · ROOM 手术拆解

### 手术范围（Scope）
- 核心目标：
- 不在本次范围：

### 原子化子任务
- [ ] 模块 A：
- [ ] 模块 B：
- [ ] 模块 C：

### 风险边界与验收标准
- 潜在依赖 / 阻塞点：
- 验收标准：
`;
