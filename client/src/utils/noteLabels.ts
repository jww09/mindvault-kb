import type { ClassificationConflict, DismissedConflict, NoteSummary } from '../types';
import { formatFolderDisplayName, isProjectFolder } from '../spaces';

export const TYPE_LABEL_MAP: Record<string, string> = {
  project: '项目',
  issue: '问题',
  skill: '技能',
  daily: '日志',
  fleeting: '速记',
  permanent: '复盘卡片',
  resource: '手册资源',
  area: '长期领域',
  moc: '索引',
  note: '普通笔记',
};

export function formatTypeLabel(type?: string | null): string {
  if (!type) return '普通笔记';
  return TYPE_LABEL_MAP[type] || type;
}

export function isConflictDismissed(
  conflict: ClassificationConflict,
  dismissedMap?: Record<string, DismissedConflict>
): boolean {
  if (!dismissedMap) return false;
  const entry = dismissedMap[conflict.id];
  if (!entry) return false;
  return entry.currentType === conflict.currentType && entry.folder === conflict.folder;
}

export function formatConflictSentence(conflict: ClassificationConflict): string {
  const folderName = conflict.folder ? formatFolderDisplayName(conflict.folder) : '根目录';
  const currentLabel = formatTypeLabel(conflict.currentType);
  const expectedLabel = formatTypeLabel(conflict.folderType);
  return `《${conflict.title}》位于「${folderName}」目录，当前类型是「${currentLabel}」，因此未计入${expectedLabel}。`;
}

/**
 * Splits a duplicate leading `# <title>` ONLY when it matches the document title.
 * Opening a note never mutates the file; callers can prepend `prefix` back on save/export.
 */
export function splitDuplicateLeadingH1(
  body: string,
  title: string
): { prefix: string; displayBody: string } {
  const cleanTitle = String(title || '').trim();
  if (!cleanTitle || !body) return { prefix: '', displayBody: body || '' };
  const escaped = cleanTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = body.match(new RegExp(`^(\\s*#\\s+${escaped}[ \\t]*(?:\\r?\\n)+)`));
  if (!match) return { prefix: '', displayBody: body };
  return {
    prefix: match[1],
    displayBody: body.slice(match[1].length),
  };
}

export function getSuggestedFolderForType(type: string): string {
  switch (type) {
    case 'project':
      return '01-Projects-当前项目';
    case 'issue':
      return '07-Issues-悬赏问题';
    case 'skill':
      return '08-Skills-技能沉淀';
    case 'area':
      return '02-Areas-长期领域';
    case 'resource':
      return '03-Resources-知识资源';
    case 'permanent':
      return '04-Zettelkasten-永久卡片';
    case 'daily':
      return '05-Daily-日记复盘';
    case 'fleeting':
      return '00-Inbox-灵感收件箱';
    default:
      return '00-Inbox-灵感收件箱';
  }
}

export function findBestSpaceIdForNote(
  note: Pick<NoteSummary, 'folder' | 'type' | 'effectiveType' | 'topCategory'>,
  activeSpaceId: string,
  customSpaces: Array<{ id: string; folders: string[] }> = []
): string {
  const eff = note.effectiveType || note.type || 'note';
  if (activeSpaceId === 'all') return 'all';

  if (activeSpaceId === 'projects') {
    if (eff === 'project' || isProjectFolder(note.folder)) return 'projects';
  } else if (activeSpaceId === 'issues') {
    if (eff === 'issue' || note.topCategory === '07-Issues-悬赏问题') return 'issues';
  } else if (activeSpaceId === 'skills') {
    if (
      eff === 'skill' ||
      eff === 'resource' ||
      note.topCategory === '08-Skills-技能沉淀' ||
      note.topCategory === '03-Resources-知识资源'
    ) {
      return 'skills';
    }
  } else {
    const custom = customSpaces.find((s) => s.id === activeSpaceId);
    if (
      custom &&
      (custom.folders.length === 0 ||
        custom.folders.some((f) => note.folder === f || note.folder.startsWith(`${f}/`)))
    ) {
      return custom.id;
    }
  }

  // Note is outside the current space: route unambiguously when type & folder agree,
  // otherwise return to 'all' (总览) so the real folder can be expanded cleanly!
  if (eff === 'issue' && note.topCategory === '07-Issues-悬赏问题') return 'issues';
  if (eff === 'project' && isProjectFolder(note.folder)) return 'projects';
  if (
    eff === 'skill' &&
    (note.topCategory === '08-Skills-技能沉淀' || note.topCategory === '03-Resources-知识资源')
  ) {
    return 'skills';
  }
  return 'all';
}

export function buildMarkdownWithFrontmatter(fm: Record<string, unknown>, body: string): string {
  const lines: string[] = ['---'];
  for (const [k, v] of Object.entries(fm)) {
    if (v === undefined || v === null) continue;
    if (Array.isArray(v)) {
      lines.push(`${k}:`);
      for (const item of v) {
        lines.push(`  - ${JSON.stringify(String(item))}`);
      }
    } else if (typeof v === 'boolean' || typeof v === 'number') {
      lines.push(`${k}: ${v}`);
    } else {
      lines.push(`${k}: ${JSON.stringify(String(v))}`);
    }
  }
  lines.push('---');
  return `${lines.join('\n')}\n${body.startsWith('\n') ? body : `\n${body}`}`;
}

export function formatSpaceCountLabel(
  spaceId: string,
  counts: {
    totalNotes: number;
    scopedNotes: number;
    activeProjects: number;
    openIssues: number;
    pendingTodos: number;
    skillsCount: number;
  }
): string {
  switch (spaceId) {
    case 'all':
      return `${counts.totalNotes} 篇笔记`;
    case 'projects':
      return `${counts.activeProjects} 个项目 · ${counts.scopedNotes} 篇文档`;
    case 'issues':
      return `${counts.openIssues} 条待解 · ${counts.scopedNotes} 篇文档`;
    case 'todos':
      return `${counts.pendingTodos} 项待办`;
    case 'skills':
      return `${counts.skillsCount} 项技能 · ${counts.scopedNotes} 篇文档`;
    default:
      return `${counts.scopedNotes} 篇文档`;
  }
}
