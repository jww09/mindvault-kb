import React, { useRef, useState } from 'react';
import { AlertTriangle, Archive, CheckCircle2, Download, ShieldCheck, Upload, X } from 'lucide-react';
import { api } from '../api';

interface BackupInspectResult {
  valid: boolean;
  formatVersion: number;
  createdAt: string;
  includes: string[];
  excludes: string[];
  noteCount: number;
  fileCount: number;
  historyCount: number;
  hasSettings: boolean;
  conflictsCount: number;
  conflictsSample: string[];
  targetNonEmpty?: boolean;
  targetSummary?: {
    existingNotes: number;
    existingFiles: number;
    existingHistoryFiles: number;
    hasUserSettings: boolean;
  };
  checksumErrors: string[];
}

interface BackupModalProps {
  open: boolean;
  onClose: () => void;
  onRestored: () => Promise<void>;
  onToast: (msg: string) => void;
}

export const BackupModal: React.FC<BackupModalProps> = ({ open, onClose, onRestored, onToast }) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [inspectResult, setInspectResult] = useState<BackupInspectResult | null>(null);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [cleanupNotice, setCleanupNotice] = useState<{
    summary: string;
    warning: string;
    safetyBackupDir: string | null;
    tempDir: string | null;
  } | null>(null);
  const [overwrite, setOverwrite] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const handlePickFile = async (file: File) => {
    setSelectedFile(file);
    setInspectResult(null);
    setInspectError(null);
    setCleanupNotice(null);
    setOverwrite(false);
    setBusy(true);
    try {
      const report = await api.inspectBackup(file);
      setInspectResult(report);
    } catch (err) {
      setInspectError(err instanceof Error ? err.message : '校验备份包失败');
    } finally {
      setBusy(false);
    }
  };

  const handleRestore = async () => {
    if (!selectedFile || !inspectResult?.valid || busy) return;
    setBusy(true);
    setInspectError(null);
    setCleanupNotice(null);
    try {
      const res = await api.restoreBackup(selectedFile, overwrite);
      await onRestored();
      const summary =
        `已恢复 ${res.noteCount} 篇笔记、${res.fileCount} 个附件、${res.historyCount} 项历史记录` +
        (res.safetyBackupDir ? '（覆盖前已自动留存原库安全备份）' : '');
      setSelectedFile(null);
      setInspectResult(null);
      if (res.cleanupWarning) {
        setCleanupNotice({
          summary,
          warning: res.cleanupWarning,
          safetyBackupDir: res.safetyBackupDir,
          tempDir: res.tempDir ?? null,
        });
        onToast('已恢复，临时文件清理失败（无需重试恢复）');
        return;
      }
      onToast(summary);
      onClose();
    } catch (err) {
      setInspectError(err instanceof Error ? err.message : '恢复失败，原库未变更');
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
        className="w-full max-w-2xl max-h-[88vh] overflow-y-auto rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-5 shadow-2xl space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Archive className="w-5 h-5 text-[var(--ocean)]" />
            <div>
              <h3 className="text-base font-bold text-[var(--text-primary)]">数据导出、完整备份与安全恢复</h3>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                明确区分「仅导出笔记与附件」与「完整可迁移备份」，默认永不导出 API 密钥
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded-lg hover:bg-[var(--bg-hover)] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Two clearly separated export modes */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/60 p-3.5 space-y-2 flex flex-col justify-between">
            <div className="space-y-1.5">
              <div className="font-bold text-[var(--text-primary)]">1. 导出笔记与附件（轻量）</div>
              <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                <strong>包含：</strong>全部 Markdown 笔记、模板、图片、PDF/Word/脚本附件。
                <br />
                <strong>不包含：</strong>版本历史（data/history）、应用设置/自定义空间、API 密钥、回收站（.trash）。
              </p>
            </div>
            <a
              href="/api/export/zip"
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] font-medium text-[var(--text-primary)]"
            >
              <Download className="w-3.5 h-3.5" />
              <span>导出笔记与附件 (.zip)</span>
            </a>
          </div>

          <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/6 p-3.5 space-y-2 flex flex-col justify-between">
            <div className="space-y-1.5">
              <div className="font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1">
                <ShieldCheck className="w-4 h-4" />
                <span>2. 导出完整备份（可迁移恢复）</span>
              </div>
              <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                <strong>包含：</strong>笔记与附件、<strong>历史版本与归属索引</strong>、可迁移设置（名称/主题/自定义空间/收藏冲突决定）、SHA-256 校验清单。
                <br />
                <strong>排除：</strong>AI API Key、接口凭证、回收站（恢复后只需重新填写 Key）。
              </p>
            </div>
            <a
              href="/api/export/full-backup"
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
            >
              <Download className="w-3.5 h-3.5" />
              <span>下载完整备份 (.zip)</span>
            </a>
          </div>
        </div>

        {/* Safe Restore Section */}
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/40 p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="font-bold text-[var(--text-primary)]">从完整备份恢复</div>
              <p className="text-[11px] text-[var(--text-muted)]">
                先校验版本与全部文件 SHA-256 哈希；存在同名文件时默认拒绝覆盖，勾选覆盖前会自动备份当前库
              </p>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept=".zip"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handlePickFile(f);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] font-medium cursor-pointer shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>选择备份包</span>
            </button>
          </div>

          {inspectError && (
            <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-rose-700 dark:text-rose-300 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{inspectError}</span>
            </div>
          )}

          {cleanupNotice && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-amber-900 dark:text-amber-200 space-y-1">
              <div className="font-semibold flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>已恢复，临时文件清理失败（无需重试恢复）</span>
              </div>
              <div className="text-[11px] leading-relaxed">{cleanupNotice.summary}</div>
              <div className="text-[11px] leading-relaxed break-all">{cleanupNotice.warning}</div>
              {cleanupNotice.safetyBackupDir && (
                <div className="text-[11px] leading-relaxed break-all">
                  <strong>安全快照位置：</strong>{cleanupNotice.safetyBackupDir}
                </div>
              )}
              <div className="text-[11px] opacity-85">
                建议：确认知识库内容正常后，可手动删除上述临时目录；切勿再次点击恢复以免重复写入。
              </div>
            </div>
          )}

          {inspectResult && (
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{inspectResult.valid ? '校验通过，可以安全恢复' : '校验失败'}</span>
                </span>
                <span className="text-[11px] text-[var(--text-muted)]">
                  格式 v{inspectResult.formatVersion} · {inspectResult.createdAt?.slice(0, 19).replace('T', ' ')}
                </span>
              </div>
              <div className="text-[11.5px] text-[var(--text-secondary)]">
                笔记 {inspectResult.noteCount} 篇 · 附件 {inspectResult.fileCount} 个 · 历史记录文件 {inspectResult.historyCount} 个 · 可迁移设置：{inspectResult.hasSettings ? '包含' : '无'}
              </div>
              {inspectResult.checksumErrors.length > 0 && (
                <div className="text-[11px] text-rose-600 dark:text-rose-400">
                  校验失败文件：{inspectResult.checksumErrors.join('、')}
                </div>
              )}
              {inspectResult.targetNonEmpty && (
                <label className="flex items-start gap-2 text-[11px] text-amber-800 dark:text-amber-300 bg-amber-500/8 border border-amber-500/30 rounded-lg p-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={overwrite}
                    onChange={(e) => setOverwrite(e.target.checked)}
                    className="mt-0.5 accent-amber-600"
                  />
                  <span>
                    <strong>当前目标库非空</strong>（已有 {inspectResult.targetSummary?.existingNotes ?? 0} 篇笔记、{inspectResult.targetSummary?.existingFiles ?? 0} 个附件、{inspectResult.targetSummary?.existingHistoryFiles ?? 0} 项历史记录
                    {inspectResult.conflictsCount > 0 ? `，其中 ${inspectResult.conflictsCount} 个路径同名` : '；即便没有同名文件，普通恢复也会拒绝写入以防覆盖现有历史索引'}）。
                    <br />
                    推荐恢复到新的空库。若确需<strong>清空并完整替换当前库</strong>（系统会先自动备份原库 vault / history / settings），请勾选此项。
                  </span>
                </label>
              )}
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedFile(null);
                    setInspectResult(null);
                  }}
                  className="px-3 py-1 rounded-lg border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={!inspectResult.valid || busy || (Boolean(inspectResult.targetNonEmpty || inspectResult.conflictsCount > 0) && !overwrite)}
                  onClick={() => void handleRestore()}
                  className="px-3.5 py-1 rounded-lg bg-[var(--accent)] text-white font-semibold disabled:opacity-40 cursor-pointer"
                >
                  {busy ? '恢复中...' : inspectResult.targetNonEmpty ? '清空并完整替换' : '确认恢复备份'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
