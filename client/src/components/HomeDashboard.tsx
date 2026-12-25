import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Anchor,
  ArrowRight,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  FilePlus2,
  FileSpreadsheet,
  FolderOpen,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Square,
  Swords,
  X,
} from 'lucide-react';
import type {
  ClassificationConflict,
  DismissedConflict,
  IssueStatus,
  NoteSummary,
  TodoItem,
  VaultOverview,
  ViewMode,
  WorkFileItem,
} from '../types';
import { formatFolderDisplayName, isProjectFolder, noteMatchesSpace, type ResolvedSpace } from '../spaces';
import { formatConflictSentence, isConflictDismissed } from '../utils/noteLabels';
import {
  CompassWatermark,
  ONE_PIECE_QUOTES,
  PRIORITY_META,
  formatBelly,
} from './OnePieceEmblems';
import { BountyIssuesView, ProjectSpaceView, SkillMatrixView, TodoSpaceView } from './WorkSpaceViews';
import { CharacterAvatar } from './CharacterAvatar';
import {
  ISSUE_PRIORITY_BOSS,
  SPACE_MASCOT_MAP,
  STRAW_HAT_CREW,
  findCharacterByName,
  getCharacterById,
} from '../data/onePieceCharacters';

export type QuickCaptureKind = 'fleeting' | 'issue' | 'project' | 'skill' | 'todo';

interface HomeDashboardProps {
  overview: VaultOverview | null;
  activeSpace: ResolvedSpace;
  kbName: string;
  kbSubtitle: string;
  captainName: string;
  captainAvatar: string;
  recentNoteIds?: string[];
  dismissedConflicts?: Record<string, DismissedConflict>;
  onQuickCapture: (text: string, kind: QuickCaptureKind, folder?: string, explicitTitle?: string) => Promise<void>;
  onResolveConflict?: (conflict: ClassificationConflict, mode: 'retype' | 'move') => void;
  onDismissConflict?: (conflict: ClassificationConflict) => void;
  onOpenFolder?: (folder: string) => void;
  onToggleTodo?: (todo: TodoItem) => Promise<void>;
  onAddTodo?: (text: string, folder: string) => Promise<void>;
  onSelectNote: (id: string) => void;
  onSelectFile?: (file: WorkFileItem) => void;
  onUploadFiles?: (files: FileList | File[], folder: string) => Promise<void>;
  onSelectSpace: (spaceId: string) => void;
  onOpenCreateNote: (folder?: string, templateId?: string) => void;
  onOpenDailyNote: () => void;
  onOpenWeeklyReport: () => void;
  onOpenChopperCheckup: () => void;
  onOpenBrookReview: () => void;
  onOpenBackup?: () => void;
  onOpenCommandPalette: () => void;
  onUpdateProjectStatus: (note: NoteSummary, nextStatus: string) => void;
  onUpdateIssueStatus: (note: NoteSummary, nextStatus: IssueStatus) => void;
  onPromoteIssueToSkill: (issueId: string) => void;
  onChangeView: (view: ViewMode) => void;
  onRefreshOverview: () => void;
}

