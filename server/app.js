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
import {
  VaultService,
  hasParentTraversalSegment,
  isIncludedVaultEntryRelPath,
  isIndexedNoteRelPath,
  sanitizeFilename,
  toPosix,
} from './vaultService.js';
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
      testHooks?.onWriteGateEvent?.({ event: 'released', method: req.method, path: req.path, activeWrites });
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
    testHooks?.onWriteGateEvent?.({ event: 'acquired', method: req.method, path: req.path, activeWrites });
    res.on('finish', markHttpDone);
    res.on('close', markHttpDone);
    next();
  });

  // Helper: ensure EVERY mutating route (and multipart upload + handler pair) holds WriteGate until real settlement
  const runWriteRoute = (handler) => (req, res, next) => {
    const exec = () => handler(req, res);
    const p = res.locals.runWrite ? res.locals.runWrite(exec) : exec();
    Promise.resolve(p).catch(next);
  };

  const runUploadAndWrite = (uploadMiddleware, handler) => (req, res, next) => {
    const exec = async () => {
      await new Promise((resolve, reject) => {
        uploadMiddleware(req, res, (err) => (err ? reject(err) : resolve()));
      });
      await handler(req, res);
    };
    const p = res.locals.runWrite ? res.locals.runWrite(exec) : exec();
    Promise.resolve(p).catch(next);
  };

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

  app.post('/api/vault/reindex', runWriteRoute(async (_req, res) => {
    await vaultService.rebuildIndex();
    if (!res.headersSent && !res.destroyed) res.json(vaultService.getOverview());
  }));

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
      const { id, patch, expectedHash, expectedFields, expectedDocToken } = req.body || {};
      if (!id) return res.status(400).json({ error: '缺少笔记 ID' });
      const note = await res.locals.runWrite(() =>
        vaultService.patchNoteMetadata(id, {
          patch,
          expectedHash,
          expectedFields,
          expectedDocToken,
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

  // Rename or move note (auto-updates wikilinks from LIVE disk!)
  app.post('/api/notes/rename', runWriteRoute(async (req, res) => {
    const { id, newTitle, newFolder, expectedHash } = req.body || {};
    if (!id) {
      if (!res.headersSent && !res.destroyed) res.status(400).json({ error: '缺少笔记 ID' });
      return;
    }
    const result = await vaultService.renameOrMoveNote(id, { newTitle, newFolder, expectedHash });
    if (!res.headersSent && !res.destroyed) res.json(result);
  }));

  // Delete note (moves actual disk file to .trash by default; pass ?permanent=true to delete permanently)
  app.delete('/api/notes', runWriteRoute(async (req, res) => {
    const id = String(req.query.id || req.body?.id || '');
    const permanent = req.query.permanent === 'true' || req.body?.permanent === true;
    const expectedHash = req.body?.expectedHash || (req.query.expectedHash ? String(req.query.expectedHash) : undefined);
    if (!id) {
      if (!res.headersSent && !res.destroyed) res.status(400).json({ error: '缺少笔记 ID' });
      return;
    }
    const result = await vaultService.deleteNote(id, { permanent, expectedHash });
    if (!res.headersSent && !res.destroyed) res.json(result);
  }));

  // Duplicate note
  app.post('/api/notes/duplicate', runWriteRoute(async (req, res) => {
    const { id } = req.body || {};
    if (!id) {
      if (!res.headersSent && !res.destroyed) res.status(400).json({ error: '缺少笔记 ID' });
      return;
    }
    const note = await vaultService.duplicateNote(id);
    if (!res.headersSent && !res.destroyed) res.status(201).json(note);
  }));

  // Convert unlinked mention to [[wikilink]]
  app.post('/api/notes/link-mention', runWriteRoute(async (req, res) => {
    const { sourceId, targetTitle } = req.body || {};
    if (!sourceId || !targetTitle) {
      if (!res.headersSent && !res.destroyed) res.status(400).json({ error: '缺少源笔记或目标标题' });
      return;
    }
    const result = await vaultService.linkMention({ sourceId, targetTitle });
    if (!res.headersSent && !res.destroyed) res.json(result);
  }));

  // Promote a resolved issue into a reusable Skill / SOP note
  app.post('/api/issues/promote-skill', runWriteRoute(async (req, res) => {
    const { issueId } = req.body || {};
    if (!issueId) {
      if (!res.headersSent && !res.destroyed) res.status(400).json({ error: '缺少问题笔记 ID' });
      return;
    }
    const skillNote = await vaultService.promoteIssueToSkill(issueId);
    if (!res.headersSent && !res.destroyed) res.status(201).json({ skillNote });
  }));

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

  app.post('/api/trash/restore', runWriteRoute(async (req, res) => {
    const { trashId } = req.body || {};
    if (!trashId) {
      if (!res.headersSent && !res.destroyed) res.status(400).json({ error: '缺少回收站 ID' });
      return;
    }
    const result = await vaultService.restoreFromTrash(trashId);
    if (!res.headersSent && !res.destroyed) {
      if (result && result.restoredType === 'file') {
        res.json({ restoredType: 'file', file: result.file });
      } else {
        res.json({ restoredType: 'note', note: result });
      }
    }
  }));

  app.delete('/api/trash', runWriteRoute(async (req, res) => {
    const trashId = req.query.trashId ? String(req.query.trashId) : null;
    const result = trashId
      ? await vaultService.deleteTrashItem(trashId)
      : await vaultService.emptyTrash();
    if (!res.headersSent && !res.destroyed) res.json(result);
  }));

  // Daily note
  app.post('/api/notes/daily', runWriteRoute(async (req, res) => {
    const settings = await settingsStore.loadSettings();
    const dateStr = req.body?.date;
    const result = await vaultService.ensureDailyNote(dateStr, settings.dailyFolder);
    if (!res.headersSent && !res.destroyed) res.json(result);
  }));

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

  app.post('/api/todos/add', runWriteRoute(async (req, res) => {
    const { text, folder, noteId } = req.body || {};
    const result = await vaultService.addTodo({ text, folder, noteId });
    if (!res.headersSent && !res.destroyed) res.status(201).json(result);
  }));

  // Create / rename / delete / reveal folder
  app.post('/api/folders', runWriteRoute(async (req, res) => {
    const { folderPath } = req.body || {};
    const result = await vaultService.createFolder(folderPath);
    if (!res.headersSent && !res.destroyed) res.status(201).json(result);
  }));

  app.post('/api/folders/rename', runWriteRoute(async (req, res) => {
    const { folderPath, newName } = req.body || {};
    if (!folderPath || !newName) {
      if (!res.headersSent && !res.destroyed) res.status(400).json({ error: '缺少原文件夹路径或新名称' });
      return;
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
    if (!res.headersSent && !res.destroyed) res.json(result);
  }));

  app.delete('/api/folders', runWriteRoute(async (req, res) => {
    const folderPath = String(req.query.folderPath || req.body?.folderPath || '');
    const force = req.query.force === 'true' || req.body?.force === true;
    if (!folderPath) {
      if (!res.headersSent && !res.destroyed) res.status(400).json({ error: '缺少文件夹路径' });
      return;
    }
    const result = await vaultService.deleteFolder(folderPath, { force });
    if (!res.headersSent && !res.destroyed) res.json(result);
  }));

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
  app.post(
    '/api/files/upload',
    runUploadAndWrite(uploadWorkFiles.array('files', 20), async (req, res) => {
      const folder = toPosix(String(req.query.folder || req.body?.folder || '01-Projects-当前项目'));
      vaultService.markInternalWrite();
      await vaultService.rebuildIndex();
      const uploaded = (req.files || []).map((f) => {
        const relId = folder ? `${folder}/${f.filename}` : f.filename;
        return vaultService.getFile(relId) || { id: relId, fileName: f.filename, size: f.size };
      });
      if (!res.headersSent && !res.destroyed) {
        res.status(201).json({ uploadedCount: uploaded.length, files: uploaded });
      }
    })
  );

  app.post('/api/files/create', runWriteRoute(async (req, res) => {
    const { folder, fileName, content } = req.body || {};
    const file = await vaultService.createTextFile({ folder, fileName, content });
    if (!res.headersSent && !res.destroyed) res.status(201).json(file);
  }));

  app.get('/api/files/text', async (req, res, next) => {
    try {
      const id = String(req.query.id || '');
      const data = await vaultService.readTextFile(id);
      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/files/text', runWriteRoute(async (req, res) => {
    const { id, content, expectedHash, expectedFileToken } = req.body || {};
    if (!id) {
      if (!res.headersSent && !res.destroyed) res.status(400).json({ error: '缺少文件 ID' });
      return;
    }
    const data = await vaultService.saveTextFile(id, content, {
      expectedHash,
      expectedFileToken,
      requireExpectedHash: true,
    });
    if (!res.headersSent && !res.destroyed) res.json(data);
  }));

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

  app.post('/api/files/rename', runWriteRoute(async (req, res) => {
    const { id, newName, newFolder } = req.body || {};
    if (!id) {
      if (!res.headersSent && !res.destroyed) res.status(400).json({ error: '缺少文件 ID' });
      return;
    }
    const file = await vaultService.renameOrMoveFile(id, { newName, newFolder });
    if (!res.headersSent && !res.destroyed) res.json(file);
  }));

  app.delete('/api/files', runWriteRoute(async (req, res) => {
    const id = String(req.query.id || req.body?.id || '');
    const permanent = req.query.permanent === 'true' || req.body?.permanent === true;
    if (!id) {
      if (!res.headersSent && !res.destroyed) res.status(400).json({ error: '缺少文件 ID' });
      return;
    }
    const result = await vaultService.deleteFile(id, permanent);
    if (!res.headersSent && !res.destroyed) res.json(result);
  }));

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
  app.post(
    '/api/assets',
    runUploadAndWrite(uploadAsset.single('file'), async (req, res) => {
      if (!req.file) {
        if (!res.headersSent && !res.destroyed) res.status(400).json({ error: '未收到上传文件' });
        return;
      }
      const filename = req.file.filename;
      if (!res.headersSent && !res.destroyed) {
        res.status(201).json({
          filename,
          url: `/api/assets/${encodeURIComponent(filename)}`,
        });
      }
    })
  );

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
  app.post(
    '/api/import',
    runUploadAndWrite(uploadMemory.array('files', 100), async (req, res) => {
      const targetFolder = toPosix(req.body?.folder || '00-Inbox-灵感收件箱');
      const files = req.files || [];
      if (files.length === 0) {
        if (!res.headersSent && !res.destroyed) {
          res.status(400).json({ error: '请选择至少一个 Markdown (.md) 文件' });
        }
        return;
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
      if (!res.headersSent && !res.destroyed) {
        res.status(201).json({ importedCount: imported.length, imported });
      }
    })
  );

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
    // Use the exact shared indexing rule: skip `.trash`/`node_modules`/dotfiles & ONLY root-level `_templates/`!
    const allVaultFiles = await walkFilesForBackup(vaultDir, new Set(['.trash', 'node_modules']));
    const vaultFiles = allVaultFiles.filter((f) => isIncludedVaultEntryRelPath(f.rel));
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

  async function captureDirStateForBackup(baseDir, skipDirs = new Set()) {
    const files = new Map();
    const dirs = new Set();
    const dirExists = existsSync(baseDir);
    if (!dirExists) return { exists: false, files, dirs };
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
        if (ent.isDirectory()) {
          dirs.add(nextRel);
          await walk(abs, nextRel);
        } else if (ent.isFile()) {
          const buf = await fs.readFile(abs);
          const sha = crypto.createHash('sha256').update(buf).digest('hex');
          files.set(nextRel, sha);
        }
      }
    }
    await walk(baseDir, '');
    return { exists: true, files, dirs };
  }

  const DEFAULT_STRUCT_DIRS = new Set(['_assets', '_templates']);
  const filterUserDirs = (dirSet) => new Set(Array.from(dirSet).filter((d) => !DEFAULT_STRUCT_DIRS.has(d)));

  function setsEqual(a, b) {
    if (a.size !== b.size) return false;
    for (const item of a) {
      if (!b.has(item)) return false;
    }
    return true;
  }

  async function captureRestoreBaseline() {
    const vaultSnap = await captureDirStateForBackup(vaultDir, new Set(['node_modules']));
    const historyDir = path.join(dataDir, 'history');
    const historySnap = await captureDirStateForBackup(historyDir);
    const settingsPath = path.join(dataDir, 'settings.json');
    let hadSettings = false;
    let settingsSha256 = null;
    if (existsSync(settingsPath)) {
      hadSettings = true;
      const buf = await fs.readFile(settingsPath);
      settingsSha256 = crypto.createHash('sha256').update(buf).digest('hex');
    }
    // Use the exact shared indexing rule from VaultService (skips ONLY root `_templates/`, preserves nested `项目/_templates/`!)
    const indexedNotePaths = new Set();
    for (const rel of vaultSnap.files.keys()) {
      if (isIndexedNoteRelPath(rel)) indexedNotePaths.add(rel);
    }
    const userVaultDirs = filterUserDirs(vaultSnap.dirs);
    return {
      vaultFiles: vaultSnap.files,
      vaultDirs: vaultSnap.dirs,
      userVaultDirs,
      historyFiles: historySnap.files,
      historyDirs: historySnap.dirs,
      hadHistoryDir: historySnap.exists,
      hadSettings,
      settingsSha256,
      indexedNotePaths,
      hasAnyContent:
        vaultSnap.files.size > 0 ||
        userVaultDirs.size > 0 ||
        historySnap.files.size > 0 ||
        historySnap.dirs.size > 0 ||
        hadSettings,
    };
  }

  function fileMapsEqual(a, b) {
    if (a.size !== b.size) return false;
    for (const [k, v] of a.entries()) {
      if (!b.has(k) || b.get(k) !== v) return false;
    }
    return true;
  }

  async function verifyRestoreBaseline(baseline) {
    const after = await captureRestoreBaseline();
    const mismatches = [];
    if (!fileMapsEqual(baseline.vaultFiles, after.vaultFiles)) {
      mismatches.push(`vault 文件不一致（期望 ${baseline.vaultFiles.size}，实际 ${after.vaultFiles.size}）`);
    }
    if (!setsEqual(baseline.userVaultDirs, after.userVaultDirs)) {
      mismatches.push(`vault 用户目录集合不一致（期望 ${baseline.userVaultDirs.size}，实际 ${after.userVaultDirs.size}）`);
    }
    if (!fileMapsEqual(baseline.historyFiles, after.historyFiles)) {
      mismatches.push(`history 文件不一致（期望 ${baseline.historyFiles.size}，实际 ${after.historyFiles.size}）`);
    }
    if (!setsEqual(baseline.historyDirs, after.historyDirs)) {
      mismatches.push(`history 目录集合不一致（期望 ${baseline.historyDirs.size}，实际 ${after.historyDirs.size}）`);
    }
    if (baseline.hadHistoryDir !== after.hadHistoryDir) {
      mismatches.push(`history 目录存在性不一致（期望 ${baseline.hadHistoryDir}，实际 ${after.hadHistoryDir}）`);
    }
    if (baseline.hadSettings !== after.hadSettings || baseline.settingsSha256 !== after.settingsSha256) {
      mismatches.push('settings.json 状态或内容不一致');
    }
    const liveNotePaths = new Set(vaultService.notes.keys());
    if (!setsEqual(baseline.indexedNotePaths, liveNotePaths)) {
      mismatches.push(`内存索引笔记路径集合不一致（期望 ${baseline.indexedNotePaths.size}，实际 ${liveNotePaths.size}）`);
    }
    return { ok: mismatches.length === 0, mismatches };
  }

  async function pruneEmptyDirsNotInBaseline(baseDir, keepDirs, skipTop = new Set()) {
    async function walk(cur, rel) {
      let entries;
      try {
        entries = await fs.readdir(cur, { withFileTypes: true });
      } catch {
        return;
      }
      for (const ent of entries) {
        if (!ent.isDirectory()) continue;
        if (!rel && skipTop.has(ent.name)) continue;
        const nextRel = rel ? `${rel}/${ent.name}` : ent.name;
        const abs = path.join(cur, ent.name);
        await walk(abs, nextRel);
        if (!keepDirs.has(nextRel)) {
          const left = await fs.readdir(abs).catch(() => ['nonempty']);
          if (left.length === 0) {
            await fs.rmdir(abs).catch(() => {});
          }
        }
      }
    }
    await walk(baseDir, '');
  }

  async function validateExtractedBackup(extractDir) {
    const manifestPath = path.join(extractDir, 'manifest.json');
    const makeInputError = (message, errorCode = 'invalid_backup') => {
      const err = new Error(message);
      err.status = 400;
      err.errorCode = errorCode;
      return err;
    };
    let manifest;
    try {
      manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
    } catch {
      throw makeInputError('缺少有效 manifest.json：这不是「完整备份」包（仅笔记附件 ZIP 请直接解压到 vault 目录）');
    }
    if (manifest?.app !== 'grandline-logbook') {
      throw makeInputError('备份包应用标识不匹配');
    }
    if (manifest?.formatVersion !== 1) {
      throw makeInputError(`不兼容的备份格式版本: ${manifest?.formatVersion}（当前仅支持版本 1）`);
    }

    const fileHashes = manifest.fileHashes && typeof manifest.fileHashes === 'object' ? manifest.fileHashes : {};
    const checksumErrors = [];
    const vaultItems = [];
    const historyItems = [];
    const conflicts = [];

    for (const [zipRel, expectedSha] of Object.entries(fileHashes)) {
      const normalized = toPosix(zipRel);
      if (normalized.includes('\0') || hasParentTraversalSegment(normalized) || /^[a-zA-Z]:/.test(normalized) || path.isAbsolute(normalized)) {
        throw makeInputError(`备份包包含非法路径: ${zipRel}`);
      }
      const absExtracted = path.resolve(extractDir, normalized);
      if (!absExtracted.startsWith(path.resolve(extractDir) + path.sep)) {
        throw makeInputError(`备份包路径越界: ${zipRel}`);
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

    const indexedVaultItems = vaultItems.filter((r) => isIncludedVaultEntryRelPath(r));
    const noteCount = indexedVaultItems.filter((r) => r.toLowerCase().endsWith('.md')).length;
    const fileCount = indexedVaultItems.filter((r) => !r.toLowerCase().endsWith('.md')).length;
    return {
      valid: checksumErrors.length === 0,
      manifest,
      noteCount,
      fileCount,
      vaultItems,
      historyItems,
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
      return res.status(400).json({ error: '请选择备份 ZIP 文件', errorCode: 'missing_backup', committed: false, rolledBack: false });
    }
    // Ordinary restore NEVER mutates or clobbers a non-empty library's history index!
    // Full replacement requires explicit `replaceAll: true`.
    const replaceAll = req.body?.replaceAll === 'true' || req.body?.replaceAll === true;
    const gotLock = await acquireExclusiveForRestore();
    if (!gotLock) {
      return res.status(423).json({
        error: '另一个恢复任务正在执行中，请稍候',
        errorCode: 'restore_locked',
        committed: false,
        rolledBack: false,
      });
    }
    let extractDir = null;
    let safetyBackupDir = null;
    let committed = false;
    let rolledBack = false;
    let cleanupWarning = null;
    let released = false;
    const cleanupAndRelease = async () => {
      if (released) return;
      released = true;
      try {
        if (extractDir) {
          await fs.rm(extractDir, { recursive: true, force: true });
        }
      } catch (rmErr) {
        cleanupWarning = `临时目录清理失败（可手动删除 ${extractDir}）：${rmErr.message}`;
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
      try {
        await extractZipBufferToDir(req.file.buffer, extractDir);
      } catch (zipErr) {
        const err = new Error(zipErr.message || '备份 ZIP 解压失败');
        err.status = 400;
        err.errorCode = zipErr.errorCode || 'invalid_backup';
        throw err;
      }
      // Re-inspect target AFTER draining all in-flight writes and acquiring exclusive lock!
      const [report, targetState] = await Promise.all([
        validateExtractedBackup(extractDir),
        inspectTargetLibraryState(),
      ]);
      if (!report.valid) {
        await cleanupAndRelease();
        return res.status(400).json({
          error: `备份校验失败（${report.checksumErrors.length} 个文件校验不通过），未修改当前知识库`,
          errorCode: 'checksum_mismatch',
          committed: false,
          rolledBack: false,
          cleanupWarning,
          tempDir: cleanupWarning ? extractDir : null,
          checksumErrors: report.checksumErrors,
        });
      }
      if ((targetState.targetNonEmpty || report.conflicts.length > 0) && !replaceAll) {
        await cleanupAndRelease();
        return res.status(409).json({
          error:
            `目标库非空（现有 ${targetState.existingNotes} 篇笔记、${targetState.existingFiles} 个附件、${targetState.existingHistoryFiles} 项历史记录）。` +
            `为避免覆盖现有历史索引，普通恢复已拒绝写入；请恢复到新空库，或显式选择「清空并完整替换」。`,
          errorCode: 'target_non_empty',
          committed: false,
          rolledBack: false,
          cleanupWarning,
          tempDir: cleanupWarning ? extractDir : null,
          targetNonEmpty: true,
          targetSummary: targetState,
          conflictsCount: report.conflicts.length,
          conflictsSample: report.conflicts.slice(0, 12),
        });
      }

      // Capture verifiable pre-restore baseline for BOTH empty and non-empty targets!
      const baseline = await captureRestoreBaseline();
      const targetHistDir = path.join(dataDir, 'history');
      const liveSettingsFile = path.join(dataDir, 'settings.json');
      const extractedVault = path.join(extractDir, 'vault');
      const extractedHistory = path.join(extractDir, 'history');
      const extractedVaultFiles = existsSync(extractedVault)
        ? await walkFilesForBackup(extractedVault, new Set(['node_modules']))
        : [];
      const extractedHistoryFiles = existsSync(extractedHistory)
        ? await walkFilesForBackup(extractedHistory)
        : [];
      const plannedNewVaultRels = extractedVaultFiles
        .map((f) => f.rel)
        .filter((rel) => !baseline.vaultFiles.has(rel));
      const plannedNewHistoryRels = extractedHistoryFiles
        .map((f) => f.rel)
        .filter((rel) => !baseline.historyFiles.has(rel));
      let appliedSettings = false;

      // Create verified safety snapshot whenever target has ANY existing vault/history/settings content (incl. .trash / _templates)
      if (baseline.hasAnyContent) {
        safetyBackupDir = path.join(dataDir, `backup-before-restore-${Date.now()}`);
        try {
          await fs.mkdir(safetyBackupDir, { recursive: true });
          const srcVaultList = await walkFilesForBackup(vaultDir, new Set(['node_modules']));
          await fs.cp(vaultDir, path.join(safetyBackupDir, 'vault'), { recursive: true });
          const snapVaultList = await walkFilesForBackup(path.join(safetyBackupDir, 'vault'), new Set(['node_modules']));
          if (snapVaultList.length < srcVaultList.length) {
            throw new Error('安全快照校验失败（vault 文件数不一致），已中止恢复');
          }
          if (baseline.hadHistoryDir) {
            const srcHistList = await walkFilesForBackup(targetHistDir);
            await fs.cp(targetHistDir, path.join(safetyBackupDir, 'history'), { recursive: true });
            const snapHistList = await walkFilesForBackup(path.join(safetyBackupDir, 'history'));
            if (snapHistList.length < srcHistList.length) {
              throw new Error('安全快照校验失败（history 文件数不一致），已中止恢复');
            }
          }
          if (baseline.hadSettings) {
            await fs.copyFile(liveSettingsFile, path.join(safetyBackupDir, 'settings.json'));
          }
        } catch (snapErr) {
          const err = new Error(`创建恢复前安全快照失败，未修改当前知识库: ${snapErr.message}`);
          err.status = 500;
          err.errorCode = 'safety_snapshot_failed';
          throw err;
        }
      }

      if (testHooks?.afterRestoreSnapshot) {
        await testHooks.afterRestoreSnapshot({ safetyBackupDir, emptyBaseline: !baseline.hasAnyContent });
      }

      // P0-5: Re-verify disk state immediately BEFORE destructive replace/copy so post-snapshot external writes are NEVER lost!
      const preSwapDrift = await verifyRestoreBaseline(baseline);
      if (!preSwapDrift.ok) {
        const driftErr = new Error(
          `恢复前检测到外部变更（${preSwapDrift.mismatches.join('；')}），已中止替换以保护新写入内容` +
            (safetyBackupDir ? `（原安全快照：${safetyBackupDir}）` : '')
        );
        driftErr.status = 409;
        driftErr.conflict = true;
        driftErr.errorCode = 'external_drift_detected';
        throw driftErr;
      }

      // Record SHA-256 of extracted backup files so rollback can distinguish mid-restore EXTERNAL writes!
      const extractedVaultHashMap = new Map();
      for (const vf of extractedVaultFiles) {
        const buf = await fs.readFile(vf.abs);
        extractedVaultHashMap.set(vf.rel, crypto.createHash('sha256').update(buf).digest('hex'));
      }

      // Apply restore with verifiable rollback on ANY mid-operation failure (even on empty targets!)
      vaultService.markInternalWrite();
      try {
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
        await testHooks?.onRestoreStage?.('after_vault_copy');

        if (replaceAll && existsSync(targetHistDir)) {
          await fs.rm(targetHistDir, { recursive: true, force: true });
        }
        if (existsSync(extractedHistory)) {
          await fs.cp(extractedHistory, targetHistDir, { recursive: true, force: true });
        }
        await testHooks?.onRestoreStage?.('after_history_copy');

        if (report.portableSettings) {
          appliedSettings = true;
          await settingsStore.saveSettings(report.portableSettings);
        }
        await testHooks?.onRestoreStage?.('after_settings_save');

        vaultService.resetPathIdentities();
        await vaultService.rebuildIndex();
        await testHooks?.onRestoreStage?.('after_reindex');
        committed = true;
      } catch (applyErr) {
        const rescuedExternalPaths = [];
        try {
          // P0-5: Before wiping vaultDir during rollback, rescue ANY file written externally mid-restore!
          const curDuringRb = await captureDirStateForBackup(vaultDir, new Set(['node_modules']));
          for (const [rel, sha] of curDuringRb.files.entries()) {
            const matchesBase = baseline.vaultFiles.get(rel) === sha;
            const matchesExtracted = extractedVaultHashMap.get(rel) === sha;
            if (!matchesBase && !matchesExtracted) {
              if (!safetyBackupDir) {
                safetyBackupDir = path.join(dataDir, `backup-before-restore-${Date.now()}`);
              }
              const rescueAbs = path.join(safetyBackupDir, 'external-changes', rel);
              await fs.mkdir(path.dirname(rescueAbs), { recursive: true });
              await fs.copyFile(path.join(vaultDir, rel), rescueAbs);
              rescuedExternalPaths.push(rel);
            }
          }

          if (safetyBackupDir && existsSync(safetyBackupDir)) {
            const snapVault = path.join(safetyBackupDir, 'vault');
            if (replaceAll) {
              const curEntries = await fs.readdir(vaultDir);
              for (const name of curEntries) {
                if (name === 'node_modules') continue;
                await fs.rm(path.join(vaultDir, name), { recursive: true, force: true });
              }
              if (existsSync(snapVault)) {
                await fs.cp(snapVault, vaultDir, { recursive: true, force: true });
              }
              // Recreate ALL baseline directories (including empty user dirs like 空目录/二级!)
              for (const relDir of Array.from(baseline.vaultDirs).sort((a, b) => a.length - b.length)) {
                await fs.mkdir(path.join(vaultDir, relDir), { recursive: true });
              }
            } else {
              // Non-replace rollback: only remove newly added files and restore pre-existing ones (never delete unrelated files!)
              for (const rel of plannedNewVaultRels) {
                await fs.rm(path.join(vaultDir, rel), { force: true });
              }
              if (existsSync(snapVault)) {
                await fs.cp(snapVault, vaultDir, { recursive: true, force: true });
              }
              await pruneEmptyDirsNotInBaseline(vaultDir, baseline.vaultDirs, new Set(['node_modules', '_assets', '_templates']));
            }

            if (baseline.hadHistoryDir) {
              const snapHist = path.join(safetyBackupDir, 'history');
              if (replaceAll) {
                await fs.rm(targetHistDir, { recursive: true, force: true });
                if (existsSync(snapHist)) {
                  await fs.cp(snapHist, targetHistDir, { recursive: true, force: true });
                } else {
                  await fs.mkdir(targetHistDir, { recursive: true });
                }
                for (const relDir of Array.from(baseline.historyDirs).sort((a, b) => a.length - b.length)) {
                  await fs.mkdir(path.join(targetHistDir, relDir), { recursive: true });
                }
              } else {
                for (const rel of plannedNewHistoryRels) {
                  await fs.rm(path.join(targetHistDir, rel), { force: true });
                }
                if (existsSync(snapHist)) {
                  await fs.cp(snapHist, targetHistDir, { recursive: true, force: true });
                }
                await pruneEmptyDirsNotInBaseline(targetHistDir, baseline.historyDirs);
              }
            } else {
              await fs.rm(targetHistDir, { recursive: true, force: true });
            }

            const snapSettings = path.join(safetyBackupDir, 'settings.json');
            if (baseline.hadSettings && existsSync(snapSettings)) {
              await fs.copyFile(snapSettings, liveSettingsFile);
            } else if (!baseline.hadSettings && appliedSettings) {
              await fs.rm(liveSettingsFile, { force: true });
            }
          } else {
            // Empty baseline rollback: strictly remove only files added by this restore + restore empty history/settings absence
            for (const rel of plannedNewVaultRels) {
              await fs.rm(path.join(vaultDir, rel), { force: true });
            }
            await pruneEmptyDirsNotInBaseline(vaultDir, baseline.vaultDirs, new Set(['node_modules', '_assets', '_templates']));
            if (!baseline.hadHistoryDir) {
              await fs.rm(targetHistDir, { recursive: true, force: true });
            } else {
              for (const rel of plannedNewHistoryRels) {
                await fs.rm(path.join(targetHistDir, rel), { force: true });
              }
              await pruneEmptyDirsNotInBaseline(targetHistDir, baseline.historyDirs);
            }
            if (!baseline.hadSettings && appliedSettings) {
              await fs.rm(liveSettingsFile, { force: true });
            }
          }

          await vaultService.rebuildIndex();
          const verified = await verifyRestoreBaseline(baseline);
          if (!verified.ok) {
            throw new Error(`回滚后状态核对不一致：${verified.mismatches.join('；')}`);
          }
          if (rescuedExternalPaths.length > 0) {
            vaultService.restoreFailedLock = true;
            const rescueErr = new Error(
              `恢复失败且检测到恢复期间外部写入（${rescuedExternalPaths.join('、')}），已将其保全至 ${path.join(safetyBackupDir, 'external-changes')}，知识库已锁定待人工核对`
            );
            rescueErr.status = 503;
            rescueErr.errorCode = 'restore_external_conflict';
            throw rescueErr;
          }
          rolledBack = true;
        } catch (rbErr) {
          vaultService.restoreFailedLock = true;
          const lockErr = new Error(
            `恢复失败且自动回滚或状态核对未通过，知识库已进入故障保护锁定（请人工检查${safetyBackupDir ? `安全快照 ${safetyBackupDir}` : '空库目标目录'}，核对后再重启服务）: ${rbErr.message}`
          );
          lockErr.status = 503;
          lockErr.errorCode = rbErr.errorCode || 'restore_failed_lock';
          throw lockErr;
        }
        const rbOkErr = new Error(
          `恢复中断，已回滚并核对恢复前状态一致（${safetyBackupDir ? `安全快照：${safetyBackupDir}` : '基线：空库'}）: ${applyErr.message}`
        );
        rbOkErr.status = 500;
        rbOkErr.errorCode = 'restore_rolled_back';
        throw rbOkErr;
      }

      // Commit succeeded! Temp dir cleanup failures NEVER turn a committed restore into failure.
      await cleanupAndRelease();
      if (!res.headersSent && !res.destroyed) {
        res.json({
          ok: true,
          committed: true,
          rolledBack: false,
          cleanupWarning,
          tempDir: cleanupWarning ? extractDir : null,
          noteCount: report.noteCount,
          fileCount: report.fileCount,
          historyCount: report.historyCount,
          restoredSettings: report.hasSettings,
          safetyBackupDir,
        });
      }
    } catch (err) {
      await cleanupAndRelease();
      if (committed || res.headersSent || res.destroyed) return;
      const status = vaultService.restoreFailedLock
        ? 503
        : (err.status || (err.errorCode === 'temp_dir_unavailable' ? 500 : 500));
      res.status(status).json({
        error: err.message,
        errorCode: vaultService.restoreFailedLock ? 'restore_failed_lock' : (err.errorCode || 'restore_internal_error'),
        committed: false,
        rolledBack,
        cleanupWarning,
        tempDir: cleanupWarning ? extractDir : null,
        safetyBackupDir,
      });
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

  app.put('/api/settings', runWriteRoute(async (req, res) => {
    const saved = await settingsStore.saveSettings(req.body || {});
    if (!res.headersSent && !res.destroyed) res.json(settingsStore.toClientSettings(saved));
  }));

  // AI endpoints
  app.post('/api/ai/test', async (req, res) => {
    const abortController = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) abortController.abort();
    };
    res.on('close', onClose);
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
      const result = await testAiConnection(mergedAi, { signal: abortController.signal });
      if (!res.destroyed && !res.writableEnded) {
        res.json({
          ok: true,
          reply: result.reply,
          model: result.model,
          requestedModel: result.requestedModel,
        });
      }
    } catch (err) {
      if (!abortController.signal.aborted && !err?.isAbort && !res.destroyed && !res.writableEnded) {
        res.status(400).json({
          ok: false,
          error: err.message,
          ...(err.requestedModel ? { requestedModel: err.requestedModel } : {}),
          ...(err.suggestedModel ? { suggestedModel: err.suggestedModel } : {}),
          ...(err.suggestedReason ? { suggestedReason: err.suggestedReason } : {}),
          ...(err.errorCode ? { errorCode: err.errorCode } : {}),
        });
      }
    } finally {
      res.off('close', onClose);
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

    const abortController = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) abortController.abort();
    };
    res.on('close', onClose);

    const sendEvent = (obj) => {
      if (!res.destroyed && !res.writableEnded) {
        res.write(`data: ${JSON.stringify(obj)}\n\n`);
      }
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
        signal: abortController.signal,
        onEvent: sendEvent,
      });
    } catch (err) {
      if (!abortController.signal.aborted && !err?.isAbort) {
        sendEvent({ type: 'error', error: err.message || 'AI 流式请求失败' });
      }
    } finally {
      res.off('close', onClose);
      if (!res.writableEnded) res.end();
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
    if (res.headersSent || res.destroyed) return;
    const status = err.status || (err.message?.includes('不存在') ? 404 : 400);
    res.status(status).json({
      error: err.message || '服务器处理失败',
      ...(err.errorCode ? { errorCode: err.errorCode } : {}),
      ...(err.conflict ? { conflict: true } : {}),
      ...(err.deletedExternally ? { deletedExternally: true } : {}),
      ...(err.diskHash ? { diskHash: err.diskHash } : {}),
      ...(err.diskContent !== undefined ? { diskContent: err.diskContent } : {}),
      ...(err.diskFileToken ? { diskFileToken: err.diskFileToken } : {}),
      ...(err.diskNote ? { diskNote: err.diskNote } : {}),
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
