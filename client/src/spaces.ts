import type { CustomSpace } from './types';

export interface ResolvedSpace {
  id: string;
  name: string;
  shortName: string;
  icon: string;
  color: string;
  folders: string[]; // empty means ALL (or smart match for projects/todos)
  isCustom: boolean;
  defaultFolder: string;
  defaultType?: string;
}

const NON_PROJECT_TOP_FOLDERS = new Set([
  '00-Inbox-灵感收件箱',
  '02-Areas-长期领域',
  '03-Resources-知识资源',
  '04-Zettelkasten-永久卡片',
  '05-Daily-日记复盘',
  '06-Archives-归档库',
  '07-Issues-悬赏问题',
  '08-Skills-技能沉淀',
]);

/** Streamlined 5 core daily-work spaces (zero clutter, zero redundancy) */
export const BUILTIN_SPACES: ResolvedSpace[] = [
  {
    id: 'all',
    name: '伟大航路总览',
    shortName: '总览',
    icon: 'compass',
    color: '#c8372d',
    folders: [],
    isCustom: false,
    defaultFolder: '01-Projects-当前项目',
  },
  {
    id: 'projects',
    name: '项目立项',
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
    name: '问题复盘',
    shortName: '问题',
    icon: 'swords',
    color: '#dc2626',
    folders: ['07-Issues-悬赏问题'],
    isCustom: false,
    defaultFolder: '07-Issues-悬赏问题',
    defaultType: 'issue',
  },
  {
    id: 'todos',
    name: '待办事项',
    shortName: '待办',
    icon: 'todo',
    color: '#d97706',
    folders: [],
    isCustom: false,
    defaultFolder: '01-Projects-当前项目',
    defaultType: 'todo',
  },
  {
    id: 'skills',
    name: '技能积累',
    shortName: '技能',
    icon: 'fruit',
    color: '#7c3aed',
    folders: ['08-Skills-技能沉淀', '03-Resources-知识资源'],
    isCustom: false,
    defaultFolder: '08-Skills-技能沉淀',
    defaultType: 'skill',
  },
];

const FOLDER_DISPLAY_MAP: Record<string, string> = {
  '00-Inbox-灵感收件箱': '随手速记',
  '01-Projects-当前项目': '航路项目',
  '02-Areas-长期领域': '长期领域',
  '03-Resources-知识资源': '手册资源',
  '04-Zettelkasten-永久卡片': '复盘卡片',
  '05-Daily-日记复盘': '航海日志',
  '06-Archives-归档库': '历史归档',
  '07-Issues-悬赏问题': '问题复盘',
  '08-Skills-技能沉淀': '技能积累',
};

export function formatFolderDisplayName(folderPath: string): string {
  const seg = folderPath.split('/').pop() || folderPath;
  return FOLDER_DISPLAY_MAP[seg] || seg;
}

/** True for `01-Projects-当前项目` and any user-created top-level project folder (e.g. 华数数据采集, 实用新型) */
export function isProjectFolder(folder: string): boolean {
  if (!folder) return false;
  const top = folder.split('/')[0];
  if (!top) return false;
  if (top === '01-Projects-当前项目') return true;
  return !NON_PROJECT_TOP_FOLDERS.has(top);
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
    defaultFolder: c.folders?.[0] || '01-Projects-当前项目',
  }));
  return [...BUILTIN_SPACES, ...custom];
}

export function noteMatchesSpace(folder: string, space: ResolvedSpace): boolean {
  if (!space || space.id === 'all' || space.id === 'todos' || space.folders.length === 0) {
    return true;
  }
  if (space.id === 'projects') {
    return isProjectFolder(folder);
  }
  return space.folders.some((prefix) => folder === prefix || folder.startsWith(`${prefix}/`));
}
