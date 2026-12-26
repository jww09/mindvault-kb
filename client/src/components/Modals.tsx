import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  FolderPlus,
  Loader2,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  AiTransport,
  AppSettings,
  CodexDefaultScope,
  CodexSourcePreference,
  CodexStatusResponse,
  CustomSpace,
  NoteDetail,
  TemplateItem,
  ThemeMode,
  TrashItem,
  WorkFileItem,
} from '../types';
import { api } from '../api';
import { formatFolderDisplayName } from '../spaces';
import { ONE_PIECE_CHARACTERS } from '../data/onePieceCharacters';
import { CharacterAvatar } from './CharacterAvatar';

/* -------------------- Create Note Modal -------------------- */
export const CreateNoteModal: React.FC<{
  open: boolean;
  folders: string[];
  templates: TemplateItem[];
  defaultFolder: string;
  defaultTemplateId?: string;
  onClose: () => void;
  onCreated: (note: NoteDetail) => void;
}> = ({ open, folders, templates, defaultFolder, defaultTemplateId, onClose, onCreated }) => {
  const [title, setTitle] = useState('');
  const [folder, setFolder] = useState(defaultFolder);
  const [templateId, setTemplateId] = useState(defaultTemplateId || '');
  const [createDedicatedFolder, setCreateDedicatedFolder] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const isProjectTemplate =
    templateId.includes('07-工作项目') || templateId.includes('03-项目规划');

  useEffect(() => {
    if (open) {
      setTitle('');
      setFolder(defaultFolder || folders[0] || '');
      setTemplateId(defaultTemplateId || '');
      setCreateDedicatedFolder(
        Boolean(defaultTemplateId?.includes('07-工作项目') || defaultTemplateId?.includes('03-项目规划'))
      );
      setError('');
    }
  }, [open, defaultFolder, defaultTemplateId, folders]);

  if (!open) return null;

  const headingLabel = isProjectTemplate
    ? '立项新项目'
    : templateId.includes('08-问题排障')
      ? '记录问题复盘'
      : templateId.includes('09-技能沉淀')
        ? '沉淀新技能'
        : '新建笔记 / 文档';

  const titlePlaceholder = isProjectTemplate
    ? '手动输入清晰的项目名称，如：华数数据采集'
    : templateId.includes('08-问题排障')
      ? '例如：数据库超时503排查复盘'
      : templateId.includes('09-技能沉淀')
        ? '例如：Nginx 反向代理排障 SOP'
        : '请输入清晰的标题（不会自动乱命名）';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError('请先输入一个清晰的名称，方便之后一眼找到');
      return;
    }
    setBusy(true);
    setError('');
    try {
      let targetFolder = folder;
      if (isProjectTemplate && createDedicatedFolder) {
        const sub = await api.createFolder(cleanTitle);
        targetFolder = sub.folder;
      }
      const created = await api.createNote({
        title: cleanTitle,
        folder: targetFolder,
        templateId: templateId || undefined,
      });
      onCreated(created);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4" onClick={onClose}>
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-5 shadow-2xl space-y-4"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold">{headingLabel}</h3>
          <button type="button" onClick={onClose} className="p-1 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3 text-xs">
          <div>
            <label className="block font-medium text-[var(--text-secondary)] mb-1">
              {isProjectTemplate ? '项目名称（必填）' : '标题名称（必填）'}
            </label>
            <input
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={titlePlaceholder}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          {isProjectTemplate && (
            <label className="flex items-start gap-2 p-2.5 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent)]/20 cursor-pointer">
              <input
                type="checkbox"
                checked={createDedicatedFolder}
                onChange={(e) => setCreateDedicatedFolder(e.target.checked)}
                className="mt-0.5 accent-[var(--accent)]"
              />
              <span className="leading-relaxed text-[var(--text-primary)]">
                同时创建同名独立项目文件夹（推荐！方便在该项目下直接保存 PDF、Word、脚本与子文档）
              </span>
            </label>
          )}

          {!(isProjectTemplate && createDedicatedFolder) && (
            <div>
              <label className="block font-medium text-[var(--text-secondary)] mb-1">存放项目 / 目录</label>
              <select
                value={folder}
                onChange={(e) => setFolder(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] focus:outline-none"
              >
                <option value="">根目录</option>
                {folders.map((f) => (
                  <option key={f} value={f}>
                    {formatFolderDisplayName(f)}{f.includes('/') ? ` (${f})` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block font-medium text-[var(--text-secondary)] mb-1">选用模板（不会覆盖你输入的标题）</label>
            <select
              value={templateId}
              onChange={(e) => {
                setTemplateId(e.target.value);
                if (e.target.value.includes('07-工作项目') || e.target.value.includes('03-项目规划')) {
                  setCreateDedicatedFolder(true);
                }
              }}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] focus:outline-none"
            >
              <option value="">空白标准文档</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>

          {error && <p className="text-rose-500">{error}</p>}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] text-xs hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-2 rounded-xl bg-[var(--accent)] text-white text-xs font-medium hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            {busy ? '创建中...' : '立即创建'}
          </button>
        </div>
      </form>
    </div>
  );
};

/* -------------------- Rename / Move Note Modal -------------------- */
export const RenameMoveModal: React.FC<{
  open: boolean;
  note: NoteDetail | null;
  folders: string[];
  onClose: () => void;
  onRenamed: (note: NoteDetail, updatedLinksCount: number) => void;
}> = ({ open, note, folders, onClose, onRenamed }) => {
  const [newTitle, setNewTitle] = useState('');
  const [newFolder, setNewFolder] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open && note) {
      setNewTitle(note.title);
      setNewFolder(note.folder);
      setError('');
    }
  }, [open, note]);

  if (!open || !note) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) {
      setError('标题不能为空');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await api.renameNote({
        id: note.id,
        newTitle: newTitle.trim(),
        newFolder,
        expectedHash: note.rawHash,
      });
      onRenamed(res.note, res.updatedLinksCount);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4" onClick={onClose}>
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-5 shadow-2xl space-y-4"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold">重命名或移动笔记</h3>
          <button type="button" onClick={onClose} className="p-1 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3 text-xs">
          <p className="text-[var(--text-muted)]">
            修改名称时，系统会自动更新知识库中所有指向这篇笔记的 `[[双向链接]]`。
          </p>
          <div>
            <label className="block font-medium text-[var(--text-secondary)] mb-1">笔记名称</label>
            <input
              autoFocus
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>
          <div>
            <label className="block font-medium text-[var(--text-secondary)] mb-1">所在目录</label>
            <select
              value={newFolder}
              onChange={(e) => setNewFolder(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] focus:outline-none"
            >
              <option value="">根目录</option>
              {folders.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </div>
          {error && <p className="text-rose-500">{error}</p>}
        </div>

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] text-xs cursor-pointer">
            取消
          </button>
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-2 rounded-xl bg-[var(--accent)] text-white text-xs font-medium cursor-pointer"
          >
            {busy ? '处理中...' : '确认应用'}
          </button>
        </div>
      </form>
    </div>
  );
};

/* -------------------- Create Folder Modal -------------------- */
export const CreateFolderModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}> = ({ open, onClose, onCreated }) => {
  const [folderPath, setFolderPath] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setFolderPath('');
      setError('');
    }
  }, [open]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!folderPath.trim()) return;
    setBusy(true);
    setError('');
    try {
      await api.createFolder(folderPath.trim());
      onCreated();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建文件夹失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4" onClick={onClose}>
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-5 shadow-2xl space-y-4"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold flex items-center gap-2">
            <FolderPlus className="w-4 h-4 text-[var(--accent)]" />
            <span>新建文件夹</span>
          </h3>
          <button type="button" onClick={onClose} className="p-1 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="text-xs space-y-2">
          <p className="text-[var(--text-muted)]">支持嵌套路径，例如：<code>03-Resources-知识资源/前端架构</code></p>
          <input
            autoFocus
            value={folderPath}
            onChange={(e) => setFolderPath(e.target.value)}
            placeholder="输入文件夹路径"
            className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] focus:outline-none focus:border-[var(--accent)]"
          />
          {error && <p className="text-rose-500">{error}</p>}
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] text-xs cursor-pointer">
            取消
          </button>
          <button type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-[var(--accent)] text-white text-xs font-medium cursor-pointer">
            {busy ? '创建中...' : '创建'}
          </button>
        </div>
      </form>
    </div>
  );
};

