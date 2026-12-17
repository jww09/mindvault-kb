import type {
  AppSettings,
  GraphData,
  NoteDetail,
  SearchResult,
  VaultOverview,
} from './types';

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers || {}),
    },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `请求失败 (${res.status})`);
  }
  return data as T;
}

export const api = {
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
  }) =>
    requestJson<NoteDetail>('/api/notes', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  renameNote: (payload: { id: string; newTitle?: string; newFolder?: string }) =>
    requestJson<{ note: NoteDetail; updatedLinksCount: number }>('/api/notes/rename', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteNote: (id: string) =>
    requestJson<{ deletedId: string }>(`/api/notes?id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  ensureDailyNote: (date?: string) =>
    requestJson<{ note: NoteDetail; created: boolean }>('/api/notes/daily', {
      method: 'POST',
      body: JSON.stringify({ date }),
    }),

  createFolder: (folderPath: string) =>
    requestJson<{ folder: string; folders: string[] }>('/api/folders', {
      method: 'POST',
      body: JSON.stringify({ folderPath }),
    }),

  search: (params: { q?: string; tag?: string; folder?: string; status?: string; type?: string }) => {
    const qs = new URLSearchParams();
    if (params.q) qs.set('q', params.q);
    if (params.tag) qs.set('tag', params.tag);
    if (params.folder) qs.set('folder', params.folder);
    if (params.status) qs.set('status', params.status);
    if (params.type) qs.set('type', params.type);
    return requestJson<{ results: SearchResult[]; total: number }>(`/api/search?${qs.toString()}`);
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

  testAiConnection: (ai: Partial<AppSettings['ai']>) =>
    requestJson<{ ok: boolean; reply?: string; model?: string; error?: string }>('/api/ai/test', {
      method: 'POST',
      body: JSON.stringify({ ai }),
    }),

  aiChat: (payload: {
    messages: Array<{ role: 'user' | 'assistant'; content: string }>;
    currentNoteId?: string | null;
    scope?: 'vault' | 'note';
  }) =>
    requestJson<{
      reply: string;
      sources: Array<{ id: string; title: string; folder: string; tags: string[]; excerpt: string }>;
      mode: string;
      model?: string;
    }>('/api/ai/chat', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  aiNoteAction: (payload: { noteId: string; action: 'summarize' | 'suggest' | 'polish' | 'flashcards' }) =>
    requestJson<{ reply: string; model?: string }>('/api/ai/note-action', {
      method: 'POST',
      body: JSON.stringify(payload),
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
