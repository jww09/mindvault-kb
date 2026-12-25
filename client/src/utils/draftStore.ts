export interface PersistedDraft {
  noteId: string;
  body: string;
  baseHash?: string;
  rev: number;
  savedAt: string;
}

const PREFIX = 'kb-draft-v1::';

function buildKey(vaultKey: string, noteId: string): string {
  return `${PREFIX}${vaultKey || 'default'}::${noteId}`;
}

export interface DraftSaveResult {
  ok: boolean;
  reason?: 'quota' | 'disabled' | 'error';
}

export function savePersistedDraft(
  vaultKey: string,
  noteId: string,
  draft: Omit<PersistedDraft, 'noteId' | 'savedAt'>
): DraftSaveResult {
  try {
    if (typeof localStorage === 'undefined') {
      return { ok: false, reason: 'disabled' };
    }
    const payload: PersistedDraft = {
      noteId,
      body: draft.body,
      baseHash: draft.baseHash,
      rev: draft.rev,
      savedAt: new Date().toISOString(),
    };
    localStorage.setItem(buildKey(vaultKey, noteId), JSON.stringify(payload));
    return { ok: true };
  } catch (err) {
    const name = (err as { name?: string })?.name || '';
    if (/QuotaExceeded/i.test(name)) return { ok: false, reason: 'quota' };
    if (/SecurityError/i.test(name)) return { ok: false, reason: 'disabled' };
    return { ok: false, reason: 'error' };
  }
}

export function loadPersistedDraft(vaultKey: string, noteId: string): PersistedDraft | null {
  try {
    const raw = localStorage.getItem(buildKey(vaultKey, noteId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedDraft;
    if (!parsed || parsed.noteId !== noteId || typeof parsed.body !== 'string') return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Clears a persisted draft ONLY when the saved revision is >= the currently stored draft revision,
 * so stale in-flight save responses can NEVER wipe newer edits.
 */
export function clearPersistedDraftIfRev(
  vaultKey: string,
  noteId: string,
  savedRev: number
): boolean {
  try {
    const current = loadPersistedDraft(vaultKey, noteId);
    if (!current) return true;
    if (savedRev < current.rev) return false;
    localStorage.removeItem(buildKey(vaultKey, noteId));
    return true;
  } catch {
    return false;
  }
}

export function forceClearPersistedDraft(vaultKey: string, noteId: string): void {
  try {
    localStorage.removeItem(buildKey(vaultKey, noteId));
  } catch {
    // ignore
  }
}
