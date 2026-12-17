import React, { useEffect, useState } from 'react';
import { CheckCircle2, FolderPlus, Loader2, Upload, X } from 'lucide-react';
import type { AppSettings, NoteDetail, TemplateItem, ThemeMode } from '../types';
import { api } from '../api';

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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setTitle('');
      setFolder(defaultFolder || folders[0] || '');
      setTemplateId(defaultTemplateId || '');
      setError('');
    }
  }, [open, defaultFolder, defaultTemplateId, folders]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('请输入笔记标题');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const created = await api.createNote({
        title: title.trim(),
        folder,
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
          <h3 className="text-base font-semibold">新建笔记</h3>
          <button type="button" onClick={onClose} className="p-1 rounded-md hover:bg-[var(--bg-hover)] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3 text-xs">
          <div>
            <label className="block font-medium text-[var(--text-secondary)] mb-1">笔记标题</label>
            <input
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：系统思考学习笔记"
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div>
            <label className="block font-medium text-[var(--text-secondary)] mb-1">存放目录</label>
            <select
              value={folder}
              onChange={(e) => setFolder(e.target.value)}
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

          <div>
            <label className="block font-medium text-[var(--text-secondary)] mb-1">选用模板（可选）</label>
            <select
              value={templateId}
              onChange={(e) => setTemplateId(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] focus:outline-none"
            >
              <option value="">空白标准笔记</option>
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
  'gemini-4-hydrogen',
  'gemini-3.8-flash',
  'gemini-4-neon',
  'gemini-4-carbon',
];

export const SettingsModal: React.FC<{
  open: boolean;
  settings: AppSettings | null;
  onClose: () => void;
  onSaved: (next: AppSettings) => void;
}> = ({ open, settings, onClose, onSaved }) => {
  const [kbName, setKbName] = useState('知屿 · MindVault');
  const [kbSubtitle, setKbSubtitle] = useState('你的本地个人第二大脑');
  const [theme, setTheme] = useState<ThemeMode>('system');
  const [baseUrl, setBaseUrl] = useState('https://api.openai.com/v1');
  const [model, setModel] = useState('gpt-4o-mini');
  const [apiKey, setApiKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (open && settings) {
      setKbName(settings.kbName);
      setKbSubtitle(settings.kbSubtitle);
      setTheme(settings.theme);
      setBaseUrl(settings.ai.baseUrl);
      setModel(settings.ai.model);
      setApiKey(settings.ai.hasApiKey ? '••••••••' : '');
      setTestResult(null);
    }
  }, [open, settings]);

  if (!open) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const saved = await api.saveSettings({
        kbName: kbName.trim() || '知屿 · MindVault',
        kbSubtitle: kbSubtitle.trim(),
        theme,
        ai: {
          ...(settings?.ai || {
            enabled: true,
            providerName: 'OpenAI 兼容接口',
            temperature: 0.4,
            systemPrompt: '',
          }),
          baseUrl: baseUrl.trim(),
          model: model.trim(),
          apiKey,
        },
      });
      onSaved(saved);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await api.testAiConnection({ baseUrl, model, apiKey });
      setTestResult({ ok: true, text: `测试通过 (${res.model || model})：${res.reply}` });
    } catch (err) {
      setTestResult({ ok: false, text: err instanceof Error ? err.message : '连接测试失败' });
    } finally {
      setTesting(false);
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
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-[var(--text-secondary)] mb-1">知识库名称</label>
              <input
                value={kbName}
                onChange={(e) => setKbName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] focus:outline-none focus:border-[var(--accent)]"
              />
            </div>
            <div>
              <label className="block font-medium text-[var(--text-secondary)] mb-1">外观主题</label>
              <select
                value={theme}
                onChange={(e) => setTheme(e.target.value as ThemeMode)}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] focus:outline-none"
              >
                <option value="system">跟随系统</option>
                <option value="light">浅色极简模式</option>
                <option value="dark">深色专注模式</option>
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
        </div>

        {/* AI Settings */}
        <div className="space-y-3 text-xs pt-3 border-t border-[var(--border-subtle)]">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[var(--text-muted)] uppercase tracking-wider text-[11px]">
              AI 助手配置（OpenAI 兼容接口）
            </span>
            <span className="text-[11px] text-[var(--text-muted)]">仅保存于本地 data/settings.json</span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {AI_PRESETS.map((p) => {
              const isSelected = baseUrl.trim().replace(/\/+$/, '') === p.baseUrl;
              return (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => {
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
                    onClick={() => setModel(m)}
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
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://generativelanguage.googleapis.com/v1beta/openai"
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] focus:outline-none focus:border-[var(--accent)]"
              />
            </div>
            <div>
              <label className="block font-medium text-[var(--text-secondary)] mb-1">模型名称 (Model)</label>
              <input
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="gemini-4-hydrogen / gpt-4o-mini / deepseek-chat"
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
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="AIza... 或 sk-...（使用本地 Ollama 可留空）"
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
                className={`rounded-xl px-3 py-2 text-[11px] leading-relaxed break-words border ${
                  testResult.ok
                    ? 'bg-emerald-500/8 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
                    : 'bg-rose-500/8 border-rose-500/25 text-rose-600 dark:text-rose-400'
                }`}
              >
                {testResult.text}
              </div>
            )}
          </div>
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
