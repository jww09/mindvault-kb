import fs from 'node:fs/promises';
import { constants as fsConstants } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import chokidar from 'chokidar';
import {
  parseNoteDocument,
  patchFrontmatterText,
  serializeNoteDocument,
  tokenizeQuery,
  stripCodeForExtraction,
} from './markdownParser.js';

export const IGNORED_DIRS = new Set(['_assets', '.trash', '.git', 'node_modules']);
export const TEMPLATE_DIR = '_templates';

/** Check parent-directory traversal by path segment so filenames like `任务..终版.md` remain valid. */
export function hasParentTraversalSegment(relPath) {
  const normalized = String(relPath || '').replace(/\\/g, '/');
  return normalized.split('/').some((seg) => seg === '..');
}

/** Disposable pre-publish write buffers only (NEVER matches user `.tmp` files or detached originals). */
export function isDisposableInternalTempName(name) {
  const n = String(name || '');
  if (!n.toLowerCase().endsWith('.tmp')) return false;
  return (
    /^\.(?:case|wsnew)-\d+-\d+-[a-z0-9]+\.tmp$/i.test(n) ||
    /^.+\.\d+\.\d{13,}\.[a-z0-9]{4,6}\.tmp$/i.test(n)
  );
}

/** Detached original objects staged during rename/move/trash/save. Must NEVER be ignored as disposable temp files! */
export function isStagedOriginalTempName(name) {
  const n = String(name || '');
  return /^\.(?:fcase|tstage|nstage|caseold|wsold)-\d+-\d+-[a-z0-9]+\.tmp$/i.test(n);
}

/** Shared rule for vault files/notes: skips dotfiles, ignored dirs at any depth, and ONLY root-level `_templates/`. */
export function isIncludedVaultEntryRelPath(relPath) {
  const normalized = toPosix(relPath);
  if (!normalized) return false;
  const parts = normalized.split('/');
  if (parts.some((p) => p.startsWith('.') && p !== '.gitkeep')) return false;
  if (parts.some((p) => IGNORED_DIRS.has(p))) return false;
  if (parts[0] === TEMPLATE_DIR) return false;
  return true;
}

/** Shared rule matching VaultService.rebuildIndex(): skips dotfiles, ignored dirs at any depth, and ONLY root `_templates/`. */
export function isIndexedNoteRelPath(relPath) {
  return isIncludedVaultEntryRelPath(relPath) && toPosix(relPath).toLowerCase().endsWith('.md');
}

const TEXT_SCRIPT_EXTS = new Set([
  '.sh', '.bash', '.zsh', '.ps1', '.bat', '.cmd', '.py', '.js', '.mjs', '.cjs',
  '.ts', '.tsx', '.jsx', '.sql', '.go', '.java', '.c', '.cpp', '.h', '.rs',
  '.php', '.rb', '.vue', '.css', '.scss', '.html', '.htm', '.xml', '.json',
  '.yaml', '.yml', '.toml', '.ini', '.conf', '.cfg', '.properties', '.txt',
  '.log', '.csv', '.tsv', '.env', '.gitignore',
]);

const SCRIPT_EXTS = new Set([
  '.sh', '.bash', '.zsh', '.ps1', '.bat', '.cmd', '.py', '.js', '.mjs', '.cjs',
  '.ts', '.tsx', '.jsx', '.sql', '.go', '.java', '.c', '.cpp', '.h', '.rs',
  '.php', '.rb', '.vue', '.css', '.scss', '.html', '.htm',
]);

export function classifyWorkFile(fileName) {
  const ext = path.extname(fileName).toLowerCase();
  let kind = 'other';
  if (ext === '.pdf') kind = 'pdf';
  else if (ext === '.docx' || ext === '.doc') kind = 'word';
  else if (ext === '.xlsx' || ext === '.xls' || ext === '.csv' || ext === '.tsv') kind = 'sheet';
  else if (ext === '.pptx' || ext === '.ppt') kind = 'slide';
  else if (SCRIPT_EXTS.has(ext)) kind = 'script';
  else if (TEXT_SCRIPT_EXTS.has(ext)) kind = 'text';
  else if (['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.svg', '.ico'].includes(ext)) kind = 'image';
  else if (['.zip', '.rar', '.7z', '.tar', '.gz'].includes(ext)) kind = 'archive';
  return {
    ext,
    kind,
    editable: TEXT_SCRIPT_EXTS.has(ext),
  };
}

const PARA_LABELS = {
  '00-Inbox-灵感收件箱': { label: '电话虫速记', short: 'Inbox', color: '#f59e0b' },
  '01-Projects-当前项目': { label: '航路项目', short: 'Projects', color: '#0284c7' },
  '07-Issues-悬赏问题': { label: '悬赏问题', short: 'Issues', color: '#dc2626' },
  '08-Skills-技能沉淀': { label: '恶魔果实·技能', short: 'Skills', color: '#7c3aed' },
  '03-Resources-知识资源': { label: '航海手册·资源', short: 'Resources', color: '#8b5cf6' },
  '02-Areas-长期领域': { label: '长期领域', short: 'Areas', color: '#10b981' },
  '04-Zettelkasten-永久卡片': { label: '历史正文·复盘', short: 'Poneglyph', color: '#d97706' },
  '05-Daily-日记复盘': { label: '航海日志', short: 'Logbook', color: '#0891b2' },
  '06-Archives-归档库': { label: '藏宝箱·归档', short: 'Archives', color: '#64748b' },
};

const ISSUE_BOUNTY_MAP = {
  P0: 1_000_000_000,
  P1: 300_000_000,
  P2: 100_000_000,
  P3: 30_000_000,
};

const BOUNTY_RANKS = [
  { min: 0, title: '东海见习船员', nextAt: 50_000_000, color: '#64748b' },
  { min: 50_000_000, title: '东海悬赏新秀', nextAt: 100_000_000, color: '#0284c7' },
  { min: 100_000_000, title: '极恶世代 · 超新星', nextAt: 300_000_000, color: '#10b981' },
  { min: 300_000_000, title: '新世界船长', nextAt: 700_000_000, color: '#f59e0b' },
  { min: 700_000_000, title: '王下七武海级', nextAt: 1_500_000_000, color: '#8b5cf6' },
  { min: 1_500_000_000, title: '四皇皇副级', nextAt: 3_000_000_000, color: '#ec4899' },
  { min: 3_000_000_000, title: '新世界四皇', nextAt: 5_000_000_000, color: '#dc2626' },
  { min: 5_000_000_000, title: '海贼王 · 拉夫德鲁', nextAt: 5_600_000_000, color: '#ca8a04' },
];

