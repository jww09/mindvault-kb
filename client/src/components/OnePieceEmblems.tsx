import React from 'react';

/** Iconic Straw Hat Emblem (clean vector, works offline & crisp at any size) */
export const StrawHatLogo: React.FC<{ className?: string }> = ({ className = 'w-7 h-7' }) => (
  <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden="true">
    {/* Brim */}
    <ellipse cx="32" cy="40" rx="28" ry="10" fill="#f5c451" stroke="#854d0e" strokeWidth="2.4" />
    {/* Crown */}
    <path
      d="M15 39C15 23 22 16 32 16C42 16 49 23 49 39"
      fill="#facc15"
      stroke="#854d0e"
      strokeWidth="2.4"
      strokeLinejoin="round"
    />
    {/* Iconic Red Ribbon Band */}
    <path
      d="M15.4 33.5C21 37 43 37 48.6 33.5L49 39.2C43 42.5 21 42.5 15 39.2Z"
      fill="#dc2626"
      stroke="#7f1d1d"
      strokeWidth="1.6"
    />
    {/* Subtle straw weave shine */}
    <path d="M23 22C26 19.5 31 19 35 19.6" stroke="#fef9c3" strokeWidth="2" strokeLinecap="round" opacity="0.85" />
  </svg>
);

/** Grand Line Log Pose Compass */
export const LogPoseCompass: React.FC<{ className?: string }> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden="true">
    <circle cx="32" cy="32" r="24" stroke="currentColor" strokeWidth="2.4" opacity="0.85" />
    <circle cx="32" cy="32" r="18" stroke="currentColor" strokeWidth="1.2" strokeDasharray="3 3" opacity="0.55" />
    <path d="M32 4V11M32 53V60M4 32H11M53 32H60" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    {/* Compass Needle */}
    <polygon points="32,12 37,32 32,29 27,32" fill="#dc2626" />
    <polygon points="32,52 37,32 32,35 27,32" fill="currentColor" opacity="0.65" />
    <circle cx="32" cy="32" r="3.2" fill="#f5c451" stroke="#854d0e" strokeWidth="1.2" />
  </svg>
);

/** Subtle Compass Watermark for Dashboard / Writing Canvas */
export const CompassWatermark: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    viewBox="0 0 240 240"
    className={`pointer-events-none select-none ${className}`}
    fill="none"
    aria-hidden="true"
  >
    <circle cx="120" cy="120" r="102" stroke="currentColor" strokeWidth="1.5" />
    <circle cx="120" cy="120" r="88" stroke="currentColor" strokeWidth="0.9" strokeDasharray="4 6" />
    <circle cx="120" cy="120" r="56" stroke="currentColor" strokeWidth="1" />
    <polygon points="120,16 132,120 120,108 108,120" fill="currentColor" opacity="0.7" />
    <polygon points="120,224 132,120 120,132 108,120" fill="currentColor" opacity="0.45" />
    <polygon points="16,120 120,108 108,120 120,132" fill="currentColor" opacity="0.45" />
    <polygon points="224,120 120,108 132,120 120,132" fill="currentColor" opacity="0.45" />
    <polygon points="48,48 120,112 112,120" fill="currentColor" opacity="0.3" />
    <polygon points="192,48 120,112 128,120" fill="currentColor" opacity="0.3" />
    <polygon points="48,192 120,128 112,120" fill="currentColor" opacity="0.3" />
    <polygon points="192,192 120,128 128,120" fill="currentColor" opacity="0.3" />
  </svg>
);

/** Devil Fruit Icon (Skills / SOPs) */
export const DevilFruitIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden="true">
    <path d="M16 7C16 4 19 3 22 4" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    <path
      d="M16 8C9 8 5 13 5 19C5 25 10 28 16 28C22 28 27 25 27 19C27 13 23 8 16 8Z"
      stroke="currentColor"
      strokeWidth="2.2"
    />
    <path
      d="M11 16C11 14 13.5 14 13.5 16C13.5 18 10 18.5 10 16M18.5 16C18.5 14 21 14 21 16C21 18 17.5 18.5 17.5 16M14 22C14 20.5 18 20.5 18 22"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
    />
  </svg>
);

