import React, { useMemo, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  Columns3,
  ExternalLink,
  Hash,
  List,
  Plus,
  Sparkles,
  Swords,
  Upload,
} from 'lucide-react';
import type { IssueStatus, NoteSummary, WorkFileItem } from '../types';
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
  files?: WorkFileItem[];
  onSelectNote: (id: string) => void;
  onSelectFile?: (file: WorkFileItem) => void;
  onUploadProjectFiles?: (files: FileList | File[]) => Promise<void>;
  onCreateProject: () => void;
  onUpdateProjectStatus: (note: NoteSummary, nextStatus: string) => void;
}> = ({
  notes,
  allNotes,
  files = [],
  onSelectNote,
  onSelectFile,
  onUploadProjectFiles,
  onCreateProject,
  onUpdateProjectStatus,
}) => {
  const [viewMode, setViewMode] = useState<'board' | 'list'>('board');
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  const issueCountByProject = useMemo(() => {
    const map = new Map<string, { open: number; total: number }>();
    for (const n of allNotes) {
      const isIssue = n.type === 'issue' || n.topCategory === '07-Issues-悬赏问题';
      if (!isIssue || !n.project) continue;
      const curr = map.get(n.project) || { open: 0, total: 0 };
      curr.total += 1;
      const st = n.issueStatus || (n.status === 'evergreen' ? 'resolved' : 'open');
      if (st !== 'resolved' && st !== 'archived') curr.open += 1;
      map.set(n.project, curr);
    }
    return map;
  }, [allNotes]);

  const columns = [
    { key: 'seed', label: '🧭 筹备规划', color: 'border-amber-500/40' },
    { key: 'growing', label: '⛵ 航行攻坚中', color: 'border-sky-500/40' },
    { key: 'evergreen', label: '🏆 已达成上线', color: 'border-emerald-500/40' },
  ];

  const renderCard = (n: NoteSummary) => {
    const pct = n.taskStats.total > 0 ? Math.round((n.taskStats.done / n.taskStats.total) * 100) : null;
    const iss = issueCountByProject.get(n.title);
    const prio = n.priority ? PRIORITY_META[n.priority] : null;
    const isOverdue = n.due && n.status !== 'evergreen' && n.due < new Date().toISOString().slice(0, 10);

    return (
      <div
        key={n.id}
        className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3.5 hover:border-[var(--accent)] transition-all space-y-2.5 shadow-2xs"
      >
        <div className="flex items-start justify-between gap-2">
          <button
            type="button"
            onClick={() => onSelectNote(n.id)}
            className="text-left text-sm font-semibold text-[var(--text-primary)] hover:text-[var(--accent)] cursor-pointer leading-snug"
          >
            {n.title}
          </button>
          {prio && (
            <span className={`text-[10px] px-1.5 py-0.5 rounded border shrink-0 font-semibold ${prio.badge}`}>
              {prio.short}
            </span>
          )}
        </div>

        {n.excerpt && (
          <p className="text-xs text-[var(--text-muted)] line-clamp-2 leading-relaxed">{n.excerpt}</p>
        )}

        {pct !== null && (
          <div className="space-y-1">
            <div className="flex justify-between text-[11px] text-[var(--text-muted)]">
              <span>里程碑进度</span>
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
                {iss.open > 0 ? `${iss.open} 待解` : `${iss.total} 问题已清`}
              </span>
            )}
          </div>

          <select
            value={n.status}
            onChange={(e) => onUpdateProjectStatus(n, e.target.value)}
            aria-label="项目阶段"
            className="text-[11px] px-1.5 py-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] text-[var(--text-secondary)] cursor-pointer focus:outline-none"
          >
            <option value="seed">筹备</option>
            <option value="growing">攻坚中</option>
            <option value="evergreen">已完成</option>
            <option value="archived">归档</option>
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
                  if (e.target.files?.length) void onUploadProjectFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] text-xs font-medium cursor-pointer"
                title="上传 PDF / Word / 文本 / 脚本等项目文档"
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

      {viewMode === 'board' ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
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
              项目资料与脚本库 ({files.length})
            </h2>
            <p className="text-[11px] text-[var(--text-muted)]">
              支持 PDF、Word (.docx/.doc)、表格、纯文本、Shell/Python/PS1/SQL 脚本；点击直接在线预览或编辑
            </p>
          </div>
          {onUploadProjectFiles && (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] hover:border-[var(--accent)] text-xs cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>添加文件</span>
            </button>
          )}
        </div>
        {files.length === 0 ? (
          <div className="py-5 text-center text-xs text-[var(--text-muted)] border border-dashed border-[var(--border-strong)] rounded-xl">
            暂无项目附件，点击右上角「上传文档/脚本」或直接把电脑文件拖到左侧「航路项目」目录即可归档。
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
            { id: 'investigating', label: '攻坚中' },
            { id: 'resolved', label: '已捕获' },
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
                      🗺️ {n.project}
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
                  <option value="investigating">攻坚中</option>
                  <option value="resolved">已捕获</option>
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
