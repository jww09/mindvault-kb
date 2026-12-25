import React, { useMemo, useState } from 'react';
import { Check, Search, Sparkles, UserCheck, Users, X } from 'lucide-react';
import {
  FACTION_META,
  ONE_PIECE_CHARACTERS,
  type CharacterFaction,
  type OnePieceCharacter,
} from '../data/onePieceCharacters';
import { CharacterAvatar } from './CharacterAvatar';
import { CompassWatermark } from './OnePieceEmblems';

interface CrewCodexViewProps {
  captainAvatar: string;
  aiAvatar: string;
  onSelectCaptainAvatar: (charId: string) => void;
  onSelectAiAvatar: (charId: string) => void;
}

export const CrewCodexView: React.FC<CrewCodexViewProps> = ({
  captainAvatar,
  aiAvatar,
  onSelectCaptainAvatar,
  onSelectAiAvatar,
}) => {
  const [faction, setFaction] = useState<'all' | CharacterFaction>('all');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<OnePieceCharacter | null>(null);

  const counts = useMemo(() => {
    const map: Record<string, number> = { all: ONE_PIECE_CHARACTERS.length };
    for (const c of ONE_PIECE_CHARACTERS) {
      map[c.faction] = (map[c.faction] || 0) + 1;
    }
    return map;
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ONE_PIECE_CHARACTERS.filter((c) => {
      if (faction !== 'all' && c.faction !== faction) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.alias.toLowerCase().includes(q) ||
        c.role.toLowerCase().includes(q) ||
        c.power.toLowerCase().includes(q) ||
        c.quote.toLowerCase().includes(q)
      );
    });
  }, [faction, query]);

  return (
    <div className="relative h-full overflow-y-auto px-6 py-7 md:px-10 op-chart-bg">
      <CompassWatermark className="fixed right-8 bottom-8 w-64 h-64 text-[var(--gold)] opacity-[0.06]" />

      <div className="relative max-w-6xl mx-auto space-y-5 pb-12">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[var(--gold-soft)] text-[var(--gold)] text-[11px] font-semibold border border-amber-500/25">
              <Users className="w-3.5 h-3.5" />
              <span>海贼图鉴 · 角色典藏与头像设定</span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
              伟大航路人物图鉴
            </h1>
            <p className="text-xs text-[var(--text-muted)]">
              收录草帽一伙全员及四皇、传奇、盟友、海军、七武海与经典强敌（共 {ONE_PIECE_CHARACTERS.length} 位）。点击任意人物可查看档案，或设为你的悬赏令头像 / AI 副船长头像。
            </p>
          </div>

          {/* Search */}
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索角色、称号、果实或霸气..."
              className="w-full pl-8 pr-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs focus:outline-none focus:border-[var(--accent)]"
            />
          </div>
        </div>

        {/* Faction Filter Tabs */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {(
            [
              { id: 'all', label: '全部角色' },
              { id: 'strawhat', label: '草帽一伙' },
              { id: 'yonko', label: '四皇与传说' },
              { id: 'ally', label: '盟友与革命军' },
              { id: 'marine', label: '海军本部' },
              { id: 'warlord', label: '七武海 / 十字公会' },
              { id: 'villain', label: '经典强敌' },
            ] as const
          ).map((tab) => {
            const active = faction === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFaction(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--accent)] text-white border-[var(--accent)] font-semibold shadow-2xs'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--accent)]'
                }`}
              >
                <span>{tab.label}</span>
                <span className={`text-[10px] ${active ? 'opacity-85' : 'text-[var(--text-muted)]'}`}>
                  {counts[tab.id] || 0}
                </span>
              </button>
            );
          })}
        </div>

        {/* Character Cards Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5">
          {filtered.map((c) => {
            const fMeta = FACTION_META[c.faction];
            const isCaptain = captainAvatar === c.id;
            const isAi = aiAvatar === c.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelected(c)}
                className="group relative text-left rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-amber-500/60 hover:shadow-md transition-all p-3 flex flex-col items-center gap-2 cursor-pointer"
              >
                {/* Equipped Badges */}
                {(isCaptain || isAi) && (
                  <div className="absolute top-2 right-2 flex flex-col gap-1 items-end z-10">
                    {isCaptain && (
                      <span className="px-1.5 py-0.5 rounded-md text-[9px] font-bold bg-red-600 text-white shadow-xs">
                        船长
                      </span>
                    )}
                    {isAi && (
                      <span className="px-1.5 py-0.5 rounded-md text-[9px] font-bold bg-violet-600 text-white shadow-xs">
                        AI
                      </span>
                    )}
                  </div>
                )}

                <div className="relative">
                  <CharacterAvatar
                    character={c}
                    size="xl"
                    rounded="poster"
                    className="group-hover:scale-105 transition-transform op-portrait-tint"
                  />
                </div>

                <div className="w-full text-center space-y-0.5 min-w-0">
                  <div className="text-xs font-bold text-[var(--text-primary)] truncate">{c.name}</div>
                  <div className="text-[10.5px] text-[var(--text-muted)] truncate">{c.alias}</div>
                </div>

                <div className="w-full flex items-center justify-between gap-1 pt-1.5 border-t border-[var(--border-subtle)]/70">
                  <span className={`px-1.5 py-0.5 rounded text-[9.5px] border font-medium truncate ${fMeta.badge}`}>
                    {c.role.slice(0, 6)}
                  </span>
                  <span className="text-[9.5px] font-semibold text-[#854d0e] dark:text-amber-300 truncate">
                    {c.bounty}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {filtered.length === 0 && (
          <div className="py-14 text-center text-xs text-[var(--text-muted)]">
            未找到匹配「{query}」的人物角色。
          </div>
        )}
      </div>

      {/* Character Detail Poster Modal */}
      {selected && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setSelected(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md op-wanted-card rounded-2xl p-5 shadow-2xl space-y-4 relative"
          >
            <button
              type="button"
              onClick={() => setSelected(null)}
              className="absolute right-3.5 top-3.5 p-1 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="text-center">
              <div className="text-[11px] font-black tracking-[0.28em] text-[#78350f] dark:text-amber-400">
                WANTED · {FACTION_META[selected.faction].label}
              </div>
            </div>

            <div className="flex flex-col items-center gap-3">
              <div className="w-36 h-36 rounded-xl overflow-hidden border-2 border-amber-800/35 dark:border-amber-400/40 shadow-md bg-[#f8f1e1]">
                <img
                  src={`/characters/${selected.avatarFile}`}
                  alt={selected.name}
                  className="w-full h-full object-cover object-top op-portrait-tint"
                />
              </div>

              <div className="text-center space-y-1">
                <h2 className="text-xl font-extrabold text-[var(--text-primary)]">{selected.name}</h2>
                <div className="text-xs font-medium text-[var(--text-secondary)]">
                  {selected.alias} · {selected.role}
                </div>
                <div className="text-base font-black text-[#854d0e] dark:text-amber-300 tracking-wide pt-0.5">
                  悬赏：{selected.bounty}
                </div>
              </div>
            </div>

            <div className="space-y-2 text-xs pt-2 border-t border-amber-800/20 dark:border-amber-400/25">
              <div>
                <span className="font-semibold text-[var(--text-muted)]">能力 / 霸气：</span>
                <span className="text-[var(--text-primary)]">{selected.power}</span>
              </div>
              <blockquote className="italic text-[var(--text-secondary)] bg-black/5 dark:bg-white/5 rounded-xl p-3 leading-relaxed border-l-2 border-amber-600">
                “{selected.quote}”
              </blockquote>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => onSelectCaptainAvatar(selected.id)}
                className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                  captainAvatar === selected.id
                    ? 'bg-emerald-600 text-white'
                    : 'bg-red-600 hover:bg-red-700 text-white'
                }`}
              >
                {captainAvatar === selected.id ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>当前船长头像</span>
                  </>
                ) : (
                  <>
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>设为悬赏令头像</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => onSelectAiAvatar(selected.id)}
                className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                  aiAvatar === selected.id
                    ? 'bg-emerald-600 text-white'
                    : 'bg-violet-600 hover:bg-violet-700 text-white'
                }`}
              >
                {aiAvatar === selected.id ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>当前 AI 头像</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>设为 AI 副船长</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
