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
}

export const BUILTIN_SPACES: ResolvedSpace[] = [
  {
    id: 'all',
    name: '全部空间',
    shortName: '全部',
    icon: 'home',
    color: '#2563eb',
    folders: [],
    isCustom: false,
    defaultFolder: '00-Inbox-灵感收件箱',
  },
  {
    id: 'inbox',
    name: '灵感收件箱',
    shortName: '灵感',
    icon: 'inbox',
    color: '#f59e0b',
    folders: ['00-Inbox-灵感收件箱'],
    isCustom: false,
    defaultFolder: '00-Inbox-灵感收件箱',
  },
  {
    id: 'projects',
    name: '当前项目',
    shortName: '项目',
    icon: 'layers',
    color: '#3b82f6',
    folders: ['01-Projects-当前项目'],
    isCustom: false,
    defaultFolder: '01-Projects-当前项目',
  },
  {
    id: 'areas',
    name: '长期领域',
    shortName: '领域',
    icon: 'compass',
    color: '#10b981',
    folders: ['02-Areas-长期领域'],
    isCustom: false,
    defaultFolder: '02-Areas-长期领域',
  },
  {
    id: 'resources',
    name: '知识资源',
    shortName: '资源',
    icon: 'book',
    color: '#8b5cf6',
    folders: ['03-Resources-知识资源'],
    isCustom: false,
    defaultFolder: '03-Resources-知识资源',
  },
  {
    id: 'zettelkasten',
    name: '永久卡片盒',
    shortName: '卡片',
    icon: 'sparkles',
    color: '#ec4899',
    folders: ['04-Zettelkasten-永久卡片'],
    isCustom: false,
    defaultFolder: '04-Zettelkasten-永久卡片',
  },
  {
    id: 'daily',
    name: '日记与复盘',
    shortName: '日记',
    icon: 'calendar',
    color: '#06b6d4',
    folders: ['05-Daily-日记复盘'],
    isCustom: false,
    defaultFolder: '05-Daily-日记复盘',
  },
  {
    id: 'archives',
    name: '归档库',
    shortName: '归档',
    icon: 'archive',
    color: '#6b7280',
    folders: ['06-Archives-归档库'],
    isCustom: false,
    defaultFolder: '06-Archives-归档库',
  },
];

const FOLDER_DISPLAY_MAP: Record<string, string> = {
  '00-Inbox-灵感收件箱': '灵感收件箱',
  '01-Projects-当前项目': '当前项目',
  '02-Areas-长期领域': '长期领域',
  '03-Resources-知识资源': '知识资源',
  '04-Zettelkasten-永久卡片': '永久卡片',
  '05-Daily-日记复盘': '日记复盘',
  '06-Archives-归档库': '归档库',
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
    color: c.color || '#6366f1',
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