/* -------------------- Batch Import Modal -------------------- */
export const ImportModal: React.FC<{
  open: boolean;
  folders: string[];
  onClose: () => void;
  onImported: (count: number) => void;
}> = ({ open, folders, onClose, onImported }) => {
  const [folder, setFolder] = useState('00-Inbox-灵感收件箱');
  const [files, setFiles] = useState<FileList | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setFiles(null);
      setError('');
    }
  }, [open]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!files || files.length === 0) {
      setError('请选择要导入的 .md 文件');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await api.importMarkdownFiles(files, folder);
      onImported(res.importedCount);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '导入失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4" onClick={onClose}>
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-5 shadow-2xl space-y-4"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold flex items-center gap-2">
            <Upload className="w-4 h-4 text-[var(--accent)]" />
            <span>批量导入 Markdown 笔记</span>
          </h3>
          <button type="button" onClick={onClose} className="p-1 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3 text-xs">
          <div>
            <label className="block font-medium text-[var(--text-secondary)] mb-1">导入目标目录</label>
            <select
              value={folder}
              onChange={(e) => setFolder(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] focus:outline-none"
            >
              {folders.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-medium text-[var(--text-secondary)] mb-1">选择本地 .md 文件（支持多选）</label>
            <input
              type="file"
              accept=".md,.markdown,text/markdown"
              multiple
              onChange={(e) => setFiles(e.target.files)}
              className="w-full text-xs file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-[var(--accent-soft)] file:text-[var(--accent)] file:font-medium cursor-pointer"
            />
          </div>
          {error && <p className="text-rose-500">{error}</p>}
        </div>

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] text-xs cursor-pointer">
            取消
          </button>
          <button type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-[var(--accent)] text-white text-xs font-medium cursor-pointer">
            {busy ? '导入中...' : '开始导入'}
          </button>
        </div>
      </form>
    </div>
  );
};

