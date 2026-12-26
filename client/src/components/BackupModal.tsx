import React, { useEffect, useRef, useState } from 'react';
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
    existingStagedOriginals?: number;
    existingHistoryFiles: number;
    hasUserSettings: boolean;
  };
  checksumErrors: string[];
}

interface BackupModalProps {
  open: boolean;
  hasUnsavedChanges?: boolean;
  hasSavingInFlight?: boolean;
  unsavedLabel?: string;
  onSaveBeforeRestore?: () => Promise<{ ok: boolean; error?: string }>;
  onClose: () => void;
  onBeforeRestore?: () => void;
  onRestoreAborted?: () => void;
  onRestoreCommitted: () => Promise<{ ok: boolean; error?: string }>;
  onReloadAfterRestore: () => Promise<{ ok: boolean; error?: string }>;
  onToast: (msg: string) => void;
}

interface CommittedState {
  summary: string;
  cleanupWarning: string | null;
  safetyBackupDir: string | null;
  tempDir: string | null;
  refreshError: string | null;
  reloading: boolean;
}

export const BackupModal: React.FC<BackupModalProps> = ({
  open,
  hasUnsavedChanges = false,
  hasSavingInFlight = false,
  unsavedLabel,
  onSaveBeforeRestore,
  onClose,
  onBeforeRestore,
  onRestoreAborted,
  onRestoreCommitted,
  onReloadAfterRestore,
  onToast,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [inspectResult, setInspectResult] = useState<BackupInspectResult | null>(null);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [committedState, setCommittedState] = useState<CommittedState | null>(null);
  const [overwrite, setOverwrite] = useState(false);
  const [discardDraftConfirmed, setDiscardDraftConfirmed] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [busy, setBusy] = useState(false);
  const [restoreSubmitted, setRestoreSubmitted] = useState(false);

  // P0-1: Cancellation token & live refs guarantee stale save callbacks NEVER trigger restore after cancel/close/uncheck/re-pick!
  // P1-1: Once restore POST has been sent, cancel/close/re-pick/resubmit are locked until server responds.
  const taskTokenRef = useRef(0);
  const busyRef = useRef(false);
  const restoreSubmittedRef = useRef(false);
  const openRef = useRef(open);
  openRef.current = open;
  const selectedFileRef = useRef<File | null>(selectedFile);
  selectedFileRef.current = selectedFile;
  const inspectResultRef = useRef<BackupInspectResult | null>(inspectResult);
  inspectResultRef.current = inspectResult;
  const overwriteRef = useRef(overwrite);
  overwriteRef.current = overwrite;
  const committedRef = useRef<CommittedState | null>(committedState);
  committedRef.current = committedState;

  const invalidatePendingAction = () => {
    // Once restore POST is already submitted, local token bump MUST NOT pretend to cancel server work!
    if (restoreSubmittedRef.current) return;
    taskTokenRef.current += 1;
    setSavingDraft(false);
  };

  useEffect(() => {
    if (!open && !restoreSubmittedRef.current) {
      taskTokenRef.current += 1;
      busyRef.current = false;
    }
    return () => {
      if (!restoreSubmittedRef.current) {
        taskTokenRef.current += 1;
      }
    };
  }, [open]);

  if (!open) return null;

  const handleClose = () => {
    // P1-1: Never clear state or allow misleading cancel/close while restore POST is in flight!
    if (restoreSubmittedRef.current) {
      onToast('恢复请求已提交，服务端正在处理，请等待结果返回');
      return;
    }
    invalidatePendingAction();
    busyRef.current = false;
    setBusy(false);
    setCommittedState(null);
    setSelectedFile(null);
    setInspectResult(null);
    setInspectError(null);
    setOverwrite(false);
    setDiscardDraftConfirmed(false);
    onClose();
  };

  const handlePickFile = async (file: File) => {
    if (committedRef.current || restoreSubmittedRef.current) return;
    invalidatePendingAction();
    const pickToken = taskTokenRef.current;
    setSelectedFile(file);
    setInspectResult(null);
    setInspectError(null);
    setOverwrite(false);
    setDiscardDraftConfirmed(false);
    setBusy(true);
    try {
      const report = await api.inspectBackup(file);
      if (taskTokenRef.current !== pickToken || !openRef.current) return;
      setInspectResult(report);
    } catch (err) {
      if (taskTokenRef.current !== pickToken || !openRef.current) return;
      setInspectError(err instanceof Error ? err.message : '校验备份包失败');
    } finally {
      if (taskTokenRef.current === pickToken) setBusy(false);
    }
  };

  const handleSaveThenRestore = async () => {
    if (!onSaveBeforeRestore || savingDraft || busyRef.current || committedRef.current) return;
    const myToken = ++taskTokenRef.current;
    const myFile = selectedFileRef.current;
    const myInspect = inspectResultRef.current;
    const myNeedsOverwrite = Boolean(myInspect?.targetNonEmpty || myInspect?.conflictsCount);
    if (!myFile || !myInspect?.valid || (myNeedsOverwrite && !overwriteRef.current)) return;

    setSavingDraft(true);
    setInspectError(null);
    const saveRes = await onSaveBeforeRestore();

    // P0-1: Re-verify cancellation token, modal open state, selected file, and overwrite confirmation AFTER save resolves!
    if (taskTokenRef.current !== myToken || !openRef.current || committedRef.current) return;
    if (selectedFileRef.current !== myFile) return;
    if (myNeedsOverwrite && !overwriteRef.current) {
      setSavingDraft(false);
      return;
    }

    setSavingDraft(false);
    if (!saveRes.ok) {
      setInspectError(`保存当前草稿失败，已阻止恢复：${saveRes.error || '未知错误'}`);
      return;
    }
    setDiscardDraftConfirmed(false);
    await handleRestore(true, myToken);
  };

  const handleReload = async () => {
    if (!committedState || committedState.reloading) return;
    setCommittedState((prev) => (prev ? { ...prev, reloading: true } : prev));
    const refreshRes = await onReloadAfterRestore();
    if (refreshRes.ok) {
      setCommittedState((prev) => (prev ? { ...prev, reloading: false, refreshError: null } : prev));
      onToast('已重新加载最新内容');
    } else {
      setCommittedState((prev) =>
        prev ? { ...prev, reloading: false, refreshError: refreshRes.error || '页面刷新失败，请稍后重试' } : prev
      );
    }
  };

  const handleRestore = async (skipDraftCheck = false, expectedToken?: number) => {
    if (expectedToken !== undefined && taskTokenRef.current !== expectedToken) return;
    const curFile = selectedFileRef.current;
    const curInspect = inspectResultRef.current;
    const needsOverwrite = Boolean(curInspect?.targetNonEmpty || curInspect?.conflictsCount);
    if (!openRef.current || !curFile || !curInspect?.valid || busyRef.current || committedRef.current) return;
    if (needsOverwrite && !overwriteRef.current) return;
    if (hasSavingInFlight && !skipDraftCheck) {
      setInspectError('当前仍有保存请求正在进行，请等待完成后再恢复');
      return;
    }
    if (!skipDraftCheck && hasUnsavedChanges && !discardDraftConfirmed) {
      setInspectError('请先选择「保存后继续」或勾选「放弃未保存草稿并继续」');
      return;
    }
    busyRef.current = true;
    restoreSubmittedRef.current = true;
    setBusy(true);
    setRestoreSubmitted(true);
    setInspectError(null);
    onBeforeRestore?.();

    let res;
    try {
      res = await api.restoreBackup(curFile, overwriteRef.current);
    } catch (err) {
      onRestoreAborted?.();
      restoreSubmittedRef.current = false;
      busyRef.current = false;
      setRestoreSubmitted(false);
      setInspectError(err instanceof Error ? err.message : '恢复失败，原库未变更');
      setBusy(false);
      return;
    }
    restoreSubmittedRef.current = false;
    busyRef.current = false;
    setRestoreSubmitted(false);

    // Commit succeeded! Immediately lock UI so duplicate restore submission is IMPOSSIBLE, even if refresh fails!
    const summary =
      `已恢复 ${res.noteCount} 篇笔记、${res.fileCount} 个附件、${res.historyCount} 项历史记录` +
      (res.safetyBackupDir ? '（已自动留存原库安全快照）' : '');
    const cleanupWarning = res.cleanupWarning || null;
    setSelectedFile(null);
    setInspectResult(null);
    setOverwrite(false);
    setInspectError(null);
    setCommittedState({
      summary,
      cleanupWarning,
      safetyBackupDir: res.safetyBackupDir || null,
      tempDir: res.tempDir ?? null,
      refreshError: null,
      reloading: true,
    });
    setBusy(false);

    // Refresh overview / settings / active note in an isolated step (never masks commit result!)
    const refreshRes = await onRestoreCommitted();
    if (!refreshRes.ok) {
      setCommittedState((prev) =>
        prev
          ? {
              ...prev,
              reloading: false,
              refreshError: refreshRes.error || '页面状态刷新失败，请点击下方「重新加载」',
            }
          : prev
      );
      onToast('恢复已完成，但页面刷新失败（请勿重试恢复）');
      return;
    }

    setCommittedState((prev) => (prev ? { ...prev, reloading: false, refreshError: null } : prev));
    if (cleanupWarning) {
      onToast('已恢复，临时文件清理失败（无需重试恢复）');
      return;
    }
    onToast(summary);
    handleClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={handleClose}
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
          <button
            type="button"
            disabled={restoreSubmitted}
            title={restoreSubmitted ? '恢复已提交，正在处理，请等待完成后关闭' : '关闭'}
            onClick={handleClose}
            className="p-1 rounded-lg hover:bg-[var(--bg-hover)] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
          >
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
                先校验版本与全部文件 SHA-256 哈希；存在同名或非空库时默认拒绝写入
              </p>
            </div>
            {!committedState && (
              <>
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
                  disabled={busy || restoreSubmitted || savingDraft}
                  onClick={() => fileRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] font-medium cursor-pointer shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>选择备份包</span>
                </button>
              </>
            )}
          </div>

          {inspectError && !committedState && (
            <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-rose-700 dark:text-rose-300 flex items-start gap-2 break-all">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{inspectError}</span>
            </div>
          )}

          {committedState && (
            <div className="space-y-2.5">
              <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-2.5 text-emerald-900 dark:text-emerald-200 space-y-1">
                <div className="font-semibold flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>{committedState.cleanupWarning ? '已恢复，临时文件清理失败（无需重试恢复）' : '备份恢复已完成'}</span>
                </div>
                <div className="text-[11px] leading-relaxed">{committedState.summary}</div>
                {committedState.safetyBackupDir && (
                  <div className="text-[11px] leading-relaxed break-all">
                    <strong>安全快照位置：</strong>{committedState.safetyBackupDir}
                  </div>
                )}
              </div>

              {committedState.cleanupWarning && (
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-amber-900 dark:text-amber-200 space-y-1 text-[11px]">
                  <div className="font-semibold flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>临时目录清理警告</span>
                  </div>
                  <div className="leading-relaxed break-all">{committedState.cleanupWarning}</div>
                  {committedState.tempDir && (
                    <div className="break-all">
                      <strong>临时目录：</strong>{committedState.tempDir}
                    </div>
                  )}
                  <div className="opacity-85">切勿再次点击恢复，确认内容正常后可手动删除上述临时目录。</div>
                </div>
              )}

              {committedState.refreshError && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2.5 text-rose-800 dark:text-rose-200 space-y-1.5 text-[11px]">
                  <div className="font-semibold flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>恢复已完成，页面刷新失败</span>
                  </div>
                  <div className="leading-relaxed break-all">{committedState.refreshError}</div>
                  <div className="opacity-85">数据已写入磁盘，无需重新恢复备份；点击「重新加载」仅读取最新状态。</div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                {committedState.refreshError && (
                  <button
                    type="button"
                    disabled={committedState.reloading}
                    onClick={() => void handleReload()}
                    className="px-3.5 py-1.5 rounded-lg bg-[var(--ocean)] text-white font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    {committedState.reloading ? '加载中...' : '重新加载'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleClose}
                  className="px-3.5 py-1.5 rounded-lg border border-[var(--border-strong)] hover:bg-[var(--bg-hover)] font-medium cursor-pointer"
                >
                  关闭
                </button>
              </div>
            </div>
          )}

          {inspectResult && !committedState && (
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{inspectResult.valid ? '备份包校验通过' : '备份包校验失败'}</span>
                </span>
                <span className="text-[11px] text-[var(--text-muted)]">
                  格式 v{inspectResult.formatVersion} · {inspectResult.createdAt?.slice(0, 19).replace('T', ' ')}
                </span>
              </div>
              <div className="text-[11.5px] text-[var(--text-secondary)]">
                备份内容：笔记 {inspectResult.noteCount} 篇 · 附件 {inspectResult.fileCount} 个 · 历史记录文件 {inspectResult.historyCount} 个 · 可迁移设置：{inspectResult.hasSettings ? '包含' : '无'}
              </div>
              {inspectResult.checksumErrors.length > 0 && (
                <div className="text-[11px] text-rose-600 dark:text-rose-400">
                  校验失败文件：{inspectResult.checksumErrors.join('、')}
                </div>
              )}
              {restoreSubmitted && (
                <div className="rounded-lg border border-sky-500/40 bg-sky-500/12 px-3 py-2 text-[11px] font-medium text-sky-900 dark:text-sky-200">
                  恢复已提交，正在处理中——服务端已开始执行，此时无法取消、更换备份包或关闭弹窗，请等待结果返回。
                </div>
              )}
              {hasSavingInFlight && !restoreSubmitted && (
                <div className="rounded-lg border border-sky-500/35 bg-sky-500/10 px-2.5 py-2 text-[11px] text-sky-800 dark:text-sky-300">
                  当前{unsavedLabel ? `「${unsavedLabel}」` : '文档'}正在保存中，请等待保存完成后再执行恢复。
                </div>
              )}
              {hasUnsavedChanges && !hasSavingInFlight && !restoreSubmitted && (
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-[11px] text-amber-900 dark:text-amber-200 space-y-2">
                  <div>
                    <strong>检测到未保存草稿</strong>
                    {unsavedLabel ? `（${unsavedLabel}）` : ''}：恢复前请选择保存草稿、明确放弃，或点击取消返回编辑。
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    {onSaveBeforeRestore && (
                      <button
                        type="button"
                        disabled={savingDraft || busy || restoreSubmitted || (Boolean(inspectResult.targetNonEmpty || inspectResult.conflictsCount > 0) && !overwrite)}
                        onClick={() => void handleSaveThenRestore()}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold disabled:opacity-40 cursor-pointer"
                      >
                        {savingDraft ? '保存中...' : '保存后继续'}
                      </button>
                    )}
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={discardDraftConfirmed}
                        disabled={restoreSubmitted}
                        onChange={(e) => {
                          if (restoreSubmittedRef.current) return;
                          setDiscardDraftConfirmed(e.target.checked);
                        }}
                        className="accent-amber-600"
                      />
                      <span>放弃未保存草稿并继续恢复</span>
                    </label>
                  </div>
                </div>
              )}
              {(inspectResult.targetNonEmpty || inspectResult.conflictsCount > 0) && (
                <label className="flex items-start gap-2 text-[11px] text-amber-800 dark:text-amber-300 bg-amber-500/8 border border-amber-500/30 rounded-lg p-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={overwrite}
                    disabled={restoreSubmitted}
                    onChange={(e) => {
                      if (restoreSubmittedRef.current) return;
                      const next = e.target.checked;
                      if (!next) invalidatePendingAction();
                      setOverwrite(next);
                    }}
                    className="mt-0.5 accent-amber-600"
                  />
                  <span>
                    <strong>将完整替换当前库</strong>（当前已有 {inspectResult.targetSummary?.existingNotes ?? 0} 篇笔记、{inspectResult.targetSummary?.existingFiles ?? 0} 个附件、{inspectResult.targetSummary?.existingHistoryFiles ?? 0} 项历史记录
                    {(inspectResult.targetSummary?.existingStagedOriginals ?? 0) > 0
                      ? `、${inspectResult.targetSummary?.existingStagedOriginals} 个待核对暂存原件`
                      : ''}
                    {inspectResult.conflictsCount > 0 ? `，重名路径 ${inspectResult.conflictsCount} 个` : '，无重名路径但仍会替换整个库'}；执行前会自动保存原库快照到 <code>data/backup-before-restore-*</code>，<strong>恢复期间请暂停外部编辑器和网盘同步工具</strong>）。
                  </span>
                </label>
              )}
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={restoreSubmitted}
                  onClick={() => {
                    if (restoreSubmittedRef.current) return;
                    invalidatePendingAction();
                    setSelectedFile(null);
                    setInspectResult(null);
                    setDiscardDraftConfirmed(false);
                  }}
                  className="px-3 py-1 rounded-lg border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                >
                  {restoreSubmitted ? '无法取消' : '取消'}
                </button>
                <button
                  type="button"
                  disabled={
                    !inspectResult.valid ||
                    busy ||
                    restoreSubmitted ||
                    savingDraft ||
                    hasSavingInFlight ||
                    (hasUnsavedChanges && !discardDraftConfirmed) ||
                    (Boolean(inspectResult.targetNonEmpty || inspectResult.conflictsCount > 0) && !overwrite)
                  }
                  onClick={() => void handleRestore()}
                  className="px-3.5 py-1 rounded-lg bg-[var(--accent)] text-white font-semibold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  {restoreSubmitted
                    ? '恢复已提交，正在处理...'
                    : busy
                      ? '处理中...'
                      : inspectResult.targetNonEmpty || inspectResult.conflictsCount > 0
                        ? '清空并完整替换'
                        : '确认恢复备份'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