export const HomeDashboard: React.FC<HomeDashboardProps> = ({
  overview,
  activeSpace,
  kbName,
  kbSubtitle,
  captainName,
  captainAvatar,
  recentNoteIds = [],
  dismissedConflicts,
  onQuickCapture,
  onResolveConflict,
  onDismissConflict,
  onOpenFolder,
  onToggleTodo,
  onAddTodo,
  onSelectNote,
  onSelectFile,
  onUploadFiles,
  onSelectSpace,
  onOpenCreateNote,
  onOpenDailyNote,
  onOpenWeeklyReport,
  onOpenChopperCheckup,
  onOpenBrookReview,
  onOpenBackup,
  onOpenCommandPalette,
  onUpdateProjectStatus,
  onUpdateIssueStatus,
  onPromoteIssueToSkill,
  onChangeView,
  onRefreshOverview,
}) => {
  const [quickTitle, setQuickTitle] = useState('');
  const [quickText, setQuickText] = useState('');
  const [quickFolder, setQuickFolder] = useState('');
  const [captureKind, setCaptureKind] = useState<QuickCaptureKind>('fleeting');
  const [captureError, setCaptureError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [activityTab, setActivityTab] = useState<'visited' | 'edited' | 'pinned'>('visited');
  const [quoteIdx, setQuoteIdx] = useState(() => Math.floor(Math.random() * ONE_PIECE_QUOTES.length));
  const [crewExpanded, setCrewExpanded] = useState(false);
  const [posterOpen, setPosterOpen] = useState(false);
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);
  const searchHotkey = isMac ? '⌘K' : 'Ctrl+K';

  const isSingleSpace = activeSpace.id !== 'all';
  const allNotes = overview?.notes || [];
  const allTodos = overview?.todos || [];
  const allConflicts = overview?.stats.conflicts || [];
  const activeConflicts = useMemo(
    () => allConflicts.filter((c) => !isConflictDismissed(c, dismissedConflicts)),
    [allConflicts, dismissedConflicts]
  );

  const scopedNotes = useMemo(
    () => allNotes.filter((n) => noteMatchesSpace(n.folder, activeSpace)),
    [allNotes, activeSpace]
  );

  // Use single-source-of-truth `effectiveType` (explicit frontmatter `type` always wins)
  const activeProjects = useMemo(
    () =>
      allNotes
        .filter((n) => (n.effectiveType || n.type) === 'project' && !n.archived && n.status !== 'evergreen')
        .slice(0, 5),
    [allNotes]
  );

  const projectFolders = useMemo(() => {
    const tops = new Set<string>();
    for (const f of overview?.folders || []) {
      if (isProjectFolder(f)) tops.add(f.split('/')[0]);
    }
    return Array.from(tops).sort((a, b) => a.localeCompare(b, 'zh-CN'));
  }, [overview?.folders]);

  const urgentIssues = useMemo(() => {
    const pw: Record<string, number> = { P0: 0, P1: 1, P2: 2, P3: 3 };
    return allNotes
      .filter((n) => {
        if ((n.effectiveType || n.type) !== 'issue' || n.archived) return false;
        const st = n.issueStatus || (n.status === 'evergreen' ? 'resolved' : 'open');
        return st !== 'resolved' && st !== 'archived';
      })
      .sort((a, b) => (pw[a.priority || 'P2'] ?? 2) - (pw[b.priority || 'P2'] ?? 2))
      .slice(0, 5);
  }, [allNotes]);

  const visitedNotes = useMemo(() => {
    const byId = new Map(allNotes.map((n) => [n.id, n]));
    const picked: NoteSummary[] = [];
    for (const id of recentNoteIds) {
      const hit = byId.get(id);
      if (hit) picked.push(hit);
    }
    for (const n of [...allNotes].sort((a, b) => b.mtimeMs - a.mtimeMs)) {
      if (picked.length >= 5) break;
      if (!picked.some((p) => p.id === n.id)) picked.push(n);
    }
    return picked.slice(0, 5);
  }, [allNotes, recentNoteIds]);

  const editedNotes = useMemo(
    () => [...allNotes].sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, 5),
    [allNotes]
  );

  const pinnedNotes = useMemo(
    () => allNotes.filter((n) => n.pinned).sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, 5),
    [allNotes]
  );

  const displayedActivityNotes =
    activityTab === 'visited' ? visitedNotes : activityTab === 'edited' ? editedNotes : pinnedNotes;

  const pendingTodos = useMemo(() => allTodos.filter((t) => !t.done).slice(0, 5), [allTodos]);

  const weatherAlerts = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const in3Days = new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10);
    const overdue = activeProjects.filter((n) => n.due && n.due < today);
    const dueSoon = activeProjects.filter((n) => n.due && n.due >= today && n.due <= in3Days);
    const p0Open = urgentIssues.filter((n) => n.priority === 'P0');
    return { overdue, dueSoon, p0Open };
  }, [activeProjects, urgentIssues]);

  const handleCapture = async (e?: React.FormEvent | React.KeyboardEvent) => {
    e?.preventDefault();
    const trimmed = quickText.trim();
    const cleanTitle = quickTitle.trim();
    if ((!trimmed && !cleanTitle) || submitting) return;
    setSubmitting(true);
    setCaptureError(null);
    try {
      const targetFolder = quickFolder || (isSingleSpace ? activeSpace.defaultFolder : undefined);
      await onQuickCapture(quickText.trimEnd() || cleanTitle, captureKind, targetFolder, cleanTitle || undefined);
      setQuickTitle('');
      setQuickText('');
    } catch (err) {
      setCaptureError(err instanceof Error ? err.message : '保存失败，已保留当前草稿');
    } finally {
      setSubmitting(false);
    }
  };

  const bounty = overview?.stats.bounty || {
    amount: 0,
    rankTitle: '东海见习船员',
    rankColor: '#64748b',
    currentMin: 0,
    nextAt: 50_000_000,
  };
  const workStats = overview?.stats.workStats;
  const bountyPct = Math.min(
    100,
    Math.max(
      0,
      Math.round(((bounty.amount - bounty.currentMin) / Math.max(1, bounty.nextAt - bounty.currentMin)) * 100)
    )
  );
  const currentQuote = ONE_PIECE_QUOTES[quoteIdx % ONE_PIECE_QUOTES.length];
  const quoteChar = findCharacterByName(currentQuote.author) || getCharacterById('luffy');
  const captainChar = getCharacterById(captainAvatar);
  const spaceMascotId = SPACE_MASCOT_MAP[activeSpace.id] || 'luffy';

  const CREW_ABILITIES: Record<string, { label: string; tip: string; run: () => void }> = {
    luffy: {
      label: '新建项目',
      tip: '路飞 · 立项新工作项目',
      run: () => onOpenCreateNote('01-Projects-当前项目', '_templates/07-工作项目立项与追踪.md'),
    },
    zoro: {
      label: '问题排查',
      tip: '索隆 · 打开问题复盘列表',
      run: () => onSelectSpace('issues'),
    },
    nami: {
      label: '今日日志',
      tip: '娜美 · 写今日工作日志',
      run: () => onOpenDailyNote(),
    },
    usopp: {
      label: '全局搜索',
      tip: '乌索普 · 打开全局搜索',
      run: () => onOpenCommandPalette(),
    },
    sanji: {
      label: '技能整理',
      tip: '山治 · 打开技能库（笔记内支持一键排版预览）',
      run: () => onSelectSpace('skills'),
    },
    chopper: {
      label: '健康检查',
      tip: '乔巴 · 扫描孤岛笔记、逾期项目、未闭环问题',
      run: () => onOpenChopperCheckup(),
    },
    robin: {
      label: 'AI 问答',
      tip: '罗宾 · 带来源追溯的 AI 副船长',
      run: () => onChangeView('ai'),
    },
    franky: {
      label: '项目看板',
      tip: '弗兰奇 · 查看项目阶段看板',
      run: () => onSelectSpace('projects'),
    },
    brook: {
      label: '随机温故',
      tip: '布鲁克 · 随机重温老笔记或技能',
      run: () => onOpenBrookReview(),
    },
    jinbe: {
      label: '生成周报',
      tip: '甚平 · 一键汇总工作周报',
      run: () => onOpenWeeklyReport(),
    },
  };

  if (activeSpace.id === 'projects') {
    const projectFiles = (overview?.files || []).filter((f) => noteMatchesSpace(f.folder, activeSpace));
    const projectNotes = allNotes.filter((n) => (n.effectiveType || n.type) === 'project');
    return (
      <div className="h-full overflow-y-auto px-5 py-6 md:px-8 op-chart-bg">
        <div className="max-w-5xl mx-auto pb-10">
          <ProjectSpaceView
            notes={projectNotes}
            allNotes={allNotes}
            folders={overview?.folders || []}
            files={projectFiles}
            todos={allTodos}
            onSelectNote={onSelectNote}
            onSelectFile={onSelectFile}
            onOpenCreateNoteInFolder={(folder) => onOpenCreateNote(folder)}
            onUploadProjectFiles={
              onUploadFiles ? (fl, f) => onUploadFiles(fl, f || '01-Projects-当前项目') : undefined
            }
            onCreateProject={() =>
              onOpenCreateNote('01-Projects-当前项目', '_templates/07-工作项目立项与追踪.md')
            }
            onUpdateProjectStatus={onUpdateProjectStatus}
          />
        </div>
      </div>
    );
  }

  if (activeSpace.id === 'todos') {
    return (
      <div className="h-full overflow-y-auto px-5 py-6 md:px-8 op-chart-bg">
        <div className="max-w-5xl mx-auto pb-10">
          <TodoSpaceView
            todos={allTodos}
            folders={overview?.folders || []}
            onToggleTodo={(todo) => (onToggleTodo ? onToggleTodo(todo) : Promise.resolve())}
            onAddTodo={(text, folder) => (onAddTodo ? onAddTodo(text, folder) : Promise.resolve())}
            onSelectNote={onSelectNote}
          />
        </div>
      </div>
    );
  }

  if (activeSpace.id === 'issues') {
    const issueNotes = allNotes.filter((n) => (n.effectiveType || n.type) === 'issue');
    return (
      <div className="h-full overflow-y-auto px-5 py-6 md:px-8 op-chart-bg">
        <div className="max-w-5xl mx-auto pb-10">
          <BountyIssuesView
            notes={issueNotes}
            projectsList={workStats?.projectsList || []}
            onSelectNote={onSelectNote}
            onCreateIssue={() =>
              onOpenCreateNote('07-Issues-悬赏问题', '_templates/08-问题排障与踩坑悬赏单.md')
            }
            onUpdateIssueStatus={onUpdateIssueStatus}
            onPromoteToSkill={onPromoteIssueToSkill}
          />
        </div>
      </div>
    );
  }

  if (activeSpace.id === 'skills') {
    const skillNotes = allNotes.filter((n) => {
      const eff = n.effectiveType || n.type;
      return eff === 'skill' || eff === 'resource';
    });
    return (
      <div className="h-full overflow-y-auto px-5 py-6 md:px-8 op-chart-bg">
        <div className="max-w-5xl mx-auto pb-10">
          <SkillMatrixView
            notes={skillNotes}
            onSelectNote={onSelectNote}
            onCreateSkill={() =>
              onOpenCreateNote('08-Skills-技能沉淀', '_templates/09-技能沉淀与SOP手册.md')
            }
          />
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-full overflow-y-auto px-5 py-5 md:px-8 op-chart-bg">
      <CompassWatermark className="fixed right-6 bottom-6 w-56 h-56 text-[var(--gold)] opacity-[0.05]" />

      <div className="relative max-w-5xl mx-auto space-y-4 pb-8">
        {/* Compact Above-the-Fold Header (NO giant wasted whitespace!) */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <CharacterAvatar
              characterId={spaceMascotId}
              size="md"
              rounded="xl"
              onClick={() => onChangeView('codex')}
              title="点击打开海贼图鉴"
              className="op-portrait-tint"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-lg md:text-xl font-bold tracking-tight text-[var(--text-primary)] truncate">
                  {isSingleSpace ? activeSpace.name : kbName}
                </h1>
                {!isSingleSpace && (
                  <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                    · {workStats?.activeProjects ?? 0} 个项目 · {(workStats?.openIssues ?? 0) + (workStats?.investigatingIssues ?? 0)} 条待解 · {overview?.stats.pendingTodos ?? 0} 项待办 · {workStats?.skillsCount ?? 0} 项技能
                  </span>
                )}
              </div>
              <p className="text-[11.5px] text-[var(--text-muted)] truncate">
                {isSingleSpace ? `当前空间 ${scopedNotes.length} 篇记录` : kbSubtitle}
              </p>
            </div>
          </div>

          {/* Right compact Captain Pill + Core Actions */}
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setPosterOpen(true)}
              title="查看完整悬赏令与赏金计算明细"
              className="inline-flex items-center gap-2 pl-1.5 pr-3 py-1 rounded-full op-wanted-card hover:scale-[1.02] transition-transform cursor-pointer"
            >
              <CharacterAvatar character={captainChar} size="xs" rounded="full" ring={false} />
              <div className="text-left leading-tight">
                <div className="text-[10.5px] font-bold text-[#78350f] dark:text-amber-300">
                  {captainName} · {bounty.rankTitle}
                </div>
                <div className="text-[10px] font-semibold text-[#854d0e] dark:text-amber-400">
                  {formatBelly(bounty.amount)} ({bountyPct}%)
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onOpenCreateNote(activeSpace.defaultFolder)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[var(--accent)] text-white text-xs font-semibold hover:opacity-90 cursor-pointer"
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              <span>新建</span>
            </button>

            <button
              type="button"
              onClick={onOpenDailyNote}
              title="打开或创建今日工作日志"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <Anchor className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
              <span className="hidden sm:inline">日志</span>
            </button>

            <button
              type="button"
              onClick={onOpenWeeklyReport}
              title="汇总生成工作周报"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-amber-500/35 bg-[var(--gold-soft)] text-[var(--gold)] text-xs font-medium hover:opacity-90 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">周报</span>
            </button>

            {isSingleSpace && (
              <button
                type="button"
                onClick={() =>
                  window.open(
                    `/?space=${encodeURIComponent(activeSpace.id)}&standalone=1`,
                    `grandline_${activeSpace.id}`,
                    'popup=yes,width=1260,height=820'
                  )
                }
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>独立窗口</span>
              </button>
            )}
          </div>
        </div>

        {/* Prominent Global Full-Text Search Bar (P1-04) */}
        <button
          type="button"
          onClick={onOpenCommandPalette}
          className="w-full flex items-center justify-between gap-3 px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] text-xs text-[var(--text-muted)] transition-colors cursor-pointer shadow-2xs"
        >
          <span className="flex items-center gap-2 min-w-0 truncate">
            <Search className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
            <span className="truncate">全文搜索全部空间（标题、正文、代码块、命令、报错、脚本文件）…</span>
          </span>
          <kbd className="px-1.5 py-0.5 text-[10px] rounded bg-[var(--bg-muted)] border border-[var(--border-subtle)] font-mono shrink-0">
            {searchHotkey}
          </kbd>
        </button>

        {/* Classification Conflict Notice (P0-3: plain Chinese + actionable choices) */}
        {!isSingleSpace && activeConflicts.length > 0 && (
          <div className="rounded-xl border border-amber-500/35 bg-amber-500/8 px-3.5 py-2.5 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 text-amber-800 dark:text-amber-300">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {activeConflicts.length === 1
                    ? formatConflictSentence(activeConflicts[0])
                    : `检测到 ${activeConflicts.length} 篇笔记的目录与类型不一致（均按笔记自身类型统计，不会自动改写文件）。`}
                </span>
              </div>
              {activeConflicts.length > 2 && (
                <button
                  type="button"
                  onClick={onOpenChopperCheckup}
                  className="text-[11px] font-semibold text-amber-800 dark:text-amber-300 hover:underline cursor-pointer"
                >
                  在健康检查中查看全部
                </button>
              )}
            </div>
            {activeConflicts.length <= 2 && (
              <div className="space-y-1.5">
                {activeConflicts.map((c) => (
                <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 pl-5">
                  {activeConflicts.length > 1 && (
                    <span className="text-[11px] text-[var(--text-secondary)]">{formatConflictSentence(c)}</span>
                  )}
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => onSelectNote(c.id)}
                      className="px-2 py-0.5 rounded-md bg-[var(--bg-elevated)] border border-amber-500/30 hover:border-[var(--accent)] text-[var(--text-primary)] cursor-pointer"
                    >
                      查看笔记
                    </button>
                    {onResolveConflict && (
                      <>
                        <button
                          type="button"
                          onClick={() => onResolveConflict(c, 'retype')}
                          className="px-2 py-0.5 rounded-md bg-[var(--bg-elevated)] border border-amber-500/30 hover:border-[var(--accent)] text-[var(--text-primary)] cursor-pointer"
                        >
                          修改类型
                        </button>
                        <button
                          type="button"
                          onClick={() => onResolveConflict(c, 'move')}
                          className="px-2 py-0.5 rounded-md bg-[var(--bg-elevated)] border border-amber-500/30 hover:border-[var(--accent)] text-[var(--text-primary)] cursor-pointer"
                        >
                          移动笔记
                        </button>
                      </>
                    )}
                    {onDismissConflict && (
                      <button
                        type="button"
                        onClick={() => onDismissConflict(c)}
                        className="px-2 py-0.5 rounded-md text-[var(--text-muted)] hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                      >
                        保留现状
                      </button>
                    )}
                  </div>
                </div>
              ))}
              </div>
            )}
          </div>
        )}

        {/* Nami's Weather Alerts (ONLY shown when real overdue / due soon / P0 issues exist) */}
        {(weatherAlerts.overdue.length > 0 || weatherAlerts.dueSoon.length > 0 || weatherAlerts.p0Open.length > 0) && (
          <div className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[11px]">
            <span className="inline-flex items-center gap-1.5 font-semibold text-amber-700 dark:text-amber-300">
              <CharacterAvatar characterId="nami" size="xs" ring={false} className="!w-4 !h-4" />
              <span>提醒：</span>
            </span>
            {weatherAlerts.p0Open.length > 0 && (
              <button
                type="button"
                onClick={() => onSelectSpace('issues')}
                className="px-2 py-0.5 rounded-full bg-red-600/12 text-red-700 dark:text-red-400 border border-red-500/25 font-medium cursor-pointer"
              >
                {weatherAlerts.p0Open.length} 个 P0 紧急问题
              </button>
            )}
            {weatherAlerts.overdue.length > 0 && (
              <button
                type="button"
                onClick={() => onSelectSpace('projects')}
                className="px-2 py-0.5 rounded-full bg-rose-500/12 text-rose-700 dark:text-rose-400 border border-rose-500/25 font-medium cursor-pointer"
              >
                {weatherAlerts.overdue.length} 个逾期项目
              </button>
            )}
            {weatherAlerts.dueSoon.length > 0 && (
              <button
                type="button"
                onClick={() => onSelectSpace('projects')}
                className="px-2 py-0.5 rounded-full bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/25 font-medium cursor-pointer"
              >
                {weatherAlerts.dueSoon.length} 个 3 天内临期
              </button>
            )}
          </div>
        )}

        {/* Compact Quick Capture Bar (explicit title + target folder, zero unexpected auto-naming) */}
        <form
          onSubmit={handleCapture}
          className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 shadow-2xs focus-within:border-[var(--accent)] transition-colors space-y-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1 text-[11px]">
              {[
                { id: 'fleeting', label: '随手记' },
                { id: 'issue', label: '问题复盘' },
                { id: 'project', label: '新项目' },
                { id: 'todo', label: '待办' },
                { id: 'skill', label: '技能积累' },
              ].map((k) => (
                <button
                  key={k.id}
                  type="button"
                  onClick={() => setCaptureKind(k.id as QuickCaptureKind)}
                  className={`px-2.5 py-0.5 rounded-full border font-medium cursor-pointer transition-colors ${
                    captureKind === k.id
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {k.label}
                </button>
              ))}
            </div>
            <select
              value={quickFolder}
              onChange={(e) => setQuickFolder(e.target.value)}
              aria-label="归属项目或目录"
              className="px-2 py-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] text-[11px] text-[var(--text-secondary)] focus:outline-none"
            >
              <option value="">默认归属目录</option>
              {(overview?.folders || []).map((f) => (
                <option key={f} value={f}>
                  存到：{formatFolderDisplayName(f)}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-2">
            {captureKind !== 'todo' && captureKind !== 'fleeting' && (
              <input
                value={quickTitle}
                onChange={(e) => setQuickTitle(e.target.value)}
                placeholder={
                  captureKind === 'project'
                    ? '项目名（如：华数数据采集）'
                    : captureKind === 'issue'
                      ? '问题标题（如：接口503超时）'
                      : '技能标题'
                }
                className="sm:w-52 shrink-0 px-2.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-xs font-medium text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
              />
            )}
            <textarea
              rows={2}
              value={quickText}
              onChange={(e) => setQuickText(e.target.value)}
              placeholder={
                captureKind === 'todo'
                  ? '输入要做的待办事项（Enter 换行，Ctrl+Enter 保存）...'
                  : captureKind === 'fleeting'
                    ? '随手记一句话或粘贴多行日志，不强制选项目（Enter 换行，Ctrl+Enter 保存）...'
                    : '补充现象、多行报错日志或要点（保留换行与缩进，Ctrl+Enter 保存）...'
              }
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault();
                  void handleCapture(e);
                }
              }}
              className="flex-1 min-h-[52px] max-h-48 resize-y px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-xs leading-relaxed font-sans text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
            />
            <button
              type="submit"
              disabled={(!quickText.trim() && !quickTitle.trim()) || submitting}
              className="inline-flex items-center justify-center gap-1 px-3.5 py-2 rounded-xl bg-[var(--accent)] text-white text-xs font-semibold disabled:opacity-40 cursor-pointer shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{submitting ? '保存中...' : captureKind === 'todo' ? '加待办' : '记录'}</span>
            </button>
          </div>
          {captureError && (
            <p className="text-[11px] text-rose-600 dark:text-rose-400">保存失败：{captureError}（草稿已保留）</p>
          )}
        </form>

        {/* Above-the-Fold 2x2 Work Dashboard */}
        {isSingleSpace ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {scopedNotes.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => onSelectNote(n.id)}
                className="text-left p-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] transition-all cursor-pointer space-y-1.5"
              >
                <div className="text-sm font-semibold text-[var(--text-primary)] truncate">{n.title}</div>
                <p className="text-xs text-[var(--text-muted)] line-clamp-2 leading-relaxed">
                  {n.excerpt || (n.hasPlaceholder ? '（模板草稿，待补充正文）' : '点击打开继续编辑')}
                </p>
                <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                  <span>{n.charCount} 字</span>
                  <span>{n.updated || n.mtimeIso.slice(0, 10)}</span>
                </div>
              </button>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
            {/* Panel 1: Active Projects (NO folders mixed inside!) */}
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-bold flex items-center gap-1.5 text-[var(--text-primary)]">
                  <FolderOpen className="w-4 h-4 text-[var(--ocean)]" />
                  <span>进行中的项目</span>
                  <span className="font-normal text-[var(--text-muted)]">({activeProjects.length} 个项目)</span>
                </h2>
                <button
                  type="button"
                  onClick={() => onSelectSpace('projects')}
                  className="text-[11px] text-[var(--accent)] hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                >
                  <span>项目看板</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>
              <div className="space-y-1.5">
                {activeProjects.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onSelectNote(p.id)}
                    className="w-full text-left px-3 py-2 rounded-xl border border-[var(--border-subtle)] hover:border-[var(--accent)] transition-colors cursor-pointer flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold truncate">{p.title}</div>
                      <div className="text-[10.5px] text-[var(--text-muted)] truncate">
                        {p.blocked ? `阻塞：${p.blockedReason || '等待解除'}` : p.nextAction || p.excerpt || '点击补充下一步'}
                      </div>
                    </div>
                    <span className="text-[10.5px] text-[var(--text-muted)] shrink-0">
                      {p.due || (p.taskStats.total > 0 ? `${p.taskStats.done}/${p.taskStats.total}` : '')}
                    </span>
                  </button>
                ))}
                {activeProjects.length === 0 && (
                  <div className="py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                    <span>暂无进行中的项目（目录中的文档不自动计为项目）。</span>
                    <button
                      type="button"
                      onClick={() => onOpenCreateNote('01-Projects-当前项目', '_templates/07-工作项目立项与追踪.md')}
                      className="px-2.5 py-1 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] font-medium cursor-pointer"
                    >
                      + 立项新项目
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Panel 2: Open Issues */}
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-bold flex items-center gap-1.5 text-[var(--text-primary)]">
                  <Swords className="w-4 h-4 text-red-600 dark:text-red-400" />
                  <span>待解决问题</span>
                  <span className="font-normal text-[var(--text-muted)]">({urgentIssues.length} 条)</span>
                </h2>
                <button
                  type="button"
                  onClick={() => onSelectSpace('issues')}
                  className="text-[11px] text-[var(--accent)] hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                >
                  <span>全部问题</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>
              <div className="space-y-1.5">
                {urgentIssues.map((iss) => {
                  const prio = PRIORITY_META[iss.priority || 'P2'] || PRIORITY_META.P2;
                  const bossId = ISSUE_PRIORITY_BOSS[iss.priority || 'P2'] || 'crocodile';
                  return (
                    <button
                      key={iss.id}
                      type="button"
                      onClick={() => onSelectNote(iss.id)}
                      className="w-full text-left px-2.5 py-2 rounded-xl border border-[var(--border-subtle)] hover:border-red-500/50 transition-colors cursor-pointer flex items-center gap-2.5"
                    >
                      <CharacterAvatar characterId={bossId} size="xs" rounded="poster" className="op-portrait-tint" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className={`px-1.5 py-0.5 rounded border text-[9.5px] font-bold shrink-0 ${prio.badge}`}>
                            {prio.short}
                          </span>
                          <span className="text-xs font-semibold truncate">{iss.title}</span>
                        </div>
                        <div className="text-[10.5px] text-[var(--text-muted)] truncate">
                          {iss.project ? `${iss.project} · ` : ''}
                          {iss.excerpt || '待补充现象与根因'}
                        </div>
                      </div>
                    </button>
                  );
                })}
                {urgentIssues.length === 0 && (
                  <p className="text-xs text-[var(--text-muted)] py-3">当前无待解决问题。</p>
                )}
              </div>
            </div>

            {/* Panel 3: Recent Visited / Recent Edited / Favorites (reusing pinned) */}
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[var(--bg-muted)] text-[11px]">
                  {[
                    { id: 'visited', label: '最近访问' },
                    { id: 'edited', label: '最近编辑' },
                    { id: 'pinned', label: `收藏 (${pinnedNotes.length})` },
                  ].map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setActivityTab(t.id as 'visited' | 'edited' | 'pinned')}
                      className={`px-2 py-0.5 rounded-md cursor-pointer ${
                        activityTab === t.id
                          ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] font-semibold shadow-2xs'
                          : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
                <Clock className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
              </div>
              <div className="space-y-1">
                {displayedActivityNotes.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => onSelectNote(n.id)}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-hover)] flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <span className="text-xs font-medium text-[var(--text-primary)] truncate">{n.title}</span>
                    <span className="text-[10.5px] text-[var(--text-muted)] shrink-0">
                      {n.folder ? formatFolderDisplayName(n.folder) : '根目录'} · {n.updated || n.mtimeIso.slice(0, 10)}
                    </span>
                  </button>
                ))}
                {displayedActivityNotes.length === 0 && (
                  <p className="text-xs text-[var(--text-muted)] py-3">
                    {activityTab === 'pinned'
                      ? '暂无收藏笔记（在笔记右上角点图钉置顶即可出现在这里）。'
                      : '暂无记录，新建第一篇工作文档开始积累。'}
                  </p>
                )}
              </div>
            </div>

            {/* Panel 4: Pending Todos */}
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-bold flex items-center gap-1.5 text-[var(--text-primary)]">
                  <CheckSquare className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  <span>待办事项</span>
                  <span className="font-normal text-[var(--text-muted)]">({overview?.stats.pendingTodos ?? 0} 项待办)</span>
                </h2>
                <button
                  type="button"
                  onClick={() => onSelectSpace('todos')}
                  className="text-[11px] text-[var(--accent)] hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                >
                  <span>管理待办</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>
              <div className="space-y-1">
                {pendingTodos.map((todo) => (
                  <div
                    key={todo.id}
                    className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg hover:bg-[var(--bg-hover)]"
                  >
                    <button
                      type="button"
                      onClick={() => void onToggleTodo?.(todo)}
                      className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <Square className="w-3.5 h-3.5 shrink-0 text-[var(--text-muted)]" />
                      <span className="text-xs text-[var(--text-primary)] truncate">{todo.text}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectNote(todo.noteId)}
                      className="text-[10.5px] text-[var(--text-muted)] hover:text-[var(--accent)] shrink-0 max-w-[110px] truncate cursor-pointer"
                    >
                      {todo.noteTitle}
                    </button>
                  </div>
                ))}
                {pendingTodos.length === 0 && (
                  <p className="text-xs text-[var(--text-muted)] py-3">当前无待办事项，在上方切到「待办」即可随时添加。</p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Separate Common Folders Strip (NOT mixed inside 进行中的项目!) */}
        {!isSingleSpace && projectFolders.length > 0 && (
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/80 px-4 py-2.5 flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-[var(--text-secondary)] shrink-0 mr-1">常用目录：</span>
            {projectFolders.map((pf) => {
              const docCount = allNotes.filter((n) => n.folder === pf || n.folder.startsWith(`${pf}/`)).length;
              const fileCount = (overview?.files || []).filter((f) => f.folder === pf || f.folder.startsWith(`${pf}/`)).length;
              return (
                <button
                  key={pf}
                  type="button"
                  onClick={() => (onOpenFolder ? onOpenFolder(pf) : onSelectSpace('all'))}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] hover:border-[var(--accent)] text-xs cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5 text-[var(--ocean)]" />
                  <span className="font-medium text-[var(--text-primary)]">{formatFolderDisplayName(pf)}</span>
                  <span className="text-[10.5px] text-[var(--text-muted)]">
                    {docCount === 0 && fileCount === 0
                      ? '空目录'
                      : `${docCount} 篇文档${fileCount > 0 ? ` · ${fileCount} 文件` : ''}`}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Collapsible Straw Hat Quick Tools & Templates Drawer (collapsed by default for clean focus!) */}
        {!isSingleSpace && (
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/90 px-4 py-2.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setCrewExpanded((v) => !v)}
                className="inline-flex items-center gap-2 text-xs font-bold text-[var(--text-primary)] cursor-pointer hover:text-[var(--accent)]"
              >
                <Sparkles className="w-3.5 h-3.5 text-[var(--gold)]" />
                <span>草帽团快捷工具与模板</span>
                <span className="text-[10.5px] font-normal text-[var(--text-muted)]">
                  （乔巴体检 / 布鲁克温故 / 庞克备份 / 模板）
                </span>
                {crewExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>

              <div className="flex items-center gap-3 text-[11px]">
                {onOpenBackup && (
                  <button
                    type="button"
                    onClick={onOpenBackup}
                    className="text-sky-600 dark:text-sky-400 hover:underline hidden sm:inline cursor-pointer"
                  >
                    导出与恢复
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onChangeView('codex')}
                  className="text-[var(--accent)] hover:underline cursor-pointer"
                >
                  海贼图鉴
                </button>
              </div>
            </div>

            {crewExpanded && (
              <div className="space-y-3 pt-2 border-t border-[var(--border-subtle)]/70">
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  {STRAW_HAT_CREW.map((member) => {
                    const ab = CREW_ABILITIES[member.id];
                    return (
                      <button
                        key={member.id}
                        type="button"
                        onClick={() => ab?.run()}
                        className="group flex flex-col items-center gap-1 shrink-0 w-[64px] py-1 rounded-xl hover:bg-[var(--bg-hover)] cursor-pointer"
                        title={ab?.tip || member.name}
                      >
                        <CharacterAvatar character={member} size="md" rounded="full" className="op-portrait-tint" />
                        <span className="text-[10.5px] font-semibold truncate w-full text-center">
                          {member.name.replace(/^.*·/, '')}
                        </span>
                        <span className="text-[9.5px] text-[var(--accent)] truncate w-full text-center">
                          {ab?.label}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]/60">
                  <div className="flex flex-wrap gap-1.5">
                    {(overview?.templates || []).slice(0, 6).map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => onOpenCreateNote(undefined, tpl.id)}
                        className="px-2.5 py-1 rounded-lg text-[11px] border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] hover:border-[var(--accent)] cursor-pointer"
                      >
                        + {tpl.name}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setQuoteIdx((i) => (i + 1) % ONE_PIECE_QUOTES.length);
                      onRefreshOverview();
                    }}
                    className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer max-w-md"
                    title="点击换一句航海语录"
                  >
                    <CharacterAvatar character={quoteChar} size="xs" ring={false} className="!w-5 !h-5" />
                    <span className="truncate italic">“{currentQuote.text}”</span>
                    <RefreshCw className="w-3 h-3 shrink-0" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Expandable Full WANTED Poster Modal (with transparent bounty formula!) */}
      {posterOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setPosterOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm op-wanted-card rounded-2xl p-5 shadow-2xl space-y-3 text-center relative"
          >
            <button
              type="button"
              onClick={() => setPosterOpen(false)}
              className="absolute right-3 top-3 p-1 rounded-lg hover:bg-black/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            <div className="text-xs font-black tracking-[0.28em] text-[#78350f] dark:text-amber-400">
              WANTED · DEAD OR ALIVE
            </div>
            <div className="flex justify-center">
              <CharacterAvatar
                character={captainChar}
                size="poster"
                rounded="poster"
                onClick={() => {
                  setPosterOpen(false);
                  onChangeView('codex');
                }}
                className="op-portrait-tint border-2 border-amber-800/40"
              />
            </div>
            <div>
              <div className="text-lg font-extrabold">{captainName}</div>
              <div className="text-xs font-semibold" style={{ color: bounty.rankColor }}>
                {bounty.rankTitle}
              </div>
            </div>
            <div className="py-2 border-y border-amber-800/20 dark:border-amber-400/25">
              <div className="text-2xl font-black text-[#854d0e] dark:text-amber-300">
                {formatBelly(bounty.amount)}
              </div>
              <div className="text-[10.5px] text-[var(--text-muted)] mt-0.5">
                距下一级目标 {formatBelly(bounty.nextAt)}（{bountyPct}%）
              </div>
            </div>
            <div className="text-left text-[11px] space-y-1 bg-black/5 dark:bg-white/5 rounded-xl p-3">
              <div className="flex justify-between"><span>项目达成与推进（非空模板）</span><span className="font-semibold">{formatBelly(bounty.breakdown?.projects ?? 0)}</span></div>
              <div className="flex justify-between"><span>问题排查与解决</span><span className="font-semibold">{formatBelly(bounty.breakdown?.issues ?? 0)}</span></div>
              <div className="flex justify-between"><span>技能沉淀与 SOP</span><span className="font-semibold">{formatBelly(bounty.breakdown?.skills ?? 0)}</span></div>
              <div className="flex justify-between"><span>完成待办任务</span><span className="font-semibold">{formatBelly(bounty.breakdown?.tasks ?? 0)}</span></div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
