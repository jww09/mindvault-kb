import React, { useMemo, useState } from 'react';
import {
  Anchor,
  ArrowRight,
  ExternalLink,
  FilePlus2,
  FileSpreadsheet,
  RefreshCw,
  Send,
  Sparkles,
  Swords,
} from 'lucide-react';
import type { IssueStatus, NoteSummary, TodoItem, VaultOverview, ViewMode, WorkFileItem } from '../types';
import { formatFolderDisplayName, noteMatchesSpace, type ResolvedSpace } from '../spaces';
import {
  CompassWatermark,
  DevilFruitIcon,
  LogPoseCompass,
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
  onQuickCapture: (text: string, kind: QuickCaptureKind, folder?: string, explicitTitle?: string) => Promise<void>;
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
  onQuickCapture,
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
  onOpenCommandPalette,
  onUpdateProjectStatus,
  onUpdateIssueStatus,
  onPromoteIssueToSkill,
  onChangeView,
  onRefreshOverview,
}) => {
  const [quickTitle, setQuickTitle] = useState('');
  const [quickText, setQuickText] = useState('');
  const [quickFolder, setQuickFolder] = useState<string>('');
  const [captureKind, setCaptureKind] = useState<QuickCaptureKind>('issue');
  const [submitting, setSubmitting] = useState(false);
  const [quoteIdx, setQuoteIdx] = useState(() => Math.floor(Math.random() * ONE_PIECE_QUOTES.length));

  const isSingleSpace = activeSpace.id !== 'all';

  const scopedNotes = useMemo(() => {
    if (!overview) return [];
    return overview.notes.filter((n) => noteMatchesSpace(n.folder, activeSpace));
  }, [overview, activeSpace]);

  const handleCapture = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickText.trim();
    const cleanTitle = quickTitle.trim();
    if ((!trimmed && !cleanTitle) || submitting) return;
    setSubmitting(true);
    try {
      const targetFolder = quickFolder || (isSingleSpace ? activeSpace.defaultFolder : undefined);
      await onQuickCapture(trimmed || cleanTitle, captureKind, targetFolder, cleanTitle || undefined);
      setQuickTitle('');
      setQuickText('');
    } finally {
      setSubmitting(false);
    }
  };

  const allNotes = overview?.notes || [];
  const activeProjects = useMemo(
    () =>
      allNotes
        .filter((n) => (n.type === 'project' || n.topCategory === '01-Projects-当前项目') && n.status !== 'archived')
        .slice(0, 5),
    [allNotes]
  );

  const urgentIssues = useMemo(() => {
    const pw: Record<string, number> = { P0: 0, P1: 1, P2: 2, P3: 3 };
    return allNotes
      .filter((n) => {
        const isIssue = n.type === 'issue' || n.topCategory === '07-Issues-悬赏问题';
        if (!isIssue) return false;
        const st = n.issueStatus || (n.status === 'evergreen' ? 'resolved' : 'open');
        return st !== 'resolved' && st !== 'archived';
      })
      .sort((a, b) => (pw[a.priority || 'P2'] ?? 2) - (pw[b.priority || 'P2'] ?? 2))
      .slice(0, 5);
  }, [allNotes]);

  const bounty = overview?.stats.bounty || {
    amount: 10_000_000,
    rankTitle: '东海见习船员',
    rankColor: '#0284c7',
    currentMin: 0,
    nextAt: 50_000_000,
  };
  const workStats = overview?.stats.workStats;
  const bountyPct = Math.min(
    100,
    Math.max(
      4,
      Math.round(((bounty.amount - bounty.currentMin) / Math.max(1, bounty.nextAt - bounty.currentMin)) * 100)
    )
  );
  const currentQuote = ONE_PIECE_QUOTES[quoteIdx % ONE_PIECE_QUOTES.length];
  const quoteChar = findCharacterByName(currentQuote.author) || getCharacterById('luffy');
  const captainChar = getCharacterById(captainAvatar);
  const spaceMascotId = SPACE_MASCOT_MAP[activeSpace.id] || 'luffy';

  // Nami's real weather forecast alerts (computed strictly from actual vault notes)
  const weatherAlerts = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const in3Days = new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10);
    const overdue = allNotes.filter(
      (n) =>
        (n.type === 'project' || n.topCategory === '01-Projects-当前项目') &&
        n.status !== 'evergreen' &&
        n.status !== 'archived' &&
        n.due &&
        n.due < today
    );
    const dueSoon = allNotes.filter(
      (n) =>
        (n.type === 'project' || n.topCategory === '01-Projects-当前项目') &&
        n.status !== 'evergreen' &&
        n.status !== 'archived' &&
        n.due &&
        n.due >= today &&
        n.due <= in3Days
    );
    const p0Open = allNotes.filter((n) => {
      const isIssue = n.type === 'issue' || n.topCategory === '07-Issues-悬赏问题';
      if (!isIssue) return false;
      const st = n.issueStatus || (n.status === 'evergreen' ? 'resolved' : 'open');
      return st !== 'resolved' && st !== 'archived' && n.priority === 'P0';
    });
    return { overdue, dueSoon, p0Open };
  }, [allNotes]);

  const CREW_ABILITIES: Record<string, { label: string; tip: string; run: () => void }> = {
    luffy: {
      label: '领航立项',
      tip: '路飞 · 船长决策：一键立项新工作项目',
      run: () => onOpenCreateNote('01-Projects-当前项目', '_templates/07-工作项目立项与追踪.md'),
    },
    zoro: {
      label: '三刀排障',
      tip: '索隆 · 斩断难题：进入悬赏问题台账',
      run: () => onSelectSpace('issues'),
    },
    nami: {
      label: '航线日志',
      tip: '娜美 · 航海士：写今日航海日志与天候复盘',
      run: () => onOpenDailyNote(),
    },
    usopp: {
      label: '狙击检索',
      tip: '乌索普 · 见闻色狙击：打开 Ctrl+K 全局快搜',
      run: () => onOpenCommandPalette(),
    },
    sanji: {
      label: '排版料理',
      tip: '山治 · 精炼整理：打开技能沉淀库（笔记内可一键「山治排版」）',
      run: () => onSelectSpace('skills'),
    },
    chopper: {
      label: '健康体检',
      tip: '乔巴 · 船医诊断：扫描孤岛笔记、逾期项目与未闭环问题',
      run: () => onOpenChopperCheckup(),
    },
    robin: {
      label: 'AI 副船长',
      tip: '罗宾 · 历史正文解读：打开 AI 副船长流式问答',
      run: () => onChangeView('ai'),
    },
    franky: {
      label: '船坞项目',
      tip: '弗兰奇 · 船匠建造：进入航路项目看板与独立客户端',
      run: () => onSelectSpace('projects'),
    },
    brook: {
      label: '灵魂温故',
      tip: '布鲁克 · 灵魂回音：随机重温一篇老技能或归档笔记',
      run: () => onOpenBrookReview(),
    },
    jinbe: {
      label: '稳舵周报',
      tip: '甚平 · 舵手复盘：一键汇总 7/14/30 天工作周报',
      run: () => onOpenWeeklyReport(),
    },
  };

  if (activeSpace.id === 'projects') {
    const projectFiles = (overview?.files || []).filter((f) => noteMatchesSpace(f.folder, activeSpace));
    return (
      <div className="h-full overflow-y-auto px-6 py-7 md:px-10 op-chart-bg">
        <div className="max-w-5xl mx-auto pb-10">
          <ProjectSpaceView
            notes={scopedNotes}
            allNotes={allNotes}
            folders={overview?.folders || []}
            files={projectFiles}
            todos={overview?.todos || []}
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
      <div className="h-full overflow-y-auto px-6 py-7 md:px-10 op-chart-bg">
        <div className="max-w-5xl mx-auto pb-10">
          <TodoSpaceView
            todos={overview?.todos || []}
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
    const issueNotes = allNotes.filter(
      (n) => n.type === 'issue' || n.topCategory === '07-Issues-悬赏问题'
    );
    return (
      <div className="h-full overflow-y-auto px-6 py-7 md:px-10 op-chart-bg">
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
    const skillNotes = allNotes.filter(
      (n) =>
        n.type === 'skill' ||
        n.topCategory === '08-Skills-技能沉淀' ||
        n.topCategory === '03-Resources-知识资源'
    );
    return (
      <div className="h-full overflow-y-auto px-6 py-7 md:px-10 op-chart-bg">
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
    <div className="relative h-full overflow-y-auto px-6 py-7 md:px-10 op-chart-bg">
      <CompassWatermark className="fixed right-8 bottom-8 w-64 h-64 text-[var(--gold)] opacity-[0.06]" />

      <div className="relative max-w-5xl mx-auto space-y-6 pb-10">
        {/* Top Hero + One Piece WANTED Bounty Poster */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-stretch">
          <div className="lg:col-span-2 flex flex-col justify-between gap-4 py-1">
            <div>
              <div className="flex items-center gap-3.5">
                <CharacterAvatar
                  characterId={spaceMascotId}
                  size="xl"
                  rounded="xl"
                  className="op-portrait-tint hidden sm:inline-flex"
                  onClick={() => onChangeView('codex')}
                  title="点击打开海贼图鉴切换头像"
                />
                <div className="min-w-0">
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--gold-soft)] text-[var(--gold)] text-xs font-semibold mb-2 border border-amber-500/25">
                    <LogPoseCompass className="w-4 h-4" />
                    <span>{isSingleSpace ? `航路空间 · ${activeSpace.name}` : '伟大航路 · 工作项目与技能沉淀台'}</span>
                  </div>
                  <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
                    {isSingleSpace ? activeSpace.name : kbName}
                  </h1>
                  <p className="text-sm text-[var(--text-muted)] mt-1">
                    {isSingleSpace ? `当前空间共有 ${scopedNotes.length} 篇记录，已专注屏蔽其它目录` : kbSubtitle}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  onOpenCreateNote('01-Projects-当前项目', '_templates/07-工作项目立项与追踪.md')
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--ocean)] text-white text-xs font-semibold hover:opacity-90 cursor-pointer shadow-sm"
              >
                <FilePlus2 className="w-3.5 h-3.5" />
                <span>立项新项目</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  onOpenCreateNote('07-Issues-悬赏问题', '_templates/08-问题排障与踩坑悬赏单.md')
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-red-600 text-white text-xs font-semibold hover:bg-red-700 cursor-pointer shadow-sm"
              >
                <Swords className="w-3.5 h-3.5" />
                <span>记录新问题</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  onOpenCreateNote('08-Skills-技能沉淀', '_templates/09-技能沉淀与SOP手册.md')
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold hover:bg-violet-700 cursor-pointer shadow-sm"
              >
                <DevilFruitIcon className="w-3.5 h-3.5" />
                <span>沉淀新技能</span>
              </button>
              <button
                type="button"
                onClick={onOpenDailyNote}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs font-medium hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Anchor className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                <span>航海日志</span>
              </button>
              <button
                type="button"
                onClick={onOpenWeeklyReport}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-amber-500/40 bg-[var(--gold-soft)] text-[var(--gold)] text-xs font-semibold hover:opacity-90 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>一键周报</span>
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
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>独立窗口</span>
                </button>
              )}
            </div>
          </div>

          {/* One Piece WANTED Captain Bounty Poster */}
          <div className="op-wanted-card rounded-2xl p-3.5 flex flex-col justify-between gap-2 text-center">
            <div className="flex flex-col items-center gap-1.5">
              <div className="text-[11px] font-black tracking-[0.28em] text-[#78350f] dark:text-amber-400">
                WANTED
              </div>
              <CharacterAvatar
                character={captainChar}
                size="poster"
                rounded="poster"
                onClick={() => onChangeView('codex')}
                title="点击打开海贼图鉴更换悬赏令人物头像"
                className="op-portrait-tint border-2 border-amber-800/35 dark:border-amber-400/40"
              />
              <div className="leading-tight">
                <div className="text-sm font-extrabold tracking-wide text-[var(--text-primary)]">
                  {captainName}
                </div>
                <div className="text-[10.5px] font-semibold mt-0.5" style={{ color: bounty.rankColor }}>
                  {bounty.rankTitle} · {captainChar.name.replace(/^.*·/, '')}
                </div>
              </div>
            </div>

            <div className="py-1.5 border-y border-amber-800/20 dark:border-amber-400/25">
              <div className="text-[10px] tracking-widest uppercase text-[var(--text-muted)]">
                DEAD OR ALIVE · 知识悬赏金
              </div>
              <div className="text-xl font-black tracking-tight text-[#854d0e] dark:text-amber-300 mt-0.5">
                {formatBelly(bounty.amount)}
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-[10px] text-[var(--text-muted)]">
                <span>
                  项目 {workStats?.completedProjects ?? 0}/{(workStats?.activeProjects ?? 0) + (workStats?.completedProjects ?? 0)} · 问题 {workStats?.resolvedIssues ?? 0} 已清 · 技能 {workStats?.skillsCount ?? 0}
                </span>
                <span>{bountyPct}%</span>
              </div>
              <div className="h-1.5 rounded-full bg-amber-900/15 dark:bg-black/30 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-red-600 to-amber-500 transition-all"
                  style={{ width: `${bountyPct}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        {!isSingleSpace && (
          /* Straw Hat Full Crew Interactive Toolbelt (All 10 members with REAL abilities!) */
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/90 px-4 py-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-2">
                <span>草帽一伙 · 专属能力工具带（10 人全员）</span>
                <span className="text-[10.5px] font-normal text-[var(--text-muted)]">
                  点击每位伙伴触发对应功能
                </span>
              </div>
              <div className="flex items-center gap-3">
                <a
                  href="/api/export/zip"
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-600 dark:text-sky-400 hover:underline"
                  title="贝加庞克 · 庞克记录：一键打包下载全库 Markdown 与附件 ZIP"
                >
                  <CharacterAvatar characterId="vegapunk" size="xs" ring={false} className="!w-4 !h-4" />
                  <span>庞克全库备份</span>
                </a>
                <button
                  type="button"
                  onClick={() => onChangeView('codex')}
                  className="text-xs font-medium text-[var(--accent)] hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                >
                  <span>海贼图鉴</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>
            </div>
            <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
              {STRAW_HAT_CREW.map((member) => {
                const ab = CREW_ABILITIES[member.id];
                return (
                  <button
                    key={member.id}
                    type="button"
                    onClick={() => ab?.run()}
                    className="group flex flex-col items-center gap-1 shrink-0 w-[68px] py-1.5 rounded-xl hover:bg-[var(--bg-hover)]/70 transition-colors cursor-pointer"
                    title={ab?.tip || `${member.name} · ${member.role}`}
                  >
                    <CharacterAvatar
                      character={member}
                      size="lg"
                      rounded="full"
                      className="op-portrait-tint group-hover:scale-105 group-hover:border-[var(--accent)] transition-all"
                    />
                    <span className="text-[11px] font-bold text-[var(--text-primary)] truncate w-full text-center">
                      {member.name.replace(/^.*·/, '')}
                    </span>
                    <span className="text-[9.5px] leading-none font-medium text-[var(--accent)] truncate w-full text-center">
                      {ab?.label || member.role}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Nami's Real Weather Warning Strip */}
            {(weatherAlerts.overdue.length > 0 ||
              weatherAlerts.dueSoon.length > 0 ||
              weatherAlerts.p0Open.length > 0) && (
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border-subtle)]/70 text-[11px]">
                <span className="inline-flex items-center gap-1.5 font-semibold text-amber-700 dark:text-amber-300">
                  <CharacterAvatar characterId="nami" size="xs" ring={false} className="!w-5 !h-5" />
                  <span>娜美天候预警：</span>
                </span>
                {weatherAlerts.p0Open.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onSelectSpace('issues')}
                    className="px-2 py-0.5 rounded-full bg-red-600/12 text-red-700 dark:text-red-400 border border-red-500/25 font-medium cursor-pointer"
                  >
                    🌪️ {weatherAlerts.p0Open.length} 个 P0 极危风暴
                  </button>
                )}
                {weatherAlerts.overdue.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onSelectSpace('projects')}
                    className="px-2 py-0.5 rounded-full bg-rose-500/12 text-rose-700 dark:text-rose-400 border border-rose-500/25 font-medium cursor-pointer"
                  >
                    ⛈️ {weatherAlerts.overdue.length} 个逾期项目
                  </button>
                )}
                {weatherAlerts.dueSoon.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onSelectSpace('projects')}
                    className="px-2 py-0.5 rounded-full bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/25 font-medium cursor-pointer"
                  >
                    🌬️ {weatherAlerts.dueSoon.length} 个 3 天内临期
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Quick Capture Box with explicit Title + Target Project Folder (NO silent auto-naming!) */}
        <form
          onSubmit={handleCapture}
          className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3.5 shadow-sm focus-within:border-[var(--accent)] transition-colors space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-[11px] font-semibold text-[var(--text-muted)] mr-1">
                快速记录：
              </span>
              {[
                { id: 'issue', label: '⚔️ 问题复盘' },
                { id: 'project', label: '🗺️ 立项项目' },
                { id: 'todo', label: '☑️ 待办事项' },
                { id: 'skill', label: '🍇 技能积累' },
              ].map((k) => (
                <button
                  key={k.id}
                  type="button"
                  onClick={() => setCaptureKind(k.id as QuickCaptureKind)}
                  className={`px-2.5 py-1 rounded-full border text-[11px] font-medium cursor-pointer transition-colors ${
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
              className="px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] text-[11px] text-[var(--text-secondary)] focus:outline-none"
            >
              <option value="">默认归属目录</option>
              {(overview?.folders || []).map((f) => (
                <option key={f} value={f}>
                  存到：{formatFolderDisplayName(f)}
                </option>
              ))}
            </select>
          </div>

          {captureKind !== 'todo' && (
            <input
              value={quickTitle}
              onChange={(e) => setQuickTitle(e.target.value)}
              placeholder={
                captureKind === 'project'
                  ? '输入项目标题（例如：华数数据采集）'
                  : captureKind === 'issue'
                    ? '输入问题标题（例如：采集接口超时排查）'
                    : '输入技能标题（例如：Python 异步抓取规范）'
              }
              className="w-full px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-xs font-medium text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
            />
          )}

          <div className="flex items-end gap-2">
            <textarea
              rows={captureKind === 'todo' ? 1 : 2}
              value={quickText}
              onChange={(e) => setQuickText(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault();
                  void handleCapture(e);
                }
              }}
              placeholder={
                captureKind === 'todo'
                  ? '输入待办事项内容（按 Ctrl+Enter 或点右边按钮直接添加到清单）...'
                  : captureKind === 'issue'
                    ? '记录报错现象、排查思路或总结结论...'
                    : captureKind === 'project'
                      ? '填写项目目标与核心背景...'
                      : '记下关键命令、操作步骤或经验要点...'
              }
              className="flex-1 resize-none bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none leading-relaxed"
            />
            <button
              type="submit"
              disabled={(!quickText.trim() && !quickTitle.trim()) || submitting}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--accent)] text-white text-xs font-semibold disabled:opacity-40 hover:opacity-90 cursor-pointer shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{submitting ? '写入中...' : captureKind === 'todo' ? '加待办' : '记录'}</span>
            </button>
          </div>
        </form>

        {isSingleSpace ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {scopedNotes.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => onSelectNote(n.id)}
                className="text-left p-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] transition-all cursor-pointer space-y-2"
              >
                <div className="text-sm font-semibold text-[var(--text-primary)] truncate">{n.title}</div>
                <p className="text-xs text-[var(--text-muted)] line-clamp-2 leading-relaxed">
                  {n.excerpt || '空白笔记，点击开始写作'}
                </p>
                <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                  <span>{n.charCount} 字</span>
                  <span>{n.updated || n.mtimeIso.slice(0, 10)}</span>
                </div>
              </button>
            ))}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold flex items-center gap-2">
                    <span>🗺️ 正在航行的项目</span>
                    <span className="text-xs font-normal text-[var(--text-muted)]">({activeProjects.length})</span>
                  </h2>
                  <button
                    type="button"
                    onClick={() => onSelectSpace('projects')}
                    className="text-xs text-[var(--accent)] hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                  >
                    <span>项目看板</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>

                <div className="space-y-2">
                  {activeProjects.map((p) => {
                    const pct =
                      p.taskStats.total > 0 ? Math.round((p.taskStats.done / p.taskStats.total) * 100) : null;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => onSelectNote(p.id)}
                        className="w-full text-left p-3 rounded-xl border border-[var(--border-subtle)] hover:border-[var(--accent)] transition-colors cursor-pointer space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold truncate">{p.title}</span>
                          {p.due && <span className="text-[11px] text-[var(--text-muted)] shrink-0">{p.due}</span>}
                        </div>
                        {pct !== null ? (
                          <div className="flex items-center gap-2">
                            <div className="flex-1 h-1.5 rounded-full bg-[var(--bg-muted)] overflow-hidden">
                              <div className="h-full rounded-full bg-[var(--ocean)]" style={{ width: `${pct}%` }} />
                            </div>
                            <span className="text-[10px] text-[var(--text-muted)] shrink-0">
                              {p.taskStats.done}/{p.taskStats.total}
                            </span>
                          </div>
                        ) : (
                          <p className="text-xs text-[var(--text-muted)] truncate">{p.excerpt}</p>
                        )}
                      </button>
                    );
                  })}
                  {activeProjects.length === 0 && (
                    <p className="text-xs text-[var(--text-muted)] py-4">暂无进行中的项目，点击上方「立项新项目」开启航行。</p>
                  )}
                </div>
              </div>

              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold flex items-center gap-2">
                    <Swords className="w-4 h-4 text-red-600 dark:text-red-400" />
                    <span>待攻坚悬赏问题</span>
                    <span className="text-xs font-normal text-[var(--text-muted)]">({urgentIssues.length})</span>
                  </h2>
                  <button
                    type="button"
                    onClick={() => onSelectSpace('issues')}
                    className="text-xs text-[var(--accent)] hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                  >
                    <span>全部悬赏</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>

                <div className="space-y-2">
                  {urgentIssues.map((iss) => {
                    const prio = PRIORITY_META[iss.priority || 'P2'] || PRIORITY_META.P2;
                    const bossId = ISSUE_PRIORITY_BOSS[iss.priority || 'P2'] || 'crocodile';
                    return (
                      <button
                        key={iss.id}
                        type="button"
                        onClick={() => onSelectNote(iss.id)}
                        className="group w-full text-left p-2.5 rounded-xl border border-[var(--border-subtle)] hover:border-red-500/60 transition-colors cursor-pointer flex items-center gap-2.5"
                      >
                        <CharacterAvatar
                          characterId={bossId}
                          size="sm"
                          rounded="poster"
                          className="op-portrait-tint"
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-2 min-w-0">
                              <span className={`px-1.5 py-0.5 rounded border text-[10px] font-bold shrink-0 ${prio.badge}`}>
                                {prio.short}
                              </span>
                              <span className="text-sm font-semibold truncate">{iss.title}</span>
                            </span>
                            <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 shrink-0">
                              {prio.belly}
                            </span>
                          </div>
                          <p className="text-xs text-[var(--text-muted)] truncate">
                            {iss.project ? `项目：${iss.project} · ` : ''}
                            {iss.excerpt}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                  {urgentIssues.length === 0 && (
                    <div className="py-5 text-center space-y-1.5">
                      <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                        🎉 当前海域风平浪静，暂无待攻坚悬赏问题！
                      </p>
                      <button
                        type="button"
                        onClick={() => onSelectSpace('issues')}
                        className="text-xs text-[var(--accent)] hover:underline cursor-pointer"
                      >
                        查看已捕获问题与沉淀记录 →
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              <div className="lg:col-span-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold">常用工作实战模板</h2>
                  <button
                    type="button"
                    onClick={() => onSelectSpace('skills')}
                    className="text-xs text-violet-600 dark:text-violet-400 hover:underline cursor-pointer"
                  >
                    打开霸气技能库 →
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {(overview?.templates || []).map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => onOpenCreateNote(undefined, tpl.id)}
                      className="px-3 py-1.5 rounded-xl text-xs border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors cursor-pointer"
                    >
                      + {tpl.name}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-5 flex flex-col justify-between gap-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--gold)]">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>航海语录</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setQuoteIdx((i) => (i + 1) % ONE_PIECE_QUOTES.length);
                      onRefreshOverview();
                    }}
                    title="换一句"
                    className="p-1 rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex items-center gap-3">
                  <CharacterAvatar
                    character={quoteChar}
                    size="lg"
                    rounded="full"
                    onClick={() => onChangeView('codex')}
                    className="op-portrait-tint"
                  />
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed italic flex-1">
                    “{currentQuote.text}”
                  </p>
                </div>
                <div className="text-[11px] text-right text-[var(--text-muted)]">
                  —— {currentQuote.author}
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
