import type {
  AiSourceRef,
  AppSettings,
  CodexSourcePreference,
  CodexStatusResponse,
  GraphData,
  NoteDetail,
  NoteHistoryItem,
  SearchFileResult,
  SearchResult,
  TrashItem,
  VaultOverview,
  WeeklyReportResult,
  WorkFileItem,
} from './types';

export class ApiError extends Error {
  status: number;
  errorCode?: string;
  conflict?: boolean;
  deletedExternally?: boolean;
  diskHash?: string;
  diskContent?: string;
  diskFileToken?: string;
  diskNote?: NoteDetail;
  rescuePath?: string;
  stagedPath?: string;
  constructor(
    message: string,
    status: number,
    extra?: {
      errorCode?: string;
      conflict?: boolean;
      deletedExternally?: boolean;
      diskHash?: string;
      diskContent?: string;
      diskFileToken?: string;
      diskNote?: NoteDetail;
      rescuePath?: string;
      stagedPath?: string;
    }
  ) {
    super(message);
    this.status = status;
    this.errorCode = extra?.errorCode;
    this.conflict = extra?.conflict;
    this.deletedExternally = extra?.deletedExternally;
    this.diskHash = extra?.diskHash;
    this.diskContent = extra?.diskContent;
    this.diskFileToken = extra?.diskFileToken;
    this.diskNote = extra?.diskNote;
    this.rescuePath = extra?.rescuePath;
    this.stagedPath = extra?.stagedPath;
  }
}

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      headers: {
        'Content-Type': 'application/json',
        ...(options?.headers || {}),
      },
      ...options,
    });
  } catch (err) {
    if (err instanceof TypeError && /failed to fetch/i.test(err.message)) {
      throw new Error(
        '无法连接到本地知识库服务（服务可能已停止）。请双击项目根目录的「一键启动知识库.bat」重新启动后再试。'
      );
    }
    throw err;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(data.error || `请求失败 (${res.status})`, res.status, {
      errorCode: data.errorCode,
      conflict: data.conflict,
      deletedExternally: data.deletedExternally,
      diskHash: data.diskHash,
      diskContent: data.diskContent,
      diskFileToken: data.diskFileToken,
      diskNote: data.diskNote,
      rescuePath: data.rescuePath,
      stagedPath: data.stagedPath,
    });
  }
  return data as T;
}

