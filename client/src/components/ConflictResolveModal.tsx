import React, { useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight, FolderInput, Tag, X } from 'lucide-react';
import type { ClassificationConflict, NoteSummary } from '../types';
import { formatFolderDisplayName } from '../spaces';
import {
  formatConflictSentence,
  formatTypeLabel,
  getSuggestedFolderForType,
} from '../utils/noteLabels';

export type ConflictActionMode = 'retype' | 'move';

interface ConflictResolveModalProps {
  conflict: ClassificationConflict | null;
  mode: ConflictActionMode;
  folders: string[];
  notes: NoteSummary[];
  onClose: () => void;
  onConfirmRetype: (conflict: ClassificationConflict, newType: string) => Promise<void>;
  onConfirmMove: (conflict: ClassificationConflict, targetFolder: string) => Promise<void>;
}

const RETYPE_CHOICES = ['project', 'issue', 'skill', 'area', 'resource', 'permanent', 'fleeting', 'note'];

export const ConflictResolveModal: React.FC<ConflictResolveModalProps> = ({
  conflict,
  mode,
  folders,
  notes,
  onClose,
  onConfirmRetype,
  onConfirmMove,
}) => {
  const [selectedType, setSelectedType] = useState<string>(conflict?.folderType || 'project');
  const [selectedFolder, setSelectedFolder] = useState<string>(
    conflict ? getSuggestedFolderForType(conflict.currentType) : '02-Areas-长期领域'
  );
  const [busy, setBusy] = useState(false);

  React.useEffect(() => {
    if (!conflict) return;
    setSelectedType(conflict.folderType);
    setSelectedFolder(getSuggestedFolderForType(conflict.currentType));
  }, [conflict, mode]);

  const folderOptions = useMemo(() => {
    const set = new Set<string>(folders);
    if (conflict) set.add(getSuggestedFolderForType(conflict.currentType));
    set.add('00-Inbox-灵感收件箱');
    set.add('01-Projects-当前项目');
    set.add('02-Areas-长期领域');
    set.add('03-Resources-知识资源');
    set.add('04-Zettelkasten-永久卡片');
    set.add('07-Issues-悬赏问题');
    set.add('08-Skills-技能沉淀');
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh-CN'));
  }, [folders, conflict]);

  const noteSummary = useMemo(
    () => (conflict ? notes.find((n) => n.id === conflict.id) : undefined),
    [notes, conflict]
  );

  if (!conflict) return null;

  const isRetype = mode === 'retype';
  const currentProjectCount = notes.filter((n) => (n.effectiveType || n.type) === 'project' && !n.archived && n.status !== 'evergreen').length;
  const currentIssueCount = notes.filter((n) => (n.effectiveType || n.type) === 'issue' && !n.archived && (n.issueStatus || 'open') !== 'resolved').length;
  const currentSkillCount = notes.filter((n) => (n.effectiveType || n.type) === 'skill' && !n.archived).length;

  const deltaDesc = (() => {
    if (!isRetype) return '统计数量保持不变（仍按原类型计算）';
    if (selectedType === conflict.currentType) return '未改变类型，统计数量不变';
    const changes: string[] = [];
    if (conflict.currentType === 'project') changes.push(`进行中项目 ${currentProjectCount} → ${Math.max(0, currentProjectCount - 1)}`);
    if (selectedType === 'project') changes.push(`进行中项目 ${currentProjectCount} → ${currentProjectCount + 1}`);
    if (conflict.currentType === 'issue') changes.push(`待解问题 ${currentIssueCount} → ${Math.max(0, currentIssueCount - 1)}`);
    if (selectedType === 'issue') changes.push(`待解问题 ${currentIssueCount} → ${currentIssueCount + 1}`);
    if (conflict.currentType === 'skill') changes.push(`技能数量 ${currentSkillCount} → ${Math.max(0, currentSkillCount - 1)}`);
    if (selectedType === 'skill') changes.push(`技能数量 ${currentSkillCount} → ${currentSkillCount + 1}`);
    return changes.length > 0 ? changes.join('；') : '项目 / 问题 / 技能统计数量不变';
  })();

  const handleConfirm = async () => {
    setBusy(true);
    try {
      if (isRetype) {
        await onConfirmRetype(conflict, selectedType);
      } else {
        await onConfirmMove(conflict, selectedFolder);
      }
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-5 shadow-2xl space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            {isRetype ? (
              <Tag className="w-5 h-5 text-[var(--accent)]" />
            ) : (
              <FolderInput className="w-5 h-5 text-[var(--ocean)]" />
            )}
            <div>
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                {isRetype ? '修改笔记类型（确认影响）' : '移动笔记目录（确认影响）'}
              </h3>
              <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                {formatConflictSentence(conflict)}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-2 text-xs">
          <label className="block font-medium text-[var(--text-secondary)]">
            {isRetype ? '选择新的笔记类型' : '选择目标目录'}
          </label>
          {isRetype ? (
            <select
              value={selectedType}
              onChange={(e) => setSelectedType(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-app)] focus:outline-none focus:border-[var(--accent)]"
            >
              {RETYPE_CHOICES.map((t) => (
                <option key={t} value={t}>
                  {formatTypeLabel(t)}
                  {t === conflict.folderType ? '（与所在目录一致）' : ''}
                </option>
              ))}
            </select>
          ) : (
            <select
              value={selectedFolder}
              onChange={(e) => setSelectedFolder(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-app)] focus:outline-none focus:border-[var(--accent)]"
            >
              {folderOptions.map((f) => (
                <option key={f} value={f}>
                  {formatFolderDisplayName(f)}（{f}）
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="rounded-xl border border-amber-500/30 bg-amber-500/6 p-3 space-y-1.5 text-[11.5px] text-[var(--text-secondary)]">
          <div className="font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>变更影响预览（点取消不会改动原文件）</span>
          </div>
          <div className="flex items-center gap-1.5">
            <ArrowRight className="w-3 h-3 shrink-0" />
            <span>
              文件路径：
              {isRetype
                ? `保持不变（${conflict.id}）`
                : `${conflict.id} → ${selectedFolder}/${noteSummary?.fileName || `${conflict.title}.md`}`}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <ArrowRight className="w-3 h-3 shrink-0" />
            <span>统计变化：{deltaDesc}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <ArrowRight className="w-3 h-3 shrink-0" />
            <span>
              反向链接：{noteSummary?.backlinkCount ? `当前被 ${noteSummary.backlinkCount} 篇引用，将保留有效` : '当前无其他笔记引用'}
            </span>
          </div>
        </div>

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-xl border border-[var(--border-subtle)] text-xs hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            取消
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleConfirm()}
            className="px-4 py-1.5 rounded-xl bg-[var(--accent)] text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            {busy ? '处理中...' : isRetype ? '确认修改类型' : '确认移动笔记'}
          </button>
        </div>
      </div>
    </div>
  );
};
