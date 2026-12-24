import type { CustomSpace } from './types';

export interface ResolvedSpace {
  id: string;
  name: string;
  shortName: string;
  icon: string;
  color: string;
  folders: string[]; // empty means ALL
  isCustom: boolean;
  defaultFolder: string;
  defaultType?: string;
}

export const BUILTIN_SPACES: ResolvedSpace[] = [
  {
    id: 'all',
    name: '伟大航路总览',
    shortName: '总览',
    icon: 'compass',
    color: '#c8372d',
    folders: [],
    isCustom: false,
    defaultFolder: '00-Inbox-灵感收件箱',
  },
  {
    id: 'projects',
    name: '航路项目',
    shortName: '项目',
    icon: 'layers',
    color: '#0284c7',
    folders: ['01-Projects-当前项目'],
    isCustom: false,
    defaultFolder: '01-Projects-当前项目',
    defaultType: 'project',
  },
  {
    id: 'issues',
    name: '悬赏问题',
    shortName: '问题',
    icon: 'swords',
    color: '#dc2626',
    folders: ['07-Issues-悬赏问题'],
    isCustom: false,
    defaultFolder: '07-Issues-悬赏问题',
    defaultType: 'issue',
  },
  {
    id: 'skills',
    name: '技能沉淀',
    shortName: '技能',
    icon: 'fruit',
    color: '#7c3aed',
    folders: ['08-Skills-技能沉淀', '03-Resources-知识资源'],
    isCustom: false,
    defaultFolder: '08-Skills-技能沉淀',
    defaultType: 'skill',
  },
  {
    id: 'knowledge',
    name: '历史正文 · 复盘',
    shortName: '正文',
    icon: 'sparkles',
    color: '#d97706',
    folders: ['04-Zettelkasten-永久卡片', '02-Areas-长期领域'],
    isCustom: false,
    defaultFolder: '04-Zettelkasten-永久卡片',
    defaultType: 'permanent',
  },
  {
    id: 'daily',
    name: '航海日志',
    shortName: '日志',
    icon: 'calendar',
    color: '#0891b2',
    folders: ['05-Daily-日记复盘'],
    isCustom: false,
    defaultFolder: '05-Daily-日记复盘',
    defaultType: 'daily',
  },
  {
    id: 'inbox',
    name: '电话虫速记',
    shortName: '速记',
    icon: 'inbox',
    color: '#f59e0b',
    folders: ['00-Inbox-灵感收件箱'],
    isCustom: false,
    defaultFolder: '00-Inbox-灵感收件箱',
    defaultType: 'fleeting',
  },
  {
    id: 'archives',
    name: '藏宝箱 · 归档',
    shortName: '归档',
    icon: 'archive',
    color: '#64748b',
    folders: ['06-Archives-归档库'],
    isCustom: false,
    defaultFolder: '06-Archives-归档库',
  },
];

const FOLDER_DISPLAY_MAP: Record<string, string> = {
  '00-Inbox-灵感收件箱': '电话虫速记',
  '01-Projects-当前项目': '航路项目',
  '02-Areas-长期领域': '长期领域',
  '03-Resources-知识资源': '航海手册·资源',
  '04-Zettelkasten-永久卡片': '历史正文·复盘',
  '05-Daily-日记复盘': '航海日志',
  '06-Archives-归档库': '藏宝箱·归档',
  '07-Issues-悬赏问题': '悬赏问题',
  '08-Skills-技能沉淀': '技能沉淀',
};

export function formatFolderDisplayName(folderPath: string): string {
  const seg = folderPath.split('/').pop() || folderPath;
  return FOLDER_DISPLAY_MAP[seg] || seg;
}

export function resolveAllSpaces(customSpaces: CustomSpace[] = []): ResolvedSpace[] {
  const custom: ResolvedSpace[] = customSpaces.map((c) => ({
    id: c.id,
    name: c.name,
    shortName: c.name.slice(0, 2),
    icon: c.icon || 'folder',
    color: c.color || '#d97706',
    folders: c.folders || [],
    isCustom: true,
    defaultFolder: c.folders?.[0] || '00-Inbox-灵感收件箱',
  }));
  return [...BUILTIN_SPACES, ...custom];
}

export function noteMatchesSpace(folder: string, space: ResolvedSpace): boolean {
  if (!space || space.folders.length === 0) return true;
  return space.folders.some((prefix) => folder === prefix || folder.startsWith(`${prefix}/`));
}