export function toPosix(p) {
  return String(p || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
}

export function formatLocalDate(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function sanitizeFilename(name) {
  return String(name || '')
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/\.+$/g, '')
    .slice(0, 120);
}

export class VaultService {
  constructor(vaultDir, options = {}) {
    this.vaultDir = path.resolve(vaultDir);
    this.dataDir = options.dataDir ? path.resolve(options.dataDir) : path.join(path.dirname(this.vaultDir), 'data');
    this.historyDir = path.join(this.dataDir, 'history');
    this.notes = new Map(); // id (posix relpath) -> full note record
    this.files = new Map(); // id (posix relpath) -> non-md work files (pdf, word, txt, scripts, etc.)
    this.templates = []; // templates inside _templates/
    this.folders = []; // sorted posix folder paths (excluding ignored and _templates)
    this.backlinks = new Map(); // targetNoteId -> Array<{ sourceId, sourceTitle, line, snippet }>
    this.tags = new Map(); // tag -> Array<noteId>
    this.trashCount = 0;
    this.watcher = null;
    this.internalWriteLockUntil = 0;
    this.noteLocks = new Map();
    this.historyIndexLock = Promise.resolve();
    this.structuralLock = Promise.resolve();
    this.pathIdentities = new Map();
    this.knownFileMeta = new Map();
    this.workFileTokens = new Map();
    this.knownWorkFileMeta = new Map();
    this.restoreGeneration = 0;
    this.restoreInProgress = false;
    this.restoreFailedLock = false;
    this.skipNextPersistedSwapCheck = false;
    this.__testHooks = options.__testHooks || null;
  }

  newDocToken() {
    return `dt-g${this.restoreGeneration}-${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  }

  getDocToken(noteId) {
    const cleanId = toPosix(noteId);
    let token = this.pathIdentities.get(cleanId);
    if (!token) {
      token = this.newDocToken();
      this.pathIdentities.set(cleanId, token);
    }
    return token;
  }

  resetPathIdentities() {
    this.restoreGeneration += 1;
    this.pathIdentities.clear();
    this.knownFileMeta.clear();
    this.workFileTokens.clear();
    this.knownWorkFileMeta.clear();
    this.skipNextPersistedSwapCheck = true;
  }

  getRescueDir() {
    return path.join(this.dataDir, 'rescue');
  }

  /**
   * Restores a detached staged original back to its original path exclusively (never overwriting an intruder).
   * If restoring fails, atomically moves it into persistent `data/rescue/` with metadata.
   * If rescue ALSO fails, leaves `absStaged` untouched and returns both paths so nothing is ever lost.
   */
  async restoreStagedOrRescue(absStaged, absOriginal, { reason = 'operation_failed', originalRelPath = '', expectedHash = null } = {}) {
    let restoreError = null;
    try {
      await fs.link(absStaged, absOriginal);
      if (expectedHash) {
        try {
          const checkBuf = await fs.readFile(absOriginal);
          if (this.computeRawHash(checkBuf.toString('utf8')) !== expectedHash) {
            throw new Error('回写原件哈希校验不一致');
          }
        } catch (vErr) {
          restoreError = vErr.message;
          return { restored: false, rescuePath: null, stagedPath: absStaged, restoreError, rescueError: null };
        }
      }
      await fs.unlink(absStaged).catch(() => {});
      return { restored: true, rescuePath: null, stagedPath: null, restoreError: null, rescueError: null };
    } catch (linkErr) {
      restoreError = linkErr.code === 'EEXIST'
        ? `原路径已被外部文件占用未覆盖`
        : (linkErr.message || String(linkErr));
    }

    // Layer 2: Move detached original into persistent data/rescue/ (fs.rename does NOT require fs.readFile!).
    const rescueDir = this.getRescueDir();
    const origBase = path.basename(originalRelPath || absOriginal || 'original');
    const safeName = sanitizeFilename(origBase) || 'original';
    const rescueFileName = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${safeName}`;
    const absRescue = path.join(rescueDir, rescueFileName);
    let rescueError = null;
    try {
      await fs.mkdir(rescueDir, { recursive: true });
      try {
        await fs.rename(absStaged, absRescue);
      } catch (renErr) {
        if (renErr.code === 'EXDEV') {
          await fs.copyFile(absStaged, absRescue, fsConstants.COPYFILE_EXCL);
          const [srcBuf, dstBuf] = await Promise.all([fs.readFile(absStaged), fs.readFile(absRescue)]);
          if (crypto.createHash('sha256').update(srcBuf).digest('hex') !== crypto.createHash('sha256').update(dstBuf).digest('hex')) {
            await fs.unlink(absRescue).catch(() => {});
            throw new Error('跨卷迁入救援目录校验不一致');
          }
          await fs.unlink(absStaged).catch(() => {});
        } else {
          throw renErr;
        }
      }
      let size = null;
      let sha256 = null;
      try {
        const st = await fs.stat(absRescue);
        size = st.size;
      } catch {
        // optional
      }
      try {
        const buf = await fs.readFile(absRescue);
        sha256 = crypto.createHash('sha256').update(buf).digest('hex');
      } catch {
        // optional when read fails
      }
      await fs.writeFile(
        `${absRescue}.meta.json`,
        JSON.stringify(
          {
            originalRelPath: originalRelPath || path.relative(this.vaultDir, absOriginal).replace(/\\/g, '/'),
            reason,
            stagedPath: absStaged,
            rescuePath: absRescue,
            restoreError,
            size,
            sha256,
            savedAt: new Date().toISOString(),
          },
          null,
          2
        ),
        'utf8'
      ).catch(() => {});
      return { restored: false, rescuePath: absRescue, stagedPath: absStaged, restoreError, rescueError: null };
    } catch (rErr) {
      rescueError = rErr.message || String(rErr);
      // Layer 3: Never unlink absStaged if both restore AND rescue failed!
      return { restored: false, rescuePath: null, stagedPath: absStaged, restoreError, rescueError };
    }
  }

  attachRescueOutcome(err, outcome, label = '原路径') {
    if (!outcome || outcome.restored) return err;
    if (outcome.rescuePath) {
      err.rescuePath = outcome.rescuePath;
      err.restoreError = outcome.restoreError;
      err.message = `${err.message}（${label} ${outcome.restoreError}，原件已安全保全至 ${outcome.rescuePath}）`;
    } else {
      err.stagedPath = outcome.stagedPath;
      err.restoreError = outcome.restoreError;
      err.rescueError = outcome.rescueError;
      err.message = `${err.message}（${label} ${outcome.restoreError}，且迁入救援目录失败：${outcome.rescueError}；原件仍保留于 ${outcome.stagedPath}，请勿删除）`;
    }
    return err;
  }

  getWorkFileToken(fileId) {
    const cleanId = toPosix(fileId);
    let token = this.workFileTokens.get(cleanId);
    if (!token) {
      token = `ft-g${this.restoreGeneration}-${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
      this.workFileTokens.set(cleanId, token);
    }
    return token;
  }

  newWorkFileToken() {
    return `ft-g${this.restoreGeneration}-${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  }

  async withStructuralLock(fn) {
    const prev = this.structuralLock;
    let release;
    this.structuralLock = new Promise((resolve) => {
      release = resolve;
    });
    await prev.catch(() => {});
    try {
      return await fn();
    } finally {
      release();
    }
  }

  /** Serializes all read-check-snapshot-write-index steps for the same document ID (single process). */
  async withNoteLock(noteId, fn) {
    const key = toPosix(noteId);
    const prev = this.noteLocks.get(key) || Promise.resolve();
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    const chained = prev.then(() => gate, () => gate);
    this.noteLocks.set(key, chained);
    await prev.catch(() => {});
    try {
      return await fn();
    } finally {
      release();
      if (this.noteLocks.get(key) === chained) {
        this.noteLocks.delete(key);
      }
    }
  }

  /** Serializes all reads/writes to shared data/history/_index.json so concurrent saves never lose entries. */
  async withHistoryIndexLock(fn) {
    const prev = this.historyIndexLock;
    let release;
    this.historyIndexLock = new Promise((resolve) => {
      release = resolve;
    });
    await prev.catch(() => {});
    try {
      return await fn();
    } finally {
      release();
    }
  }

  async writeFileAtomic(absPath, content) {
    const tmpPath = `${absPath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}.tmp`;
    await fs.writeFile(tmpPath, content, 'utf8');
    try {
      await fs.rename(tmpPath, absPath);
    } catch (err) {
      await fs.unlink(tmpPath).catch(() => {});
      throw err;
    }
  }

  /** Single source of truth for classifying a note: explicit frontmatter `type` always wins. */
  classifyNote(note) {
    if (note.hasExplicitType && note.type && note.type !== 'note') {
      return { effectiveType: note.type, typeSource: 'frontmatter' };
    }
    const top = note.topCategory || '';
    if (top === '01-Projects-当前项目') return { effectiveType: 'project', typeSource: 'folder' };
    if (top === '07-Issues-悬赏问题') return { effectiveType: 'issue', typeSource: 'folder' };
    if (top === '08-Skills-技能沉淀') return { effectiveType: 'skill', typeSource: 'folder' };
    if (top === '03-Resources-知识资源') return { effectiveType: 'resource', typeSource: 'folder' };
    if (top === '05-Daily-日记复盘') return { effectiveType: 'daily', typeSource: 'folder' };
    if (top === '00-Inbox-灵感收件箱') return { effectiveType: 'fleeting', typeSource: 'folder' };
    if (top === '04-Zettelkasten-永久卡片') return { effectiveType: 'permanent', typeSource: 'folder' };
    if (top === '02-Areas-长期领域') return { effectiveType: 'area', typeSource: 'folder' };
    return { effectiveType: 'note', typeSource: 'default' };
  }

  computeRawHash(rawContent) {
    return crypto.createHash('sha1').update(String(rawContent || ''), 'utf8').digest('hex').slice(0, 16);
  }

  getHistoryKey(noteId) {
    return crypto.createHash('sha1').update(toPosix(noteId)).digest('hex').slice(0, 16);
  }

  getHistoryIndexPath() {
    return path.join(this.historyDir, '_index.json');
  }

  async readHistoryIndex() {
    try {
      const parsed = JSON.parse(await fs.readFile(this.getHistoryIndexPath(), 'utf8'));
      return {
        version: 2,
        byPath: parsed?.byPath && typeof parsed.byPath === 'object' ? parsed.byPath : {},
        metaByPath: parsed?.metaByPath && typeof parsed.metaByPath === 'object' ? parsed.metaByPath : {},
        detachedLegacyKeys:
          parsed?.detachedLegacyKeys && typeof parsed.detachedLegacyKeys === 'object'
            ? parsed.detachedLegacyKeys
            : {},
      };
    } catch {
      return { version: 2, byPath: {}, metaByPath: {}, detachedLegacyKeys: {} };
    }
  }

  async writeHistoryIndex(index) {
    await fs.mkdir(this.historyDir, { recursive: true });
    const target = this.getHistoryIndexPath();
    const tmp = `${target}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(index, null, 2), 'utf8');
    await fs.rename(tmp, target);
  }

  async legacyBucketExists(legacyKey) {
    try {
      await fs.access(path.join(this.historyDir, legacyKey, 'manifest.json'));
      return true;
    } catch {
      return false;
    }
  }

  generateDocId() {
    return `d-${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  }

  async resolveHistoryDocId(noteId, { create = false } = {}) {
    const cleanId = toPosix(noteId);
    return this.withHistoryIndexLock(async () => {
      const index = await this.readHistoryIndex();
      if (index.byPath[cleanId]) {
        return index.byPath[cleanId];
      }
      const legacyKey = this.getHistoryKey(cleanId);
      const hasLegacy = !index.detachedLegacyKeys[legacyKey] && (await this.legacyBucketExists(legacyKey));
      if (hasLegacy) {
        if (create) {
          index.byPath[cleanId] = legacyKey;
          await this.writeHistoryIndex(index);
        }
        return legacyKey;
      }
      if (create) {
        const docId = this.generateDocId();
        index.byPath[cleanId] = docId;
        await this.writeHistoryIndex(index);
        return docId;
      }
      return null;
    });
  }

  async registerNewNoteHistoryIdentity(noteId) {
    const cleanId = toPosix(noteId);
    return this.withHistoryIndexLock(async () => {
      const index = await this.readHistoryIndex();
      const legacyKey = this.getHistoryKey(cleanId);
      if (!index.detachedLegacyKeys[legacyKey] && (await this.legacyBucketExists(legacyKey))) {
        index.detachedLegacyKeys[legacyKey] = {
          path: cleanId,
          reason: 'new-note-created-at-path',
          at: new Date().toISOString(),
        };
      }
      index.byPath[cleanId] = this.generateDocId();
      await this.writeHistoryIndex(index);
      return index.byPath[cleanId];
    });
  }

  async moveHistoryIdentity(oldId, nextId) {
    const cleanOld = toPosix(oldId);
    const cleanNext = toPosix(nextId);
    if (cleanOld === cleanNext) return;
    return this.withHistoryIndexLock(async () => {
      const index = await this.readHistoryIndex();
      const oldLegacy = this.getHistoryKey(cleanOld);
      const hasOldLegacy = !index.detachedLegacyKeys[oldLegacy] && (await this.legacyBucketExists(oldLegacy));
      const docId = index.byPath[cleanOld] || (hasOldLegacy ? oldLegacy : null);
      if (docId) {
        index.byPath[cleanNext] = docId;
        delete index.byPath[cleanOld];
        if (hasOldLegacy) {
          index.detachedLegacyKeys[oldLegacy] = {
            path: cleanOld,
            reason: `migrated-to:${cleanNext}`,
            at: new Date().toISOString(),
          };
        }
        await this.writeHistoryIndex(index);
      } else if (hasOldLegacy) {
        index.detachedLegacyKeys[oldLegacy] = {
          path: cleanOld,
          reason: `moved:${cleanNext}`,
          at: new Date().toISOString(),
        };
        await this.writeHistoryIndex(index);
      }
      // Prevent a new note later created at cleanOld from reusing cleanNext's bucket
      const nextLegacy = this.getHistoryKey(cleanNext);
      if (!docId && !index.detachedLegacyKeys[nextLegacy] && (await this.legacyBucketExists(nextLegacy))) {
        index.detachedLegacyKeys[nextLegacy] = {
          path: cleanNext,
          reason: 'occupied-by-moved-note',
          at: new Date().toISOString(),
        };
        await this.writeHistoryIndex(index);
      }
    });
  }

  async moveFolderHistoryIdentities(oldFolder, newFolder) {
    const prefix = `${toPosix(oldFolder)}/`;
    return this.withHistoryIndexLock(async () => {
      const index = await this.readHistoryIndex();
      let changed = false;

      for (const [p, docId] of Object.entries({ ...index.byPath })) {
        if (p.startsWith(prefix)) {
          const nextPath = `${toPosix(newFolder)}/${p.slice(prefix.length)}`;
          index.byPath[nextPath] = docId;
          delete index.byPath[p];
          changed = true;
        }
      }
      // Also migrate any unclaimed legacy buckets matching notes under oldFolder
      for (const n of this.notes.values()) {
        if (n.folder === oldFolder || n.folder.startsWith(prefix)) {
          const legacyKey = this.getHistoryKey(n.id);
          const nextPath = `${toPosix(newFolder)}/${n.id.slice(prefix.length)}`;
          if (
            !index.byPath[nextPath] &&
            !index.detachedLegacyKeys[legacyKey] &&
            (await this.legacyBucketExists(legacyKey))
          ) {
            index.byPath[nextPath] = legacyKey;
            index.detachedLegacyKeys[legacyKey] = {
              path: n.id,
              reason: `folder-renamed-to:${nextPath}`,
              at: new Date().toISOString(),
            };
            changed = true;
          }
        }
      }
      if (changed) {
        await this.writeHistoryIndex(index);
      }
    });
  }

  async detachHistoryIdentity(noteId, reason = 'deleted') {
    const cleanId = toPosix(noteId);
    return this.withHistoryIndexLock(async () => {
      const index = await this.readHistoryIndex();
      const legacyKey = this.getHistoryKey(cleanId);
      const hasLegacy = !index.detachedLegacyKeys[legacyKey] && (await this.legacyBucketExists(legacyKey));
      const docId = index.byPath[cleanId] || (hasLegacy ? legacyKey : null);
      let changed = false;
      if (cleanId in index.byPath) {
        delete index.byPath[cleanId];
        changed = true;
      }
      if (hasLegacy) {
        index.detachedLegacyKeys[legacyKey] = {
          path: cleanId,
          reason,
          at: new Date().toISOString(),
        };
        changed = true;
      }
      if (changed) {
        await this.writeHistoryIndex(index);
      }
      return docId;
    });
  }

  async restoreHistoryIdentity(noteId, docId) {
    if (!docId) return;
    const cleanId = toPosix(noteId);
    return this.withHistoryIndexLock(async () => {
      const index = await this.readHistoryIndex();
      index.byPath[cleanId] = docId;
      await this.writeHistoryIndex(index);
    });
  }

  async previewLegacyHistoryMigration() {
    const index = await this.readHistoryIndex();
    const mappedDocIds = new Set(Object.values(index.byPath));
    const unmappedLegacyBuckets = [];
    const missingIndexBuckets = [];
    const detachedLegacyBuckets = Object.entries(index.detachedLegacyKeys).map(([key, info]) => ({
      bucketKey: key,
      ...info,
    }));

    for (const [notePath, docId] of Object.entries(index.byPath)) {
      const manifestFile = path.join(this.historyDir, docId, 'manifest.json');
      try {
        await fs.access(manifestFile);
      } catch {
        // Note may simply have never been edited since creation (no snapshots yet)
        if (!this.notes.has(notePath)) {
          missingIndexBuckets.push({ notePath, docId, reason: 'note-and-manifest-missing' });
        }
      }
    }

    try {
      const entries = await fs.readdir(this.historyDir, { withFileTypes: true });
      for (const ent of entries) {
        if (!ent.isDirectory()) continue;
        if (mappedDocIds.has(ent.name) || index.detachedLegacyKeys[ent.name]) continue;
        const manifestFile = path.join(this.historyDir, ent.name, 'manifest.json');
        try {
          const list = JSON.parse(await fs.readFile(manifestFile, 'utf8'));
          if (Array.isArray(list) && list.length > 0) {
            unmappedLegacyBuckets.push({
              bucketKey: ent.name,
              noteId: list[0]?.noteId || 'unknown',
              versionCount: list.length,
              latestAt: list[0]?.savedAt || null,
            });
          }
        } catch {
          // ignore unreadable dirs
        }
      }
    } catch {
      // no history dir yet
    }
    return { unmappedLegacyBuckets, detachedLegacyBuckets, missingIndexBuckets };
  }

  async saveHistorySnapshot(noteId, rawContent) {
    try {
      if (!rawContent) return;
      const docId = await this.resolveHistoryDocId(noteId, { create: true });
      const dir = path.join(this.historyDir, docId);
      await fs.mkdir(dir, { recursive: true });
      const manifestFile = path.join(dir, 'manifest.json');
      let list = [];
      try {
        list = JSON.parse(await fs.readFile(manifestFile, 'utf8'));
        if (!Array.isArray(list)) list = [];
      } catch {
        list = [];
      }
      const contentHash = crypto.createHash('sha1').update(rawContent).digest('hex').slice(0, 12);
      if (list[0]?.hash === contentHash) return;

      const versionId = `${Date.now()}-${contentHash}`;
      const fileName = `${versionId}.md`;
      const prevManifest = [...list];
      await fs.writeFile(path.join(dir, fileName), rawContent, 'utf8');
      list.unshift({
        versionId,
        fileName,
        docId,
        noteId: toPosix(noteId),
        hash: contentHash,
        size: Buffer.byteLength(rawContent, 'utf8'),
        savedAt: new Date().toISOString(),
      });
      const trimmed = list.slice(0, 20);
      for (const old of list.slice(20)) {
        await fs.unlink(path.join(dir, old.fileName)).catch(() => {});
      }
      await fs.writeFile(manifestFile, JSON.stringify(trimmed, null, 2), 'utf8');
      return { dir, fileName, prevManifest };
    } catch {
      // Never block note save if snapshot write fails
      return null;
    }
  }

  async rollbackHistorySnapshot(snapMeta) {
    if (!snapMeta) return;
    try {
      await fs.unlink(path.join(snapMeta.dir, snapMeta.fileName)).catch(() => {});
      await fs.writeFile(
        path.join(snapMeta.dir, 'manifest.json'),
        JSON.stringify(snapMeta.prevManifest, null, 2),
        'utf8'
      );
    } catch {
      // best effort cleanup
    }
  }

  async listNoteHistory(noteId) {
    const cleanId = toPosix(noteId);
    const docId = await this.resolveHistoryDocId(cleanId, { create: false });
    if (!docId) return [];
    const dir = path.join(this.historyDir, docId);
    try {
      const list = JSON.parse(await fs.readFile(path.join(dir, 'manifest.json'), 'utf8'));
      if (!Array.isArray(list)) return [];
      return list.filter((item) => !item.docId || item.docId === docId);
    } catch {
      return [];
    }
  }

  async getNoteHistoryContent(noteId, versionId) {
    const cleanId = toPosix(noteId);
    const docId = await this.resolveHistoryDocId(cleanId, { create: false });
    if (!docId) throw new Error('历史版本不存在或不属于当前笔记');
    const list = await this.listNoteHistory(cleanId);
    const entry = list.find((item) => item.versionId === versionId);
    if (!entry || (entry.docId && entry.docId !== docId)) {
      throw new Error('历史版本不存在或不属于当前笔记');
    }
    const abs = path.join(this.historyDir, docId, entry.fileName);
    const content = await fs.readFile(abs, 'utf8');
    return { ...entry, content };
  }

  async restoreNoteHistory(noteId, versionId, { expectedHash, requireExpectedHash = false } = {}) {
    const snap = await this.getNoteHistoryContent(noteId, versionId);
    return this.updateNote(noteId, {
      rawContent: snap.content,
      expectedHash,
      requireExpectedHash,
    });
  }

  getTrashDir() {
    return path.join(this.vaultDir, '.trash');
  }

  getTrashManifestPath() {
    return path.join(this.getTrashDir(), '.manifest.json');
  }

  async readTrashManifest() {
    try {
      const raw = await fs.readFile(this.getTrashManifestPath(), 'utf8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  async writeTrashManifest(items) {
    await fs.mkdir(this.getTrashDir(), { recursive: true });
    await fs.writeFile(this.getTrashManifestPath(), JSON.stringify(items, null, 2), 'utf8');
  }

  resolveSafePath(relPath, allowRoot = false) {
    const cleaned = toPosix(relPath);
    if (!cleaned) {
      if (allowRoot) return this.vaultDir;
      throw new Error('路径不能为空');
    }
    if (cleaned.includes('\0') || hasParentTraversalSegment(cleaned) || /^[a-zA-Z]:/.test(cleaned) || path.isAbsolute(cleaned)) {
      throw new Error('非法路径');
    }
    const resolved = path.resolve(this.vaultDir, cleaned);
    const relative = path.relative(this.vaultDir, resolved);
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      throw new Error('路径越界');
    }
    return resolved;
  }

  async ensureVaultStructure() {
    await fs.mkdir(this.vaultDir, { recursive: true });
    await fs.mkdir(path.join(this.vaultDir, '_assets'), { recursive: true });
    await fs.mkdir(path.join(this.vaultDir, TEMPLATE_DIR), { recursive: true });
  }

  async rebuildIndex() {
    await this.ensureVaultStructure();

    const nextNotes = new Map();
    const nextFiles = new Map();
    const nextTemplates = [];
    const nextFolders = new Set();
    const nextFileMeta = new Map();
    const nextWorkFileMeta = new Map();

    const walk = async (absDir, relDir) => {
      const entries = await fs.readdir(absDir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name.startsWith('.') && entry.name !== '.gitkeep') continue;
        if (isDisposableInternalTempName(entry.name)) continue;
        const absChild = path.join(absDir, entry.name);
        const relChild = relDir ? `${relDir}/${entry.name}` : entry.name;

        if (entry.isDirectory()) {
          if (IGNORED_DIRS.has(entry.name)) continue;
          if (relChild === TEMPLATE_DIR) {
            await walkTemplates(absChild, relChild);
            continue;
          }
          nextFolders.add(relChild);
          await walk(absChild, relChild);
        } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
          const stat = await fs.stat(absChild, { bigint: true });
          const rawContent = await fs.readFile(absChild, 'utf8');
          const baseName = entry.name.replace(/\.md$/i, '');
          const parsed = parseNoteDocument(rawContent, baseName);
          const folder = relDir || '';
          const topCategory = folder.split('/')[0] || '根目录';
          const rawHash = this.computeRawHash(rawContent);
          const mtimeMs = Number(stat.mtimeMs);
          nextFileMeta.set(relChild, {
            ino: stat.ino !== 0n ? String(stat.ino) : '',
            birthtimeMs: Number(stat.birthtimeMs),
            rawHash,
            title: parsed.title,
          });

          nextNotes.set(relChild, {
            id: relChild,
            fileName: entry.name,
            baseName,
            folder,
            topCategory,
            mtimeMs,
            mtimeIso: new Date(mtimeMs).toISOString(),
            ...parsed,
          });
        } else if (entry.isFile()) {
          const stat = await fs.stat(absChild, { bigint: true });
          const folder = relDir || '';
          const topCategory = folder.split('/')[0] || '根目录';
          const { ext, kind, editable } = classifyWorkFile(entry.name);
          const mtimeMs = Number(stat.mtimeMs);
          let rawHash = '';
          if (editable && Number(stat.size) <= 5 * 1024 * 1024) {
            try {
              const rawText = await fs.readFile(absChild, 'utf8');
              rawHash = this.computeRawHash(rawText);
            } catch {
              rawHash = '';
            }
          }
          nextWorkFileMeta.set(relChild, {
            ino: stat.ino !== 0n ? String(stat.ino) : '',
            birthtimeMs: Number(stat.birthtimeMs),
            rawHash,
          });
          nextFiles.set(relChild, {
            id: relChild,
            fileName: entry.name,
            ext,
            kind,
            editable,
            folder,
            topCategory,
            size: Number(stat.size),
            mtimeMs,
            mtimeIso: new Date(mtimeMs).toISOString(),
          });
        }
      }
    };

    const walkTemplates = async (absDir, relDir) => {
      const entries = await fs.readdir(absDir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.md')) continue;
        const absChild = path.join(absDir, entry.name);
        const relChild = `${relDir}/${entry.name}`;
        const rawContent = await fs.readFile(absChild, 'utf8');
        const baseName = entry.name.replace(/\.md$/i, '');
        const parsed = parseNoteDocument(rawContent, baseName);
        nextTemplates.push({
          id: relChild,
          name: baseName.replace(/^\d+-/, ''),
          fileName: entry.name,
          title: parsed.title,
          rawContent,
          type: parsed.type,
        });
      }
    };

    await walk(this.vaultDir, '');

    // Build fast lookup tables for wikilink resolution
    const byIdNoExtLower = new Map();
    const byBaseLower = new Map();
    const byTitleLower = new Map();

    for (const note of nextNotes.values()) {
      const idNoExt = note.id.replace(/\.md$/i, '').toLowerCase();
      byIdNoExtLower.set(idNoExt, note.id);
      if (!byBaseLower.has(note.baseName.toLowerCase())) {
        byBaseLower.set(note.baseName.toLowerCase(), note.id);
      }
      if (!byTitleLower.has(note.title.toLowerCase())) {
        byTitleLower.set(note.title.toLowerCase(), note.id);
      }
    }

    const resolveTarget = (target) => {
      const normalized = toPosix(target).replace(/#.*$/, '').replace(/^\.\//, '').replace(/\.md$/i, '').toLowerCase();
      if (!normalized) return null;
      return (
        byIdNoExtLower.get(normalized) ||
        byBaseLower.get(normalized) ||
        byTitleLower.get(normalized) ||
        null
      );
    };

    const nextBacklinks = new Map();
    const nextTags = new Map();

    for (const note of nextNotes.values()) {
      const resolvedOutgoing = [];
      const seenOutTargets = new Set();

      for (const link of note.links) {
        const targetId = resolveTarget(link.target);
        resolvedOutgoing.push({
          ...link,
          targetId,
          resolved: Boolean(targetId),
        });

        if (targetId && targetId !== note.id) {
          if (!nextBacklinks.has(targetId)) nextBacklinks.set(targetId, []);
          nextBacklinks.get(targetId).push({
            sourceId: note.id,
            sourceTitle: note.title,
            sourceFolder: note.folder,
            line: link.line,
            snippet: link.snippet,
          });
        }
        seenOutTargets.add(targetId || link.target);
      }

      note.outgoingLinks = resolvedOutgoing;

      for (const tag of note.tags) {
        if (!nextTags.has(tag)) nextTags.set(tag, []);
        nextTags.get(tag).push(note.id);
      }
    }

    nextTemplates.sort((a, b) => a.fileName.localeCompare(b.fileName, 'zh-CN'));

    this.notes = nextNotes;
    this.files = nextFiles;
    this.templates = nextTemplates;
    this.folders = Array.from(nextFolders).sort((a, b) => a.localeCompare(b, 'zh-CN'));
    this.backlinks = nextBacklinks;
    this.tags = nextTags;
    // Detect external move-and-replace INCLUDING swaps/rotations among already-indexed paths (Z <-> B, A -> B -> C -> A)
    // and persisted metaByPath across server restarts!
    const historyIndexBefore = await this.readHistoryIndex();
    const skipSwapCheck = this.skipNextPersistedSwapCheck;
    this.skipNextPersistedSwapCheck = false;
    const prevMetaMap =
      this.knownFileMeta.size > 0
        ? this.knownFileMeta
        : skipSwapCheck
          ? new Map()
          : new Map(Object.entries(historyIndexBefore.metaByPath || {}));

    const externallyReplacedPaths = new Set();
    if (!skipSwapCheck && prevMetaMap.size > 0) {
      for (const [id, prevMeta] of prevMetaMap.entries()) {
        if (!prevMeta || !nextFileMeta.has(id)) continue;
        const curMeta = nextFileMeta.get(id);
        const changedIdentity = Boolean(
          (prevMeta.ino && curMeta.ino && prevMeta.ino !== curMeta.ino) ||
            prevMeta.rawHash !== curMeta.rawHash
        );
        if (!changedIdentity) continue;
        let oldMovedElsewhere = false;
        for (const [otherId, otherMeta] of nextFileMeta.entries()) {
          if (otherId === id) continue;
          if (prevMeta.ino && otherMeta.ino && otherMeta.ino === prevMeta.ino) {
            oldMovedElsewhere = true;
            break;
          }
          if (prevMeta.rawHash && curMeta.rawHash !== prevMeta.rawHash && otherMeta.rawHash === prevMeta.rawHash) {
            const otherPrev = prevMetaMap.get(otherId);
            if (!otherPrev || otherPrev.rawHash !== prevMeta.rawHash) {
              oldMovedElsewhere = true;
              break;
            }
          }
        }
        if (oldMovedElsewhere) {
          externallyReplacedPaths.add(id);
        }
      }
    }

    // Rotate persistent history docId for externally replaced paths so old docToken is rejected even after restart!
    for (const repId of externallyReplacedPaths) {
      const freshDocId = await this.registerNewNoteHistoryIdentity(repId);
      this.pathIdentities.set(repId, `dt-g${this.restoreGeneration}-${freshDocId}`);
    }

    // Prune identities for paths that disappeared; align with persistent history `_index.json` docId so tokens survive restart!
    const historyIndex = externallyReplacedPaths.size > 0 ? await this.readHistoryIndex() : historyIndexBefore;
    const byPath = historyIndex.byPath || {};
    for (const knownId of Array.from(this.pathIdentities.keys())) {
      if (!nextNotes.has(knownId)) this.pathIdentities.delete(knownId);
    }
    for (const id of nextNotes.keys()) {
      if (externallyReplacedPaths.has(id)) continue;
      const persistedDocId = byPath[id];
      if (persistedDocId) {
        this.pathIdentities.set(id, `dt-g${this.restoreGeneration}-${persistedDocId}`);
      } else if (!this.pathIdentities.has(id)) {
        this.pathIdentities.set(id, this.newDocToken());
      }
    }
    this.knownFileMeta = nextFileMeta;

    // Persist note metaByPath (ino + rawHash) so swaps performed while server was stopped are still detected on restart!
    if (nextFileMeta.size > 0 || (historyIndex.metaByPath && Object.keys(historyIndex.metaByPath).length > 0)) {
      const nextMetaObj = {};
      for (const [id, meta] of Array.from(nextFileMeta.entries()).sort(([a], [b]) => a.localeCompare(b))) {
        nextMetaObj[id] = { ino: meta.ino, rawHash: meta.rawHash };
      }
      if (JSON.stringify(historyIndex.metaByPath || {}) !== JSON.stringify(nextMetaObj)) {
        await this.withHistoryIndexLock(async () => {
          const freshIdx = await this.readHistoryIndex();
          freshIdx.metaByPath = nextMetaObj;
          await this.writeHistoryIndex(freshIdx);
        });
      }
    }

    // Also track external move-and-replace on work files INCLUDING swaps among already-indexed paths!
    for (const knownId of Array.from(this.workFileTokens.keys())) {
      if (!nextFiles.has(knownId)) this.workFileTokens.delete(knownId);
    }
    for (const [id, prevMeta] of this.knownWorkFileMeta.entries()) {
      if (!nextWorkFileMeta.has(id)) continue;
      const curMeta = nextWorkFileMeta.get(id);
      const changed = Boolean(
        (prevMeta.ino && curMeta.ino && prevMeta.ino !== curMeta.ino) ||
          (prevMeta.rawHash && curMeta.rawHash !== prevMeta.rawHash)
      );
      if (!changed) continue;
      let movedElsewhere = false;
      for (const [otherId, otherMeta] of nextWorkFileMeta.entries()) {
        if (otherId === id) continue;
        if (prevMeta.ino && otherMeta.ino && otherMeta.ino === prevMeta.ino) {
          movedElsewhere = true;
          break;
        }
        if (prevMeta.rawHash && curMeta.rawHash !== prevMeta.rawHash && otherMeta.rawHash === prevMeta.rawHash) {
          const otherPrev = this.knownWorkFileMeta.get(otherId);
          if (!otherPrev || otherPrev.rawHash !== prevMeta.rawHash) {
            movedElsewhere = true;
            break;
          }
        }
      }
      if (movedElsewhere) {
        this.workFileTokens.set(id, this.newWorkFileToken());
      }
    }
    for (const id of nextFiles.keys()) {
      if (!this.workFileTokens.has(id)) this.workFileTokens.set(id, this.newWorkFileToken());
    }
    this.knownWorkFileMeta = nextWorkFileMeta;

    const trashManifest = await this.readTrashManifest();
    this.trashCount = trashManifest.length;
  }

  toSummary(note) {
    const backlinkCount = (this.backlinks.get(note.id) || []).length;
    const outgoingCount = note.outgoingLinks.filter((l) => l.resolved).length;
    const { effectiveType, typeSource } = this.classifyNote(note);
    const rawFm = note.frontmatter || {};
    const rawFieldBasis = (key) => {
      if (!Object.prototype.hasOwnProperty.call(rawFm, key) || rawFm[key] === undefined) {
        return '__MISSING__';
      }
      return rawFm[key];
    };
    return {
      id: note.id,
      fileName: note.fileName,
      baseName: note.baseName,
      folder: note.folder,
      topCategory: note.topCategory,
      title: note.title,
      tags: note.tags,
      type: note.type,
      effectiveType,
      typeSource,
      archived: Boolean(note.archived),
      status: note.status,
      pinned: note.pinned,
      created: note.created,
      updated: note.updated,
      mtimeMs: note.mtimeMs,
      mtimeIso: note.mtimeIso,
      excerpt: note.excerpt,
      hasPlaceholder: Boolean(note.hasPlaceholder),
      charCount: note.charCount,
      taskStats: note.taskStats,
      backlinkCount,
      outgoingCount,
      priority: note.priority,
      severity: note.severity,
      project: note.project,
      issueStatus: note.issueStatus,
      skillLevel: note.skillLevel,
      due: note.due,
      outcome: note.outcome,
      device: note.device,
      env: note.env,
      nextAction: note.nextAction,
      blocked: Boolean(note.blocked),
      blockedReason: note.blockedReason,
      verifiedStatus: note.verifiedStatus,
      verifiedAt: note.verifiedAt,
      sourceIssue: note.sourceIssue,
      rawHash: this.computeRawHash(note.rawContent),
      docToken: this.getDocToken(note.id),
      rawFields: {
        type: rawFieldBasis('type'),
        status: rawFieldBasis('status'),
        issueStatus: rawFieldBasis('issueStatus'),
        pinned: rawFieldBasis('pinned'),
      },
    };
  }

  getOverview() {
    const notes = Array.from(this.notes.values()).map((n) => this.toSummary(n));
    notes.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.mtimeMs - a.mtimeMs;
    });

    const tags = Array.from(this.tags.entries())
      .map(([name, ids]) => ({ name, count: ids.length, noteIds: ids }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'));

    const categoryCounts = {};
    for (const folder of this.folders) {
      const top = folder.split('/')[0];
      if (!(top in categoryCounts)) categoryCounts[top] = 0;
    }
    for (const note of notes) {
      categoryCounts[note.topCategory] = (categoryCounts[note.topCategory] || 0) + 1;
    }

    const categories = Object.entries(categoryCounts).map(([key, count]) => ({
      key,
      label: PARA_LABELS[key]?.label || key,
      short: PARA_LABELS[key]?.short || key,
      color: PARA_LABELS[key]?.color || '#64748b',
      count,
    }));

    const statusCounts = { seed: 0, growing: 0, evergreen: 0, archived: 0 };
    const workStats = {
      activeProjects: 0,
      completedProjects: 0,
      openIssues: 0,
      investigatingIssues: 0,
      resolvedIssues: 0,
      skillsCount: 0,
      skillLevelCounts: { kenbun: 0, buso: 0, haoshoku: 0 },
      projectsList: [],
    };
    const todos = [];
    for (const fullNote of this.notes.values()) {
      const lines = String(fullNote.body || '').split(/\r?\n/);
      const rawHash = this.computeRawHash(fullNote.rawContent);
      let inFence = false;
      let fenceChar = '';
      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i];
        const fm = /^\s*(`{3,}|~{3,})/.exec(line);
        if (fm) {
          if (!inFence) {
            inFence = true;
            fenceChar = fm[1][0];
          } else if (fm[1][0] === fenceChar && /^\s*(`{3,}|~{3,})\s*$/.test(line)) {
            inFence = false;
            fenceChar = '';
          }
          continue;
        }
        if (inFence) continue;
        const m = line.match(/^(\s*-\s*)\[([ xX])\]\s+(.+)$/);
        if (m) {
          todos.push({
            id: `${fullNote.id}:${i}`,
            noteId: fullNote.id,
            noteTitle: fullNote.title,
            folder: fullNote.folder,
            project: fullNote.project || fullNote.folder.split('/')[0] || '',
            line: i,
            done: m[2].toLowerCase() === 'x',
            text: m[3].trim(),
            updated: fullNote.updated || fullNote.mtimeIso.slice(0, 10),
            rawHash,
          });
        }
      }
    }
    todos.sort((a, b) => Number(a.done) - Number(b.done) || b.updated.localeCompare(a.updated));
    const projectNameSet = new Set();
    let totalTasks = 0;
    let doneTasks = 0;
    let totalLinks = 0;
    let bountyBase = 0;
    let bountyProjects = 0;
    let bountyIssues = 0;
    let bountySkills = 0;
    let bountyTasks = 0;
    const conflicts = [];

    for (const n of notes) {
      if (n.status in statusCounts) statusCounts[n.status] += 1;
      totalTasks += n.taskStats.total;
      doneTasks += n.taskStats.done;
      totalLinks += n.outgoingCount;
      bountyTasks += n.taskStats.done * 5_000_000;

      // Single source of truth: use effectiveType (explicit frontmatter `type` always wins!)
      const eff = n.effectiveType;
      const isProject = eff === 'project';
      const isIssue = eff === 'issue';
      const isSkill = eff === 'skill' || eff === 'resource';

      // Detect directory vs explicit type conflicts without silently rewriting user files
      const folderExpected =
        n.topCategory === '01-Projects-当前项目'
          ? 'project'
          : n.topCategory === '07-Issues-悬赏问题'
            ? 'issue'
            : n.topCategory === '08-Skills-技能沉淀'
              ? 'skill'
              : null;
      if (folderExpected && n.typeSource === 'frontmatter' && eff !== folderExpected && !n.archived) {
        conflicts.push({
          id: n.id,
          title: n.title,
          folder: n.folder,
          currentType: eff,
          rawType: n.rawFields?.type ?? '__MISSING__',
          docToken: n.docToken,
          folderType: folderExpected,
          reason: `位于「${n.topCategory}」目录下，但显式类型设为「${eff}」；统计已按显式类型处理`,
        });
      }

      if (isProject) {
        projectNameSet.add(n.title);
        if (n.status === 'evergreen' || n.archived) {
          workStats.completedProjects += 1;
          bountyProjects += 150_000_000;
        } else {
          workStats.activeProjects += 1;
          // Only award active-project bounty once it isn't an empty template placeholder
          if (!n.hasPlaceholder) bountyProjects += 30_000_000;
        }
      }
      if (n.project) projectNameSet.add(n.project);

      if (isIssue) {
        const iStatus = n.issueStatus || (n.status === 'evergreen' || n.archived ? 'resolved' : 'open');
        if (iStatus === 'resolved' || iStatus === 'archived') {
          workStats.resolvedIssues += 1;
          bountyIssues += ISSUE_BOUNTY_MAP[n.priority || 'P2'] || 100_000_000;
        } else if (iStatus === 'investigating' || iStatus === 'verifying') {
          workStats.investigatingIssues += 1;
          bountyIssues += 20_000_000;
        } else {
          workStats.openIssues += 1;
        }
      }

      if (isSkill) {
        workStats.skillsCount += 1;
        const lvl = n.skillLevel || (n.status === 'evergreen' ? 'haoshoku' : n.status === 'growing' ? 'buso' : 'kenbun');
        if (lvl in workStats.skillLevelCounts) workStats.skillLevelCounts[lvl] += 1;
        if (lvl === 'haoshoku') bountySkills += 200_000_000;
        else if (lvl === 'buso') bountySkills += 80_000_000;
        else bountySkills += 30_000_000;
      }
    }

    const bountyAmount = bountyBase + bountyProjects + bountyIssues + bountySkills + bountyTasks;

    workStats.projectsList = Array.from(projectNameSet).sort((a, b) => a.localeCompare(b, 'zh-CN'));

    let rank = BOUNTY_RANKS[0];
    for (const r of BOUNTY_RANKS) {
      if (bountyAmount >= r.min) rank = r;
    }

    const evergreenPool = notes.filter((n) => {
      const eff = n.effectiveType || n.type;
      return eff === 'skill' || n.status === 'evergreen' || eff === 'permanent';
    });
    const reviewPool = evergreenPool.length > 0 ? evergreenPool : notes;
    const randomReview =
      reviewPool.length > 0 ? reviewPool[Math.floor(Math.random() * reviewPool.length)] : null;

    const files = Array.from(this.files.values()).sort((a, b) => b.mtimeMs - a.mtimeMs);

    return {
      folders: this.folders,
      notes,
      files,
      todos,
      tags,
      templates: this.templates.map(({ id, name, title, type }) => ({ id, name, title, type })),
      stats: {
        totalNotes: notes.length,
        totalFiles: files.length,
        pendingTodos: todos.filter((t) => !t.done).length,
        totalTags: tags.length,
        totalLinks,
        totalTasks,
        doneTasks,
        statusCounts,
        categories,
        trashCount: this.trashCount,
        conflicts,
        workStats,
        bounty: {
          amount: bountyAmount,
          rankTitle: rank.title,
          rankColor: rank.color,
          currentMin: rank.min,
          nextAt: rank.nextAt,
          breakdown: {
            projects: bountyProjects,
            issues: bountyIssues,
            skills: bountySkills,
            tasks: bountyTasks,
          },
        },
      },
      randomReview,
    };
  }

  getNote(id) {
    const cleanId = toPosix(id);
    const note = this.notes.get(cleanId);
    if (!note) return null;

    const backlinks = this.backlinks.get(note.id) || [];

    // Find unlinked mentions (other notes mentioning this note's title without [[...]])
    const unlinkedMentions = [];
    if (note.title && note.title.length >= 2) {
      const titleLower = note.title.toLowerCase();
      const linkedSourceIds = new Set(backlinks.map((b) => b.sourceId));
      for (const other of this.notes.values()) {
        if (other.id === note.id || linkedSourceIds.has(other.id)) continue;
        const stripped = stripCodeForExtraction(other.body).replace(/\[\[[^\]]+\]\]/g, '');
        const idx = stripped.toLowerCase().indexOf(titleLower);
        if (idx !== -1) {
          const start = Math.max(0, idx - 35);
          const end = Math.min(stripped.length, idx + note.title.length + 55);
          unlinkedMentions.push({
            sourceId: other.id,
            sourceTitle: other.title,
            snippet: stripped.slice(start, end).replace(/\s+/g, ' ').trim(),
          });
        }
      }
    }

    // Related notes sharing tags
    const relatedNotes = [];
    if (note.tags.length > 0) {
      const noteTagSet = new Set(note.tags);
      for (const other of this.notes.values()) {
        if (other.id === note.id) continue;
        const shared = other.tags.filter((t) => noteTagSet.has(t));
        if (shared.length > 0) {
          relatedNotes.push({
            id: other.id,
            title: other.title,
            folder: other.folder,
            sharedTags: shared,
          });
        }
      }
      relatedNotes.sort((a, b) => b.sharedTags.length - a.sharedTags.length);
    }

    // Issues linked to this project (either via frontmatter `project` or matching title)
    const linkedIssues = [];
    const thisEff = this.classifyNote(note).effectiveType;
    if (thisEff === 'project') {
      const myTitleLower = note.title.toLowerCase();
      for (const other of this.notes.values()) {
        if (other.id === note.id) continue;
        const otherEff = this.classifyNote(other).effectiveType;
        if (otherEff !== 'issue') continue;
        const matchesProject =
          (other.project && other.project.toLowerCase() === myTitleLower) ||
          other.outgoingLinks.some((l) => l.targetId === note.id);
        if (matchesProject) {
          linkedIssues.push({
            id: other.id,
            title: other.title,
            priority: other.priority || 'P2',
            issueStatus: other.issueStatus || 'open',
            updated: other.updated || other.mtimeIso.slice(0, 10),
          });
        }
      }
    }

    return {
      ...this.toSummary(note),
      frontmatter: note.frontmatter,
      body: note.body,
      rawContent: note.rawContent,
      rawHash: this.computeRawHash(note.rawContent),
      headings: note.headings,
      outgoingLinks: note.outgoingLinks,
      backlinks,
      linkedIssues,
      unlinkedMentions: unlinkedMentions.slice(0, 8),
      relatedNotes: relatedNotes.slice(0, 8),
    };
  }

  markInternalWrite() {
    this.internalWriteLockUntil = Date.now() + 800;
  }

  async createNote({ folder = '', title = '未命名笔记', content, templateId, frontmatter = {} }) {
    const cleanTitle = sanitizeFilename(title) || '未命名笔记';
    const cleanFolder = toPosix(folder);
    if (cleanFolder) {
      const absFolder = this.resolveSafePath(cleanFolder);
      await fs.mkdir(absFolder, { recursive: true });
    }

    const today = formatLocalDate();
    let initialRaw = content;

    if (!initialRaw && templateId) {
      const tpl = this.templates.find((t) => t.id === toPosix(templateId));
      if (tpl) {
        initialRaw = tpl.rawContent
          .replace(/\{\{title\}\}/g, cleanTitle)
          .replace(/\{\{date\}\}/g, today);
      }
    }

    if (!initialRaw) {
      initialRaw = serializeNoteDocument(
        {
          title: cleanTitle,
          type: frontmatter.type || 'note',
          status: frontmatter.status || 'seed',
          tags: Array.isArray(frontmatter.tags) ? frontmatter.tags : [],
          created: today,
          updated: today,
          ...frontmatter,
        },
        `\n# ${cleanTitle}\n\n`
      );
    }

    // Deduplicate filename atomically on disk using exclusive creation (never clobber unindexed files!)
    let fileBase = cleanTitle;
    let relPath = cleanFolder ? `${cleanFolder}/${fileBase}.md` : `${fileBase}.md`;
    let counter = 2;
    let absFile;
    this.markInternalWrite();
    while (true) {
      absFile = this.resolveSafePath(relPath);
      try {
        await fs.writeFile(absFile, initialRaw, { encoding: 'utf8', flag: 'wx' });
        break;
      } catch (err) {
        if (err.code !== 'EEXIST') throw err;
        fileBase = `${cleanTitle}-${counter}`;
        relPath = cleanFolder ? `${cleanFolder}/${fileBase}.md` : `${fileBase}.md`;
        counter += 1;
      }
    }
    const createdHistoryDocId = await this.registerNewNoteHistoryIdentity(relPath);
    this.pathIdentities.set(relPath, `dt-g${this.restoreGeneration}-${createdHistoryDocId}`);
    await this.rebuildIndex();
    return this.getNote(relPath);
  }

  buildConflictError(cleanId, diskRaw, diskHash, message = '检测到外部修改冲突：磁盘文件已被其他程序或标签页更新') {
    const cached = this.notes.get(cleanId);
    const baseName = path.posix.basename(cleanId, '.md');
    const folder = path.posix.dirname(cleanId) === '.' ? '' : path.posix.dirname(cleanId);
    const diskParsed = parseNoteDocument(diskRaw, baseName);
    const conflictErr = new Error(message);
    conflictErr.status = 409;
    conflictErr.conflict = true;
    conflictErr.errorCode = 'hash_mismatch';
    conflictErr.diskHash = diskHash;
    conflictErr.diskNote = {
      id: cleanId,
      fileName: path.posix.basename(cleanId),
      baseName,
      folder,
      topCategory: folder.split('/')[0] || '根目录',
      ...diskParsed,
      rawContent: diskRaw,
      rawHash: diskHash,
      mtimeMs: Date.now(),
      mtimeIso: new Date().toISOString(),
      backlinkCount: cached?.backlinkCount || 0,
      outgoingCount: diskParsed.outgoingLinks?.length || 0,
      headings: diskParsed.headings || [],
      outgoingLinks: diskParsed.outgoingLinks || [],
      backlinks: [],
      unlinkedMentions: [],
      relatedNotes: [],
    };
    return conflictErr;
  }

  async commitWithPreRenameCheck(cleanId, absFile, expectedHash, nextRaw) {
    const tmpPath = `${absFile}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}.tmp`;
    await fs.writeFile(tmpPath, nextRaw, 'utf8');
    let snapMeta = null;
    try {
      const liveBeforeSnap = await fs.readFile(absFile, 'utf8');
      const beforeHash = this.computeRawHash(liveBeforeSnap);
      if (typeof expectedHash === 'string' && expectedHash && expectedHash !== beforeHash) {
        throw this.buildConflictError(cleanId, liveBeforeSnap, beforeHash);
      }
      if (liveBeforeSnap) {
        snapMeta = await this.saveHistorySnapshot(cleanId, liveBeforeSnap);
      }
      if (this.__testHooks?.afterSnapshot) {
        await this.__testHooks.afterSnapshot({ id: cleanId, absFile });
      }
      // P1: final pre-rename live disk check shrinks the external-edit race window
      let liveBeforeRename;
      try {
        liveBeforeRename = await fs.readFile(absFile, 'utf8');
      } catch (err) {
        if (err.code === 'ENOENT') {
          const delErr = new Error(`原文件已被外部删除或移动，未重建原路径: ${cleanId}`);
          delErr.status = 409;
          delErr.conflict = true;
          delErr.deletedExternally = true;
          throw delErr;
        }
        throw err;
      }
      const renameHash = this.computeRawHash(liveBeforeRename);
      if (renameHash !== beforeHash) {
        throw this.buildConflictError(
          cleanId,
          liveBeforeRename,
          renameHash,
          '保存前检测到外部再次修改了磁盘文件，已取消覆盖并保留双方内容'
        );
      }
      this.markInternalWrite();
      await fs.rename(tmpPath, absFile);
    } catch (err) {
      await fs.unlink(tmpPath).catch(() => {});
      await this.rollbackHistorySnapshot(snapMeta);
      throw err;
    }
  }

  async updateNote(id, { rawContent, frontmatter, body, expectedHash, requireExpectedHash = false }) {
    const cleanId = toPosix(id);
    if (this.restoreFailedLock) {
      const err = new Error('上次恢复回滚失败，知识库已锁定以防止继续损坏，请先人工检查安全快照');
      err.status = 503;
      err.errorCode = 'restore_failed_lock';
      throw err;
    }
    if (this.restoreInProgress) {
      const err = new Error('正在执行完整备份恢复，写入已暂时锁定，请稍后再保存');
      err.status = 423;
      err.conflict = true;
      err.errorCode = 'restore_locked';
      throw err;
    }
    if (requireExpectedHash && (typeof expectedHash !== 'string' || !expectedHash.trim())) {
      const err = new Error('缺少文档版本依据（expectedHash），已拒绝覆盖以保护最新内容；请刷新后重试');
      err.status = 428;
      err.errorCode = 'missing_expected_hash';
      throw err;
    }
    return this.withNoteLock(cleanId, async () => {
      const absFile = this.resolveSafePath(cleanId);
      let diskRaw;
      try {
        diskRaw = await fs.readFile(absFile, 'utf8');
      } catch (err) {
        if (err.code === 'ENOENT') {
          const missingErr = new Error(`原文件已被外部删除或移动，未重建原路径: ${cleanId}`);
          missingErr.status = 409;
          missingErr.conflict = true;
          missingErr.deletedExternally = true;
          throw missingErr;
        }
        throw err;
      }

      const diskHash = this.computeRawHash(diskRaw);
      if (typeof expectedHash === 'string' && expectedHash && expectedHash !== diskHash) {
        throw this.buildConflictError(cleanId, diskRaw, diskHash);
      }

      const baseName = path.posix.basename(cleanId, '.md');
      const liveParsed = parseNoteDocument(diskRaw, baseName);
      let nextRaw;
      if (typeof rawContent === 'string') {
        nextRaw = rawContent;
      } else {
        const nextFm = {
          ...liveParsed.frontmatter,
          ...(frontmatter || {}),
          updated: formatLocalDate(),
        };
        const nextBody = typeof body === 'string' ? body : liveParsed.body;
        nextRaw = serializeNoteDocument(nextFm, nextBody);
      }

      await this.commitWithPreRenameCheck(cleanId, absFile, expectedHash || diskHash, nextRaw);
      await this.rebuildIndex();
      return this.getNote(cleanId);
    });
  }

  /** Field-only metadata merge: requires full expectedHash OR expectedFields covering every patched key, plus optional docToken identity check. */
  async patchNoteMetadata(id, { patch = {}, expectedHash, expectedFields, expectedDocToken } = {}) {
    const cleanId = toPosix(id);
    if (this.restoreFailedLock || this.restoreInProgress) {
      const err = new Error('正在执行完整备份恢复，写入已暂时锁定，请稍后再试');
      err.status = this.restoreFailedLock ? 503 : 423;
      err.errorCode = this.restoreFailedLock ? 'restore_failed_lock' : 'restore_locked';
      throw err;
    }
    const ALLOWED_KEYS = new Set([
      'type', 'status', 'priority', 'severity', 'project', 'issueStatus', 'skillLevel',
      'due', 'outcome', 'device', 'env', 'nextAction', 'blocked', 'blockedReason',
      'verifiedStatus', 'verifiedAt', 'pinned', 'archived', 'tags',
    ]);
    const safePatch = {};
    for (const [k, v] of Object.entries(patch || {})) {
      if (ALLOWED_KEYS.has(k)) safePatch[k] = v;
    }
    const patchKeys = Object.keys(safePatch);
    const hasHash = typeof expectedHash === 'string' && expectedHash.trim().length > 0;
    const hasFieldsObj = expectedFields && typeof expectedFields === 'object' && !Array.isArray(expectedFields);
    const missingBasisKeys = hasHash
      ? []
      : patchKeys.filter((k) => !hasFieldsObj || !Object.prototype.hasOwnProperty.call(expectedFields, k));

    if (!hasHash && (patchKeys.length === 0 || missingBasisKeys.length > 0)) {
      const err = new Error(
        missingBasisKeys.length > 0
          ? `缺少以下待修改字段的原值依据（expectedFields）或文档版本（expectedHash）：${missingBasisKeys.join('、')}`
          : '缺少文档版本（expectedHash）或字段原值依据（expectedFields）'
      );
      err.status = 428;
      err.errorCode = 'missing_expected_basis';
      throw err;
    }

    const valuesStructEqual = (liveExists, liveVal, expVal) => {
      if (expVal === '__MISSING__') {
        return !liveExists || liveVal === undefined;
      }
      if (!liveExists) return false;
      if (expVal === null) return liveVal === null;
      if (Array.isArray(expVal)) {
        return (
          Array.isArray(liveVal) &&
          liveVal.length === expVal.length &&
          expVal.every((item, idx) => valuesStructEqual(true, liveVal[idx], item))
        );
      }
      if (typeof expVal === 'object') {
        if (!liveVal || typeof liveVal !== 'object' || Array.isArray(liveVal)) return false;
        const ek = Object.keys(expVal);
        const lk = Object.keys(liveVal);
        return ek.length === lk.length && ek.every((k) => Object.prototype.hasOwnProperty.call(liveVal, k) && valuesStructEqual(true, liveVal[k], expVal[k]));
      }
      return liveVal === expVal;
    };

    return this.withNoteLock(cleanId, async () => {
      const absFile = this.resolveSafePath(cleanId);
      let diskStat;
      let diskRaw;
      try {
        [diskStat, diskRaw] = await Promise.all([
          fs.stat(absFile, { bigint: true }),
          fs.readFile(absFile, 'utf8'),
        ]);
      } catch (err) {
        if (err.code === 'ENOENT') {
          const missingErr = new Error(`原文件已被外部删除或移动: ${cleanId}`);
          missingErr.status = 409;
          missingErr.conflict = true;
          missingErr.deletedExternally = true;
          throw missingErr;
        }
        throw err;
      }
      const diskHash = this.computeRawHash(diskRaw);
      const diskIno = diskStat.ino !== 0n ? String(diskStat.ino) : '';
      const prevMeta = this.knownFileMeta.get(cleanId);

      // P1-1 & P1-2: Detect unindexed move-and-replace AND swaps/rotations among ALREADY-INDEXED paths (Z <-> B, A -> B -> C -> A)!
      const changedIdentity = Boolean(
        prevMeta && ((prevMeta.ino && diskIno && prevMeta.ino !== diskIno) || prevMeta.rawHash !== diskHash)
      );
      if (changedIdentity) {
        const diskMdPaths = await this.listMarkdownRelPathsOnDisk();
        const findMovedTarget = async (srcId, srcPrevMeta, srcCurHash) => {
          for (const otherRel of diskMdPaths) {
            if (otherRel === srcId) continue;
            const absOther = this.resolveSafePath(otherRel);
            try {
              const otherStat = await fs.stat(absOther, { bigint: true });
              const otherIno = otherStat.ino !== 0n ? String(otherStat.ino) : '';
              if (srcPrevMeta.ino && otherIno && otherIno === srcPrevMeta.ino) {
                return otherRel;
              }
              if (srcPrevMeta.rawHash && srcCurHash !== srcPrevMeta.rawHash) {
                const otherPrev = this.knownFileMeta.get(otherRel);
                if (!otherPrev || otherPrev.rawHash !== srcPrevMeta.rawHash) {
                  const otherRaw = await fs.readFile(absOther, 'utf8');
                  if (this.computeRawHash(otherRaw) === srcPrevMeta.rawHash) {
                    return otherRel;
                  }
                }
              }
            } catch {
              // ignore transient file
            }
          }
          return null;
        };

        const firstTarget = await findMovedTarget(cleanId, prevMeta, diskHash);
        if (firstTarget) {
          // Rotate docId + refresh knownFileMeta across the entire displaced swap/rotation chain
          // so stale tokens on B.md / C.md are ALSO rejected after Z.md's check!
          const rotated = new Map(); // id -> { ino, rawHash }
          rotated.set(cleanId, { ino: diskIno, birthtimeMs: Number(diskStat.birthtimeMs), rawHash: diskHash });
          let nextId = firstTarget;
          const seenChain = new Set([cleanId]);
          while (nextId && !seenChain.has(nextId) && this.knownFileMeta.has(nextId)) {
            seenChain.add(nextId);
            const nextPrev = this.knownFileMeta.get(nextId);
            try {
              const nextAbs = this.resolveSafePath(nextId);
              const [ns, nr] = await Promise.all([
                fs.stat(nextAbs, { bigint: true }),
                fs.readFile(nextAbs, 'utf8'),
              ]);
              const nextIno = ns.ino !== 0n ? String(ns.ino) : '';
              const nextHash = this.computeRawHash(nr);
              const movedTo = await findMovedTarget(nextId, nextPrev, nextHash);
              if (!movedTo) break;
              rotated.set(nextId, { ino: nextIno, birthtimeMs: Number(ns.birthtimeMs), rawHash: nextHash });
              nextId = movedTo;
            } catch {
              break;
            }
          }

          for (const [rotId, rotMeta] of rotated.entries()) {
            const freshDocId = await this.registerNewNoteHistoryIdentity(rotId);
            this.pathIdentities.set(rotId, `dt-g${this.restoreGeneration}-${freshDocId}`);
            this.knownFileMeta.set(rotId, rotMeta);
          }

          const idErr = this.buildConflictError(
            cleanId,
            diskRaw,
            diskHash,
            '原路径上的文档已被外部移走或与其他文档互换，已拒绝修改，请刷新后重试'
          );
          idErr.errorCode = 'doc_identity_changed';
          throw idErr;
        }
      }

      if (typeof expectedDocToken === 'string' && expectedDocToken.trim()) {
        const liveDocToken = this.pathIdentities.get(cleanId);
        if (!liveDocToken || liveDocToken !== expectedDocToken) {
          const idErr = this.buildConflictError(
            cleanId,
            diskRaw,
            diskHash,
            '原路径上的文档已更换为另一篇文档，已拒绝修改，请刷新后重试'
          );
          idErr.errorCode = 'doc_identity_changed';
          throw idErr;
        }
      }
      if (hasHash && expectedHash !== diskHash) {
        throw this.buildConflictError(cleanId, diskRaw, diskHash);
      }
      const baseName = path.posix.basename(cleanId, '.md');
      const liveParsed = parseNoteDocument(diskRaw, baseName);
      if (!hasHash && hasFieldsObj) {
        for (const k of patchKeys) {
          const fm = liveParsed.frontmatter || {};
          const liveExists = Object.prototype.hasOwnProperty.call(fm, k);
          const liveVal = liveExists ? fm[k] : undefined;
          const expVal = expectedFields[k];
          if (!valuesStructEqual(liveExists, liveVal, expVal)) {
            throw this.buildConflictError(
              cleanId,
              diskRaw,
              diskHash,
              `字段「${k}」已被外部修改，请刷新后重新操作`
            );
          }
        }
      }
      const fmPatchEntries = {};
      for (const [k, v] of Object.entries(safePatch)) {
        fmPatchEntries[k] = v === undefined || v === null ? null : v;
      }
      fmPatchEntries.updated = formatLocalDate();
      const nextRaw = patchFrontmatterText(diskRaw, fmPatchEntries);

      // P1-3: Verify re-parsed YAML actually reflects every patched field BEFORE writing disk!
      const verifyParsed = parseNoteDocument(nextRaw, baseName);
      const verifyFm = verifyParsed.frontmatter || {};
      for (const [k, v] of Object.entries(safePatch)) {
        if (v === undefined || v === null) {
          if (Object.prototype.hasOwnProperty.call(verifyFm, k) && verifyFm[k] !== undefined) {
            const ve = new Error(`属性「${k}」修改校验未通过（字段未能安全移除），已保持原文`);
            ve.status = 409;
            ve.errorCode = 'yaml_patch_verify_failed';
            throw ve;
          }
        } else {
          const actual = verifyFm[k];
          const ok = Array.isArray(v)
            ? Array.isArray(actual) && actual.length === v.length && v.every((item, i) => actual[i] === item)
            : actual === v;
          if (!ok) {
            const ve = new Error(`属性「${k}」修改校验未通过（实际解析值与期望不一致），已保持原文`);
            ve.status = 409;
            ve.errorCode = 'yaml_patch_verify_failed';
            throw ve;
          }
        }
      }

      await this.commitWithPreRenameCheck(cleanId, absFile, diskHash, nextRaw);
      await this.rebuildIndex();
      return this.getNote(cleanId);
    });
  }

  async listMarkdownRelPathsOnDisk() {
    const out = [];
    const walk = async (absDir, relDir) => {
      let entries;
      try {
        entries = await fs.readdir(absDir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const ent of entries) {
        if (ent.name.startsWith('.') && ent.name !== '.gitkeep') continue;
        const absChild = path.join(absDir, ent.name);
        const relChild = relDir ? `${relDir}/${ent.name}` : ent.name;
        if (ent.isDirectory()) {
          if (IGNORED_DIRS.has(ent.name)) continue;
          if (relChild === TEMPLATE_DIR) continue;
          await walk(absChild, relChild);
        } else if (ent.isFile() && ent.name.toLowerCase().endsWith('.md')) {
          out.push(relChild);
        }
      }
    };
    await walk(this.vaultDir, '');
    return out;
  }

  async listWorkFileRelPathsOnDisk() {
    const out = [];
    const walk = async (absDir, relDir) => {
      let entries;
      try {
        entries = await fs.readdir(absDir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const ent of entries) {
        if (ent.name.startsWith('.') && ent.name !== '.gitkeep') continue;
        const absChild = path.join(absDir, ent.name);
        const relChild = relDir ? `${relDir}/${ent.name}` : ent.name;
        if (ent.isDirectory()) {
          if (IGNORED_DIRS.has(ent.name)) continue;
          if (relChild === TEMPLATE_DIR) continue;
          await walk(absChild, relChild);
        } else if (ent.isFile()) {
          const lower = ent.name.toLowerCase();
          if (lower.endsWith('.md') || isDisposableInternalTempName(ent.name)) continue;
          out.push(relChild);
        }
      }
    };
    await walk(this.vaultDir, '');
    return out;
  }

  async renameOrMoveNote(id, { newTitle, newFolder, expectedHash }) {
    const oldId = toPosix(id);
    if (this.restoreFailedLock || this.restoreInProgress) {
      const err = new Error('正在执行完整备份恢复，写入已暂时锁定，请稍后再试');
      err.status = this.restoreFailedLock ? 503 : 423;
      err.errorCode = this.restoreFailedLock ? 'restore_failed_lock' : 'restore_locked';
      throw err;
    }

    return this.withStructuralLock(() =>
      this.withNoteLock(oldId, async () => {
        const absOld = this.resolveSafePath(oldId);
        let liveOldRaw;
        try {
          liveOldRaw = await fs.readFile(absOld, 'utf8');
        } catch (err) {
          if (err.code === 'ENOENT') {
            const notFound = new Error(`笔记不存在: ${oldId}`);
            notFound.status = 404;
            throw notFound;
          }
          throw err;
        }
        const liveOldHash = this.computeRawHash(liveOldRaw);
        if (typeof expectedHash === 'string' && expectedHash.trim() && expectedHash !== liveOldHash) {
          throw this.buildConflictError(oldId, liveOldRaw, liveOldHash, '源笔记已被外部修改，请刷新后重试重命名/移动');
        }

        const oldBaseName = path.posix.basename(oldId, '.md');
        const oldFolder = path.posix.dirname(oldId) === '.' ? '' : path.posix.dirname(oldId);
        const liveParsed = parseNoteDocument(liveOldRaw, oldBaseName);
        const cachedTitle = this.notes.get(oldId)?.title || liveParsed.title;

        const targetFolder = newFolder !== undefined ? toPosix(newFolder) : oldFolder;
        const sanitizedTitle = newTitle ? sanitizeFilename(newTitle) : oldBaseName;
        if (!sanitizedTitle) {
          const err = new Error('新名称不能为空');
          err.status = 400;
          throw err;
        }

        const nextId = targetFolder ? `${targetFolder}/${sanitizedTitle}.md` : `${sanitizedTitle}.md`;
        const absNew = this.resolveSafePath(nextId);
        const isSamePath = nextId === oldId;
        const isCaseOnlyRename =
          !isSamePath && process.platform === 'win32' && absOld.toLowerCase() === absNew.toLowerCase();

        // Update frontmatter title surgically ONLY when newTitle is explicitly provided; move-only preserves raw bytes verbatim!
        let updatedRaw = liveOldRaw;
        if (newTitle && newTitle.trim()) {
          updatedRaw = patchFrontmatterText(liveOldRaw, {
            title: newTitle.trim(),
            updated: formatLocalDate(),
          });
        }
        const updatedRawHash = this.computeRawHash(updatedRaw);

        if (targetFolder) {
          await fs.mkdir(this.resolveSafePath(targetFolder), { recursive: true });
        }

        // Build wikilink rewrite plan from LIVE disk files (never stale memory cache!)
        // Handles BOTH title renames AND pure moves that leave explicit path links (e.g. [[X/A#sec|alias]] -> [[W/A#sec|alias]])
        const oldIdNoExt = oldId.replace(/\.md$/i, '');
        const nextIdNoExt = nextId.replace(/\.md$/i, '');
        const oldIdNoExtLower = oldIdNoExt.toLowerCase();
        const oldTitleOrBaseCandidates = new Set(
          [oldBaseName, liveParsed.title, cachedTitle]
            .filter(Boolean)
            .map((s) => s.toLowerCase())
        );
        // P1-2: On pure move (`newTitle` omitted), preserve liveParsed.title — NEVER treat filename as a renamed title!
        const hasExplicitNewTitle = Boolean(newTitle && newTitle.trim());
        const newTargetName = hasExplicitNewTitle ? newTitle.trim() : liveParsed.title;
        const shouldRewriteTitleLinks =
          hasExplicitNewTitle && (sanitizedTitle !== oldBaseName || newTargetName !== liveParsed.title);
        const shouldRewritePathLinks = !isSamePath && !isCaseOnlyRename && nextIdNoExt.toLowerCase() !== oldIdNoExtLower;
        const refPlan = [];
        let updatedLinksCount = 0;

        if (shouldRewriteTitleLinks || shouldRewritePathLinks) {
          const diskMdPaths = await this.listMarkdownRelPathsOnDisk();
          for (const relRef of diskMdPaths) {
            if (relRef === oldId || relRef === nextId) continue;
            const absRef = this.resolveSafePath(relRef);
            if (process.platform === 'win32' && absRef.toLowerCase() === absOld.toLowerCase()) continue;
            let liveRefRaw;
            try {
              liveRefRaw = await fs.readFile(absRef, 'utf8');
            } catch {
              continue;
            }
            let fileLinksChanged = 0;
            const rewritten = rewriteWikiLinksOutsideCode(liveRefRaw, (target, alias) => {
              const hashIdx = target.indexOf('#');
              const targetPart = hashIdx === -1 ? target : target.slice(0, hashIdx);
              const anchorPart = hashIdx === -1 ? '' : target.slice(hashIdx);
              const hasPathSep = /[\\/]/.test(targetPart);
              const cleanTarget = toPosix(targetPart).replace(/^\.\//, '').replace(/\.md$/i, '').toLowerCase();

              if (hasPathSep) {
                if (cleanTarget === oldIdNoExtLower && (shouldRewritePathLinks || shouldRewriteTitleLinks)) {
                  fileLinksChanged += 1;
                  const nextTarget = `${nextIdNoExt}${anchorPart}`;
                  return alias ? `[[${nextTarget}|${alias}]]` : `[[${nextTarget}]]`;
                }
                return null;
              }
              if (shouldRewriteTitleLinks && oldTitleOrBaseCandidates.has(cleanTarget)) {
                fileLinksChanged += 1;
                const nextTarget = `${newTargetName}${anchorPart}`;
                return alias ? `[[${nextTarget}|${alias}]]` : `[[${nextTarget}]]`;
              }
              return null;
            });
            if (fileLinksChanged > 0) {
              updatedLinksCount += fileLinksChanged;
              refPlan.push({
                id: relRef,
                abs: absRef,
                oldRaw: liveRefRaw,
                oldHash: this.computeRawHash(liveRefRaw),
                newRaw: rewritten,
                newHash: this.computeRawHash(rewritten),
              });
            }
          }
        }

        // Helper: safely revert already-rewritten referrer files WITHOUT overwriting any newer external edits!
        const revertAppliedRefs = async (appliedRefs) => {
          const revertWarnings = [];
          for (let i = appliedRefs.length - 1; i >= 0; i -= 1) {
            const ref = appliedRefs[i];
            try {
              const curRefRaw = await fs.readFile(ref.abs, 'utf8');
              if (this.computeRawHash(curRefRaw) !== ref.newHash) {
                revertWarnings.push(`${ref.id}（期间被外部修改，已保留外部内容未覆盖）`);
                continue;
              }
              await this.writeFileAtomic(ref.abs, ref.oldRaw);
            } catch (rvErr) {
              revertWarnings.push(`${ref.id}（回滚失败：${rvErr.message}）`);
            }
          }
          return revertWarnings;
        };

        const applyRefs = async () => {
          const appliedRefs = [];
          try {
            for (let i = 0; i < refPlan.length; i += 1) {
              const ref = refPlan[i];
              if (this.__testHooks?.beforeRefWrite) {
                await this.__testHooks.beforeRefWrite({ refId: ref.id, index: i, total: refPlan.length });
              }
              const curRefRaw = await fs.readFile(ref.abs, 'utf8');
              if (this.computeRawHash(curRefRaw) !== ref.oldHash) {
                throw this.buildConflictError(
                  ref.id,
                  curRefRaw,
                  this.computeRawHash(curRefRaw),
                  `引用笔记「${ref.id}」在提交前被外部修改，已取消重命名`
                );
              }
              await this.writeFileAtomic(ref.abs, ref.newRaw);
              appliedRefs.push(ref);
            }
            return appliedRefs;
          } catch (refErr) {
            const warnings = await revertAppliedRefs(appliedRefs);
            if (warnings.length > 0) {
              refErr.message = `${refErr.message}（回滚提醒：${warnings.join('；')}）`;
            }
            throw refErr;
          }
        };

        const safeRemoveCreatedTarget = async () => {
          try {
            const curNewRaw = await fs.readFile(absNew, 'utf8');
            if (this.computeRawHash(curNewRaw) !== updatedRawHash) {
              return `新目标 ${nextId} 期间被外部修改，未删除`;
            }
            await fs.unlink(absNew);
            return null;
          } catch (rmErr) {
            if (rmErr.code === 'ENOENT') return null;
            return `清理新目标 ${nextId} 失败：${rmErr.message}`;
          }
        };

        this.markInternalWrite();
        const prevDocToken = this.pathIdentities.get(oldId) || this.newDocToken();

        if (isSamePath) {
          const appliedRefs = await applyRefs();
          try {
            await this.commitWithPreRenameCheck(oldId, absOld, liveOldHash, updatedRaw);
          } catch (err) {
            const warnings = await revertAppliedRefs(appliedRefs);
            if (warnings.length > 0) err.message = `${err.message}（回滚提醒：${warnings.join('；')}）`;
            throw err;
          }
        } else if (isCaseOnlyRename) {
          const appliedRefs = await applyRefs();
          const tmpName = `.case-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.tmp`;
          const stagedName = `.caseold-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.tmp`;
          const absTmp = path.join(path.dirname(absOld), tmpName);
          const absStaged = path.join(path.dirname(absOld), stagedName);
          let stagedOld = false;
          let publishedNew = false;
          try {
            await fs.writeFile(absTmp, updatedRaw, { encoding: 'utf8', flag: 'wx' });
            const checkRaw = await fs.readFile(absOld, 'utf8');
            if (this.computeRawHash(checkRaw) !== liveOldHash) {
              throw this.buildConflictError(oldId, checkRaw, this.computeRawHash(checkRaw), '源笔记在提交前被外部修改，已取消大小写重命名');
            }
            await fs.rename(absOld, absStaged);
            stagedOld = true;
            // Exclusive publish via hard link (NEVER overwrites an external file created at target path after staging!)
            try {
              await fs.link(absTmp, absNew);
              publishedNew = true;
            } catch (linkErr) {
              if (linkErr.code === 'EEXIST') {
                const existErr = new Error(`目标位置在提交前已被新文件占用，未覆盖外部文件: ${nextId}`);
                existErr.status = 409;
                existErr.conflict = true;
                existErr.errorCode = 'target_exists';
                throw existErr;
              }
              throw linkErr;
            }
            // Keep staged original (.caseold-*) safely on disk until AFTER history identity migration succeeds!
            await this.moveHistoryIdentity(oldId, nextId);
            await fs.unlink(absTmp).catch(() => {});
            await fs.unlink(absStaged).catch(() => {});
            this.pathIdentities.delete(oldId);
            this.pathIdentities.set(nextId, prevDocToken);
          } catch (err) {
            await fs.unlink(absTmp).catch(() => {});
            const notes = [];
            let oldRestored = false;
            if (stagedOld) {
              if (publishedNew) {
                // Only remove published target if we can confirm it's still our written copy!
                const canRestoreAfterRemove = await fs.readFile(absNew, 'utf8').then(
                  (cur) => this.computeRawHash(cur) === updatedRawHash,
                  () => false
                );
                if (canRestoreAfterRemove) {
                  await fs.unlink(absNew).catch(() => {});
                  const out = await this.restoreStagedOrRescue(absStaged, absOld, {
                    reason: 'note_case_rename_rollback',
                    originalRelPath: oldId,
                    expectedHash: liveOldHash,
                  });
                  oldRestored = out.restored;
                  if (!out.restored) {
                    this.attachRescueOutcome(err, out, `原路径 ${oldId}`);
                  }
                } else {
                  const out = await this.restoreStagedOrRescue(absStaged, absOld, {
                    reason: 'note_case_rename_target_changed',
                    originalRelPath: oldId,
                    expectedHash: liveOldHash,
                  });
                  oldRestored = out.restored;
                  notes.push(`目标 ${nextId} 期间被外部修改，未删除`);
                  if (!out.restored) this.attachRescueOutcome(err, out, `原路径 ${oldId}`);
                }
              } else {
                // Target was NOT published by us -> try exclusive restore back to oldId, else rescue!
                const out = await this.restoreStagedOrRescue(absStaged, absOld, {
                  reason: 'note_case_rename_publish_failed',
                  originalRelPath: oldId,
                });
                oldRestored = out.restored;
                if (!out.restored) {
                  this.attachRescueOutcome(err, out, `原路径 ${oldId}`);
                }
              }
            }
            if (!stagedOld || oldRestored) {
              const warnings = await revertAppliedRefs(appliedRefs);
              notes.push(...warnings);
            } else if (appliedRefs.length > 0) {
              notes.push('引用未回滚以避免指向外部新文件，请人工核对');
            }
            if (publishedNew && !oldRestored) {
              notes.push('历史映射未完成迁移');
            }
            if (notes.length > 0) {
              err.message = `${err.message}（${notes.join('；')}）`;
            }
            throw err;
          }
        } else {
          // P0-4: Atomically stage absOld into a private temp name FIRST so we NEVER call unlink(absOld) on a replaced file!
          const stagedName = `.nstage-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.tmp`;
          const absStaged = path.join(path.dirname(absOld), stagedName);
          let stagedOld = false;
          let createdTarget = false;
          let appliedRefs = [];
          try {
            // Check target occupancy before staging source
            try {
              await fs.writeFile(absNew, updatedRaw, { encoding: 'utf8', flag: 'wx' });
              createdTarget = true;
            } catch (err) {
              if (err.code === 'EEXIST') {
                const existErr = new Error(`目标位置已存在同名文件（不区分大小写）: ${nextId}`);
                existErr.status = 409;
                existErr.conflict = true;
                existErr.errorCode = 'target_exists';
                throw existErr;
              }
              throw err;
            }

            // Detach actual source object into private staging BEFORE checking final hash (eliminates unlink(absOld) race!)
            await fs.rename(absOld, absStaged);
            stagedOld = true;
            const stagedRaw = await fs.readFile(absStaged, 'utf8');
            if (this.computeRawHash(stagedRaw) !== liveOldHash) {
              throw this.buildConflictError(oldId, stagedRaw, this.computeRawHash(stagedRaw), '源笔记在提交前被外部原子替换，已取消移动/重命名');
            }

            appliedRefs = await applyRefs();
          } catch (err) {
            const notes = [];
            let oldRestored = !stagedOld;
            if (stagedOld) {
              const out = await this.restoreStagedOrRescue(absStaged, absOld, {
                reason: 'note_move_stage_failed',
                originalRelPath: oldId,
              });
              oldRestored = out.restored;
              if (!out.restored) {
                this.attachRescueOutcome(err, out, `原路径 ${oldId}`);
              }
            }
            if (oldRestored) {
              const refWarnings = await revertAppliedRefs(appliedRefs);
              const targetWarning = createdTarget ? await safeRemoveCreatedTarget() : null;
              notes.push(...refWarnings, ...(targetWarning ? [targetWarning] : []));
            } else {
              if (createdTarget) notes.push(`已保留目标副本 ${nextId}`);
              if (appliedRefs.length > 0) notes.push('引用未回滚以避免指向外部新文件');
            }
            if (notes.length > 0) {
              err.message = `${err.message}（回滚提醒：${notes.join('；')}）`;
            }
            throw err;
          }

          try {
            await this.moveHistoryIdentity(oldId, nextId);
            await fs.unlink(absStaged).catch(() => {});
          } catch (histErr) {
            // ONLY delete target copy if we CONFIRMED the staged original was exclusively restored to absOld!
            const rollbackNotes = [];
            const outcome = await this.restoreStagedOrRescue(absStaged, absOld, {
              reason: 'note_move_history_migration_failed',
              originalRelPath: oldId,
              expectedHash: liveOldHash,
            });
            const oldRestored = outcome.restored;
            if (!oldRestored) {
              this.attachRescueOutcome(histErr, outcome, `原路径 ${oldId}`);
              rollbackNotes.push(`已保留目标副本 ${nextId}`);
            }
            if (oldRestored) {
              const targetWarning = await safeRemoveCreatedTarget();
              const refWarnings = await revertAppliedRefs(appliedRefs);
              rollbackNotes.push(...refWarnings, ...(targetWarning ? [targetWarning] : []));
            } else if (appliedRefs.length > 0) {
              rollbackNotes.push('引用未回滚以避免指向外部新文件');
            }
            rollbackNotes.push('未完成步骤：历史映射迁移未完成');
            histErr.message = `${histErr.message}（${rollbackNotes.join('；')}）`;
            throw histErr;
          }

          this.pathIdentities.delete(oldId);
          this.pathIdentities.set(nextId, prevDocToken);
        }

        await this.rebuildIndex();
        return {
          note: this.getNote(nextId),
          updatedLinksCount,
        };
      })
    );
  }

  async duplicateNote(id) {
    const cleanId = toPosix(id);
    const existing = this.notes.get(cleanId);
    if (!existing) {
      throw new Error(`笔记不存在: ${cleanId}`);
    }
    const today = formatLocalDate();
    const copyTitle = `${existing.title} 副本`;
    const nextFm = {
      ...existing.frontmatter,
      title: copyTitle,
      pinned: false,
      created: today,
      updated: today,
    };
    const content = serializeNoteDocument(nextFm, existing.body);
    return this.createNote({
      folder: existing.folder,
      title: copyTitle,
      content,
    });
  }

  async linkMention({ sourceId, targetTitle }) {
    const cleanSource = toPosix(sourceId);
    const cleanTarget = String(targetTitle || '').trim();
    if (!cleanTarget) {
      throw new Error('目标标题不能为空');
    }

    return this.withNoteLock(cleanSource, async () => {
      const absSource = this.resolveSafePath(cleanSource);
      let liveRaw;
      try {
        liveRaw = await fs.readFile(absSource, 'utf8');
      } catch (err) {
        if (err.code === 'ENOENT') throw new Error(`源笔记不存在: ${cleanSource}`);
        throw err;
      }
      const liveHash = this.computeRawHash(liveRaw);
      let replaced = false;
      const segments = liveRaw.split(/(```[\s\S]*?```|`[^`\n]+`|\[\[[^\]]+\]\])/g);
      const lowerTarget = cleanTarget.toLowerCase();
      const updatedRaw = segments
        .map((seg, idx) => {
          if (idx % 2 === 1 || replaced) return seg;
          const pos = seg.toLowerCase().indexOf(lowerTarget);
          if (pos === -1) return seg;
          replaced = true;
          return `${seg.slice(0, pos)}[[${cleanTarget}]]${seg.slice(pos + cleanTarget.length)}`;
        })
        .join('');

      if (!replaced) {
        throw new Error(`在笔记中未找到可转换的「${cleanTarget}」文本`);
      }

      await this.commitWithPreRenameCheck(cleanSource, absSource, liveHash, updatedRaw);
      await this.rebuildIndex();
      return { updated: true, sourceId: cleanSource };
    });
  }

  async promoteIssueToSkill(issueId) {
    const cleanId = toPosix(issueId);
    const issue = this.notes.get(cleanId);
    if (!issue) {
      throw new Error(`问题笔记不存在: ${cleanId}`);
    }
    const today = formatLocalDate();
    const skillTitle = `${issue.title}-经验沉淀`;
    // Reuse existing linked SOP instead of creating duplicate copies
    const existingSop = Array.from(this.notes.values()).find(
      (n) =>
        (n.sourceIssue && n.sourceIssue === issue.id) ||
        n.title === skillTitle ||
        n.baseName === skillTitle
    );
    if (existingSop) {
      return this.getNote(existingSop.id);
    }

    const skillTags = Array.from(new Set([...(issue.tags || []), '技能沉淀', 'SOP']));
    const envBlock =
      issue.device || issue.env
        ? `- **设备 / 型号**：${issue.device || '未填写'}\n- **环境 / 版本**：${issue.env || '未填写'}\n`
        : '- **适用环境 / 版本**：\n- **关联设备**：\n';
    const body = `\n# ${skillTitle}\n\n> [!TIP] 来源问题\n> 由工作问题 [[${issue.title}]] 解决后提炼为可复用 SOP${issue.project ? `（所属项目：${issue.project}）` : ''}。\n\n## 一、适用范围与环境\n\n${envBlock}\n## 二、根因与标准排查步骤\n\n${issue.outcome ? `> 核心结论：${issue.outcome}\n\n` : ''}1. \n2. \n\n## 三、验证有效的命令 / 代码\n\n\`\`\`bash\n# 记录已验证可复用的命令或代码\n\`\`\`\n\n## 四、验证结果与回退预案\n\n- [ ] 离线验证通过\n- [ ] 实机 / 生产环境验证通过\n- **回退方式**：\n\n## 关联记录\n\n- 原始问题：[[${issue.title}]]\n${issue.project ? `- 关联项目：[[${issue.project}]]\n` : ''}`;

    const skillNote = await this.createNote({
      folder: '08-Skills-技能沉淀',
      title: skillTitle,
      content: serializeNoteDocument(
        {
          title: skillTitle,
          type: 'skill',
          status: 'growing',
          skillLevel: 'buso',
          verifiedStatus: issue.verifiedStatus || 'unverified',
          device: issue.device || undefined,
          env: issue.env || undefined,
          project: issue.project || undefined,
          sourceIssue: issue.id,
          tags: skillTags,
          created: today,
          updated: today,
        },
        body
      ),
    });

    // Update the source issue to resolved & append backlink reference safely using live disk hash
    if (!issue.body.includes(`[[${skillNote.title}]]`)) {
      const freshIssue = this.getNote(cleanId);
      if (freshIssue) {
        const nextBody = `${freshIssue.body.trimEnd()}\n\n## 沉淀技能\n\n- 已提炼为技能手册：[[${skillNote.title}]]\n`;
        await this.updateNote(cleanId, {
          frontmatter: {
            ...freshIssue.frontmatter,
            issueStatus: 'resolved',
            status: 'evergreen',
          },
          body: nextBody,
          expectedHash: freshIssue.rawHash,
        });
      }
    }

    return skillNote;
  }

  generateWeeklyReport(days = 7) {
    const safeDays = Math.max(1, Math.min(90, Number(days) || 7));
    const cutoffMs = Date.now() - safeDays * 24 * 60 * 60 * 1000;
    const today = formatLocalDate();
    const startDate = formatLocalDate(new Date(cutoffMs));

    const recentNotes = Array.from(this.notes.values()).filter((n) => {
      const dateStr = n.updated || n.created;
      if (dateStr && /^\d{4}-\d{2}-\d{2}/.test(dateStr)) {
        const parsed = new Date(`${dateStr.slice(0, 10)}T23:59:59`).getTime();
        if (!Number.isNaN(parsed)) return parsed >= cutoffMs;
      }
      return n.mtimeMs >= cutoffMs;
    });

    const projects = [];
    const resolvedIssues = [];
    const activeIssues = [];
    const skills = [];
    const logs = [];

    for (const n of recentNotes) {
      const isProject = n.type === 'project' || n.topCategory === '01-Projects-当前项目';
      const isIssue = n.type === 'issue' || n.topCategory === '07-Issues-悬赏问题';
      const isSkill =
        n.type === 'skill' ||
        n.topCategory === '08-Skills-技能沉淀' ||
        n.topCategory === '03-Resources-知识资源';
      const isDaily = n.type === 'daily' || n.topCategory === '05-Daily-日记复盘';

      if (isProject) projects.push(n);
      else if (isIssue) {
        const st = n.issueStatus || (n.status === 'evergreen' ? 'resolved' : 'open');
        if (st === 'resolved' || st === 'archived') resolvedIssues.push(n);
        else activeIssues.push(n);
      } else if (isSkill) skills.push(n);
      else if (isDaily) logs.push(n);
    }

    const lines = [
      `# 航海周报（${startDate} ~ ${today}）`,
      '',
      `> [!TIP] 本期航行战绩概览`,
      `> 推进项目 **${projects.length}** 个 · 捕获解决问题 **${resolvedIssues.length}** 个 · 跟进中问题 **${activeIssues.length}** 个 · 沉淀技能/手册 **${skills.length}** 篇 · 航海日志 **${logs.length}** 篇`,
      '',
      '## 一、本周项目进展',
      '',
    ];

    if (projects.length === 0) {
      lines.push('- 本周期暂无项目更新');
    } else {
      for (const p of projects) {
        const progress = p.taskStats.total > 0 ? `（待办 ${p.taskStats.done}/${p.taskStats.total}）` : '';
        const due = p.due ? ` · DDL: ${p.due}` : '';
        lines.push(`- **[[${p.title}]]**${progress}${due}${p.outcome ? ` — ${p.outcome}` : ''}`);
      }
    }

    lines.push('', '## 二、已解决问题与排障战果', '');
    if (resolvedIssues.length === 0) {
      lines.push('- 本周期暂无标记为已解决的问题');
    } else {
      for (const iss of resolvedIssues) {
        const prio = iss.priority ? `[${iss.priority}] ` : '';
        const proj = iss.project ? `（项目：${iss.project}）` : '';
        lines.push(`- ${prio}**[[${iss.title}]]**${proj}${iss.outcome ? ` — ${iss.outcome}` : ''}`);
      }
    }

    lines.push('', '## 三、攻坚中 / 风险阻塞问题', '');
    if (activeIssues.length === 0) {
      lines.push('- 当前暂无阻塞中的高优问题');
    } else {
      for (const iss of activeIssues) {
        const prio = iss.priority ? `[${iss.priority}] ` : '';
        const proj = iss.project ? `（项目：${iss.project}）` : '';
        lines.push(`- ${prio}**[[${iss.title}]]**${proj}`);
      }
    }

    lines.push('', '## 四、个人技能与经验沉淀', '');
    if (skills.length === 0) {
      lines.push('- 本周期暂无新增技能卡片');
    } else {
      for (const sk of skills) {
        const levelLabel =
          sk.skillLevel === 'haoshoku'
            ? '霸王色·精通'
            : sk.skillLevel === 'buso'
              ? '武装色·熟练'
              : '见闻色·掌握';
        lines.push(`- **[[${sk.title}]]** \`${levelLabel}\``);
      }
    }

    lines.push('', '## 五、下周航向与重点规划', '', '- [ ] \n- [ ] \n');

    return {
      title: `航海周报 ${startDate} 至 ${today}`,
      startDate,
      endDate: today,
      days: safeDays,
      counts: {
        projects: projects.length,
        resolvedIssues: resolvedIssues.length,
        activeIssues: activeIssues.length,
        skills: skills.length,
        logs: logs.length,
      },
      markdown: lines.join('\n'),
    };
  }

  async moveFileExclusiveToTrash(absSrc, absTrash, expectedHash = null, originalRelPath = '') {
    // P0-3 & P0-4: Atomically move actual source object into private staging FIRST,
    // and wrap EVERY post-stage operation (read, hash check, link/copy, verify) in restoreStagedOrRescue!
    const absStaged = path.join(
      path.dirname(absSrc),
      `.tstage-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.tmp`
    );
    await fs.rename(absSrc, absStaged);
    const restoreStagedOrThrow = async (baseErr, reason = 'trash_failed') => {
      const outcome = await this.restoreStagedOrRescue(absStaged, absSrc, {
        reason,
        originalRelPath: originalRelPath || path.relative(this.vaultDir, absSrc).replace(/\\/g, '/'),
      });
      this.attachRescueOutcome(baseErr, outcome, '原路径');
      throw baseErr;
    };

    let stagedBuf;
    try {
      stagedBuf = await fs.readFile(absStaged);
      const stagedHash = this.computeRawHash(stagedBuf.toString('utf8'));
      if (expectedHash && stagedHash !== expectedHash) {
        await restoreStagedOrThrow(
          this.buildConflictError(absSrc, stagedBuf.toString('utf8'), stagedHash, '磁盘文件已被外部修改，已取消删除，请刷新后重试'),
          'trash_hash_mismatch'
        );
      }

      let usedLink = false;
      try {
        await fs.link(absStaged, absTrash);
        usedLink = true;
      } catch (linkErr) {
        if (linkErr.code === 'EEXIST') {
          throw linkErr;
        }
        await fs.copyFile(absStaged, absTrash, fsConstants.COPYFILE_EXCL);
      }

      if (!usedLink) {
        const trashBuf = await fs.readFile(absTrash);
        const srcSha = crypto.createHash('sha256').update(stagedBuf).digest('hex');
        const dstSha = crypto.createHash('sha256').update(trashBuf).digest('hex');
        if (srcSha !== dstSha) {
          await fs.unlink(absTrash).catch(() => {});
          throw new Error('移入回收站校验不一致，已取消删除以保护原文件');
        }
      }
      await fs.unlink(absStaged).catch(() => {});
      return stagedBuf;
    } catch (err) {
      if (err.rescuePath || err.stagedPath) throw err;
      await restoreStagedOrThrow(err, 'trash_stage_error');
    }
  }

  async deleteNote(id, { permanent = false, expectedHash } = {}) {
    const cleanId = toPosix(id);
    if (this.restoreFailedLock || this.restoreInProgress) {
      const err = new Error('正在执行完整备份恢复，写入已暂时锁定，请稍后再试');
      err.status = this.restoreFailedLock ? 503 : 423;
      err.errorCode = this.restoreFailedLock ? 'restore_failed_lock' : 'restore_locked';
      throw err;
    }

    return this.withStructuralLock(() =>
      this.withNoteLock(cleanId, async () => {
        const absFile = this.resolveSafePath(cleanId);
        let liveBuf;
        try {
          liveBuf = await fs.readFile(absFile);
        } catch (err) {
          if (err.code === 'ENOENT') {
            const notFound = new Error(`笔记不存在: ${cleanId}`);
            notFound.status = 404;
            throw notFound;
          }
          throw err;
        }
        const liveRaw = liveBuf.toString('utf8');
        const liveHash = this.computeRawHash(liveRaw);
        if (typeof expectedHash === 'string' && expectedHash.trim() && expectedHash !== liveHash) {
          throw this.buildConflictError(cleanId, liveRaw, liveHash, '笔记已被外部修改，请刷新后再删除');
        }
        const baseName = path.posix.basename(cleanId, '.md');
        const folder = path.posix.dirname(cleanId) === '.' ? '' : path.posix.dirname(cleanId);
        const fileName = path.posix.basename(cleanId);
        const liveParsed = parseNoteDocument(liveRaw, baseName);

        this.markInternalWrite();

        if (permanent) {
          await fs.unlink(absFile);
          await this.detachHistoryIdentity(cleanId, 'permanent-delete');
          this.pathIdentities.delete(cleanId);
          await this.rebuildIndex();
          return { deletedId: cleanId, trashed: false };
        }

        await fs.mkdir(this.getTrashDir(), { recursive: true });
        const trashId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const trashFileName = `${trashId}--${fileName}`;
        const absTrashFile = path.join(this.getTrashDir(), trashFileName);

        await this.moveFileExclusiveToTrash(absFile, absTrashFile, expectedHash || null, cleanId);

        let historyDocId = null;
        try {
          historyDocId = await this.detachHistoryIdentity(cleanId, 'moved-to-trash');
          const manifest = await this.readTrashManifest();
          manifest.unshift({
            trashId,
            trashFileName,
            originalId: cleanId,
            historyDocId,
            title: liveParsed.title,
            folder,
            excerpt: liveParsed.excerpt,
            deletedAt: new Date().toISOString(),
          });
          await this.writeTrashManifest(manifest);
        } catch (err) {
          // Restore moved file back to original path if manifest/history step fails and origin is free
          try {
            await fs.link(absTrashFile, absFile);
            await fs.unlink(absTrashFile).catch(() => {});
          } catch {
            // fallback leave file safely in trash
          }
          if (historyDocId) {
            await this.restoreHistoryIdentity(cleanId, historyDocId).catch(() => {});
          }
          throw err;
        }

        this.pathIdentities.delete(cleanId);
        await this.rebuildIndex();
        return { deletedId: cleanId, trashed: true, trashId };
      })
    );
  }

  async listTrash() {
    const manifest = await this.readTrashManifest();
    const valid = [];
    for (const item of manifest) {
      const absFile = path.join(this.getTrashDir(), item.trashFileName);
      try {
        await fs.access(absFile);
        valid.push(item);
      } catch {
        // skip missing files
      }
    }
    if (valid.length !== manifest.length) {
      await this.writeTrashManifest(valid);
      this.trashCount = valid.length;
    }
    return valid;
  }

  async restoreFromTrash(trashId) {
    return this.withStructuralLock(async () => {
      const manifest = await this.readTrashManifest();
      const idx = manifest.findIndex((m) => m.trashId === trashId);
      if (idx === -1) {
        throw new Error('回收站中找不到该笔记');
      }
      const entry = manifest[idx];
      const absTrashFile = path.join(this.getTrashDir(), entry.trashFileName);
      const rawBuf = await fs.readFile(absTrashFile);
      const srcSha = crypto.createHash('sha256').update(rawBuf).digest('hex');

      const writeExclusiveCandidate = async (initialId, ext) => {
        let candidate = initialId;
        const dir = path.posix.dirname(initialId);
        const base = path.posix.basename(initialId, ext);
        let counter = 1;
        while (true) {
          const parentRel = path.posix.dirname(candidate);
          if (parentRel && parentRel !== '.') {
            await fs.mkdir(this.resolveSafePath(parentRel), { recursive: true });
          }
          const absCandidate = this.resolveSafePath(candidate);
          try {
            await fs.writeFile(absCandidate, rawBuf, { flag: 'wx' });
            const verifyBuf = await fs.readFile(absCandidate);
            const dstSha = crypto.createHash('sha256').update(verifyBuf).digest('hex');
            if (dstSha !== srcSha) {
              await fs.unlink(absCandidate).catch(() => {});
              throw new Error('还原文件校验不一致，已保留回收站原件');
            }
            return candidate;
          } catch (err) {
            if (err.code !== 'EEXIST') throw err;
            const suffix = counter === 1 ? '-恢复' : `-恢复-${counter}`;
            candidate = dir === '.' ? `${base}${suffix}${ext}` : `${dir}/${base}${suffix}${ext}`;
            counter += 1;
          }
        }
      };

      this.markInternalWrite();
      if (entry.itemType === 'file') {
        const ext = path.posix.extname(entry.originalId);
        const targetId = await writeExclusiveCandidate(entry.originalId, ext);
        await fs.unlink(absTrashFile).catch(() => {});
        manifest.splice(idx, 1);
        await this.writeTrashManifest(manifest);
        await this.rebuildIndex();
        return { restoredType: 'file', file: this.files.get(targetId) };
      }

      const targetId = await writeExclusiveCandidate(entry.originalId, '.md');
      await fs.unlink(absTrashFile).catch(() => {});
      if (entry.historyDocId) {
        await this.restoreHistoryIdentity(targetId, entry.historyDocId);
      }
      this.pathIdentities.set(targetId, this.newDocToken());
      manifest.splice(idx, 1);
      await this.writeTrashManifest(manifest);
      await this.rebuildIndex();
      return this.getNote(targetId);
    });
  }

  async deleteTrashItem(trashId) {
    const manifest = await this.readTrashManifest();
    const idx = manifest.findIndex((m) => m.trashId === trashId);
    if (idx === -1) {
      throw new Error('回收站项目不存在');
    }
    const entry = manifest[idx];
    const absTrashFile = path.join(this.getTrashDir(), entry.trashFileName);
    await fs.unlink(absTrashFile).catch(() => {});
    manifest.splice(idx, 1);
    await this.writeTrashManifest(manifest);
    this.trashCount = manifest.length;
    return { deletedTrashId: trashId };
  }

  async emptyTrash() {
    const manifest = await this.readTrashManifest();
    for (const item of manifest) {
      const absTrashFile = path.join(this.getTrashDir(), item.trashFileName);
      await fs.unlink(absTrashFile).catch(() => {});
    }
    await this.writeTrashManifest([]);
    this.trashCount = 0;
    return { cleared: manifest.length };
  }

  async renameFolder(folderPath, newName) {
    const cleanOld = toPosix(folderPath).replace(/^\/+|\/+$/g, '');
    if (!cleanOld) throw new Error('文件夹路径不能为空');
    const safeNewSegment = sanitizeFilename(String(newName || '').trim());
    if (!safeNewSegment) throw new Error('新的文件夹名称不能为空');
    const oldParts = cleanOld.split('/');
    if (oldParts.length === 1 && (IGNORED_DIRS.has(safeNewSegment) || safeNewSegment === TEMPLATE_DIR)) {
      throw new Error('不能使用系统保留目录名');
    }
    const newRel = [...oldParts.slice(0, -1), safeNewSegment].join('/');
    if (newRel === cleanOld) {
      return { oldFolder: cleanOld, newFolder: newRel, folders: this.folders };
    }

    const absOld = this.resolveSafePath(cleanOld);
    const absNew = this.resolveSafePath(newRel);
    try {
      await fs.access(absNew);
      throw new Error(`目标文件夹「${safeNewSegment}」已存在`);
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }

    this.markInternalWrite();
    await fs.rename(absOld, absNew);
    await this.moveFolderHistoryIdentities(cleanOld, newRel);
    await this.rebuildIndex();
    return { oldFolder: cleanOld, newFolder: newRel, folders: this.folders };
  }

  async toggleTodo(noteId, lineIndex, nextDone, guard = {}) {
    const cleanId = toPosix(noteId);
    if (this.restoreFailedLock || this.restoreInProgress) {
      const err = new Error('正在执行完整备份恢复，写入已暂时锁定，请稍后再试');
      err.status = this.restoreFailedLock ? 503 : 423;
      err.errorCode = this.restoreFailedLock ? 'restore_failed_lock' : 'restore_locked';
      throw err;
    }
    if (guard.requireExpectedHash && (typeof guard.expectedHash !== 'string' || !guard.expectedHash.trim())) {
      const err = new Error('缺少待办所属文档版本依据，请刷新后重试');
      err.status = 428;
      err.errorCode = 'missing_expected_hash';
      throw err;
    }
    return this.withNoteLock(cleanId, async () => {
      const absFile = this.resolveSafePath(cleanId);
      const raw = await fs.readFile(absFile, 'utf8');
      const liveHash = this.computeRawHash(raw);
      if (guard.expectedHash && guard.expectedHash !== liveHash) {
        throw this.buildConflictError(cleanId, raw, liveHash, '任务已变化，请重新确认');
      }
      // Locate exact frontmatter boundary preserving original CRLF / LF line endings & YAML byte-for-byte
      const fmMatch = raw.match(/^(---\r?\n[\s\S]*?\r?\n---\r?\n)/);
      const fmPrefix = fmMatch ? fmMatch[1] : '';
      const bodyRaw = fmMatch ? raw.slice(fmPrefix.length) : raw;
      const rawLines = bodyRaw.split(/(\r?\n)/);
      const idx = Number(lineIndex);
      const slot = idx * 2;
      if (!Number.isInteger(idx) || idx < 0 || slot >= rawLines.length) {
        const err = new Error('任务已变化，请重新确认');
        err.status = 409;
        err.conflict = true;
        err.errorCode = 'todo_line_missing';
        throw err;
      }
      const line = rawLines[slot];
      const m = line.match(/^(\s*[-*+]\s+\[)([ xX])(\]\s+)(.*)$/);
      if (!m) {
        const err = new Error('任务已变化，请重新确认');
        err.status = 409;
        err.conflict = true;
        err.errorCode = 'todo_line_changed';
        throw err;
      }
      const liveDone = m[2].toLowerCase() === 'x';
      const liveText = m[4].trim();
      if (guard.expectedText !== undefined && liveText !== String(guard.expectedText).trim()) {
        const err = new Error('任务已变化，请重新确认');
        err.status = 409;
        err.conflict = true;
        err.errorCode = 'todo_text_mismatch';
        throw err;
      }
      if (guard.expectedDone !== undefined && liveDone !== Boolean(guard.expectedDone)) {
        const err = new Error('任务状态已变更，请重新确认');
        err.status = 409;
        err.conflict = true;
        err.errorCode = 'todo_state_mismatch';
        throw err;
      }
      const shouldCheck = typeof nextDone === 'boolean' ? nextDone : !liveDone;
      rawLines[slot] = `${m[1]}${shouldCheck ? 'x' : ' '}${m[3]}${m[4]}`;
      const patchedRaw = `${fmPrefix}${rawLines.join('')}`;
      await this.commitWithPreRenameCheck(cleanId, absFile, liveHash, patchedRaw);
      await this.rebuildIndex();
      return { noteId: cleanId, line: idx, done: shouldCheck };
    });
  }

  async addTodo({ text, folder = '', noteId }) {
    const cleanText = String(text || '').trim();
    if (!cleanText) throw new Error('待办内容不能为空');

    const appendToNote = async (targetRel) =>
      this.withNoteLock(targetRel, async () => {
        const absFile = this.resolveSafePath(targetRel);
        const liveRaw = await fs.readFile(absFile, 'utf8');
        const liveHash = this.computeRawHash(liveRaw);
        const eol = liveRaw.includes('\r\n') ? '\r\n' : '\n';
        const trimmed = liveRaw.replace(/(\r?\n)+$/, '');
        const nextRaw = `${trimmed}${eol}- [ ] ${cleanText}${eol}`;
        await this.commitWithPreRenameCheck(targetRel, absFile, liveHash, nextRaw);
        await this.rebuildIndex();
        return { noteId: targetRel, text: cleanText };
      });

    if (noteId && this.notes.has(toPosix(noteId))) {
      return appendToNote(toPosix(noteId));
    }

    const cleanFolder = toPosix(folder);
    const targetId = cleanFolder ? `${cleanFolder}/待办清单.md` : '待办清单.md';
    if (this.notes.has(targetId)) {
      return appendToNote(targetId);
    }

    const today = formatLocalDate();
    const created = await this.createNote({
      folder: cleanFolder,
      title: '待办清单',
      frontmatter: {
        title: cleanFolder ? `${cleanFolder.split('/').pop()} 待办清单` : '工作待办清单',
        type: 'todo',
        status: 'growing',
        tags: ['待办'],
        created: today,
        updated: today,
      },
      content: serializeNoteDocument(
        {
          title: cleanFolder ? `${cleanFolder.split('/').pop()} 待办清单` : '工作待办清单',
          type: 'todo',
          status: 'growing',
          tags: ['待办'],
          created: today,
          updated: today,
        },
        `\n# ${cleanFolder ? `${cleanFolder.split('/').pop()} ` : '工作'}待办清单\n\n- [ ] ${cleanText}\n`
      ),
    });
    return { noteId: created.id, text: cleanText };
  }

  async deleteFolder(folderPath, { force = false } = {}) {
    const cleanFolder = toPosix(folderPath).replace(/^\/+|\/+$/g, '');
    if (!cleanFolder) throw new Error('文件夹路径不能为空');
    const absFolder = this.resolveSafePath(cleanFolder);
    const entries = await fs.readdir(absFolder);
    if (entries.length > 0 && !force) {
      throw new Error('文件夹内仍有内容，请先移出或删除其中的笔记与子目录');
    }

    let trashedNotes = 0;
    if (entries.length > 0 && force) {
      const affectedNotes = Array.from(this.notes.values()).filter(
        (n) => n.folder === cleanFolder || n.folder.startsWith(`${cleanFolder}/`)
      );
      for (const n of affectedNotes) {
        await this.deleteNote(n.id, { permanent: false });
        trashedNotes += 1;
      }
      const affectedFiles = Array.from(this.files.values()).filter(
        (f) => f.folder === cleanFolder || f.folder.startsWith(`${cleanFolder}/`)
      );
      for (const f of affectedFiles) {
        await this.deleteFile(f.id, false);
        trashedNotes += 1;
      }
      this.markInternalWrite();
      await fs.rm(absFolder, { recursive: true, force: true });
      await this.rebuildIndex();
      return { deletedFolder: cleanFolder, trashedNotes, folders: this.folders };
    }

    this.markInternalWrite();
    await fs.rmdir(absFolder);
    await this.rebuildIndex();
    return { deletedFolder: cleanFolder, trashedNotes: 0, folders: this.folders };
  }

  getFile(id) {
    const cleanId = toPosix(id);
    return this.files.get(cleanId) || null;
  }

  async createTextFile({ folder = '01-Projects-当前项目', fileName, content = '' }) {
    const cleanFolder = toPosix(folder);
    const rawName = String(fileName || '').trim();
    if (!rawName) throw new Error('文件名不能为空');
    const ext = path.extname(rawName);
    const base = sanitizeFilename(ext ? rawName.slice(0, -ext.length) : rawName) || 'untitled';
    const safeExt = (ext || '.txt').replace(/[^a-zA-Z0-9._-]/g, '').toLowerCase();
    const finalName = `${base}${safeExt}`;
    const relId = cleanFolder ? `${cleanFolder}/${finalName}` : finalName;
    const absPath = this.resolveSafePath(relId);

    await fs.mkdir(path.dirname(absPath), { recursive: true });
    this.markInternalWrite();
    try {
      await fs.writeFile(absPath, String(content ?? ''), { encoding: 'utf8', flag: 'wx' });
    } catch (err) {
      if (err.code === 'EEXIST') {
        const existErr = new Error(`文件「${finalName}」已存在`);
        existErr.status = 409;
        existErr.errorCode = 'target_exists';
        throw existErr;
      }
      throw err;
    }
    await this.rebuildIndex();
    return this.getFile(relId);
  }

  async detectAndSyncWorkFileSwap(cleanId, diskStat, diskHash, { updateMetaOnPlainChange = false } = {}) {
    const diskIno = diskStat.ino !== 0n ? String(diskStat.ino) : '';
    const prevMeta = this.knownWorkFileMeta.get(cleanId);
    let movedElsewhere = false;

    if (prevMeta && ((prevMeta.ino && diskIno && prevMeta.ino !== diskIno) || (prevMeta.rawHash && prevMeta.rawHash !== diskHash))) {
      const diskWorkPaths = await this.listWorkFileRelPathsOnDisk();
      const findMovedWorkTarget = async (srcId, srcPrevMeta, srcCurHash) => {
        for (const otherRel of diskWorkPaths) {
          if (otherRel === srcId) continue;
          try {
            const sibAbs = this.resolveSafePath(otherRel);
            const sibStat = await fs.stat(sibAbs, { bigint: true });
            const sibIno = sibStat.ino !== 0n ? String(sibStat.ino) : '';
            if (srcPrevMeta.ino && sibIno && sibIno === srcPrevMeta.ino) {
              return otherRel;
            }
            if (
              srcPrevMeta.rawHash &&
              srcCurHash !== srcPrevMeta.rawHash &&
              Number(sibStat.size) <= 5 * 1024 * 1024 &&
              classifyWorkFile(otherRel).editable
            ) {
              const otherPrev = this.knownWorkFileMeta.get(otherRel);
              if (!otherPrev || otherPrev.rawHash !== srcPrevMeta.rawHash) {
                const sibRaw = await fs.readFile(sibAbs, 'utf8');
                if (this.computeRawHash(sibRaw) === srcPrevMeta.rawHash) {
                  return otherRel;
                }
              }
            }
          } catch {
            // ignore transient
          }
        }
        return null;
      };

      const firstTarget = await findMovedWorkTarget(cleanId, prevMeta, diskHash);
      if (firstTarget) {
        movedElsewhere = true;
        // Also rotate displaced indexed paths along the swap chain
        let nextId = firstTarget;
        const seenChain = new Set([cleanId]);
        while (nextId && !seenChain.has(nextId) && this.knownWorkFileMeta.has(nextId)) {
          seenChain.add(nextId);
          const nextPrev = this.knownWorkFileMeta.get(nextId);
          try {
            const nextAbs = this.resolveSafePath(nextId);
            const [ns, nr] = await Promise.all([
              fs.stat(nextAbs, { bigint: true }),
              fs.readFile(nextAbs, 'utf8'),
            ]);
            const nextHash = this.computeRawHash(nr);
            const movedTo = await findMovedWorkTarget(nextId, nextPrev, nextHash);
            if (!movedTo) break;
            this.workFileTokens.set(nextId, this.newWorkFileToken());
            this.knownWorkFileMeta.set(nextId, {
              ino: ns.ino !== 0n ? String(ns.ino) : '',
              birthtimeMs: Number(ns.birthtimeMs),
              rawHash: nextHash,
            });
            nextId = movedTo;
          } catch {
            break;
          }
        }
      }
    }

    if (movedElsewhere) {
      const freshToken = this.newWorkFileToken();
      this.workFileTokens.set(cleanId, freshToken);
      this.knownWorkFileMeta.set(cleanId, {
        ino: diskIno,
        birthtimeMs: Number(diskStat.birthtimeMs),
        rawHash: diskHash,
      });
      return { movedElsewhere: true, fileToken: freshToken };
    }

    if (updateMetaOnPlainChange) {
      this.knownWorkFileMeta.set(cleanId, {
        ino: diskIno,
        birthtimeMs: Number(diskStat.birthtimeMs),
        rawHash: diskHash,
      });
    }
    return { movedElsewhere: false, fileToken: this.getWorkFileToken(cleanId) };
  }

  async readTextFile(id) {
    const cleanId = toPosix(id);
    const entry = this.getFile(cleanId);
    if (!entry) throw new Error('文件不存在');
    if (!entry.editable) throw new Error('该文件类型不支持在线文本编辑');
    if (entry.size > 5 * 1024 * 1024) throw new Error('文件超过 5 MB，请下载后查看');
    const absPath = this.resolveSafePath(entry.id);
    const [diskStat, content] = await Promise.all([
      fs.stat(absPath, { bigint: true }),
      fs.readFile(absPath, 'utf8'),
    ]);
    const rawHash = this.computeRawHash(content);
    const { fileToken } = await this.detectAndSyncWorkFileSwap(entry.id, diskStat, rawHash, {
      updateMetaOnPlainChange: true,
    });
    return {
      ...entry,
      content,
      rawHash,
      fileToken,
    };
  }

  async saveTextFile(id, content, { expectedHash, expectedFileToken, requireExpectedHash = false } = {}) {
    const cleanId = toPosix(id);
    if (this.restoreFailedLock || this.restoreInProgress) {
      const err = new Error('正在执行完整备份恢复，写入已暂时锁定，请稍后再试');
      err.status = this.restoreFailedLock ? 503 : 423;
      err.errorCode = this.restoreFailedLock ? 'restore_failed_lock' : 'restore_locked';
      throw err;
    }
    if (requireExpectedHash && (typeof expectedHash !== 'string' || !expectedHash.trim())) {
      const err = new Error('缺少工作文件版本依据（expectedHash），已拒绝覆盖以保护外部最新版本');
      err.status = 428;
      err.errorCode = 'missing_expected_hash';
      throw err;
    }
    return this.withNoteLock(`file:${cleanId}`, async () => {
      const absPath = this.resolveSafePath(cleanId);
      let diskStat;
      let diskRaw;
      try {
        [diskStat, diskRaw] = await Promise.all([
          fs.stat(absPath, { bigint: true }),
          fs.readFile(absPath, 'utf8'),
        ]);
      } catch (err) {
        if (err.code === 'ENOENT') {
          const delErr = new Error(`工作文件已被外部删除或移动，未重建原路径: ${cleanId}`);
          delErr.status = 409;
          delErr.conflict = true;
          delErr.deletedExternally = true;
          delErr.errorCode = 'deleted_externally';
          throw delErr;
        }
        throw err;
      }

      const diskHash = this.computeRawHash(diskRaw);

      // Detect unindexed external move-and-replace across the entire vault (by inode or rawHash)
      const swap = await this.detectAndSyncWorkFileSwap(cleanId, diskStat, diskHash, {
        updateMetaOnPlainChange: false,
      });
      if (swap.movedElsewhere) {
        const idErr = new Error(`工作文件「${cleanId}」已被外部移走并替换为新文件，已保留双方内容`);
        idErr.status = 409;
        idErr.conflict = true;
        idErr.errorCode = 'file_identity_changed';
        idErr.diskHash = diskHash;
        idErr.diskContent = diskRaw;
        idErr.diskFileToken = swap.fileToken;
        throw idErr;
      }

      if (typeof expectedFileToken === 'string' && expectedFileToken.trim()) {
        const liveToken = this.workFileTokens.get(cleanId);
        if (!liveToken || liveToken !== expectedFileToken) {
          const nextToken = liveToken || this.getWorkFileToken(cleanId);
          const tokErr = new Error(`工作文件「${cleanId}」身份已变化，请刷新后重试`);
          tokErr.status = 409;
          tokErr.conflict = true;
          tokErr.errorCode = 'file_identity_changed';
          tokErr.diskHash = diskHash;
          tokErr.diskContent = diskRaw;
          tokErr.diskFileToken = nextToken;
          throw tokErr;
        }
      }

      if (typeof expectedHash === 'string' && expectedHash && expectedHash !== diskHash) {
        const conflictErr = new Error(`检测到外部修改冲突：工作文件「${cleanId}」已被其他程序更新，已保留双方内容`);
        conflictErr.status = 409;
        conflictErr.conflict = true;
        conflictErr.errorCode = 'hash_mismatch';
        conflictErr.diskHash = diskHash;
        conflictErr.diskContent = diskRaw;
        conflictErr.diskFileToken = this.getWorkFileToken(cleanId);
        throw conflictErr;
      }

      const entry = this.getFile(cleanId);
      if (entry && !entry.editable) throw new Error('该文件类型不支持在线编辑');
      const nextText = String(content ?? '');
      const diskIno = diskStat.ino !== 0n ? String(diskStat.ino) : '';
      const dirName = path.dirname(absPath);
      const stamp = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      // P0-2: Write new bytes to disposable `.wsnew-*`, detach actual current target to `.wsold-*`,
      // verify detached object matches `diskHash` & inode, then publish EXCLUSIVELY via `fs.link`!
      // NEVER perform overwriting `fs.rename(tmpPath, absPath)`!
      const absNewTmp = path.join(dirName, `.wsnew-${stamp}.tmp`);
      const absStagedOld = path.join(dirName, `.wsold-${stamp}.tmp`);
      let stagedOld = false;
      let publishedNew = false;

      await fs.writeFile(absNewTmp, nextText, { encoding: 'utf8', flag: 'wx' });
      try {
        await this.__testHooks?.beforeWorkFileStage?.({ id: cleanId, absPath, absNewTmp, absStagedOld });
        this.markInternalWrite();
        try {
          await fs.rename(absPath, absStagedOld);
          stagedOld = true;
        } catch (renErr) {
          if (renErr.code === 'ENOENT') {
            const delErr = new Error(`工作文件已被外部删除或移动，未重建原路径: ${cleanId}`);
            delErr.status = 409;
            delErr.conflict = true;
            delErr.deletedExternally = true;
            delErr.errorCode = 'deleted_externally';
            throw delErr;
          }
          throw renErr;
        }

        const [stagedStat, stagedRaw] = await Promise.all([
          fs.stat(absStagedOld, { bigint: true }),
          fs.readFile(absStagedOld, 'utf8'),
        ]);
        const stagedHash = this.computeRawHash(stagedRaw);
        const stagedIno = stagedStat.ino !== 0n ? String(stagedStat.ino) : '';
        if (stagedHash !== diskHash || (diskIno && stagedIno && stagedIno !== diskIno)) {
          // External process replaced absPath right before staging! Restore the detached EXTERNAL object exclusively!
          const outcome = await this.restoreStagedOrRescue(absStagedOld, absPath, {
            reason: 'work_file_save_pre_stage_replaced',
            originalRelPath: cleanId,
          });
          stagedOld = false;
          const liveNowRaw = outcome.restored ? stagedRaw : await fs.readFile(absPath, 'utf8').catch(() => stagedRaw);
          const liveNowHash = this.computeRawHash(liveNowRaw);
          const raceErr = new Error(`保存前检测到工作文件「${cleanId}」被外部原子替换，已取消覆盖并保留外部内容`);
          raceErr.status = 409;
          raceErr.conflict = true;
          raceErr.errorCode = stagedIno && diskIno && stagedIno !== diskIno ? 'file_identity_changed' : 'hash_mismatch';
          raceErr.diskHash = liveNowHash;
          raceErr.diskContent = liveNowRaw;
          raceErr.diskFileToken = this.newWorkFileToken();
          this.workFileTokens.set(cleanId, raceErr.diskFileToken);
          this.attachRescueOutcome(raceErr, outcome, `原路径 ${cleanId}`);
          throw raceErr;
        }

        await this.__testHooks?.beforeWorkFilePublish?.({ id: cleanId, absPath, absNewTmp, absStagedOld });
        let usedLink = false;
        try {
          await fs.link(absNewTmp, absPath);
          usedLink = true;
          publishedNew = true;
        } catch (linkErr) {
          if (linkErr.code === 'EEXIST') {
            // Brand-new external file appeared at absPath AFTER we detached old file! NEVER overwrite it!
            const outcome = await this.restoreStagedOrRescue(absStagedOld, absPath, {
              reason: 'work_file_save_publish_occupied',
              originalRelPath: cleanId,
            });
            stagedOld = false;
            const liveNowRaw = await fs.readFile(absPath, 'utf8').catch(() => undefined);
            const liveNowHash = liveNowRaw !== undefined ? this.computeRawHash(liveNowRaw) : undefined;
            const freshToken = this.newWorkFileToken();
            this.workFileTokens.set(cleanId, freshToken);
            const existErr = new Error(`保存发布时「${cleanId}」已被外部新建文件占用，已保留外部内容与你的草稿`);
            existErr.status = 409;
            existErr.conflict = true;
            existErr.errorCode = 'file_identity_changed';
            if (liveNowHash !== undefined) existErr.diskHash = liveNowHash;
            if (liveNowRaw !== undefined) existErr.diskContent = liveNowRaw;
            existErr.diskFileToken = freshToken;
            this.attachRescueOutcome(existErr, outcome, `原路径 ${cleanId}`);
            throw existErr;
          }
          // Fallback for filesystems without hardlink support (still exclusive!)
          await fs.copyFile(absNewTmp, absPath, fsConstants.COPYFILE_EXCL);
          publishedNew = true;
          const pubRaw = await fs.readFile(absPath, 'utf8');
          if (this.computeRawHash(pubRaw) !== this.computeRawHash(nextText)) {
            await fs.unlink(absPath).catch(() => {});
            publishedNew = false;
            throw new Error('保存校验不一致，已回滚以保护原文件');
          }
        }

        if (usedLink) {
          const pubStat = await fs.stat(absPath, { bigint: true });
          this.knownWorkFileMeta.set(cleanId, {
            ino: pubStat.ino !== 0n ? String(pubStat.ino) : '',
            birthtimeMs: Number(pubStat.birthtimeMs),
            rawHash: this.computeRawHash(nextText),
          });
        }
        await fs.unlink(absNewTmp).catch(() => {});
        await fs.unlink(absStagedOld).catch(() => {});
      } catch (err) {
        await fs.unlink(absNewTmp).catch(() => {});
        if (stagedOld && !publishedNew) {
          const outcome = await this.restoreStagedOrRescue(absStagedOld, absPath, {
            reason: 'work_file_save_error',
            originalRelPath: cleanId,
          });
          this.attachRescueOutcome(err, outcome, `原路径 ${cleanId}`);
        }
        throw err;
      }

      await this.rebuildIndex();
      return {
        ...this.getFile(cleanId),
        content: nextText,
        rawHash: this.computeRawHash(nextText),
        fileToken: this.getWorkFileToken(cleanId),
      };
    });
  }

  async renameOrMoveFile(id, { newName, newFolder, expectedHash }) {
    return this.withStructuralLock(async () => {
      const cleanId = toPosix(id);
      const absOld = this.resolveSafePath(cleanId);
      let origRaw;
      try {
        origRaw = await fs.readFile(absOld);
      } catch (err) {
        if (err.code === 'ENOENT') {
          const nf = new Error('文件不存在');
          nf.status = 404;
          throw nf;
        }
        throw err;
      }
      const liveHash = this.computeRawHash(origRaw.toString('utf8'));
      if (typeof expectedHash === 'string' && expectedHash.trim() && expectedHash !== liveHash) {
        const cErr = new Error(`工作文件「${cleanId}」已被外部修改，请刷新后再移动/重命名`);
        cErr.status = 409;
        cErr.conflict = true;
        cErr.errorCode = 'hash_mismatch';
        throw cErr;
      }

      const oldFolder = path.posix.dirname(cleanId) === '.' ? '' : path.posix.dirname(cleanId);
      const oldFileName = path.posix.basename(cleanId);
      const oldExt = path.extname(oldFileName);
      const targetFolder = newFolder !== undefined ? toPosix(newFolder) : oldFolder;
      const desiredName = newName ? String(newName).trim() : oldFileName;
      const ext = path.extname(desiredName) || oldExt;
      const base = sanitizeFilename(path.extname(desiredName) ? desiredName.slice(0, -ext.length) : desiredName);
      if (!base) throw new Error('文件名不能为空');
      const safeExt = ext.replace(/[^a-zA-Z0-9._-]/g, '').toLowerCase();
      const finalName = `${base}${safeExt}`;
      const newId = targetFolder ? `${targetFolder}/${finalName}` : finalName;
      if (newId === cleanId) return this.getFile(cleanId);

      const absNew = this.resolveSafePath(newId);
      await fs.mkdir(path.dirname(absNew), { recursive: true });
      this.markInternalWrite();

      // P0-3 & P0-4: Atomically detach source object into private `.fcase-*` FIRST,
      // wrap ALL post-stage operations (read, hash check, link/copy, verify) in restoreStagedOrRescue!
      const prevToken = this.workFileTokens.get(cleanId) || this.newWorkFileToken();
      const absStaged = path.join(
        path.dirname(absOld),
        `.fcase-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.tmp`
      );
      await fs.rename(absOld, absStaged);
      const restoreAndThrow = async (err, reason = 'file_rename_failed') => {
        const outcome = await this.restoreStagedOrRescue(absStaged, absOld, {
          reason,
          originalRelPath: cleanId,
        });
        this.attachRescueOutcome(err, outcome, `原路径 ${cleanId}`);
        throw err;
      };

      try {
        const stagedBuf = await fs.readFile(absStaged);
        const stagedHash = this.computeRawHash(stagedBuf.toString('utf8'));
        if (expectedHash && stagedHash !== expectedHash) {
          const cErr = new Error(`工作文件「${cleanId}」在提交前被外部替换，已取消移动/重命名`);
          cErr.status = 409;
          cErr.conflict = true;
          cErr.errorCode = 'hash_mismatch';
          await restoreAndThrow(cErr, 'file_rename_hash_mismatch');
        }

        try {
          await fs.link(absStaged, absNew);
        } catch (err) {
          if (err.code === 'EEXIST') {
            const existErr = new Error(`目标位置已存在同名文件（不区分大小写）: ${finalName}`);
            existErr.status = 409;
            existErr.conflict = true;
            existErr.errorCode = 'target_exists';
            await restoreAndThrow(existErr, 'file_rename_target_exists');
          }
          if (err.code === 'EXDEV') {
            await fs.copyFile(absStaged, absNew, fsConstants.COPYFILE_EXCL);
            const dstBuf = await fs.readFile(absNew);
            if (crypto.createHash('sha256').update(stagedBuf).digest('hex') !== crypto.createHash('sha256').update(dstBuf).digest('hex')) {
              await fs.unlink(absNew).catch(() => {});
              throw new Error('跨卷移动校验不一致，已取消移动');
            }
          } else {
            throw err;
          }
        }
        await fs.unlink(absStaged).catch(() => {});
      } catch (err) {
        if (err.rescuePath || err.stagedPath) throw err;
        await restoreAndThrow(err, 'file_rename_stage_error');
      }
      this.workFileTokens.delete(cleanId);
      this.workFileTokens.set(newId, prevToken);
      await this.rebuildIndex();
      return this.getFile(newId);
    });
  }

  async deleteFile(id, permanent = false) {
    return this.withStructuralLock(async () => {
      const cleanId = toPosix(id);
      const absPath = this.resolveSafePath(cleanId);
      let stat;
      try {
        stat = await fs.stat(absPath);
      } catch (err) {
        if (err.code === 'ENOENT') {
          const nf = new Error('文件不存在');
          nf.status = 404;
          throw nf;
        }
        throw err;
      }
      const fileName = path.posix.basename(cleanId);
      const folder = path.posix.dirname(cleanId) === '.' ? '' : path.posix.dirname(cleanId);
      const { kind } = classifyWorkFile(fileName);

      if (permanent) {
        this.markInternalWrite();
        await fs.unlink(absPath);
        await this.rebuildIndex();
        return { deletedId: cleanId, trashed: false };
      }

      const trashId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const trashFileName = `${trashId}-${sanitizeFilename(fileName) || 'file'}`;
      await fs.mkdir(this.getTrashDir(), { recursive: true });
      const absTrash = path.join(this.getTrashDir(), trashFileName);
      this.markInternalWrite();
      await this.moveFileExclusiveToTrash(absPath, absTrash, null, cleanId);

      try {
        const manifest = await this.readTrashManifest();
        manifest.unshift({
          trashId,
          trashFileName,
          originalId: cleanId,
          itemType: 'file',
          fileKind: kind,
          title: fileName,
          folder,
          excerpt: `${kind.toUpperCase()} 文件 · ${(stat.size / 1024).toFixed(1)} KB`,
          deletedAt: new Date().toISOString(),
        });
        await this.writeTrashManifest(manifest);
      } catch (err) {
        const outcome = await this.restoreStagedOrRescue(absTrash, absPath, {
          reason: 'file_trash_manifest_failed',
          originalRelPath: cleanId,
        });
        this.attachRescueOutcome(err, outcome, `原路径 ${cleanId}`);
        throw err;
      }

      await this.rebuildIndex();
      return { deletedId: cleanId, trashed: true, trashId };
    });
  }

  async createFolder(folderPath) {
    const cleanFolder = toPosix(folderPath);
    if (!cleanFolder) throw new Error('文件夹路径不能为空');
    const segments = cleanFolder.split('/').map(sanitizeFilename).filter(Boolean);
    if (segments.length === 0) throw new Error('无效的文件夹名称');
    const safeRel = segments.join('/');
    if (IGNORED_DIRS.has(segments[0]) || segments[0] === TEMPLATE_DIR) {
      throw new Error('不能使用系统保留目录名');
    }
    const absFolder = this.resolveSafePath(safeRel);
    this.markInternalWrite();
    await fs.mkdir(absFolder, { recursive: true });
    await this.rebuildIndex();
    return { folder: safeRel, folders: this.folders };
  }

  async ensureDailyNote(dateStr = formatLocalDate(), dailyFolder = '05-Daily-日记复盘') {
    const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr : formatLocalDate();
    const expectedId = `${toPosix(dailyFolder)}/${cleanDate}.md`;
    if (this.notes.has(expectedId)) {
      return { note: this.getNote(expectedId), created: false };
    }

    const created = await this.createNote({
      folder: dailyFolder,
      title: cleanDate,
      templateId: `${TEMPLATE_DIR}/06-每日复盘.md`,
      frontmatter: {
        title: `${cleanDate} 日记与复盘`,
        type: 'daily',
        status: 'seed',
        tags: ['日记'],
      },
    });
    return { note: created, created: true };
  }

  search(query = '', filters = {}) {
    const {
      tag,
      folder,
      status,
      type,
      project,
      verifiedStatus,
      includeArchived = false,
    } = filters;
    const rawQuery = String(query || '').trim();
    const fullQuery = rawQuery.toLowerCase();
    const terms = tokenizeQuery(rawQuery);
    const results = [];

    for (const note of this.notes.values()) {
      const summary = this.toSummary(note);
      if (!includeArchived && summary.archived && !status) continue;
      if (tag && !note.tags.includes(tag)) continue;
      if (folder && !(note.folder === folder || note.folder.startsWith(`${folder}/`))) continue;
      if (status && note.status !== status) continue;
      if (type && summary.effectiveType !== type && note.type !== type) continue;
      if (project && (note.project || '') !== project && note.title !== project) continue;
      if (verifiedStatus && (note.verifiedStatus || 'unverified') !== verifiedStatus) continue;

      if (!fullQuery) {
        results.push({
          ...summary,
          score: note.pinned ? 10 : 1,
          matchSnippet: note.excerpt,
          matchLine: null,
        });
        continue;
      }

      // Full searchable body INCLUDES all fenced code blocks, terminal commands, IPs, paths, comments & tables!
      const searchableBody = note.searchText || note.body || '';
      const titleLower = note.title.toLowerCase();
      const tagsLower = note.tags.join(' ').toLowerCase();
      const folderLower = note.folder.toLowerCase();
      const metaLower = [note.project, note.device, note.env, note.outcome, note.nextAction, note.blockedReason]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      const headingsLower = note.headings.map((h) => h.text).join(' ').toLowerCase();
      const bodyLower = searchableBody.toLowerCase();

      let score = 0;
      let matchedAll = true;
      let firstMatchPos = -1;
      let matchSource = 'body';

      // Exact literal substring match (handles /dev/ttyUSB0, 192.168.2.16, ACK timeout, model.safetensors, 验证有效)
      if (titleLower.includes(fullQuery)) score += 25;
      if (metaLower.includes(fullQuery)) score += 12;
      if (tagsLower.includes(fullQuery)) score += 10;
      if (headingsLower.includes(fullQuery)) score += 8;
      const literalBodyIdx = bodyLower.indexOf(fullQuery);
      if (literalBodyIdx !== -1) {
        score += 14;
        firstMatchPos = literalBodyIdx;
      }

      for (const term of terms) {
        let termHits = 0;
        if (titleLower.includes(term)) {
          score += 10;
          termHits++;
        }
        if (tagsLower.includes(term)) {
          score += 6;
          termHits++;
        }
        if (metaLower.includes(term)) {
          score += 5;
          termHits++;
        }
        if (headingsLower.includes(term)) {
          score += 5;
          termHits++;
        }
        if (folderLower.includes(term)) {
          score += 2;
          termHits++;
        }
        const idx = bodyLower.indexOf(term);
        if (idx !== -1) {
          score += 3;
          termHits++;
          if (firstMatchPos === -1) firstMatchPos = idx;
        }
        if (termHits === 0) {
          matchedAll = false;
        }
      }

      if (score > 0 && (matchedAll || literalBodyIdx !== -1 || score >= 8)) {
        let matchSnippet = note.excerpt;
        let matchLine = null;
        if (firstMatchPos !== -1) {
          const lineStart = searchableBody.lastIndexOf('\n', firstMatchPos) + 1;
          const lineEndRaw = searchableBody.indexOf('\n', firstMatchPos);
          const lineEnd = lineEndRaw === -1 ? searchableBody.length : lineEndRaw;
          matchLine = searchableBody.slice(0, firstMatchPos).split('\n').length;
          const lineText = searchableBody.slice(lineStart, lineEnd).trim();
          const start = Math.max(0, firstMatchPos - 40);
          const end = Math.min(searchableBody.length, firstMatchPos + Math.max(fullQuery.length, 20) + 90);
          const rawSnippet = (lineText.length >= fullQuery.length && lineText.length <= 180)
            ? lineText
            : searchableBody.slice(start, end).replace(/\s+/g, ' ');
          matchSnippet =
            (start > 0 && rawSnippet !== lineText ? '...' : '') +
            rawSnippet +
            (end < searchableBody.length && rawSnippet !== lineText ? '...' : '');
          // Check if match is inside a fenced code block
          const fenceCountBefore = (searchableBody.slice(0, firstMatchPos).match(/^\s*```/gm) || []).length;
          if (fenceCountBefore % 2 === 1) matchSource = 'code';
        }
        results.push({
          ...summary,
          score,
          matchSnippet,
          matchLine,
          matchSource,
        });
      }
    }

    results.sort((a, b) => b.score - a.score || b.mtimeMs - a.mtimeMs);
    return results;
  }

  async searchFiles(query = '', filters = {}) {
    const fullQuery = String(query || '').trim().toLowerCase();
    const { folder } = filters;
    const matches = [];
    for (const file of this.files.values()) {
      if (folder && !(file.folder === folder || file.folder.startsWith(`${folder}/`))) continue;
      if (!fullQuery) continue;
      const nameHit = file.fileName.toLowerCase().includes(fullQuery) || file.folder.toLowerCase().includes(fullQuery);
      let snippet = '';
      let matchedContent = false;
      if (file.editable && file.size <= 512 * 1024) {
        try {
          const text = await fs.readFile(this.resolveSafePath(file.id), 'utf8');
          const idx = text.toLowerCase().indexOf(fullQuery);
          if (idx !== -1) {
            matchedContent = true;
            const start = Math.max(0, idx - 30);
            const end = Math.min(text.length, idx + fullQuery.length + 80);
            snippet = text.slice(start, end).replace(/\s+/g, ' ').trim();
          }
        } catch {
          // ignore unreadable files
        }
      }
      if (nameHit || matchedContent) {
        matches.push({ ...file, snippet: snippet || `位于 ${file.folder || '根目录'}` });
      }
    }
    return matches.slice(0, 20);
  }

  findRelevantNotesForQuery(query, limit = 6, priorityNoteId = null) {
    const ranked = this.search(query);
    const chosen = [];
    const seen = new Set();

    if (priorityNoteId && this.notes.has(priorityNoteId)) {
      const pNote = this.notes.get(priorityNoteId);
      chosen.push(pNote);
      seen.add(pNote.id);
    }

    for (const item of ranked) {
      if (chosen.length >= limit) break;
      if (seen.has(item.id)) continue;
      const full = this.notes.get(item.id);
      if (full) {
        chosen.push(full);
        seen.add(item.id);
      }
    }

    // Fallback: if no search hit, include recent pinned/evergreen notes for context
    if (chosen.length === 0) {
      const fallback = Array.from(this.notes.values())
        .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.mtimeMs - a.mtimeMs)
        .slice(0, limit);
      return fallback;
    }

    return chosen;
  }

  getGraphData() {
    const nodes = [];
    const nodeIds = new Set();
    const links = [];
    const edgeSeen = new Set();
    const phantomNodes = new Map();

    for (const note of this.notes.values()) {
      const backlinkCount = (this.backlinks.get(note.id) || []).length;
      const outResolved = note.outgoingLinks.filter((l) => l.resolved).length;
      nodes.push({
        id: note.id,
        title: note.title,
        folder: note.folder,
        topCategory: note.topCategory,
        color: PARA_LABELS[note.topCategory]?.color || '#64748b',
        status: note.status,
        type: note.type,
        tags: note.tags,
        degree: backlinkCount + outResolved,
        isPhantom: false,
      });
      nodeIds.add(note.id);
    }

    for (const note of this.notes.values()) {
      for (const link of note.outgoingLinks) {
        if (link.resolved && link.targetId && link.targetId !== note.id) {
          const edgeKey = `${note.id}-->${link.targetId}`;
          if (!edgeSeen.has(edgeKey)) {
            edgeSeen.add(edgeKey);
            links.push({
              source: note.id,
              target: link.targetId,
              kind: 'wikilink',
            });
          }
        } else if (!link.resolved && link.target) {
          const phantomId = `__missing__:${link.target}`;
          if (!phantomNodes.has(phantomId)) {
            phantomNodes.set(phantomId, {
              id: phantomId,
              title: link.target,
              folder: '未创建笔记',
              topCategory: 'missing',
              color: '#94a3b8',
              status: 'seed',
              type: 'missing',
              tags: [],
              degree: 1,
              isPhantom: true,
            });
          } else {
            phantomNodes.get(phantomId).degree += 1;
          }
          const edgeKey = `${note.id}-->${phantomId}`;
          if (!edgeSeen.has(edgeKey)) {
            edgeSeen.add(edgeKey);
            links.push({
              source: note.id,
              target: phantomId,
              kind: 'unresolved',
            });
          }
        }
      }
    }

    for (const pNode of phantomNodes.values()) {
      nodes.push(pNode);
    }

    return { nodes, links };
  }

  startWatcher(onExternalChange) {
    if (this.watcher) return;
    this.watcher = chokidar.watch(this.vaultDir, {
      ignored: (filePath) => {
        const rel = toPosix(path.relative(this.vaultDir, filePath));
        if (!rel) return false;
        const top = rel.split('/')[0];
        return IGNORED_DIRS.has(top) || rel.startsWith('.');
      },
      ignoreInitial: true,
      awaitWriteFinish: {
        stabilityThreshold: 200,
        pollInterval: 80,
      },
    });

    let timer = null;
    const scheduleRefresh = (eventName, changedPath) => {
      if (Date.now() < this.internalWriteLockUntil) return;
      clearTimeout(timer);
      timer = setTimeout(async () => {
        try {
          await this.rebuildIndex();
          onExternalChange?.({ event: eventName, path: toPosix(path.relative(this.vaultDir, changedPath)) });
        } catch (err) {
          console.error('[VaultWatcher] Failed to refresh index:', err);
        }
      }, 220);
    };

    this.watcher
      .on('add', (p) => scheduleRefresh('add', p))
      .on('change', (p) => scheduleRefresh('change', p))
      .on('unlink', (p) => scheduleRefresh('unlink', p))
      .on('addDir', (p) => scheduleRefresh('addDir', p))
      .on('unlinkDir', (p) => scheduleRefresh('unlinkDir', p));
  }

  async stopWatcher() {
    if (this.watcher) {
      await this.watcher.close();
      this.watcher = null;
    }
  }
}

/**
 * Rewrite [[target]] or [[target|alias]] outside fenced code blocks and inline code.
 */
function rewriteWikiLinksOutsideCode(markdown, replacer) {
  const parts = String(markdown || '').split(/(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]+`)/g);
  return parts
    .map((part, idx) => {
      // Odd indices are code blocks / inline code matched by capturing group
      if (idx % 2 === 1) return part;
      return part.replace(/\[\[([^\]|\n]+?)(?:\|([^\]\n]+?))?\]\]/g, (full, target, alias) => {
        const replaced = replacer(target.trim(), alias ? alias.trim() : null);
        return replaced ?? full;
      });
    })
    .join('');
}