export function formatBelly(amount: number): string {
  if (amount >= 100_000_000) {
    const yi = amount / 100_000_000;
    return `${yi >= 10 ? yi.toFixed(1) : yi.toFixed(2).replace(/\.?0+$/, '')} 亿 ฿`;
  }
  if (amount >= 10_000) {
    return `${Math.round(amount / 10_000).toLocaleString('zh-CN')} 万 ฿`;
  }
  return `${amount.toLocaleString('zh-CN')} ฿`;
}

export const PRIORITY_META: Record<
  string,
  { label: string; short: string; belly: string; badge: string }
> = {
  P0: {
    label: 'P0 极危',
    short: 'P0',
    belly: '10亿 ฿',
    badge: 'bg-red-600/15 text-red-700 dark:text-red-400 border-red-500/35',
  },
  P1: {
    label: 'P1 高危',
    short: 'P1',
    belly: '3亿 ฿',
    badge: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35',
  },
  P2: {
    label: 'P2 中危',
    short: 'P2',
    belly: '1亿 ฿',
    badge: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/35',
  },
  P3: {
    label: 'P3 低危',
    short: 'P3',
    belly: '3000万 ฿',
    badge: 'bg-stone-500/15 text-stone-600 dark:text-stone-300 border-stone-500/30',
  },
};

export const ISSUE_STATUS_META: Record<string, { label: string; badge: string }> = {
  open: {
    label: '待排查',
    badge: 'bg-rose-500/12 text-rose-600 dark:text-rose-400',
  },
  investigating: {
    label: '排查中',
    badge: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  },
  verifying: {
    label: '待验证',
    badge: 'bg-violet-500/15 text-violet-700 dark:text-violet-300',
  },
  resolved: {
    label: '已解决',
    badge: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  },
  archived: {
    label: '已沉淀',
    badge: 'bg-slate-500/15 text-slate-500 dark:text-slate-400',
  },
};

export const SKILL_LEVEL_META: Record<
  string,
  { label: string; desc: string; badge: string; color: string }
> = {
  kenbun: {
    label: '见闻色',
    desc: '理解原理 / 入门',
    badge: 'bg-sky-500/14 text-sky-700 dark:text-sky-300 border-sky-500/30',
    color: '#0284c7',
  },
  buso: {
    label: '武装色',
    desc: '实战熟练 / 排障',
    badge: 'bg-violet-500/14 text-violet-700 dark:text-violet-300 border-violet-500/30',
    color: '#7c3aed',
  },
  haoshoku: {
    label: '霸王色',
    desc: '精通沉淀 / 架构',
    badge: 'bg-amber-500/16 text-amber-700 dark:text-amber-300 border-amber-500/35',
    color: '#d97706',
  },
};

export const ONE_PIECE_QUOTES = [
  { text: '我要成为海贼王！—— 把每一次踩坑都变成驶向新世界的航图。', author: '蒙奇·D·路飞' },
  { text: '只要我还活着，就有无限可能！', author: '蒙奇·D·路飞' },
  { text: '背后的伤痕，是剑士的耻辱——认真复盘每一个问题。', author: '罗罗诺亚·索隆' },
  { text: '只要握紧记录指针，再乱的需求风浪也能画出清晰航线。', author: '娜美' },
  { text: '好代码和好料理一样，火候、结构与细节缺一不可。', author: '文斯莫克·山治' },
  { text: '把散落的历史正文串联起来，零散的笔记终会浮现真相。', author: '妮可·罗宾' },
  { text: 'SUPER！把每一个项目架构都造得像万里阳光号一样结实。', author: '弗兰奇' },
  { text: '不要只盯着失去的东西，想想你现在手里还掌握着什么。', author: '甚平' },
  { text: '大秘宝（One Piece）是真实存在的！', author: '爱德华·纽盖特' },
  { text: '把这顶草帽暂存你这里，等你成为独当一面的强者再来还我。', author: '香克斯' },
  { text: '人的梦想，是不会结束的！', author: '马歇尔·D·蒂奇' },
  { text: '先把系统问题拆进 ROOM 里精准定位，再动刀修复。', author: '特拉法尔加·罗' },
  { text: '谢谢你们这么爱我！把每一份热情都活成炽热的火焰。', author: '波特卡斯·D·艾斯' },
  { text: '没有治不好的疑难杂症，先把现象和症状一点点诊断清楚。', author: '托尼托尼·乔巴' },
  { text: '哟嚯嚯嚯！归档完的项目就像老歌，随时值得回味复盘。', author: '布鲁克' },
];