/* -------------------- Settings Modal -------------------- */
const AI_PRESETS = [
  {
    label: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    model: 'gemini-3.5-flash-lite',
  },
  { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  {
    label: '硅基流动 SiliconFlow',
    baseUrl: 'https://api.siliconflow.cn/v1',
    model: 'Qwen/Qwen2.5-72B-Instruct',
  },
  { label: '本地 Ollama', baseUrl: 'http://localhost:11434/v1', model: 'qwen2.5:7b' },
];

const GEMINI_MODEL_CHIPS = [
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-3.6-flash',
  'gemini-4-hydrogen',
  'gemini-3.8-flash',
  'gemini-4-neon',
  'gemini-4-carbon',
];

const CODEX_STATUS_LABELS: Record<string, { label: string; tone: string }> = {
  ready: { label: '已连接（ChatGPT · 尚未试问）', tone: 'text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border-emerald-500/30' },
  not_installed: { label: '未安装可用 Codex', tone: 'text-rose-700 dark:text-rose-300 bg-rose-500/10 border-rose-500/30' },
  source_unavailable: { label: '所选来源不可用', tone: 'text-rose-700 dark:text-rose-300 bg-rose-500/10 border-rose-500/30' },
  permission_denied: { label: '无权限访问 Codex', tone: 'text-rose-700 dark:text-rose-300 bg-rose-500/10 border-rose-500/30' },
  not_logged_in: { label: '未登录 Codex', tone: 'text-amber-800 dark:text-amber-300 bg-amber-500/10 border-amber-500/30' },
  api_key_login: { label: '非 ChatGPT 登录（API Key）', tone: 'text-rose-700 dark:text-rose-300 bg-rose-500/10 border-rose-500/30' },
  unsupported_account: { label: '不支持的登录类型', tone: 'text-rose-700 dark:text-rose-300 bg-rose-500/10 border-rose-500/30' },
  routing_blocked: { label: '检测到自定义路由（已阻止）', tone: 'text-rose-700 dark:text-rose-300 bg-rose-500/10 border-rose-500/30' },
  isolation_blocked: { label: '工具隔离未通过（已阻止）', tone: 'text-rose-700 dark:text-rose-300 bg-rose-500/10 border-rose-500/30' },
  timeout: { label: '探测超时', tone: 'text-amber-800 dark:text-amber-300 bg-amber-500/10 border-amber-500/30' },
  protocol_error: { label: '协议或连接异常', tone: 'text-rose-700 dark:text-rose-300 bg-rose-500/10 border-rose-500/30' },
};

function formatResetTime(unixSec: number | null | undefined): string {
  if (!unixSec || !Number.isFinite(unixSec)) return '未知';
  try {
    return new Date(unixSec * 1000).toLocaleString('zh-CN', { hour12: false });
  } catch {
    return '未知';
  }
}

export const SettingsModal: React.FC<{
  open: boolean;
  settings: AppSettings | null;
  onClose: () => void;
  onSaved: (next: AppSettings) => void;
}> = ({ open, settings, onClose, onSaved }) => {
  const [kbName, setKbName] = useState('伟大航路 · 航海志');
  const [kbSubtitle, setKbSubtitle] = useState('记录项目攻坚 · 悬赏问题排障 · 霸气技能沉淀');
  const [captainName, setCaptainName] = useState('草帽船长');
  const [captainAvatar, setCaptainAvatar] = useState('luffy');
  const [aiAvatar, setAiAvatar] = useState('robin');
  const [theme, setTheme] = useState<ThemeMode>('system');
  const [transport, setTransport] = useState<AiTransport>('openai-compatible');
  const [baseUrl, setBaseUrl] = useState('https://api.openai.com/v1');
  const [model, setModel] = useState('gpt-4o-mini');
  const [apiKey, setApiKey] = useState('');
  const [codexSource, setCodexSource] = useState<CodexSourcePreference>('auto');
  const [codexModel, setCodexModel] = useState('');
  const [codexEffort, setCodexEffort] = useState('');
  const [codexConsent, setCodexConsent] = useState(false);
  const [codexDefaultScope, setCodexDefaultScope] = useState<CodexDefaultScope>('none');
  const [codexStatus, setCodexStatus] = useState<CodexStatusResponse | null>(null);
  const [codexChecking, setCodexChecking] = useState(false);
  const [codexProbing, setCodexProbing] = useState(false);
  const [codexProbeResult, setCodexProbeResult] = useState<{
    ok: boolean;
    text: string;
    sourceLabel?: string | null;
    version?: string | null;
    requestedModel?: string | null;
    reportedModel?: string | null;
    requestedEffort?: string | null;
    reportedEffort?: string | null;
    fallbackNote?: string | null;
    replyVerified?: boolean;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    text: string;
    suggestedModel?: string;
  } | null>(null);
  const testTokenRef = useRef(0);
  const testAbortRef = useRef<AbortController | null>(null);

  const cancelPendingTest = () => {
    testTokenRef.current += 1;
    testAbortRef.current?.abort();
    testAbortRef.current = null;
    setTesting(false);
    setCodexChecking(false);
    setCodexProbing(false);
  };

  useEffect(() => {
    if (open && settings) {
      cancelPendingTest();
      setKbName(settings.kbName);
      setKbSubtitle(settings.kbSubtitle);
      setCaptainName(settings.captainName || '草帽船长');
      setCaptainAvatar(settings.captainAvatar || 'luffy');
      setAiAvatar(settings.aiAvatar || 'robin');
      setTheme(settings.theme);
      setTransport(settings.ai.transport === 'codex-app-server' ? 'codex-app-server' : 'openai-compatible');
      setBaseUrl(settings.ai.baseUrl);
      setModel(settings.ai.model);
      setApiKey(settings.ai.hasApiKey ? '••••••••' : '');
      const savedSource = settings.ai.codex?.source;
      setCodexSource(savedSource === 'desktop' || savedSource === 'npm' ? savedSource : 'auto');
      setCodexModel(settings.ai.codex?.model || '');
      setCodexEffort(settings.ai.codex?.effort || '');
      setCodexConsent(Boolean(settings.ai.codex?.consentAcknowledged));
      setCodexDefaultScope(settings.ai.codex?.defaultScope || 'none');
      setCodexStatus(null);
      setCodexProbeResult(null);
      setTestResult(null);
    } else if (!open) {
      cancelPendingTest();
    }
    return () => {
      testTokenRef.current += 1;
      testAbortRef.current?.abort();
      testAbortRef.current = null;
    };
  }, [open, settings]);

  if (!open) return null;

  const isCodexMode = transport === 'codex-app-server';
  const codexModels = codexStatus?.models || [];
  const selectedCodexModelObj = codexModel
    ? codexModels.find((m) => m.id === codexModel || m.model === codexModel) || null
    : codexModels.find((m) => m.isDefault) || codexModels[0] || null;
  const savedModelMissing = Boolean(codexStatus && codexModels.length > 0 && codexModel && !selectedCodexModelObj);
  const supportedEfforts = selectedCodexModelObj?.supportedReasoningEfforts || [];

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const commonPatch = {
        kbName: kbName.trim() || '伟大航路 · 航海志',
        kbSubtitle: kbSubtitle.trim(),
        captainName: captainName.trim() || '草帽船长',
        captainAvatar,
        aiAvatar,
        theme,
      };
      // In Codex mode, send ONLY allowlisted Codex fields (never echo masked apiKey, old URL, or temperature!)
      const saved = await api.saveSettings(
        isCodexMode
          ? {
              ...commonPatch,
              ai: {
                transport: 'codex-app-server',
                codex: {
                  source: codexSource,
                  model: codexModel,
                  effort: codexEffort,
                  consentAcknowledged: codexConsent,
                  defaultScope: codexDefaultScope,
                },
              } as AppSettings['ai'],
            }
          : {
              ...commonPatch,
              ai: {
                ...(settings?.ai || {
                  enabled: true,
                  providerName: 'OpenAI 兼容接口',
                  temperature: 0.4,
                  systemPrompt: '',
                }),
                transport: 'openai-compatible',
                baseUrl: baseUrl.trim(),
                model: model.trim(),
                apiKey,
              },
            }
      );
      onSaved(saved);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleCheckCodex = async (overrideSource?: CodexSourcePreference) => {
    const targetSource = overrideSource || codexSource;
    cancelPendingTest();
    const token = testTokenRef.current;
    const controller = new AbortController();
    testAbortRef.current = controller;
    setCodexChecking(true);
    setCodexProbeResult(null);
    try {
      const status = await api.getCodexStatus(targetSource, controller.signal);
      if (token !== testTokenRef.current) return;
      setCodexStatus(status);
    } catch (err) {
      if (token !== testTokenRef.current) return;
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setCodexStatus({
        ok: false,
        status: 'protocol_error',
        installed: true,
        sourcePreference: targetSource,
        source: null,
        sourceLabel: null,
        availableSources: null,
        fallbackNote: null,
        version: null,
        defaultModel: null,
        loggedIn: false,
        accountType: null,
        planType: null,
        routingOk: false,
        routingIssues: [],
        isolationOk: false,
        isolationIssues: [],
        models: [],
        rateLimits: null,
        rateLimitsError: null,
        checkedTurnStart: false,
        replyVerified: false,
        message: err instanceof Error ? err.message : '检查本机 Codex 失败',
      });
    } finally {
      if (token === testTokenRef.current) {
        testAbortRef.current = null;
        setCodexChecking(false);
      }
    }
  };

  const handleProbeCodexTurn = async () => {
    if (!codexStatus?.ok || savedModelMissing) return;
    cancelPendingTest();
    const token = testTokenRef.current;
    const controller = new AbortController();
    testAbortRef.current = controller;
    setCodexProbing(true);
    setCodexProbeResult(null);
    try {
      const res = await api.probeCodexTurn(
        { source: codexSource, model: codexModel, effort: codexEffort },
        controller.signal
      );
      if (token !== testTokenRef.current) return;
      if (res.ok) {
        setCodexProbeResult({
          ok: true,
          text: res.reply || '',
          sourceLabel: res.sourceLabel ?? null,
          version: res.version ?? null,
          requestedModel: res.requestedModel ?? (codexModel || null),
          reportedModel: res.reportedModel ?? null,
          requestedEffort: res.requestedEffort ?? (codexEffort || null),
          reportedEffort: res.reportedEffort ?? null,
          fallbackNote: res.fallbackNote ?? null,
          replyVerified: Boolean(res.replyVerified),
        });
      } else {
        setCodexProbeResult({ ok: false, text: res.error || '实际试问失败' });
      }
    } catch (err) {
      if (token !== testTokenRef.current) return;
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setCodexProbeResult({
        ok: false,
        text: err instanceof Error ? err.message : '实际试问失败',
      });
    } finally {
      if (token === testTokenRef.current) {
        testAbortRef.current = null;
        setCodexProbing(false);
      }
    }
  };

  const handleTest = async () => {
    cancelPendingTest();
    const token = testTokenRef.current;
    const controller = new AbortController();
    testAbortRef.current = controller;
    setTesting(true);
    setTestResult(null);
    try {
      const res = await api.testAiConnection({ baseUrl, model, apiKey }, controller.signal);
      if (token !== testTokenRef.current) return;
      if (res.ok) {
        setTestResult({ ok: true, text: `测试通过 (${res.model || model})：${res.reply || ''}` });
      } else {
        setTestResult({
          ok: false,
          text: res.error || '连接测试失败',
          suggestedModel: res.suggestedModel,
        });
      }
    } catch (err) {
      if (token !== testTokenRef.current) return;
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setTestResult({ ok: false, text: err instanceof Error ? err.message : '连接测试失败' });
    } finally {
      if (token === testTokenRef.current) {
        testAbortRef.current = null;
        setTesting(false);
      }
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4" onClick={onClose}>
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSave}
        className="w-full max-w-lg rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-5 shadow-2xl space-y-5 max-h-[88vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold">个人知识库设置</h3>
          <button type="button" onClick={onClose} className="p-1 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* General */}
        <div className="space-y-3 text-xs">
          <div className="font-semibold text-[var(--text-muted)] uppercase tracking-wider text-[11px]">
            基础个性化
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-medium text-[var(--text-secondary)] mb-1">知识库名称</label>
              <input
                value={kbName}
                onChange={(e) => setKbName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] focus:outline-none focus:border-[var(--accent)]"
              />
            </div>
            <div>
              <label className="block font-medium text-[var(--text-secondary)] mb-1">悬赏令船长称号</label>
              <input
                value={captainName}
                onChange={(e) => setCaptainName(e.target.value)}
                placeholder="例如：你的名字"
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] focus:outline-none focus:border-[var(--accent)]"
              />
            </div>
            <div>
              <label className="block font-medium text-[var(--text-secondary)] mb-1">航海主题</label>
              <select
                value={theme}
                onChange={(e) => setTheme(e.target.value as ThemeMode)}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] focus:outline-none"
              >
                <option value="system">跟随系统</option>
                <option value="light">东海航海图（浅色）</option>
                <option value="dark">新世界暗夜（深色）</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block font-medium text-[var(--text-secondary)] mb-1">副标题 / 个人签名</label>
            <input
              value={kbSubtitle}
              onChange={(e) => setKbSubtitle(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div>
              <label className="block font-medium text-[var(--text-secondary)] mb-1.5">悬赏令船长头像</label>
              <div className="flex gap-1.5 overflow-x-auto pb-1">
                {ONE_PIECE_CHARACTERS.slice(0, 14).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCaptainAvatar(c.id)}
                    title={c.name}
                    className={`rounded-full p-0.5 shrink-0 cursor-pointer border-2 transition-all ${
                      captainAvatar === c.id ? 'border-red-600 scale-105' : 'border-transparent hover:border-amber-500/60'
                    }`}
                  >
                    <CharacterAvatar character={c} size="sm" ring={false} />
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block font-medium text-[var(--text-secondary)] mb-1.5">AI 副船长头像</label>
              <div className="flex gap-1.5 overflow-x-auto pb-1">
                {ONE_PIECE_CHARACTERS.filter((c) =>
                  ['robin', 'chopper', 'nami', 'vegapunk', 'rayleigh', 'law', 'shanks', 'franky', 'jinbe', 'brook', 'luffy', 'zoro'].includes(c.id)
                ).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setAiAvatar(c.id)}
                    title={c.name}
                    className={`rounded-full p-0.5 shrink-0 cursor-pointer border-2 transition-all ${
                      aiAvatar === c.id ? 'border-violet-600 scale-105' : 'border-transparent hover:border-amber-500/60'
                    }`}
                  >
                    <CharacterAvatar character={c} size="sm" ring={false} />
                  </button>
                ))}
              </div>
            </div>
          </div>
          <p className="text-[10.5px] text-[var(--text-muted)]">
            想从全部 {ONE_PIECE_CHARACTERS.length}+ 位海贼王人物里挑选？点击左侧栏的「海贼图鉴」即可自由更换。
          </p>
        </div>

        {/* AI Settings */}
        <div className="space-y-3 text-xs pt-3 border-t border-[var(--border-subtle)]">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[var(--text-muted)] uppercase tracking-wider text-[11px]">
              {isCodexMode ? 'AI 助手配置（ChatGPT 会员 · 本机 Codex）' : 'AI 助手配置（OpenAI 兼容接口）'}
            </span>
            <span className="text-[11px] text-[var(--text-muted)]">仅保存于本地 data/settings.json</span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => {
                cancelPendingTest();
                setTestResult(null);
                setCodexProbeResult(null);
                setTransport('codex-app-server');
              }}
              className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                isCodexMode
                  ? 'border-emerald-600 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-sidebar)] hover:border-emerald-500'
              }`}
            >
              ChatGPT 会员（本机 Codex）
            </button>
            {AI_PRESETS.map((p) => {
              const isSelected = !isCodexMode && baseUrl.trim().replace(/\/+$/, '') === p.baseUrl;
              return (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => {
                    cancelPendingTest();
                    setTestResult(null);
                    setCodexProbeResult(null);
                    setTransport('openai-compatible');
                    setBaseUrl(p.baseUrl);
                    setModel(p.model);
                  }}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                    isSelected
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-sidebar)] hover:border-[var(--accent)]'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          {isCodexMode ? (
            <div className="space-y-3 rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3">
              <div className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
                通过本机已登录 ChatGPT 账号的官方 <strong>Codex App Server</strong> 发起问答，<strong>无需填写 API Key 或 Base URL</strong>；不会自动切换至 API 计费、其他服务商或购买额外点数。是否产生额外消耗取决于你的账户设置与工作区策略。
              </div>

              <div>
                <label className="block font-medium text-[var(--text-secondary)] mb-1">启动来源（官方可信发现）</label>
                <select
                  value={codexSource}
                  onChange={(e) => {
                    const next = e.target.value as CodexSourcePreference;
                    cancelPendingTest();
                    setCodexSource(next);
                    setCodexStatus(null);
                    setCodexProbeResult(null);
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] focus:outline-none"
                >
                  <option value="auto">自动（优先桌面版，校验通过为准）</option>
                  <option value="desktop">桌面版（Windows 应用包）</option>
                  <option value="npm">npm 版（全局 CLI）</option>
                </select>
                <p className="text-[10.5px] text-[var(--text-muted)] mt-1">
                  切换来源后请点击「检查连接 / 刷新模型」重新读取该来源的模型与档位；显式选择失败时不会静默切换来源。
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={codexChecking || codexProbing}
                  onClick={() => void handleCheckCodex()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:border-emerald-500 font-medium cursor-pointer disabled:opacity-45"
                >
                  {codexChecking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />}
                  <span>检查连接 / 刷新模型</span>
                </button>

                <button
                  type="button"
                  disabled={!codexStatus?.ok || savedModelMissing || codexChecking || codexProbing}
                  onClick={() => void handleProbeCodexTurn()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200 hover:bg-amber-500/20 font-medium cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  title="仅发送合成短句，不附带任何真实笔记，可能消耗会员额度"
                >
                  {codexProbing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                  <span>实际试问（可能消耗额度）</span>
                </button>
              </div>

              <p className="text-[10.5px] text-[var(--text-muted)]">
                「检查连接 / 刷新模型」仅执行握手、登录类型、路由隔离与分页模型读取（0 次 turn/start）；「实际试问」仅发送合成短句「请仅回复：连接成功」，不附带任何笔记。
              </p>

              {codexStatus && (
                <div
                  className={`rounded-lg border px-3 py-2 text-[11px] space-y-1.5 ${
                    (CODEX_STATUS_LABELS[codexStatus.status] || CODEX_STATUS_LABELS.protocol_error).tone
                  }`}
                >
                  <div className="font-semibold flex flex-wrap items-center justify-between gap-2">
                    <span>{(CODEX_STATUS_LABELS[codexStatus.status] || CODEX_STATUS_LABELS.protocol_error).label}</span>
                    <span className="opacity-85 font-normal">
                      {codexStatus.sourceLabel ? `实际来源：${codexStatus.sourceLabel}` : '实际来源：无'}
                      {codexStatus.version ? ` · codex ${codexStatus.version}` : ''}
                    </span>
                  </div>
                  <div className="leading-relaxed break-words">{codexStatus.message}</div>
                  {codexStatus.fallbackNote && (
                    <div className="rounded border border-amber-500/35 bg-amber-500/10 px-2 py-1 text-amber-800 dark:text-amber-200">
                      自动回退说明：{codexStatus.fallbackNote}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-1.5 text-[10.5px]">
                    <span className="px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/10">
                      连接：{codexStatus.ok ? '已就绪' : '未就绪'}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/10">
                      模型列表：{codexStatus.models.length > 0 ? `可见 ${codexStatus.models.length} 个` : '暂无'}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/10">
                      真实回复：{codexProbeResult?.ok && codexProbeResult.replyVerified ? '已验证成功' : '尚未验证'}
                    </span>
                    {codexStatus.defaultModel && (
                      <span className="px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/10">
                        默认模型：{codexStatus.defaultModel}
                      </span>
                    )}
                  </div>
                  {codexStatus.availableSources && (
                    <div className="pt-1 border-t border-current/15 space-y-0.5 text-[10.5px] opacity-90">
                      <div>
                        桌面版：{codexStatus.availableSources.desktop.available
                          ? `可用${codexStatus.availableSources.desktop.packageVersion ? `（应用包 ${codexStatus.availableSources.desktop.packageVersion}）` : ''}`
                          : `不可用（${codexStatus.availableSources.desktop.reason || '未检测到'}）`}
                      </div>
                      <div>
                        npm 版：{codexStatus.availableSources.npm.available
                          ? '可用'
                          : `不可用（${codexStatus.availableSources.npm.reason || '未检测到'}）`}
                      </div>
                    </div>
                  )}
                  {codexStatus.loggedIn && codexStatus.planType && (
                    <div className="opacity-85">套餐类型：{codexStatus.planType}（不展示邮箱或账户 ID）</div>
                  )}
                  {(codexStatus.status === 'not_logged_in' || codexStatus.status === 'api_key_login') && (
                    <div className="opacity-90">
                      请在终端运行 <code>codex login</code> 并选择 ChatGPT 登录；切换会影响本机共享登录状态。
                    </div>
                  )}
                </div>
              )}

              {codexProbeResult && (
                <div
                  className={`rounded-lg border px-3 py-2 text-[11px] leading-relaxed break-words space-y-1 ${
                    codexProbeResult.ok
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-200'
                      : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
                  }`}
                >
                  {codexProbeResult.ok ? (
                    <>
                      <div className="font-semibold">
                        {codexProbeResult.replyVerified ? '真实回复已验证成功' : '试问已中断'}
                      </div>
                      <div>回复：{codexProbeResult.text}</div>
                      <div className="text-[10.5px] opacity-90 flex flex-wrap gap-x-3 gap-y-0.5">
                        <span>来源：{codexProbeResult.sourceLabel || '未知'}{codexProbeResult.version ? ` (${codexProbeResult.version})` : ''}</span>
                        <span>请求模型：{codexProbeResult.requestedModel || '默认'}</span>
                        <span>协议返回模型：{codexProbeResult.reportedModel || '服务端未单独返回'}</span>
                        {(codexProbeResult.requestedEffort || codexProbeResult.reportedEffort) && (
                          <span>
                            档位：{codexProbeResult.requestedEffort || '默认'} / {codexProbeResult.reportedEffort || '服务端未单独返回'}
                          </span>
                        )}
                      </div>
                      {codexProbeResult.fallbackNote && (
                        <div className="text-[10.5px] opacity-90">自动回退说明：{codexProbeResult.fallbackNote}</div>
                      )}
                    </>
                  ) : (
                    <div>{codexProbeResult.text}</div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-[var(--text-secondary)] mb-1">模型（来自账号实时列表）</label>
                  <select
                    value={codexModel}
                    onChange={(e) => {
                      cancelPendingTest();
                      setCodexProbeResult(null);
                      setCodexModel(e.target.value);
                      setCodexEffort('');
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] focus:outline-none"
                  >
                    <option value="">跟随 Codex 默认模型</option>
                    {savedModelMissing && (
                      <option value={codexModel}>{codexModel}（当前不可用，请重选）</option>
                    )}
                    {codexModels.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.displayName || m.id}{m.isDefault ? '（默认）' : ''}
                      </option>
                    ))}
                  </select>
                  {savedModelMissing && (
                    <p className="text-[10.5px] text-rose-600 dark:text-rose-400 mt-1">
                      之前保存的模型不在当前可用列表中，请重新选择（不会自动降级）。
                    </p>
                  )}
                </div>
                <div>
                  <label className="block font-medium text-[var(--text-secondary)] mb-1">推理强度</label>
                  <select
                    value={codexEffort}
                    onChange={(e) => {
                      cancelPendingTest();
                      setCodexProbeResult(null);
                      setCodexEffort(e.target.value);
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] focus:outline-none"
                  >
                    <option value="">跟随模型默认档位{selectedCodexModelObj?.defaultReasoningEffort ? `（${selectedCodexModelObj.defaultReasoningEffort}）` : ''}</option>
                    {supportedEfforts.map((opt) => (
                      <option key={opt.reasoningEffort} value={opt.reasoningEffort}>
                        {opt.reasoningEffort}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {codexStatus?.rateLimits ? (
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 text-[11px] space-y-1">
                  <div className="font-medium text-[var(--text-secondary)]">当前用量快照（按服务端原字段展示，不推算剩余次数）</div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-[var(--text-muted)]">
                    <span>
                      普通套餐用量：{codexStatus.rateLimits.ordinaryUsageAllowed === true ? '允许' : codexStatus.rateLimits.ordinaryUsageAllowed === false ? '已受限' : '未知'}
                    </span>
                    {codexStatus.rateLimits.primary && (
                      <span>
                        主窗口（{codexStatus.rateLimits.primary.windowDurationMins ? `${Math.round(codexStatus.rateLimits.primary.windowDurationMins / 60)}h` : '未知'}）：已用 {codexStatus.rateLimits.primary.usedPercent ?? '未知'}%，重置 {formatResetTime(codexStatus.rateLimits.primary.resetsAt)}
                      </span>
                    )}
                    {codexStatus.rateLimits.secondary && (
                      <span>
                        次窗口（{codexStatus.rateLimits.secondary.windowDurationMins ? `${Math.round(codexStatus.rateLimits.secondary.windowDurationMins / 1440)}d` : '未知'}）：已用 {codexStatus.rateLimits.secondary.usedPercent ?? '未知'}%，重置 {formatResetTime(codexStatus.rateLimits.secondary.resetsAt)}
                      </span>
                    )}
                    <span>
                      额外点数：{codexStatus.rateLimits.credits ? (codexStatus.rateLimits.credits.hasCredits ? '已启用/有余额' : '未启用/无余额') : '未知'}
                    </span>
                  </div>
                </div>
              ) : codexStatus?.rateLimitsError ? (
                <div className="text-[10.5px] text-[var(--text-muted)]">
                  用量信息当前未知（{codexStatus.rateLimitsError}）
                </div>
              ) : null}

              <div className="space-y-2 pt-1 border-t border-[var(--border-subtle)]/70">
                <div>
                  <label className="block font-medium text-[var(--text-secondary)] mb-1">默认笔记附带范围</label>
                  <select
                    value={codexDefaultScope}
                    onChange={(e) => setCodexDefaultScope(e.target.value as CodexDefaultScope)}
                    className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] focus:outline-none"
                  >
                    <option value="none">不附带笔记（推荐默认）</option>
                    <option value="note">仅当前打开的笔记</option>
                    <option value="selected">仅手动指定的笔记（最多 5 篇）</option>
                  </select>
                </div>
                <label className="flex items-start gap-2 text-[11px] text-[var(--text-secondary)] cursor-pointer leading-relaxed">
                  <input
                    type="checkbox"
                    checked={codexConsent}
                    onChange={(e) => setCodexConsent(e.target.checked)}
                    className="mt-0.5 accent-emerald-600"
                  />
                  <span>
                    我已了解：使用本模式提问时，问题、必要对话片段及<strong>我明确选择附带的笔记摘录</strong>会通过本机 Codex 发送至 OpenAI（默认不自动扩大范围，不发送路径、附件或密钥）。
                  </span>
                </label>
              </div>
            </div>
          ) : (
            <>
              {baseUrl.toLowerCase().includes('generativelanguage.googleapis.com') && (
                <div className="rounded-xl border border-blue-500/25 bg-blue-500/5 p-2.5 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium text-blue-600 dark:text-blue-400">
                      Gemini 可选模型快捷切换
                    </span>
                    <a
                      href="https://aistudio.google.com/apikey"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[var(--accent)] hover:underline"
                    >
                      获取 Gemini API Key ↗
                    </a>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {GEMINI_MODEL_CHIPS.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => {
                          cancelPendingTest();
                          setTestResult(null);
                          setModel(m);
                        }}
                        className={`px-2 py-0.5 rounded-md text-[11px] border cursor-pointer ${
                          model === m
                            ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-app)] text-[var(--text-secondary)] hover:border-[var(--accent)]'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-[var(--text-secondary)] mb-1">API Base URL</label>
                  <input
                    value={baseUrl}
                    onChange={(e) => {
                      cancelPendingTest();
                      setTestResult(null);
                      setBaseUrl(e.target.value);
                    }}
                    placeholder="https://generativelanguage.googleapis.com/v1beta/openai"
                    className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[var(--text-secondary)] mb-1">模型名称 (Model)</label>
                  <input
                    value={model}
                    onChange={(e) => {
                      cancelPendingTest();
                      setTestResult(null);
                      setModel(e.target.value);
                    }}
                    placeholder="gemini-3.5-flash-lite / gpt-4o-mini / deepseek-chat"
                    className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-[var(--text-secondary)] mb-1">
                  API Key {settings?.ai.hasApiKey && <span className="text-emerald-500">（当前已配置 {settings.ai.apiKeyPreview}）</span>}
                </label>
                <input
                  type="password"
                  value={apiKey}
                  onChange={(e) => {
                    cancelPendingTest();
                    setTestResult(null);
                    setApiKey(e.target.value);
                  }}
                  placeholder="AIza... 或 AQ.A... 或 sk-...（使用本地 Ollama 可留空）"
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] focus:outline-none focus:border-[var(--accent)]"
                />
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  disabled={testing}
                  onClick={() => void handleTest()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />}
                  <span>测试连通性</span>
                </button>
                {testResult && (
                  <div
                    className={`rounded-xl px-3 py-2 text-[11px] leading-relaxed break-words border space-y-2 ${
                      testResult.ok
                        ? 'bg-emerald-500/8 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
                        : 'bg-rose-500/8 border-rose-500/25 text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    <div>{testResult.text}</div>
                    {!testResult.ok && testResult.suggestedModel && (
                      <button
                        type="button"
                        onClick={() => {
                          cancelPendingTest();
                          setModel(testResult.suggestedModel!);
                          setTestResult({
                            ok: true,
                            text: `已切换到 ${testResult.suggestedModel}（刚才已实测可用），点击「保存设置」生效。`,
                          });
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--accent)] text-white text-[11px] font-medium hover:opacity-90 cursor-pointer"
                      >
                        一键切换为 {testResult.suggestedModel}
                      </button>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
          <button type="button" onClick={onClose} className="px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] text-xs cursor-pointer">
            取消
          </button>
          <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl bg-[var(--accent)] text-white text-xs font-medium cursor-pointer">
            {saving ? '保存中...' : '保存设置'}
          </button>
        </div>
      </form>
    </div>
  );
};

/* -------------------- Trash Modal -------------------- */
export const TrashModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onRestored: (note: NoteDetail) => void;
  onRestoredFile?: (file: WorkFileItem) => void;
  onChanged: () => void;
}> = ({ open, onClose, onRestored, onRestoredFile, onChanged }) => {
  const [items, setItems] = useState<TrashItem[]>([]);
  const [loading, setLoading] = useState(false);

  const loadTrash = async () => {
    setLoading(true);
    try {
      const res = await api.listTrash();
      setItems(res.items);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) void loadTrash();
  }, [open]);

  if (!open) return null;

  const handleRestore = async (trashId: string) => {
    const res = await api.restoreTrash(trashId);
    await loadTrash();
    onChanged();
    if (res.restoredType === 'file' && res.file) {
      onRestoredFile?.(res.file);
    } else if (res.note) {
      onRestored(res.note);
    }
    onClose();
  };

  const handleDeleteForever = async (trashId: string) => {
    await api.deleteTrashItem(trashId);
    await loadTrash();
    onChanged();
  };

  const handleEmptyAll = async () => {
    await api.deleteTrashItem();
    await loadTrash();
    onChanged();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4" onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-5 shadow-2xl space-y-4 max-h-[80vh] flex flex-col"
      >
        <div className="flex items-center justify-between shrink-0">
          <h3 className="text-base font-semibold flex items-center gap-2">
            <Trash2 className="w-4 h-4 text-rose-500" />
            <span>回收站 ({items.length})</span>
          </h3>
          <div className="flex items-center gap-2">
            {items.length > 0 && (
              <button
                type="button"
                onClick={() => void handleEmptyAll()}
                className="px-2.5 py-1 rounded-lg text-xs text-rose-500 hover:bg-rose-500/10 cursor-pointer"
              >
                清空回收站
              </button>
            )}
            <button type="button" onClick={onClose} className="p-1 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto space-y-2 text-xs">
          {loading ? (
            <div className="py-10 flex justify-center text-[var(--text-muted)]">
              <Loader2 className="w-5 h-5 animate-spin" />
            </div>
          ) : items.length === 0 ? (
            <div className="py-12 text-center text-[var(--text-muted)]">
              回收站是空的。删除的笔记会先暂存在这里，支持随时恢复。
            </div>
          ) : (
            items.map((item) => (
              <div
                key={item.trashId}
                className="p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] flex items-start justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="font-medium text-sm text-[var(--text-primary)] truncate">
                    {item.title}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] mt-0.5 truncate">
                    原目录：{item.folder || '根目录'} · 删除于 {item.deletedAt.slice(0, 16).replace('T', ' ')}
                  </div>
                  {item.excerpt && (
                    <p className="text-[11px] text-[var(--text-secondary)] mt-1 line-clamp-1">
                      {item.excerpt}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleRestore(item.trashId)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] font-medium cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>恢复</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteForever(item.trashId)}
                    title="彻底删除"
                    className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

/* -------------------- Create Custom Space / Client Modal -------------------- */
const SPACE_COLORS = ['#2563eb', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#06b6d4'];
const SPACE_ICONS = [
  { id: 'code', label: '💻 技术开发' },
  { id: 'briefcase', label: '💼 工作项目' },
  { id: 'book', label: '📖 阅读学习' },
  { id: 'sparkles', label: '✨ 灵感创作' },
  { id: 'folder', label: '📁 通用空间' },
];

export const CreateSpaceModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onCreateSpace: (space: CustomSpace, openInNewWindow: boolean) => Promise<void>;
}> = ({ open, onClose, onCreateSpace }) => {
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('code');
  const [color, setColor] = useState('#2563eb');
  const [openWindow, setOpenWindow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setName('');
      setIcon('code');
      setColor('#2563eb');
      setOpenWindow(false);
      setError('');
    }
  }, [open]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = name.trim();
    if (!clean) {
      setError('请输入空间名称');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const folderName = `10-Space-${clean.replace(/[<>:"/\\|?*]/g, '-')}`;
      await api.createFolder(folderName);
      const space: CustomSpace = {
        id: `space-${Date.now()}`,
        name: clean,
        icon,
        color,
        folders: [folderName],
      };
      await onCreateSpace(space, openWindow);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建空间失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4" onClick={onClose}>
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-5 shadow-2xl space-y-4"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[var(--accent)]" />
            <span>新建专属空间 / 独立客户端</span>
          </h3>
          <button type="button" onClick={onClose} className="p-1 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3 text-xs">
          <p className="text-[var(--text-muted)]">
            每个空间拥有独立目录与界面视图，切换后完全屏蔽其他空间内容，还可作为独立客户端窗口运行。
          </p>

          <div>
            <label className="block font-medium text-[var(--text-secondary)] mb-1">空间名称</label>
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如：技术开发 / 考研复习 / 工作日志"
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-[var(--text-secondary)] mb-1">图标风格</label>
              <select
                value={icon}
                onChange={(e) => setIcon(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] focus:outline-none"
              >
                {SPACE_ICONS.map((ic) => (
                  <option key={ic.id} value={ic.id}>
                    {ic.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-[var(--text-secondary)] mb-1">标识颜色</label>
              <div className="flex items-center gap-2 h-9">
                {SPACE_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    style={{ backgroundColor: c }}
                    className={`w-5 h-5 rounded-full cursor-pointer transition-transform ${
                      color === c ? 'scale-125 ring-2 ring-offset-2 ring-[var(--text-primary)]' : ''
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>

          <label className="flex items-center gap-2 pt-1 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={openWindow}
              onChange={(e) => setOpenWindow(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            <span className="text-[var(--text-secondary)]">创建后立即以独立桌面窗口打开此空间</span>
          </label>

          {error && <p className="text-rose-500">{error}</p>}
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] text-xs cursor-pointer">
            取消
          </button>
          <button type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-[var(--accent)] text-white text-xs font-medium cursor-pointer">
            {busy ? '创建中...' : '创建空间'}
          </button>
        </div>
      </form>
    </div>
  );
};

/* -------------------- Weekly Work Report Modal -------------------- */
export const WeeklyReportModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onSavedNote: (note: NoteDetail) => void;
  onToast: (msg: string) => void;
}> = ({ open, onClose, onSavedNote, onToast }) => {
  const [days, setDays] = useState(7);
  const [loading, setLoading] = useState(false);
  const [markdown, setMarkdown] = useState('');
  const [reportTitle, setReportTitle] = useState('');
  const [saving, setSaving] = useState(false);

  const generate = async (targetDays: number, useAi: boolean) => {
    setLoading(true);
    try {
      const res = await api.generateWeeklyReport({ days: targetDays, useAi });
      setMarkdown(res.markdown);
      setReportTitle(res.title);
      if (res.aiPolished) onToast('AI 副船长已完成周报润色');
      else if (res.aiError) onToast(res.aiError);
    } catch (err) {
      onToast(err instanceof Error ? err.message : '生成周报失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      void generate(7, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(markdown);
      onToast('周报全文已复制到剪贴板');
    } catch {
      onToast('请手动选中复制');
    }
  };

  const handleSaveAsNote = async () => {
    if (!markdown.trim()) return;
    setSaving(true);
    try {
      const today = new Date().toISOString().slice(0, 10);
      const created = await api.createNote({
        folder: '05-Daily-日记复盘',
        title: reportTitle || `航海周报-${today}`,
        content: `---\ntitle: "${(reportTitle || `航海周报-${today}`).replace(/"/g, '\\"')}"\ntype: daily\nstatus: growing\ntags:\n  - 周报\n  - 复盘\ncreated: "${today}"\nupdated: "${today}"\n---\n\n${markdown}\n`,
      });
      onSavedNote(created);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4" onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-5 shadow-2xl space-y-4 max-h-[86vh] flex flex-col"
      >
        <div className="flex items-center justify-between shrink-0">
          <h3 className="text-base font-bold">📜 一键生成航海工作周报</h3>
          <button type="button" onClick={onClose} className="p-1 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
          <div className="flex items-center gap-1.5">
            {[7, 14, 30].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => {
                  setDays(d);
                  void generate(d, false);
                }}
                className={`px-2.5 py-1 rounded-lg border cursor-pointer ${
                  days === d
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-sidebar)]'
                }`}
              >
                近 {d} 天
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => void generate(days, true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--gold-soft)] border border-amber-500/35 text-[var(--gold)] font-semibold cursor-pointer disabled:opacity-50"
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            <span>AI 润色为正式周报</span>
          </button>
        </div>

        <textarea
          value={markdown}
          onChange={(e) => setMarkdown(e.target.value)}
          className="flex-1 min-h-[300px] w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3.5 text-xs font-mono leading-relaxed focus:outline-none focus:border-[var(--accent)] resize-none"
        />

        <div className="flex justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] text-xs font-medium hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            复制全文
          </button>
          <button
            type="button"
            disabled={saving || !markdown.trim()}
            onClick={() => void handleSaveAsNote()}
            className="px-4 py-2 rounded-xl bg-[var(--accent)] text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            {saving ? '保存中...' : '保存为航海日志笔记'}
          </button>
        </div>
      </div>
    </div>
  );
};
