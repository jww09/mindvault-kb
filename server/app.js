import express from 'express';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import multer from 'multer';
import archiver from 'archiver';
import mammoth from 'mammoth';
import { extractZipBufferCrossPlatform } from './zipExtractor.js';
import {
  CLIENT_DIST_DIR,
  DEFAULT_DATA_DIR,
  DEFAULT_VAULT_DIR,
  PORTABLE_SETTINGS_FIELDS,
  createSettingsStore,
  toPortableSettings,
} from './config.js';
import { VaultService, sanitizeFilename, toPosix } from './vaultService.js';
import {
  callChatCompletion,
  chatWithVault,
  runNoteAiAction,
  streamChatWithVault,
  testAiConnection,
} from './aiService.js';

export async function createApp(options = {}) {
  const vaultDir = path.resolve(options.vaultDir || DEFAULT_VAULT_DIR);
  const dataDir = path.resolve(options.dataDir || DEFAULT_DATA_DIR);
  const clientDistDir = options.clientDistDir ?? CLIENT_DIST_DIR;
  const testHooks = options.__testHooks || null;

  const vaultService = new VaultService(vaultDir, { dataDir, __testHooks: testHooks });
  await vaultService.rebuildIndex();
  const settingsStore = createSettingsStore(dataDir);

  const app = express();
  app.use(express.json({ limit: '10mb' }));

  // P0-C: Real WriteGate barrier for exclusive backup restore (drains active writes, rejects new writes with 423)
  let activeWrites = 0;
  let draining = false;
  let exclusiveRestore = false;
  let drainWaiters = [];

  const notifyDrain = () => {
    if (activeWrites === 0 && drainWaiters.length > 0) {
      const waiters = drainWaiters;
      drainWaiters = [];
      for (const resolve of waiters) resolve();
    }
  };

  const acquireExclusiveForRestore = async () => {
    if (draining || exclusiveRestore) return false;
    draining = true;
    if (activeWrites > 0) {
      await new Promise((resolve) => drainWaiters.push(resolve));
    }
    exclusiveRestore = true;
    draining = false;
    vaultService.restoreInProgress = true;
    return true;
  };

  const releaseExclusiveForRestore = () => {
    exclusiveRestore = false;
    draining = false;
    vaultService.restoreInProgress = false;
  };

  const WRITE_PATH_PREFIXES = new Set([
    '/api/notes',
    '/api/notes/rename',
    '/api/notes/duplicate',
    '/api/notes/link-mention',
    '/api/notes/daily',
    '/api/notes/metadata',
    '/api/notes/history/restore',
    '/api/issues/promote-skill',
    '/api/trash',
    '/api/trash/restore',
    '/api/todos/toggle',
    '/api/todos/add',
    '/api/folders',
    '/api/folders/rename',
    '/api/files/upload',
    '/api/files/create',
    '/api/files/text',
    '/api/files/rename',
    '/api/files',
    '/api/assets',
    '/api/import',
    '/api/settings',
    '/api/vault/reindex',
  ]);

  app.use((req, res, next) => {
    const isWriteMethod = req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH' || req.method === 'DELETE';
    if (!isWriteMethod || !WRITE_PATH_PREFIXES.has(req.path)) {
      return next();
    }
    if (vaultService.restoreFailedLock) {
      return res.status(503).json({
        error: '上次恢复回滚失败，知识库已锁定以防止继续损坏，请先人工检查安全快照',
        errorCode: 'restore_failed_lock',
      });
    }
    if (draining || exclusiveRestore) {
      return res.status(423).json({
        error: '正在执行完整备份恢复，写入已暂时锁定，请稍后重试',
        errorCode: 'restore_locked',
      });
    }
    activeWrites += 1;
    let released = false;
    let httpDone = false;
    let holdCount = 0;
    const maybeRelease = () => {
      if (released || !httpDone || holdCount > 0) return;
      released = true;
      activeWrites = Math.max(0, activeWrites - 1);
      notifyDrain();
    };
    const markHttpDone = () => {
      httpDone = true;
      maybeRelease();
    };
    // Keeps WriteGate held until BOTH HTTP response ends AND actual async disk op completes (even if client aborts!)
    res.locals.runWrite = async (fn) => {
      holdCount += 1;
      try {
        return await fn();
      } finally {
        holdCount = Math.max(0, holdCount - 1);
        maybeRelease();
      }
    };
    res.on('finish', markHttpDone);
    res.on('close', markHttpDone);
    next();
  });

  // SSE clients for live vault file updates
  const sseClients = new Set();
  const broadcastEvent = (payload) => {
    const data = `data: ${JSON.stringify(payload)}\n\n`;
    for (const res of sseClients) {
      res.write(data);
    }
  };

  if (options.enableWatcher !== false) {
    vaultService.startWatcher((changeInfo) => {
      broadcastEvent({ type: 'vault-changed', ...changeInfo });
    });
  }

  // Multer for assets & markdown batch import
  const assetStorage = multer.diskStorage({
    destination: async (_req, _file, cb) => {
      const assetsDir = path.join(vaultDir, '_assets');
      await fs.mkdir(assetsDir, { recursive: true });
      cb(null, assetsDir);
    },
    filename: (_req, file, cb) => {
      const original = Buffer.from(file.originalname, 'latin1').toString('utf8');
      const ext = path.extname(original).toLowerCase() || '.png';
      const base = sanitizeFilename(path.basename(original, ext)) || 'asset';
      cb(null, `${Date.now()}-${base}${ext}`);
    },
  });

  const uploadAsset = multer({
    storage: assetStorage,
    limits: { fileSize: 20 * 1024 * 1024 },
  });

  const uploadMemory = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024 },
  });

  // Multer for work documents & scripts stored inside any vault folder (PDF, Word, txt, scripts, etc.)
  const workFileStorage = multer.diskStorage({
    destination: async (req, _file, cb) => {
      try {
        const rawFolder = toPosix(String(req.query.folder || req.body?.folder || '01-Projects-当前项目'));
        const absDir = rawFolder ? vaultService.resolveSafePath(rawFolder) : vaultDir;
        await fs.mkdir(absDir, { recursive: true });
        cb(null, absDir);
      } catch (err) {
        cb(err, vaultDir);
      }
    },
    filename: async (req, file, cb) => {
      try {
        const original = Buffer.from(file.originalname, 'latin1').toString('utf8');
        const ext = path.extname(original).toLowerCase();
        const base = sanitizeFilename(path.basename(original, ext)) || 'file';
        const safeExt = ext.replace(/[^a-zA-Z0-9._-]/g, '');
        const rawFolder = toPosix(String(req.query.folder || req.body?.folder || '01-Projects-当前项目'));
        const absDir = rawFolder ? vaultService.resolveSafePath(rawFolder) : vaultDir;
        let candidate = `${base}${safeExt}`;
        let counter = 1;
        while (existsSync(path.join(absDir, candidate))) {
          candidate = `${base}-${counter}${safeExt}`;
          counter += 1;
        }
        cb(null, candidate);
      } catch (err) {
        cb(err, `file-${Date.now()}`);
      }
    },
  });

  const uploadWorkFiles = multer({
    storage: workFileStorage,
    limits: { fileSize: 100 * 1024 * 1024 },
  });

  // Health
  app.get('/api/health', (_req, res) => {
    const vaultKey = crypto.createHash('sha1').update(vaultDir).digest('hex').slice(0, 12);
    res.json({
      ok: true,
      vaultDir,
      vaultKey,
      noteCount: vaultService.notes.size,
      timestamp: new Date().toISOString(),
    });
  });

  // SSE live updates
  app.get('/api/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write(`data: ${JSON.stringify({ type: 'connected' })}\n\n`);
    sseClients.add(res);
    req.on('close', () => {
      sseClients.delete(res);
    });
  });

  // Vault overview
  app.get('/api/vault/overview', (_req, res) => {
    res.json(vaultService.getOverview());
  });

  app.post('/api/vault/reindex', async (_req, res, next) => {
    try {
      await vaultService.rebuildIndex();
      res.json(vaultService.getOverview());
    } catch (err) {
      next(err);
    }
  });

  // Get single note
  app.get('/api/notes/get', (req, res) => {
    const id = String(req.query.id || '');
    const note = vaultService.getNote(id);
    if (!note) {
      return res.status(404).json({ error: '笔记不存在' });
    }
    res.json(note);
  });

  // Create note
  app.post('/api/notes', async (req, res, next) => {
    try {
      const { folder, title, content, templateId, frontmatter } = req.body || {};
      const note = await res.locals.runWrite(() =>
        vaultService.createNote({
          folder,
          title,
          content,
          templateId,
          frontmatter,
        })
      );
      res.status(201).json(note);
    } catch (err) {
      next(err);
    }
  });

  // Update note: STRICT mandatory expectedHash (428 if missing, 409 if stale/conflict; forceOverwrite never bypasses!)
  app.put('/api/notes', async (req, res, next) => {
    try {
      const { id, rawContent, frontmatter, body, expectedHash } = req.body || {};
      if (!id) return res.status(400).json({ error: '缺少笔记 ID' });
      const note = await res.locals.runWrite(() =>
        vaultService.updateNote(id, {
          rawContent,
          frontmatter,
          body,
          expectedHash,
          requireExpectedHash: true,
        })
      );
      res.json(note);
    } catch (err) {
      if (err?.status === 428 || err?.status === 423 || err?.status === 503 || err?.conflict) {
        return res.status(err.status || 409).json({
          error: err.message,
          errorCode: err.errorCode,
          conflict: Boolean(err.conflict),
          deletedExternally: Boolean(err.deletedExternally),
          diskHash: err.diskHash,
          diskNote: err.diskNote,
        });
      }
      next(err);
    }
  });

  // Field-only metadata merge: updates stage/status/type/tags/pin WITHOUT overwriting external body edits
  app.patch('/api/notes/metadata', async (req, res, next) => {
    try {
      const { id, patch, expectedHash, expectedFields } = req.body || {};
      if (!id) return res.status(400).json({ error: '缺少笔记 ID' });
      const note = await res.locals.runWrite(() =>
        vaultService.patchNoteMetadata(id, {
          patch,
          expectedHash,
          expectedFields,
        })
      );
      res.json(note);
    } catch (err) {
      if (err?.status === 428 || err?.status === 423 || err?.status === 503 || err?.conflict) {
        return res.status(err.status || 409).json({
          error: err.message,
          errorCode: err.errorCode,
          conflict: Boolean(err.conflict),
          deletedExternally: Boolean(err.deletedExternally),
          diskHash: err.diskHash,
          diskNote: err.diskNote,
        });
      }
      next(err);
    }
  });

  // Rename or move note (auto-updates wikilinks!)
  app.post('/api/notes/rename', async (req, res, next) => {
    try {
      const { id, newTitle, newFolder } = req.body || {};
      if (!id) return res.status(400).json({ error: '缺少笔记 ID' });
      const result = await vaultService.renameOrMoveNote(id, { newTitle, newFolder });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Delete note (moves to .trash by default; pass ?permanent=true to delete permanently)
  app.delete('/api/notes', async (req, res, next) => {
    try {
      const id = String(req.query.id || req.body?.id || '');
      const permanent = req.query.permanent === 'true' || req.body?.permanent === true;
      if (!id) return res.status(400).json({ error: '缺少笔记 ID' });
      const result = await vaultService.deleteNote(id, { permanent });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Duplicate note
  app.post('/api/notes/duplicate', async (req, res, next) => {
    try {
      const { id } = req.body || {};
      if (!id) return res.status(400).json({ error: '缺少笔记 ID' });
      const note = await vaultService.duplicateNote(id);
      res.status(201).json(note);
    } catch (err) {
      next(err);
    }
  });

  // Convert unlinked mention to [[wikilink]]
  app.post('/api/notes/link-mention', async (req, res, next) => {
    try {
      const { sourceId, targetTitle } = req.body || {};
      if (!sourceId || !targetTitle) return res.status(400).json({ error: '缺少源笔记或目标标题' });
      const result = await vaultService.linkMention({ sourceId, targetTitle });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Promote a resolved issue into a reusable Skill / SOP note
  app.post('/api/issues/promote-skill', async (req, res, next) => {
    try {
      const { issueId } = req.body || {};
      if (!issueId) return res.status(400).json({ error: '缺少问题笔记 ID' });
      const skillNote = await vaultService.promoteIssueToSkill(issueId);
      res.status(201).json({ skillNote });
    } catch (err) {
      next(err);
    }
  });

  // Generate weekly work report from recent projects, resolved issues, skills, and logs
  app.post('/api/reports/weekly', async (req, res, next) => {
    try {
      const { days = 7, useAi = false } = req.body || {};
      const report = vaultService.generateWeeklyReport(days);
      if (useAi) {
        const settings = await settingsStore.loadSettings();
        const aiConfig = settings.ai || {};
        if (aiConfig.apiKey?.trim() || (aiConfig.baseUrl && /localhost|127\.0\.0\.1/.test(aiConfig.baseUrl))) {
          try {
            const polished = await callChatCompletion({
              aiConfig,
              messages: [
                {
                  role: 'system',
                  content:
                    '你是专业的技术/项目周报助理。请把用户近期的原始工作汇总整理为一份结构清晰、重点突出、可直接发给主管或团队的 Markdown 周报。保留所有 [[笔记标题]] 双链和真实数据，不要编造未提及的内容。',
                },
                { role: 'user', content: report.markdown },
              ],
            });
            return res.json({ ...report, markdown: polished.reply, aiPolished: true });
          } catch (err) {
            return res.json({ ...report, aiPolished: false, aiError: err.message });
          }
        }
        return res.json({
          ...report,
          aiPolished: false,
          aiError: '尚未配置 API Key，已使用本地自动汇总生成',
        });
      }
      res.json({ ...report, aiPolished: false });
    } catch (err) {
      next(err);
    }
  });

  // Trash management
  app.get('/api/trash', async (_req, res, next) => {
    try {
      const items = await vaultService.listTrash();
      res.json({ items });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/trash/restore', async (req, res, next) => {
    try {
      const { trashId } = req.body || {};
      if (!trashId) return res.status(400).json({ error: '缺少回收站 ID' });
      const result = await vaultService.restoreFromTrash(trashId);
      if (result && result.restoredType === 'file') {
        return res.json({ restoredType: 'file', file: result.file });
      }
      res.json({ restoredType: 'note', note: result });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/trash', async (req, res, next) => {
    try {
      const trashId = req.query.trashId ? String(req.query.trashId) : null;
      const result = trashId
        ? await vaultService.deleteTrashItem(trashId)
        : await vaultService.emptyTrash();
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Daily note
  app.post('/api/notes/daily', async (req, res, next) => {
    try {
      const settings = await settingsStore.loadSettings();
      const dateStr = req.body?.date;
      const result = await vaultService.ensureDailyNote(dateStr, settings.dailyFolder);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Todos (aggregated across all markdown notes; strict version + text + state verification)
  app.post('/api/todos/toggle', async (req, res, next) => {
    try {
      const { noteId, line, done, expectedHash, expectedText, expectedDone } = req.body || {};
      if (!noteId || line === undefined) {
        return res.status(400).json({ error: '缺少 noteId 或行号' });
      }
      const result = await res.locals.runWrite(() =>
        vaultService.toggleTodo(noteId, line, done, {
          expectedHash,
          expectedText,
          expectedDone,
          requireExpectedHash: true,
        })
      );
      res.json(result);
    } catch (err) {
      if (err?.status === 428 || err?.status === 423 || err?.status === 503 || err?.conflict) {
        return res.status(err.status || 409).json({
          error: err.message,
          errorCode: err.errorCode,
          conflict: Boolean(err.conflict),
          diskHash: err.diskHash,
          diskNote: err.diskNote,
        });
      }
      next(err);
    }
  });

  app.post('/api/todos/add', async (req, res, next) => {
    try {
      const { text, folder, noteId } = req.body || {};
      const result = await vaultService.addTodo({ text, folder, noteId });
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  // Create / rename / delete / reveal folder
  app.post('/api/folders', async (req, res, next) => {
    try {
      const { folderPath } = req.body || {};
      const result = await vaultService.createFolder(folderPath);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/folders/rename', async (req, res, next) => {
    try {
      const { folderPath, newName } = req.body || {};
      if (!folderPath || !newName) {
        return res.status(400).json({ error: '缺少原文件夹路径或新名称' });
      }
      const result = await vaultService.renameFolder(folderPath, newName);
      const settings = await settingsStore.loadSettings();
      if (Array.isArray(settings.customSpaces) && settings.customSpaces.length > 0) {
        let changed = false;
        const nextSpaces = settings.customSpaces.map((sp) => {
          const nextFolders = (sp.folders || []).map((f) => {
            if (f === result.oldFolder) {
              changed = true;
              return result.newFolder;
            }
            if (f.startsWith(`${result.oldFolder}/`)) {
              changed = true;
              return `${result.newFolder}${f.slice(result.oldFolder.length)}`;
            }
            return f;
          });
          return { ...sp, folders: nextFolders };
        });
        if (changed) {
          await settingsStore.saveSettings({ customSpaces: nextSpaces });
        }
      }
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/folders', async (req, res, next) => {
    try {
      const folderPath = String(req.query.folderPath || req.body?.folderPath || '');
      const force = req.query.force === 'true' || req.body?.force === true;
      if (!folderPath) return res.status(400).json({ error: '缺少文件夹路径' });
      const result = await vaultService.deleteFolder(folderPath, { force });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/fs/reveal', (req, res) => {
    try {
      const relPath = String(req.body?.path || '');
      const absTarget = relPath ? vaultService.resolveSafePath(relPath) : vaultDir;
      const isSelectFile = Boolean(req.body?.selectFile);
      if (process.platform === 'win32') {
        const args = isSelectFile ? [`/select,${absTarget}`] : [absTarget];
        spawn('explorer.exe', args, { detached: true, stdio: 'ignore' }).unref();
      } else if (process.platform === 'darwin') {
        spawn('open', isSelectFile ? ['-R', absTarget] : [absTarget], { detached: true, stdio: 'ignore' }).unref();
      } else {
        spawn('xdg-open', [path.dirname(absTarget)], { detached: true, stdio: 'ignore' }).unref();
      }
      res.json({ ok: true, path: absTarget });
    } catch (err) {
      res.status(400).json({ error: err.message || '打开目录失败' });
    }
  });

  // Open a local vault file in the OS default application (e.g. Word, WPS, Acrobat, VS Code)
  app.post('/api/fs/open', (req, res) => {
    try {
      const relPath = String(req.body?.path || '');
      if (!relPath) return res.status(400).json({ error: '缺少文件路径' });
      const absTarget = vaultService.resolveSafePath(relPath);
      if (process.platform === 'win32') {
        spawn('explorer.exe', [absTarget], { detached: true, stdio: 'ignore' }).unref();
      } else if (process.platform === 'darwin') {
        spawn('open', [absTarget], { detached: true, stdio: 'ignore' }).unref();
      } else {
        spawn('xdg-open', [absTarget], { detached: true, stdio: 'ignore' }).unref();
      }
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err.message || '调用本机程序失败' });
    }
  });

  // Work files (PDF, Word, Excel, txt, scripts, code, zip, etc.)
  app.post('/api/files/upload', uploadWorkFiles.array('files', 20), async (req, res, next) => {
    try {
      const folder = toPosix(String(req.query.folder || req.body?.folder || '01-Projects-当前项目'));
      vaultService.markInternalWrite();
      await vaultService.rebuildIndex();
      const uploaded = (req.files || []).map((f) => {
        const relId = folder ? `${folder}/${f.filename}` : f.filename;
        return vaultService.getFile(relId) || { id: relId, fileName: f.filename, size: f.size };
      });
      res.status(201).json({ uploadedCount: uploaded.length, files: uploaded });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/files/create', async (req, res, next) => {
    try {
      const { folder, fileName, content } = req.body || {};
      const file = await vaultService.createTextFile({ folder, fileName, content });
      res.status(201).json(file);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/files/text', async (req, res, next) => {
    try {
      const id = String(req.query.id || '');
      const data = await vaultService.readTextFile(id);
      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/files/text', async (req, res, next) => {
    try {
      const { id, content } = req.body || {};
      if (!id) return res.status(400).json({ error: '缺少文件 ID' });
      const data = await vaultService.saveTextFile(id, content);
      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/files/docx-html', async (req, res, next) => {
    try {
      const id = String(req.query.id || '');
      const entry = vaultService.getFile(id);
      if (!entry) return res.status(404).json({ error: '文件不存在' });
      if (entry.ext !== '.docx') {
        return res.status(400).json({ error: '仅 .docx 格式支持在线直读预览（.doc 请点击「用本机程序打开」）' });
      }
      const absPath = vaultService.resolveSafePath(entry.id);
      const result = await mammoth.convertToHtml({ path: absPath });
      res.json({
        id: entry.id,
        fileName: entry.fileName,
        html: result.value,
        messages: (result.messages || []).slice(0, 8),
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/files/raw', (req, res, next) => {
    try {
      const id = String(req.query.id || '');
      const entry = vaultService.getFile(id);
      if (!entry) return res.status(404).json({ error: '文件不存在' });
      const absPath = vaultService.resolveSafePath(entry.id);
      const safeInlineMime = {
        '.pdf': 'application/pdf',
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.webp': 'image/webp',
        '.gif': 'image/gif',
        '.bmp': 'image/bmp',
      };
      const mime = safeInlineMime[entry.ext];
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (mime) {
        res.setHeader('Content-Type', mime);
        res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(entry.fileName)}`);
      } else {
        // Force download for non-safe inline types (e.g. .html, .svg, scripts) to avoid XSS
        res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(entry.fileName)}`);
      }
      res.sendFile(absPath);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/files/download', (req, res, next) => {
    try {
      const id = String(req.query.id || '');
      const entry = vaultService.getFile(id);
      if (!entry) return res.status(404).json({ error: '文件不存在' });
      const absPath = vaultService.resolveSafePath(entry.id);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(entry.fileName)}`);
      res.sendFile(absPath);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/files/rename', async (req, res, next) => {
    try {
      const { id, newName, newFolder } = req.body || {};
      if (!id) return res.status(400).json({ error: '缺少文件 ID' });
      const file = await vaultService.renameOrMoveFile(id, { newName, newFolder });
      res.json(file);
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/files', async (req, res, next) => {
    try {
      const id = String(req.query.id || req.body?.id || '');
      const permanent = req.query.permanent === 'true' || req.body?.permanent === true;
      if (!id) return res.status(400).json({ error: '缺少文件 ID' });
      const result = await vaultService.deleteFile(id, permanent);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Note version history (automatic local snapshots in data/history/)
  app.get('/api/notes/history', async (req, res, next) => {
    try {
      const id = String(req.query.id || '');
      if (!id) return res.status(400).json({ error: '缺少笔记 ID' });
      const items = await vaultService.listNoteHistory(id);
      res.json({ items });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/notes/history/content', async (req, res, next) => {
    try {
      const id = String(req.query.id || '');
      const versionId = String(req.query.versionId || '');
      if (!id || !versionId) return res.status(400).json({ error: '缺少参数' });
      const snap = await vaultService.getNoteHistoryContent(id, versionId);
      res.json(snap);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/notes/history/restore', async (req, res, next) => {
    try {
      const { id, versionId, expectedHash } = req.body || {};
      if (!id || !versionId) return res.status(400).json({ error: '缺少参数' });
      const note = await res.locals.runWrite(() =>
        vaultService.restoreNoteHistory(id, versionId, {
          expectedHash,
          requireExpectedHash: true,
        })
      );
      res.json({ note });
    } catch (err) {
      if (err?.status === 428 || err?.status === 423 || err?.status === 503 || err?.conflict) {
        return res.status(err.status || 409).json({
          error: err.message,
          errorCode: err.errorCode,
          conflict: Boolean(err.conflict),
          deletedExternally: Boolean(err.deletedExternally),
          diskHash: err.diskHash,
          diskNote: err.diskNote,
        });
      }
      next(err);
    }
  });

  app.get('/api/history/legacy-preview', async (_req, res, next) => {
    try {
      const preview = await vaultService.previewLegacyHistoryMigration();
      res.json(preview);
    } catch (err) {
      next(err);
    }
  });

  // Full-text & metadata search (including fenced code blocks, commands, logs, and editable files)
  app.get('/api/search', async (req, res, next) => {
    try {
      const q = String(req.query.q || '');
      const tag = req.query.tag ? String(req.query.tag) : undefined;
      const folder = req.query.folder ? String(req.query.folder) : undefined;
      const status = req.query.status ? String(req.query.status) : undefined;
      const type = req.query.type ? String(req.query.type) : undefined;
      const project = req.query.project ? String(req.query.project) : undefined;
      const verifiedStatus = req.query.verifiedStatus ? String(req.query.verifiedStatus) : undefined;
      const includeArchived = req.query.includeArchived === 'true';
      const results = vaultService.search(q, {
        tag,
        folder,
        status,
        type,
        project,
        verifiedStatus,
        includeArchived,
      });
      const fileResults = q.trim() ? await vaultService.searchFiles(q, { folder }) : [];
      res.json({ results, fileResults, total: results.length + fileResults.length });
    } catch (err) {
      next(err);
    }
  });

  // Knowledge graph
  app.get('/api/graph', (_req, res) => {
    res.json(vaultService.getGraphData());
  });

  // Asset upload & serving
  app.post('/api/assets', uploadAsset.single('file'), (req, res) => {
    if (!req.file) {
      return res.status(400).json({ error: '未收到上传文件' });
    }
    const filename = req.file.filename;
    res.status(201).json({
      filename,
      url: `/api/assets/${encodeURIComponent(filename)}`,
    });
  });

  app.get('/api/assets/:filename', (req, res) => {
    const safeName = path.basename(String(req.params.filename || ''));
    const absFile = path.resolve(vaultDir, '_assets', safeName);
    const assetsRoot = path.resolve(vaultDir, '_assets');
    if (!absFile.startsWith(assetsRoot + path.sep) || !existsSync(absFile)) {
      return res.status(404).json({ error: '资源不存在' });
    }
    res.sendFile(absFile);
  });

  // Batch import .md files
  app.post('/api/import', uploadMemory.array('files', 100), async (req, res, next) => {
    try {
      const targetFolder = toPosix(req.body?.folder || '00-Inbox-灵感收件箱');
      const files = req.files || [];
      if (files.length === 0) {
        return res.status(400).json({ error: '请选择至少一个 Markdown (.md) 文件' });
      }
      const imported = [];
      for (const file of files) {
        const original = Buffer.from(file.originalname, 'latin1').toString('utf8');
        if (!original.toLowerCase().endsWith('.md')) continue;
        const baseTitle = path.basename(original, path.extname(original));
        const content = file.buffer.toString('utf8');
        const created = await vaultService.createNote({
          folder: targetFolder,
          title: baseTitle,
          content,
        });
        imported.push({ id: created.id, title: created.title });
      }
      res.status(201).json({ importedCount: imported.length, imported });
    } catch (err) {
      next(err);
    }
  });

  // Export notes & attachments only as zip (does NOT include data/history or data/settings.json)
  app.get('/api/export/zip', (_req, res, next) => {
    try {
      const dateTag = new Date().toISOString().slice(0, 10);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="grandline-notes-assets-${dateTag}.zip"`);

      const archive = archiver('zip', { zlib: { level: 9 } });
      archive.on('error', (err) => next(err));
      archive.pipe(res);
      archive.glob('**/*', {
        cwd: vaultDir,
        ignore: ['.trash/**', 'node_modules/**'],
        dot: false,
      });
      archive.finalize();
    } catch (err) {
      next(err);
    }
  });

  // Helper: collect all files under a directory relative POSIX paths
  async function walkFilesForBackup(baseDir, skipDirs = new Set()) {
    const out = [];
    async function walk(cur, rel) {
      let entries = [];
      try {
        entries = await fs.readdir(cur, { withFileTypes: true });
      } catch {
        return;
      }
      for (const ent of entries) {
        if (skipDirs.has(ent.name) || ent.name.endsWith('.tmp')) continue;
        const abs = path.join(cur, ent.name);
        const nextRel = rel ? `${rel}/${ent.name}` : ent.name;
        if (ent.isDirectory()) await walk(abs, nextRel);
        else if (ent.isFile()) out.push({ abs, rel: nextRel });
      }
    }
    await walk(baseDir, '');
    return out;
  }

  async function inspectTargetLibraryState() {
    const vaultFiles = await walkFilesForBackup(vaultDir, new Set(['.trash', 'node_modules', '_templates']));
    const existingNotes = vaultFiles.filter((f) => f.rel.toLowerCase().endsWith('.md')).length;
    const existingFiles = vaultFiles.filter((f) => !f.rel.toLowerCase().endsWith('.md')).length;
    const historyDir = path.join(dataDir, 'history');
    const historyFiles = await walkFilesForBackup(historyDir);
    const hasUserSettings = existsSync(path.join(dataDir, 'settings.json'));
    return {
      existingNotes,
      existingFiles,
      existingHistoryFiles: historyFiles.length,
      hasUserSettings,
      targetNonEmpty: existingNotes > 0 || existingFiles > 0 || historyFiles.length > 0,
    };
  }

  async function extractZipBufferToDir(zipBuffer, outDir) {
    // Pure cross-platform Node.js ZIP32 extractor (zero PowerShell / PSModulePath dependency!)
    return extractZipBufferCrossPlatform(zipBuffer, outDir);
  }

  async function validateExtractedBackup(extractDir) {
    const manifestPath = path.join(extractDir, 'manifest.json');
    let manifest;
    try {
      manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
    } catch {
      throw new Error('缺少有效 manifest.json：这不是「完整备份」包（仅笔记附件 ZIP 请直接解压到 vault 目录）');
    }
    if (manifest?.app !== 'grandline-logbook') {
      throw new Error('备份包应用标识不匹配');
    }
    if (manifest?.formatVersion !== 1) {
      throw new Error(`不兼容的备份格式版本: ${manifest?.formatVersion}（当前仅支持版本 1）`);
    }

    const fileHashes = manifest.fileHashes && typeof manifest.fileHashes === 'object' ? manifest.fileHashes : {};
    const checksumErrors = [];
    const vaultItems = [];
    const historyItems = [];
    const conflicts = [];

    for (const [zipRel, expectedSha] of Object.entries(fileHashes)) {
      const normalized = toPosix(zipRel);
      if (normalized.includes('..') || path.isAbsolute(normalized)) {
        throw new Error(`备份包包含非法路径: ${zipRel}`);
      }
      const absExtracted = path.resolve(extractDir, normalized);
      if (!absExtracted.startsWith(path.resolve(extractDir) + path.sep)) {
        throw new Error(`备份包路径越界: ${zipRel}`);
      }
      try {
        const buf = await fs.readFile(absExtracted);
        const actualSha = crypto.createHash('sha256').update(buf).digest('hex');
        if (actualSha !== expectedSha) {
          checksumErrors.push(normalized);
        }
      } catch {
        checksumErrors.push(`${normalized}（缺失）`);
      }
      if (normalized.startsWith('vault/')) {
        const relInsideVault = normalized.slice('vault/'.length);
        vaultItems.push(relInsideVault);
        const targetAbs = path.resolve(vaultDir, relInsideVault);
        if (existsSync(targetAbs)) conflicts.push(relInsideVault);
      } else if (normalized.startsWith('history/')) {
        historyItems.push(normalized.slice('history/'.length));
      }
    }

    let portableSettings = null;
    try {
      const rawSet = JSON.parse(await fs.readFile(path.join(extractDir, 'settings-portable.json'), 'utf8'));
      portableSettings = toPortableSettings(rawSet);
    } catch {
      portableSettings = null;
    }

    const noteCount = vaultItems.filter((r) => r.toLowerCase().endsWith('.md') && !r.startsWith('_templates/')).length;
    const fileCount = vaultItems.filter((r) => !r.toLowerCase().endsWith('.md') && !r.startsWith('_templates/')).length;
    return {
      valid: checksumErrors.length === 0,
      manifest,
      noteCount,
      fileCount,
      vaultItems,
      historyCount: historyItems.length,
      hasSettings: Boolean(portableSettings),
      portableSettings,
      conflicts,
      checksumErrors,
    };
  }

  // Export FULL portable backup (notes + assets + history + allowlisted non-secret settings + SHA-256 manifest)
  app.get('/api/export/full-backup', async (_req, res, next) => {
    try {
      const dateTag = new Date().toISOString().slice(0, 10);
      const settings = await settingsStore.loadSettings();
      const portableSettings = toPortableSettings(settings);
      const portableBuf = Buffer.from(JSON.stringify(portableSettings, null, 2), 'utf8');

      const vaultFiles = await walkFilesForBackup(vaultDir, new Set(['.trash', 'node_modules']));
      const historyDir = path.join(dataDir, 'history');
      const historyFiles = await walkFilesForBackup(historyDir);

      const fileHashes = {};
      for (const vf of vaultFiles) {
        const buf = await fs.readFile(vf.abs);
        fileHashes[`vault/${vf.rel}`] = crypto.createHash('sha256').update(buf).digest('hex');
      }
      for (const hf of historyFiles) {
        const buf = await fs.readFile(hf.abs);
        fileHashes[`history/${hf.rel}`] = crypto.createHash('sha256').update(buf).digest('hex');
      }
      fileHashes['settings-portable.json'] = crypto.createHash('sha256').update(portableBuf).digest('hex');

      const manifest = {
        app: 'grandline-logbook',
        formatVersion: 1,
        createdAt: new Date().toISOString(),
        includes: ['vault', 'history', 'settings-portable'],
        excludes: ['ai.apiKey', 'ai.baseUrl', 'ai.model', '.trash'],
        portableSettingsFields: PORTABLE_SETTINGS_FIELDS,
        counts: {
          vaultFiles: vaultFiles.length,
          historyFiles: historyFiles.length,
        },
        fileHashes,
      };

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="grandline-full-backup-${dateTag}.zip"`);
      const archive = archiver('zip', { zlib: { level: 9 } });
      archive.on('error', (err) => next(err));
      archive.pipe(res);
      archive.append(JSON.stringify(manifest, null, 2), { name: 'manifest.json' });
      archive.append(portableBuf, { name: 'settings-portable.json' });
      for (const vf of vaultFiles) {
        archive.file(vf.abs, { name: `vault/${vf.rel}` });
      }
      for (const hf of historyFiles) {
        archive.file(hf.abs, { name: `history/${hf.rel}` });
      }
      archive.finalize();
    } catch (err) {
      next(err);
    }
  });

  const uploadBackupZip = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 200 * 1024 * 1024 },
  });

  app.post('/api/backup/inspect', uploadBackupZip.single('backup'), async (req, res) => {
    if (!req.file?.buffer) {
      return res.status(400).json({ error: '请选择备份 ZIP 文件' });
    }
    const extractDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kb-inspect-'));
    try {
      await extractZipBufferToDir(req.file.buffer, extractDir);
      const [report, targetState] = await Promise.all([
        validateExtractedBackup(extractDir),
        inspectTargetLibraryState(),
      ]);
      res.json({
        valid: report.valid,
        formatVersion: report.manifest.formatVersion,
        createdAt: report.manifest.createdAt,
        includes: report.manifest.includes,
        excludes: report.manifest.excludes,
        noteCount: report.noteCount,
        fileCount: report.fileCount,
        historyCount: report.historyCount,
        hasSettings: report.hasSettings,
        conflictsCount: report.conflicts.length,
        conflictsSample: report.conflicts.slice(0, 12),
        targetNonEmpty: targetState.targetNonEmpty,
        targetSummary: targetState,
        checksumErrors: report.checksumErrors,
      });
    } catch (err) {
      res.status(400).json({ error: err.message, errorCode: err.errorCode || 'invalid_backup' });
    } finally {
      await fs.rm(extractDir, { recursive: true, force: true });
    }
  });

  app.post('/api/backup/restore', uploadBackupZip.single('backup'), async (req, res) => {
    if (!req.file?.buffer) {
      return res.status(400).json({ error: '请选择备份 ZIP 文件' });
    }
    // P0-1: Ordinary restore NEVER mutates or clobbers a non-empty library's history index!
    // Full replacement requires explicit `replaceAll: true`.
    const replaceAll = req.body?.replaceAll === 'true' || req.body?.replaceAll === true;
    const gotLock = await acquireExclusiveForRestore();
    if (!gotLock) {
      return res.status(423).json({ error: '另一个恢复任务正在执行中，请稍候', errorCode: 'restore_locked' });
    }
    let extractDir = null;
    let safetyBackupDir = null;
    let released = false;
    const cleanupAndRelease = async () => {
      if (released) return;
      released = true;
      try {
        if (extractDir) await fs.rm(extractDir, { recursive: true, force: true });
      } finally {
        releaseExclusiveForRestore();
      }
    };
    try {
      try {
        extractDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kb-restore-'));
      } catch (tmpErr) {
        const err = new Error(`恢复临时目录创建失败: ${tmpErr.message}`);
        err.status = 500;
        err.errorCode = 'temp_dir_unavailable';
        throw err;
      }
      await extractZipBufferToDir(req.file.buffer, extractDir);
      // Re-inspect target AFTER draining all in-flight writes and acquiring exclusive lock!
      const [report, targetState] = await Promise.all([
        validateExtractedBackup(extractDir),
        inspectTargetLibraryState(),
      ]);
      if (!report.valid) {
        return res.status(400).json({
          error: `备份校验失败（${report.checksumErrors.length} 个文件校验不通过），未修改当前知识库`,
          errorCode: 'checksum_mismatch',
          checksumErrors: report.checksumErrors,
        });
      }
      if ((targetState.targetNonEmpty || report.conflicts.length > 0) && !replaceAll) {
        return res.status(409).json({
          error:
            `目标库非空（现有 ${targetState.existingNotes} 篇笔记、${targetState.existingFiles} 个附件、${targetState.existingHistoryFiles} 项历史记录）。` +
            `为避免覆盖现有历史索引，普通恢复已拒绝写入；请恢复到新空库，或显式选择「清空并完整替换」。`,
          errorCode: 'target_non_empty',
          targetNonEmpty: true,
          targetSummary: targetState,
          conflictsCount: report.conflicts.length,
          conflictsSample: report.conflicts.slice(0, 12),
        });
      }

      // Verifiable safety snapshot before ANY write to a non-empty target (vault + history + settings)
      if (targetState.targetNonEmpty || targetState.hasUserSettings) {
        safetyBackupDir = path.join(dataDir, `backup-before-restore-${Date.now()}`);
        await fs.mkdir(safetyBackupDir, { recursive: true });
        const srcVaultList = await walkFilesForBackup(vaultDir, new Set(['node_modules']));
        await fs.cp(vaultDir, path.join(safetyBackupDir, 'vault'), { recursive: true });
        const snapVaultList = await walkFilesForBackup(path.join(safetyBackupDir, 'vault'), new Set(['node_modules']));
        if (snapVaultList.length < srcVaultList.length) {
          throw new Error('安全快照校验失败（vault 文件数不一致），已中止恢复');
        }
        const liveHistDir = path.join(dataDir, 'history');
        if (existsSync(liveHistDir)) {
          const srcHistList = await walkFilesForBackup(liveHistDir);
          await fs.cp(liveHistDir, path.join(safetyBackupDir, 'history'), { recursive: true });
          const snapHistList = await walkFilesForBackup(path.join(safetyBackupDir, 'history'));
          if (snapHistList.length < srcHistList.length) {
            throw new Error('安全快照校验失败（history 文件数不一致），已中止恢复');
          }
        }
        const liveSettingsFile = path.join(dataDir, 'settings.json');
        if (existsSync(liveSettingsFile)) {
          await fs.copyFile(liveSettingsFile, path.join(safetyBackupDir, 'settings.json'));
        }
      }

      if (testHooks?.afterRestoreSnapshot) {
        await testHooks.afterRestoreSnapshot({ safetyBackupDir });
      }

      // Apply restore with automatic rollback on any mid-operation failure
      vaultService.markInternalWrite();
      try {
        const extractedVault = path.join(extractDir, 'vault');
        if (replaceAll) {
          const curEntries = await fs.readdir(vaultDir);
          for (const name of curEntries) {
            if (name === 'node_modules') continue;
            await fs.rm(path.join(vaultDir, name), { recursive: true, force: true });
          }
        }
        if (existsSync(extractedVault)) {
          await fs.cp(extractedVault, vaultDir, { recursive: true, force: true });
        }

        const targetHistDir = path.join(dataDir, 'history');
        if (replaceAll && existsSync(targetHistDir)) {
          await fs.rm(targetHistDir, { recursive: true, force: true });
        }
        const extractedHistory = path.join(extractDir, 'history');
        if (existsSync(extractedHistory)) {
          await fs.cp(extractedHistory, targetHistDir, { recursive: true, force: true });
        }

        if (report.portableSettings) {
          await settingsStore.saveSettings(report.portableSettings);
        }
        await vaultService.rebuildIndex();
      } catch (applyErr) {
        try {
          if (safetyBackupDir && existsSync(safetyBackupDir)) {
            const snapVault = path.join(safetyBackupDir, 'vault');
            if (existsSync(snapVault)) {
              const curEntries = await fs.readdir(vaultDir);
              for (const name of curEntries) {
                if (name === 'node_modules') continue;
                await fs.rm(path.join(vaultDir, name), { recursive: true, force: true });
              }
              await fs.cp(snapVault, vaultDir, { recursive: true, force: true });
            }
            const snapHist = path.join(safetyBackupDir, 'history');
            const targetHistDir = path.join(dataDir, 'history');
            await fs.rm(targetHistDir, { recursive: true, force: true });
            if (existsSync(snapHist)) {
              await fs.cp(snapHist, targetHistDir, { recursive: true, force: true });
            }
            const snapSettings = path.join(safetyBackupDir, 'settings.json');
            if (existsSync(snapSettings)) {
              await fs.copyFile(snapSettings, path.join(dataDir, 'settings.json'));
            }
            await vaultService.rebuildIndex();
          }
        } catch (rbErr) {
          vaultService.restoreFailedLock = true;
          throw new Error(`恢复失败且自动回滚失败，知识库已锁定（快照路径：${safetyBackupDir}）: ${rbErr.message}`);
        }
        throw new Error(`恢复中断，已从安全快照回滚（快照路径：${safetyBackupDir || '无'}）: ${applyErr.message}`);
      }

      await cleanupAndRelease();
      res.json({
        ok: true,
        noteCount: report.noteCount,
        fileCount: report.fileCount,
        historyCount: report.historyCount,
        restoredSettings: report.hasSettings,
        safetyBackupDir,
      });
    } catch (err) {
      await cleanupAndRelease();
      const status = vaultService.restoreFailedLock
        ? 503
        : (err.status || (err.errorCode === 'temp_dir_unavailable' ? 500 : 400));
      if (!res.headersSent) {
        res.status(status).json({
          error: err.message,
          errorCode: vaultService.restoreFailedLock ? 'restore_failed_lock' : (err.errorCode || 'restore_failed'),
          safetyBackupDir,
        });
      }
    } finally {
      await cleanupAndRelease();
    }
  });

  // Settings
  app.get('/api/settings', async (_req, res, next) => {
    try {
      const settings = await settingsStore.loadSettings();
      res.json(settingsStore.toClientSettings(settings));
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/settings', async (req, res, next) => {
    try {
      const saved = await settingsStore.saveSettings(req.body || {});
      res.json(settingsStore.toClientSettings(saved));
    } catch (err) {
      next(err);
    }
  });

  // AI endpoints
  app.post('/api/ai/test', async (req, res) => {
    try {
      const saved = await settingsStore.loadSettings();
      const incomingAi = req.body?.ai || {};
      const mergedAi = {
        ...saved.ai,
        ...incomingAi,
        apiKey:
          incomingAi.apiKey && incomingAi.apiKey !== '••••••••'
            ? incomingAi.apiKey
            : saved.ai.apiKey,
      };
      const result = await testAiConnection(mergedAi);
      res.json({ ok: true, reply: result.reply, model: result.model });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/ai/chat', async (req, res) => {
    try {
      const settings = await settingsStore.loadSettings();
      const { messages, currentNoteId, scope } = req.body || {};
      const result = await chatWithVault({
        messages,
        currentNoteId,
        scope,
        vaultService,
        settings,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/ai/chat/stream', async (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (obj) => {
      res.write(`data: ${JSON.stringify(obj)}\n\n`);
    };

    try {
      const settings = await settingsStore.loadSettings();
      const { messages, currentNoteId, scope } = req.body || {};
      await streamChatWithVault({
        messages,
        currentNoteId,
        scope,
        vaultService,
        settings,
        onEvent: sendEvent,
      });
    } catch (err) {
      sendEvent({ type: 'error', error: err.message || 'AI 流式请求失败' });
    } finally {
      res.end();
    }
  });

  app.post('/api/ai/note-action', async (req, res) => {
    try {
      const settings = await settingsStore.loadSettings();
      const { noteId, action, selectedText } = req.body || {};
      const note = vaultService.getNote(noteId);
      if (!note) {
        return res.status(404).json({ error: '笔记不存在' });
      }
      const result = await runNoteAiAction({ action, note, selectedText, vaultService, settings });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // Generate a standalone Windows Desktop App (.bat) launcher for a specific Space
  app.get('/api/spaces/launcher', (req, res) => {
    const spaceId = String(req.query.space || 'all').replace(/[^a-zA-Z0-9_\-\u4e00-\u9fff]/g, '');
    const spaceName = String(req.query.name || '知识库').replace(/[<>:"/\\|?*\r\n]/g, '-');
    const port = Number(process.env.PORT || 3456);
    const targetUrl = `http://127.0.0.1:${port}/?space=${encodeURIComponent(spaceId)}`;
    const rootDir = path.resolve(vaultDir, '..');
    const batLines = [
      '@echo off',
      'chcp 65001 >nul',
      `cd /d "${rootDir}"`,
      `powershell -NoProfile -Command "if (-not (Test-NetConnection -ComputerName 127.0.0.1 -Port ${port} -InformationLevel Quiet -WarningAction SilentlyContinue)) { Start-Process -WindowStyle Hidden -FilePath 'node' -ArgumentList 'server/index.js' -WorkingDirectory '${rootDir}'; Start-Sleep -Seconds 2 }"`,
      `where msedge >nul 2>nul && (start "" msedge --app="${targetUrl}") || (where chrome >nul 2>nul && (start "" chrome --app="${targetUrl}") || start "" "${targetUrl}")`,
      'exit /b 0',
    ].join('\r\n');

    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeURIComponent(`伟大航路-${spaceName}独立客户端.bat`)}`
    );
    res.send(Buffer.from(batLines, 'utf8'));
  });

  // Error handler for API
  app.use('/api', (err, _req, res, _next) => {
    if (res.headersSent) return;
    const status = err.status || (err.message?.includes('不存在') ? 404 : 400);
    res.status(status).json({
      error: err.message || '服务器处理失败',
      ...(err.errorCode ? { errorCode: err.errorCode } : {}),
    });
  });

  // Serve built frontend in production / standalone mode
  if (clientDistDir && existsSync(clientDistDir)) {
    app.use(express.static(clientDistDir));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.sendFile(path.join(clientDistDir, 'index.html'));
    });
  }

  return { app, vaultService, settingsStore };
}
