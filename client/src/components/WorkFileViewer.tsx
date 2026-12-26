import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileArchive,
  FileCode2,
  FileSpreadsheet,
  FileText,
  FolderOutput,
  Image as ImageIcon,
  Loader2,
  Presentation,
  Save,
  Trash2,
} from 'lucide-react';
import type { WorkFileItem, WorkFileKind } from '../types';
import { ApiError, api } from '../api';
import { formatFolderDisplayName } from '../spaces';

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function getFileVisual(kind: WorkFileKind) {
  switch (kind) {
    case 'pdf':
      return { Icon: FileText, color: 'text-red-600 dark:text-red-400', label: 'PDF 文档' };
    case 'word':
      return { Icon: FileText, color: 'text-blue-600 dark:text-blue-400', label: 'Word 文档' };
    case 'sheet':
      return { Icon: FileSpreadsheet, color: 'text-emerald-600 dark:text-emerald-400', label: '表格文档' };
    case 'slide':
      return { Icon: Presentation, color: 'text-orange-600 dark:text-orange-400', label: '演示文稿' };
    case 'script':
      return { Icon: FileCode2, color: 'text-violet-600 dark:text-violet-400', label: '脚本 / 代码' };
    case 'text':
      return { Icon: FileText, color: 'text-slate-600 dark:text-slate-300', label: '文本 / 配置' };
    case 'image':
      return { Icon: ImageIcon, color: 'text-pink-600 dark:text-pink-400', label: '图片附件' };
    case 'archive':
      return { Icon: FileArchive, color: 'text-amber-600 dark:text-amber-400', label: '压缩包' };
    default:
      return { Icon: FileText, color: 'text-[var(--text-muted)]', label: '工作文件' };
  }
}

