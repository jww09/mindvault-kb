import React from 'react';
import {
  Anchor,
  Archive,
  BookOpen,
  Briefcase,
  CheckSquare,
  Code2,
  Folder,
  Home,
  Inbox,
  Layers,
  Moon,
  Network,
  Plus,
  Settings,
  Sparkles,
  Sun,
  Swords,
  Trash2,
  Users,
} from 'lucide-react';
import type { ViewMode } from '../types';
import type { ResolvedSpace } from '../spaces';
import { DevilFruitIcon, LogPoseCompass, StrawHatLogo } from './OnePieceEmblems';

interface SpaceRailProps {
  spaces: ResolvedSpace[];
  activeSpaceId: string;
  activeView: ViewMode;
  trashCount: number;
  isDark: boolean;
  onSelectSpace: (spaceId: string) => void;
  onOpenCreateSpace: () => void;
  onChangeView: (view: ViewMode) => void;
  onOpenTrash: () => void;
  onOpenSettings: () => void;
  onToggleTheme: () => void;
}

export const SPACE_ICON_MAP: Record<
  string,
  React.ComponentType<{ className?: string; style?: React.CSSProperties }>
> = {
  home: Home,
  inbox: Inbox,
  layers: Layers,
  compass: LogPoseCompass,
  swords: Swords,
  todo: CheckSquare,
  fruit: DevilFruitIcon,
  book: BookOpen,
  sparkles: Sparkles,
  calendar: Anchor,
  archive: Archive,
  code: Code2,
  briefcase: Briefcase,
  folder: Folder,
};

export const SpaceRail: React.FC<SpaceRailProps> = ({
  spaces,
  activeSpaceId,
  activeView,
  trashCount,
  isDark,
  onSelectSpace,
  onOpenCreateSpace,
  onChangeView,
  onOpenTrash,
  onOpenSettings,
  onToggleTheme,
}) => {
  return (
    <nav
      aria-label="伟大航路空间切换栏"
      className="w-[58px] shrink-0 h-full flex flex-col items-center justify-between py-2.5 border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)] select-none"
    >
      {/* Top: Straw Hat Brand + Spaces */}
      <div className="flex flex-col items-center gap-1.5 w-full overflow-y-auto px-1.5 pb-2">
        <button
          type="button"
          onClick={() => {
            onSelectSpace('all');
            onChangeView('dashboard');
          }}
          title="伟大航路总览 · 工作与技能库"
          className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#0f2544] to-[#1e3a5f] border border-amber-500/40 flex items-center justify-center shadow-sm hover:scale-105 transition-transform cursor-pointer shrink-0 mb-1"
        >
          <StrawHatLogo className="w-8 h-8" />
        </button>

        <div className="w-6 h-px bg-[var(--border-subtle)] my-0.5 shrink-0" />

        {spaces.map((sp) => {
          const Icon = SPACE_ICON_MAP[sp.icon] || Folder;
          const isActive =
            activeSpaceId === sp.id &&
            activeView !== 'graph' &&
            activeView !== 'ai' &&
            activeView !== 'codex';
          return (
            <button
              key={sp.id}
              type="button"
              onClick={() => onSelectSpace(sp.id)}
              title={`${sp.name}${sp.id === 'all' ? '' : '（点击仅看此空间）'}`}
              className={`group relative w-11 h-11 rounded-xl flex flex-col items-center justify-center gap-0.5 transition-all cursor-pointer shrink-0 ${
                isActive
                  ? 'bg-[var(--bg-elevated)] shadow-sm border border-[var(--border-strong)] text-[var(--text-primary)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              {isActive && (
                <span
                  className="absolute -left-1.5 top-2 bottom-2 w-1 rounded-r-full"
                  style={{ backgroundColor: sp.color }}
                />
              )}
              <Icon
                className="w-4 h-4 shrink-0"
                style={isActive ? { color: sp.color } : undefined}
              />
              <span className="text-[9.5px] leading-none font-medium truncate max-w-[38px]">
                {sp.shortName}
              </span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={onOpenCreateSpace}
          title="开辟新海域 / 独立客户端"
          className="w-9 h-9 mt-0.5 rounded-xl border border-dashed border-[var(--border-strong)] text-[var(--text-muted)] hover:text-[var(--accent)] hover:border-[var(--accent)] flex items-center justify-center transition-colors cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4" />
        </button>
      </div>

      {/* Bottom: Graph, AI, Trash, Settings, Theme */}
      <div className="flex flex-col items-center gap-1 w-full px-1.5 pt-2 border-t border-[var(--border-subtle)] shrink-0">
        <button
          type="button"
          onClick={() => onChangeView('codex')}
          title="海贼图鉴（草帽团与全员人物）"
          className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
            activeView === 'codex'
              ? 'bg-red-600/12 text-red-600 dark:text-amber-400'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
          }`}
        >
          <Users className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => onChangeView('graph')}
          title="海图关系网（知识图谱）"
          className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
            activeView === 'graph'
              ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
          }`}
        >
          <Network className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => onChangeView('ai')}
          title="AI 副船长（知识库问答）"
          className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
            activeView === 'ai'
              ? 'bg-[var(--gold-soft)] text-[var(--gold)]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
          }`}
        >
          <Sparkles className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onOpenTrash}
          title={`藏宝废品站 / 回收站 (${trashCount})`}
          className="relative w-9 h-9 rounded-xl flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
        >
          <Trash2 className="w-4 h-4" />
          {trashCount > 0 && (
            <span className="absolute top-1 right-1 min-w-[14px] h-[14px] px-1 rounded-full bg-red-600 text-white text-[9px] flex items-center justify-center font-semibold">
              {trashCount > 99 ? '99+' : trashCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          title="船长设置与 AI 配置"
          className="w-9 h-9 rounded-xl flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
        >
          <Settings className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          title={isDark ? '切换到东海羊皮纸浅色' : '切换到新世界暗夜深色'}
          className="w-9 h-9 rounded-xl flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
        >
          {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
        </button>
      </div>
    </nav>
  );
};
