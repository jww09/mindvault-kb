import express from 'express';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import archiver from 'archiver';
import {
  CLIENT_DIST_DIR,
  DEFAULT_DATA_DIR,
  DEFAULT_VAULT_DIR,
  createSettingsStore,
} from './config.js';
import { VaultService, sanitizeFilename, toPosix } from './vaultService.js';
import { chatWithVault, runNoteAiAction, testAiConnection } from './aiService.js';

export async function createApp(options = {}) {
  const vaultDir = path.resolve(options.vaultDir || DEFAULT_VAULT_DIR);
  const dataDir = path.resolve(options.dataDir || DEFAULT_DATA_DIR);
  const clientDistDir = options.clientDistDir ?? CLIENT_DIST_DIR;

  const vaultService = new VaultService(vaultDir);
  await vaultService.rebuildIndex();
  const settingsStore = createSettingsStore(dataDir);

  const app = express();
  app.use(express.json({ limit: '10mb' }));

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

  // Health
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      vaultDir,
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
      const note = await vaultService.createNote({
        folder,
        title,
        content,
        templateId,
        frontmatter,
      });
      res.status(201).json(note);
    } catch (err) {
      next(err);
    }
  });

  // Update note
  app.put('/api/notes', async (req, res, next) => {
    try {
      const { id, rawContent, frontmatter, body } = req.body || {};
      if (!id) return res.status(400).json({ error: '缺少笔记 ID' });
      const note = await vaultService.updateNote(id, { rawContent, frontmatter, body });
      res.json(note);
    } catch (err) {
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

  // Delete note
  app.delete('/api/notes', async (req, res, next) => {
    try {
      const id = String(req.query.id || req.body?.id || '');
      if (!id) return res.status(400).json({ error: '缺少笔记 ID' });
      const result = await vaultService.deleteNote(id);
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

  // Create folder
  app.post('/api/folders', async (req, res, next) => {
    try {
      const { folderPath } = req.body || {};
      const result = await vaultService.createFolder(folderPath);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  // Full-text & metadata search
  app.get('/api/search', (req, res) => {
    const q = String(req.query.q || '');
    const tag = req.query.tag ? String(req.query.tag) : undefined;
    const folder = req.query.folder ? String(req.query.folder) : undefined;
    const status = req.query.status ? String(req.query.status) : undefined;
    const type = req.query.type ? String(req.query.type) : undefined;
    const results = vaultService.search(q, { tag, folder, status, type });
    res.json({ results, total: results.length });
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

  // Export entire vault as zip backup
  app.get('/api/export/zip', (_req, res, next) => {
    try {
      const dateTag = new Date().toISOString().slice(0, 10);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="mindvault-backup-${dateTag}.zip"`);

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

  app.post('/api/ai/note-action', async (req, res) => {
    try {
      const settings = await settingsStore.loadSettings();
      const { noteId, action } = req.body || {};
      const note = vaultService.getNote(noteId);
      if (!note) {
        return res.status(404).json({ error: '笔记不存在' });
      }
      const result = await runNoteAiAction({ action, note, vaultService, settings });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // Error handler for API
  app.use('/api', (err, _req, res, _next) => {
    const status = err.message?.includes('不存在') ? 404 : 400;
    res.status(status).json({ error: err.message || '服务器处理失败' });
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