export const api = {
  getHealth: () =>
    requestJson<{ ok: boolean; vaultDir: string; vaultKey: string; noteCount: number; timestamp: string }>(
      '/api/health'
    ),

  getOverview: () => requestJson<VaultOverview>('/api/vault/overview'),

  reindexVault: () => requestJson<VaultOverview>('/api/vault/reindex', { method: 'POST' }),

  getNote: (id: string) =>
    requestJson<NoteDetail>(`/api/notes/get?id=${encodeURIComponent(id)}`),

  createNote: (payload: {
    folder?: string;
    title: string;
    content?: string;
    templateId?: string;
    frontmatter?: Record<string, unknown>;
  }) =>
    requestJson<NoteDetail>('/api/notes', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateNote: (payload: {
    id: string;
    rawContent?: string;
    frontmatter?: Record<string, unknown>;
    body?: string;
    expectedHash: string;
  }) =>
    requestJson<NoteDetail>('/api/notes', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  patchNoteMetadata: (payload: {
    id: string;
    patch: Record<string, unknown>;
    expectedHash?: string;
    expectedFields?: Record<string, unknown>;
    expectedDocToken?: string;
  }) =>
    requestJson<NoteDetail>('/api/notes/metadata', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  renameNote: (payload: { id: string; newTitle?: string; newFolder?: string; expectedHash?: string }) =>
    requestJson<{ note: NoteDetail; updatedLinksCount: number }>('/api/notes/rename', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteNote: (id: string, permanent = false, expectedHash?: string) =>
    requestJson<{ deletedId: string; trashed: boolean; trashId?: string }>(
      `/api/notes?id=${encodeURIComponent(id)}${permanent ? '&permanent=true' : ''}${expectedHash ? `&expectedHash=${encodeURIComponent(expectedHash)}` : ''}`,
      { method: 'DELETE' }
    ),

  duplicateNote: (id: string) =>
    requestJson<NoteDetail>('/api/notes/duplicate', {
      method: 'POST',
      body: JSON.stringify({ id }),
    }),

  linkMention: (sourceId: string, targetTitle: string) =>
    requestJson<{ updated: boolean; sourceId: string }>('/api/notes/link-mention', {
      method: 'POST',
      body: JSON.stringify({ sourceId, targetTitle }),
    }),

  promoteIssueToSkill: (issueId: string) =>
    requestJson<{ skillNote: NoteDetail }>('/api/issues/promote-skill', {
      method: 'POST',
      body: JSON.stringify({ issueId }),
    }),

  generateWeeklyReport: (payload: { days?: number; useAi?: boolean }) =>
    requestJson<WeeklyReportResult>('/api/reports/weekly', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listTrash: () => requestJson<{ items: TrashItem[] }>('/api/trash'),

  restoreTrash: (trashId: string) =>
    requestJson<{ restoredType?: 'note' | 'file'; note?: NoteDetail; file?: WorkFileItem }>(
      '/api/trash/restore',
      {
        method: 'POST',
        body: JSON.stringify({ trashId }),
      }
    ),

  deleteTrashItem: (trashId?: string) =>
    requestJson<{ deletedTrashId?: string; cleared?: number }>(
      trashId ? `/api/trash?trashId=${encodeURIComponent(trashId)}` : '/api/trash',
      { method: 'DELETE' }
    ),

  ensureDailyNote: (date?: string) =>
    requestJson<{ note: NoteDetail; created: boolean }>('/api/notes/daily', {
      method: 'POST',
      body: JSON.stringify({ date }),
    }),

  toggleTodo: (payload: {
    noteId: string;
    line: number;
    done?: boolean;
    expectedHash: string;
    expectedText?: string;
    expectedDone?: boolean;
  }) =>
    requestJson<{ noteId: string; line: number; done: boolean }>('/api/todos/toggle', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  addTodo: (payload: { text: string; folder?: string; noteId?: string }) =>
    requestJson<{ noteId: string; text: string }>('/api/todos/add', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  createFolder: (folderPath: string) =>
    requestJson<{ folder: string; folders: string[] }>('/api/folders', {
      method: 'POST',
      body: JSON.stringify({ folderPath }),
    }),

  renameFolder: (folderPath: string, newName: string) =>
    requestJson<{ oldFolder: string; newFolder: string; folders: string[] }>('/api/folders/rename', {
      method: 'POST',
      body: JSON.stringify({ folderPath, newName }),
    }),

  deleteFolder: (folderPath: string, force = false) =>
    requestJson<{ deletedFolder: string; trashedNotes?: number; folders: string[] }>(
      `/api/folders?folderPath=${encodeURIComponent(folderPath)}${force ? '&force=true' : ''}`,
      { method: 'DELETE' }
    ),

  revealInExplorer: (relPath: string, selectFile = false) =>
    requestJson<{ ok: boolean; path: string }>('/api/fs/reveal', {
      method: 'POST',
      body: JSON.stringify({ path: relPath, selectFile }),
    }),

  openWithDefaultApp: (relPath: string) =>
    requestJson<{ ok: boolean }>('/api/fs/open', {
      method: 'POST',
      body: JSON.stringify({ path: relPath }),
    }),

  uploadWorkFiles: async (files: FileList | File[], folder: string) => {
    const form = new FormData();
    form.append('folder', folder);
    Array.from(files).forEach((f) => form.append('files', f));
    const res = await fetch(`/api/files/upload?folder=${encodeURIComponent(folder)}`, {
      method: 'POST',
      body: form,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || '上传文件失败');
    return data as { uploadedCount: number; files: WorkFileItem[] };
  },

  createTextFile: (payload: { folder: string; fileName: string; content?: string }) =>
    requestJson<WorkFileItem>('/api/files/create', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  readTextFile: (id: string) =>
    requestJson<WorkFileItem & { content: string; rawHash?: string; fileToken?: string }>(
      `/api/files/text?id=${encodeURIComponent(id)}`
    ),

  saveTextFile: (id: string, content: string, expectedHash?: string, expectedFileToken?: string) =>
    requestJson<WorkFileItem & { content: string; rawHash?: string; fileToken?: string }>('/api/files/text', {
      method: 'PUT',
      body: JSON.stringify({ id, content, expectedHash, expectedFileToken }),
    }),

  getDocxHtml: (id: string) =>
    requestJson<{ id: string; fileName: string; html: string; messages: unknown[] }>(
      `/api/files/docx-html?id=${encodeURIComponent(id)}`
    ),

  renameFile: (payload: { id: string; newName?: string; newFolder?: string }) =>
    requestJson<WorkFileItem>('/api/files/rename', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteFile: (id: string, permanent = false) =>
    requestJson<{ deletedId: string; trashed: boolean; trashId?: string }>(
      `/api/files?id=${encodeURIComponent(id)}${permanent ? '&permanent=true' : ''}`,
      { method: 'DELETE' }
    ),

  search: (params: {
    q?: string;
    tag?: string;
    folder?: string;
    status?: string;
    type?: string;
    project?: string;
    verifiedStatus?: string;
    includeArchived?: boolean;
  }) => {
    const qs = new URLSearchParams();
    if (params.q) qs.set('q', params.q);
    if (params.tag) qs.set('tag', params.tag);
    if (params.folder) qs.set('folder', params.folder);
    if (params.status) qs.set('status', params.status);
    if (params.type) qs.set('type', params.type);
    if (params.project) qs.set('project', params.project);
    if (params.verifiedStatus) qs.set('verifiedStatus', params.verifiedStatus);
    if (params.includeArchived) qs.set('includeArchived', 'true');
    return requestJson<{
      results: SearchResult[];
      fileResults?: SearchFileResult[];
      total: number;
    }>(`/api/search?${qs.toString()}`);
  },

  listNoteHistory: (id: string) =>
    requestJson<{ items: NoteHistoryItem[] }>(`/api/notes/history?id=${encodeURIComponent(id)}`),

  getNoteHistoryContent: (id: string, versionId: string) =>
    requestJson<NoteHistoryItem & { content: string }>(
      `/api/notes/history/content?id=${encodeURIComponent(id)}&versionId=${encodeURIComponent(versionId)}`
    ),

  restoreNoteHistory: (id: string, versionId: string, expectedHash: string) =>
    requestJson<{ note: NoteDetail }>('/api/notes/history/restore', {
      method: 'POST',
      body: JSON.stringify({ id, versionId, expectedHash }),
    }),

  inspectBackup: async (file: File) => {
    const form = new FormData();
    form.append('backup', file);
    const res = await fetch('/api/backup/inspect', { method: 'POST', body: form });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || '备份包校验失败');
    return data as {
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
    };
  },

  restoreBackup: async (file: File, replaceAll = false) => {
    const form = new FormData();
    form.append('backup', file);
    form.append('replaceAll', String(replaceAll));
    const res = await fetch('/api/backup/restore', { method: 'POST', body: form });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || '恢复失败');
    return data as {
      ok: boolean;
      committed?: boolean;
      rolledBack?: boolean;
      cleanupWarning?: string | null;
      tempDir?: string | null;
      noteCount: number;
      fileCount: number;
      historyCount: number;
      restoredSettings: boolean;
      safetyBackupDir: string | null;
    };
  },

  getGraph: () => requestJson<GraphData>('/api/graph'),

  uploadAsset: async (file: File): Promise<{ filename: string; url: string }> => {
    const form = new FormData();
    form.append('file', file);
    const res = await fetch('/api/assets', { method: 'POST', body: form });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || '上传失败');
    return data;
  },

  importMarkdownFiles: async (files: FileList | File[], folder: string) => {
    const form = new FormData();
    form.append('folder', folder);
    Array.from(files).forEach((f) => form.append('files', f));
    const res = await fetch('/api/import', { method: 'POST', body: form });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || '导入失败');
    return data as { importedCount: number; imported: Array<{ id: string; title: string }> };
  },

  getSettings: () => requestJson<AppSettings>('/api/settings'),

  saveSettings: (patch: Partial<AppSettings>) =>
    requestJson<AppSettings>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),

  getCodexStatus: (source?: CodexSourcePreference, signal?: AbortSignal) => {
    const qs = source ? `?source=${encodeURIComponent(source)}` : '';
    return requestJson<CodexStatusResponse>(`/api/ai/codex/status${qs}`, {
      headers: { 'X-Grandline-Client': '1' },
      signal,
    });
  },

  probeCodexTurn: async (
    payload: { source?: CodexSourcePreference; model?: string; effort?: string },
    signal?: AbortSignal
  ): Promise<{
    ok: boolean;
    reply?: string;
    sourcePreference?: CodexSourcePreference;
    source?: 'desktop' | 'npm' | null;
    sourceLabel?: string | null;
    version?: string | null;
    fallbackNote?: string | null;
    requestedModel?: string | null;
    reportedModel?: string | null;
    requestedEffort?: string | null;
    reportedEffort?: string | null;
    model?: string | null;
    effort?: string | null;
    interrupted?: boolean;
    replyVerified?: boolean;
    error?: string;
    errorCode?: string;
  }> => {
    const res = await fetch('/api/ai/codex/probe-turn', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Grandline-Client': '1',
      },
      body: JSON.stringify({ ...payload, confirmConsume: true }),
      signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        error: data.error || `试问失败 (${res.status})`,
        errorCode: data.errorCode,
      };
    }
    return data;
  },

  testAiConnection: async (
    ai: Partial<AppSettings['ai']>,
    signal?: AbortSignal
  ): Promise<{
    ok: boolean;
    reply?: string;
    model?: string;
    requestedModel?: string;
    suggestedModel?: string;
    suggestedReason?: string;
    errorCode?: string;
    error?: string;
  }> => {
    let res: Response;
    try {
      res = await fetch('/api/ai/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Grandline-Client': '1',
        },
        body: JSON.stringify({ ai }),
        signal,
      });
    } catch (err) {
      if (err instanceof TypeError && /failed to fetch/i.test(err.message)) {
        throw new Error(
          '无法连接到本地知识库服务（服务可能已停止）。请双击项目根目录的「一键启动知识库.bat」重新启动后再试。'
        );
      }
      throw err;
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        error: data.error || `请求失败 (${res.status})`,
        requestedModel: data.requestedModel,
        suggestedModel: data.suggestedModel,
        suggestedReason: data.suggestedReason,
        errorCode: data.errorCode,
      };
    }
    return data;
  },

  aiChat: (payload: {
    messages: Array<{ role: 'user' | 'assistant'; content: string }>;
    currentNoteId?: string | null;
    scope?: 'vault' | 'note' | 'selected' | 'none';
    selectedNoteIds?: string[];
    codexConsent?: boolean;
  }) =>
    requestJson<{
      reply: string;
      sources: AiSourceRef[];
      mode: string;
      sourcePreference?: CodexSourcePreference;
      source?: 'desktop' | 'npm' | null;
      sourceLabel?: string | null;
      version?: string | null;
      fallbackNote?: string | null;
      model?: string;
      effort?: string;
      interrupted?: boolean;
      replyVerified?: boolean;
      requestedModel?: string | null;
      reportedModel?: string | null;
      requestedEffort?: string | null;
      reportedEffort?: string | null;
      fallbackUsed?: boolean;
      fallbackReason?: string;
    }>('/api/ai/chat', {
      method: 'POST',
      headers: { 'X-Grandline-Client': '1' },
      body: JSON.stringify(payload),
    }),

  aiChatStream: async (
    payload: {
      messages: Array<{ role: 'user' | 'assistant'; content: string }>;
      currentNoteId?: string | null;
      scope?: 'vault' | 'note' | 'selected' | 'none';
      selectedNoteIds?: string[];
      codexConsent?: boolean;
    },
    handlers: {
      onSources?: (sources: AiSourceRef[], mode: string, model?: string) => void;
      onFallback?: (info: { requestedModel: string; model: string; reason: string }) => void;
      onDelta?: (text: string) => void;
      onDone?: (
        mode: string,
        model?: string,
        meta?: {
          sourcePreference?: CodexSourcePreference;
          source?: 'desktop' | 'npm' | null;
          sourceLabel?: string | null;
          version?: string | null;
          fallbackNote?: string | null;
          requestedModel?: string | null;
          reportedModel?: string | null;
          requestedEffort?: string | null;
          reportedEffort?: string | null;
          replyVerified?: boolean;
          fallbackUsed?: boolean;
          fallbackReason?: string;
          interrupted?: boolean;
          effort?: string;
        }
      ) => void;
      onError?: (error: string, extra?: { errorCode?: string; partialText?: string }) => void;
    },
    options?: { signal?: AbortSignal }
  ) => {
    let res: Response;
    try {
      res = await fetch('/api/ai/chat/stream', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Grandline-Client': '1',
        },
        body: JSON.stringify(payload),
        signal: options?.signal,
      });
    } catch (err) {
      if (err instanceof TypeError && /failed to fetch/i.test(err.message)) {
        throw new Error(
          '无法连接到本地知识库服务（服务可能已停止）。请双击项目根目录的「一键启动知识库.bat」重新启动后再试。'
        );
      }
      throw err;
    }
    if (!res.ok || !res.body) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || `流式请求失败 (${res.status})`);
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        try {
          const evt = JSON.parse(trimmed.slice(5).trim());
          if (evt.type === 'sources') handlers.onSources?.(evt.sources || [], evt.mode, evt.model);
          else if (evt.type === 'fallback')
            handlers.onFallback?.({
              requestedModel: evt.requestedModel || '',
              model: evt.model || '',
              reason: evt.reason || '',
            });
          else if (evt.type === 'delta') handlers.onDelta?.(evt.text || '');
          else if (evt.type === 'done')
            handlers.onDone?.(evt.mode, evt.model, {
              sourcePreference: evt.sourcePreference,
              source: evt.source ?? null,
              sourceLabel: evt.sourceLabel ?? null,
              version: evt.version ?? null,
              fallbackNote: evt.fallbackNote ?? null,
              requestedModel: evt.requestedModel ?? undefined,
              reportedModel: evt.reportedModel !== undefined ? evt.reportedModel : undefined,
              requestedEffort: evt.requestedEffort ?? undefined,
              reportedEffort: evt.reportedEffort !== undefined ? evt.reportedEffort : undefined,
              replyVerified: evt.replyVerified !== undefined ? Boolean(evt.replyVerified) : undefined,
              fallbackUsed: Boolean(evt.fallbackUsed),
              fallbackReason: evt.fallbackReason || undefined,
              interrupted: Boolean(evt.interrupted),
              effort: evt.effort || undefined,
            });
          else if (evt.type === 'error')
            handlers.onError?.(evt.error || '请求失败', {
              errorCode: evt.errorCode,
              partialText: evt.partialText,
            });
        } catch {
          // ignore malformed chunks
        }
      }
    }
  },

  aiNoteAction: (
    payload: {
      noteId: string;
      action: 'summarize' | 'suggest' | 'polish' | 'flashcards' | 'rewrite_selection' | 'expand_selection';
      selectedText?: string;
      codexConsent?: boolean;
    },
    options?: { signal?: AbortSignal }
  ) =>
    requestJson<{
      reply: string;
      mode?: string;
      sourcePreference?: CodexSourcePreference;
      source?: 'desktop' | 'npm' | null;
      sourceLabel?: string | null;
      version?: string | null;
      fallbackNote?: string | null;
      model?: string;
      effort?: string;
      interrupted?: boolean;
      replyVerified?: boolean;
      requestedModel?: string | null;
      reportedModel?: string | null;
      requestedEffort?: string | null;
      reportedEffort?: string | null;
      fallbackUsed?: boolean;
      fallbackReason?: string;
    }>('/api/ai/note-action', {
      method: 'POST',
      headers: { 'X-Grandline-Client': '1' },
      body: JSON.stringify(payload),
      signal: options?.signal,
    }),

  subscribeVaultEvents: (onChange: () => void) => {
    const es = new EventSource('/api/events');
    es.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data);
        if (msg.type === 'vault-changed') {
          onChange();
        }
      } catch {
        // ignore parse errors
      }
    };
    return () => es.close();
  },
};