export const WorkFileViewer: React.FC<{
  file: WorkFileItem;
  restoreBusy?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  onSavingChange?: (saving: boolean) => void;
  saveControllerRef?: React.MutableRefObject<(() => Promise<{ ok: boolean; error?: string }>) | null>;
  onFileUpdated: (next: WorkFileItem) => void;
  onDeleteFile: (id: string) => void;
  onToast: (msg: string) => void;
}> = ({
  file,
  restoreBusy = false,
  onDirtyChange,
  onSavingChange,
  saveControllerRef,
  onFileUpdated,
  onDeleteFile,
  onToast,
}) => {
  const { Icon, color, label } = getFileVisual(file.kind);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [textDraft, setTextDraft] = useState('');
  const [savedText, setSavedText] = useState('');
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [docxHtml, setDocxHtml] = useState<string | null>(null);
  const [conflictState, setConflictState] = useState<{
    message: string;
    deletedExternally?: boolean;
    diskContent?: string;
    diskHash?: string;
    diskFileToken?: string;
    rescuePath?: string;
    stagedPath?: string;
  } | null>(null);

  const isDirty = file.editable && textDraft !== savedText;
  const sessionInvalidatedRef = useRef(false);
  const loadedHashRef = useRef<string>('');
  const loadedTokenRef = useRef<string>('');
  const textDraftRef = useRef(textDraft);
  textDraftRef.current = textDraft;
  const fileRef = useRef(file);
  fileRef.current = file;
  const savingRef = useRef(saving);
  savingRef.current = saving;

  useEffect(() => {
    if (restoreBusy) {
      sessionInvalidatedRef.current = true;
    } else {
      sessionInvalidatedRef.current = false;
    }
  }, [restoreBusy]);

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  useEffect(() => {
    onSavingChange?.(saving);
  }, [saving, onSavingChange]);

  useEffect(() => {
    return () => {
      sessionInvalidatedRef.current = true;
      onDirtyChange?.(false);
      onSavingChange?.(false);
    };
  }, [onDirtyChange, onSavingChange]);

  useEffect(() => {
    let active = true;
    setError(null);
    setConflictState(null);
    setDocxHtml(null);
    setTextDraft('');
    setSavedText('');
    loadedHashRef.current = '';
    loadedTokenRef.current = '';

    if (file.editable) {
      setLoading(true);
      api
        .readTextFile(file.id)
        .then((res) => {
          if (!active || sessionInvalidatedRef.current) return;
          loadedHashRef.current = res.rawHash || '';
          loadedTokenRef.current = res.fileToken || '';
          setTextDraft(res.content);
          setSavedText(res.content);
        })
        .catch((err) => {
          if (!active || sessionInvalidatedRef.current) return;
          setError(err instanceof Error ? err.message : '读取文件失败');
        })
        .finally(() => active && setLoading(false));
    } else if (file.ext === '.docx') {
      setLoading(true);
      api
        .getDocxHtml(file.id)
        .then((res) => {
          if (!active || sessionInvalidatedRef.current) return;
          setDocxHtml(res.html);
        })
        .catch((err) => {
          if (!active || sessionInvalidatedRef.current) return;
          setError(err instanceof Error ? err.message : '解析 Word 文档失败');
        })
        .finally(() => active && setLoading(false));
    }

    return () => {
      active = false;
    };
  }, [file.id, file.editable, file.ext]);

  const handleSaveText = async (): Promise<{ ok: boolean; error?: string }> => {
    const curFile = fileRef.current;
    if (!curFile.editable) return { ok: true };
    if (savingRef.current) return { ok: false, error: '当前文件正在保存中，请稍候' };
    if (sessionInvalidatedRef.current) return { ok: false, error: '当前编辑会话已失效' };
    setSaving(true);
    try {
      const updated = await api.saveTextFile(
        curFile.id,
        textDraftRef.current,
        loadedHashRef.current || undefined,
        loadedTokenRef.current || undefined
      );
      // Late-returning save after restore started/committed must NEVER pollute the new session!
      if (sessionInvalidatedRef.current) {
        return { ok: false, error: '保存返回时编辑会话已失效' };
      }
      loadedHashRef.current = updated.rawHash || loadedHashRef.current;
      loadedTokenRef.current = updated.fileToken || loadedTokenRef.current;
      setConflictState(null);
      setSavedText(updated.content);
      onFileUpdated(updated);
      onToast(`已保存 ${curFile.fileName}`);
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : '保存失败';
      if (!sessionInvalidatedRef.current) {
        if (err instanceof ApiError && (err.conflict || err.status === 409)) {
          setConflictState({
            message: msg,
            deletedExternally: err.deletedExternally,
            diskContent: err.diskContent,
            diskHash: err.diskHash,
            diskFileToken: err.diskFileToken,
            rescuePath: err.rescuePath,
            stagedPath: err.stagedPath,
          });
        }
        onToast(msg);
      }
      return { ok: false, error: msg };
    } finally {
      if (!sessionInvalidatedRef.current) {
        setSaving(false);
      }
    }
  };

  useEffect(() => {
    if (!saveControllerRef) return;
    saveControllerRef.current = handleSaveText;
    return () => {
      if (saveControllerRef.current === handleSaveText) {
        saveControllerRef.current = null;
      }
    };
  });

  const handleCopy = () => {
    void navigator.clipboard?.writeText(textDraft);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
    onToast('已复制文件内容');
  };

  const rawUrl = `/api/files/raw?id=${encodeURIComponent(file.id)}`;
  const downloadUrl = `/api/files/download?id=${encodeURIComponent(file.id)}`;

  return (
    <div className="h-full flex flex-col bg-[var(--bg-app)]">
      {/* Header Toolbar */}
      <header className="h-12 px-4 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <Icon className={`w-4 h-4 shrink-0 ${color}`} />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold truncate">{file.fileName}</span>
              <span className="px-1.5 py-0.5 rounded bg-[var(--bg-muted)] text-[10px] text-[var(--text-muted)] shrink-0">
                {label} · {formatFileSize(file.size)}
              </span>
              {isDirty && (
                <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-medium shrink-0">
                  未保存
                </span>
              )}
            </div>
            <div className="text-[10.5px] text-[var(--text-muted)] truncate">
              目录：{file.folder ? formatFolderDisplayName(file.folder) : '根目录'} · 更新于{' '}
              {file.mtimeIso.slice(0, 16).replace('T', ' ')}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 text-xs">
          {file.editable && (
            <>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] cursor-pointer"
                title="复制全部内容"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? '已复制' : '复制'}</span>
              </button>
              <button
                type="button"
                disabled={!isDirty || saving}
                onClick={() => void handleSaveText()}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--accent)] text-white font-medium disabled:opacity-40 cursor-pointer"
                title="保存修改 (Ctrl+S)"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                <span>保存</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => {
              void api
                .openWithDefaultApp(file.id)
                .catch((err) => onToast(err instanceof Error ? err.message : '打开失败'));
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] cursor-pointer"
            title="调用本机默认程序（Word / WPS / PDF阅读器 / VS Code）打开"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">本机打开</span>
          </button>

          <button
            type="button"
            onClick={() => {
              void api
                .revealInExplorer(file.id, true)
                .catch((err) => onToast(err instanceof Error ? err.message : '定位失败'));
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] cursor-pointer"
            title="在资源管理器中显示"
          >
            <FolderOutput className="w-3.5 h-3.5" />
          </button>

          <a
            href={downloadUrl}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)]"
            title="下载到本地"
          >
            <Download className="w-3.5 h-3.5" />
          </a>

          <button
            type="button"
            onClick={() => onDeleteFile(file.id)}
            className="p-1.5 rounded-lg border border-[var(--border-subtle)] text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
            title="移入回收站"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      {/* Main Viewer Body */}
      <div className="flex-1 min-h-0 overflow-auto">
        {loading ? (
          <div className="h-full flex items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>正在加载 {file.fileName}...</span>
          </div>
        ) : error ? (
          <div className="h-full flex flex-col items-center justify-center gap-3 p-6 text-center">
            <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>
            <a
              href={downloadUrl}
              className="px-4 py-2 rounded-xl bg-[var(--accent)] text-white text-xs font-medium"
            >
              下载文件到本地查看
            </a>
          </div>
        ) : file.kind === 'pdf' ? (
          <iframe
            src={rawUrl}
            title={file.fileName}
            className="w-full h-full border-0 bg-white"
          />
        ) : file.kind === 'image' && file.ext !== '.svg' ? (
          <div className="h-full flex items-center justify-center p-6 bg-[var(--bg-sidebar)]/40">
            <img
              src={rawUrl}
              alt={file.fileName}
              className="max-w-full max-h-full rounded-xl shadow-md border border-[var(--border-subtle)] object-contain"
            />
          </div>
        ) : file.ext === '.docx' && docxHtml !== null ? (
          <div className="max-w-3xl mx-auto p-6 md:p-10">
            <article className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-6 md:p-8 shadow-sm kb-prose">
              <div
                // Content converted server-side by mammoth from local .docx; scripts/iframes stripped cleanly
                dangerouslySetInnerHTML={{
                  __html: docxHtml.replace(/<script[\s\S]*?<\/script>/gi, ''),
                }}
              />
            </article>
          </div>
        ) : file.editable ? (
          <div className="h-full flex flex-col">
            {conflictState && (
              <div className="px-4 py-2.5 bg-rose-500/12 border-b border-rose-500/35 text-xs text-rose-800 dark:text-rose-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div className="space-y-0.5 min-w-0">
                  <span className="font-medium block">{conflictState.message}（已保留你的草稿）</span>
                  {(conflictState.rescuePath || conflictState.stagedPath) && (
                    <span className="text-[11px] opacity-90 block break-all">
                      可恢复原件位置：{conflictState.rescuePath || conflictState.stagedPath}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="px-2.5 py-1 rounded-lg border border-rose-500/40 bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    复制我的草稿
                  </button>
                  {conflictState.diskContent !== undefined && (
                    <button
                      type="button"
                      onClick={() => {
                        if (conflictState.diskHash) loadedHashRef.current = conflictState.diskHash;
                        if (conflictState.diskFileToken) loadedTokenRef.current = conflictState.diskFileToken;
                        setTextDraft(conflictState.diskContent!);
                        setSavedText(conflictState.diskContent!);
                        setConflictState(null);
                        onToast('已加载外部最新版本');
                      }}
                      className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-semibold cursor-pointer"
                    >
                      加载外部最新内容
                    </button>
                  )}
                </div>
              </div>
            )}
            <textarea
              value={textDraft}
              onChange={(e) => setTextDraft(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                  e.preventDefault();
                  void handleSaveText();
                }
              }}
              spellCheck={false}
              className="flex-1 w-full resize-none bg-[var(--code-bg)] text-[var(--text-primary)] p-5 font-mono text-[13.5px] leading-relaxed focus:outline-none"
            />
          </div>
        ) : (
          <div className="h-full flex flex-col items-center justify-center gap-4 p-8 text-center">
            <div className="w-16 h-16 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex items-center justify-center shadow-sm">
              <Icon className={`w-8 h-8 ${color}`} />
            </div>
            <div className="space-y-1">
              <div className="text-base font-bold text-[var(--text-primary)]">{file.fileName}</div>
              <div className="text-xs text-[var(--text-muted)]">
                {label} · {formatFileSize(file.size)} · 该格式暂不支持内嵌渲染，可直接调用本机程序（如 Office / WPS）打开或下载
              </div>
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  void api
                    .openWithDefaultApp(file.id)
                    .catch((err) => onToast(err instanceof Error ? err.message : '打开失败'));
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent)] text-white text-xs font-semibold cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>用本机程序打开</span>
              </button>
              <a
                href={downloadUrl}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-xs font-medium hover:bg-[var(--bg-hover)]"
              >
                <Download className="w-3.5 h-3.5" />
                <span>下载副本</span>
              </a>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
