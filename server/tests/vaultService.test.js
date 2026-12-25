import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { VaultService } from '../vaultService.js';
import { createApp } from '../app.js';
import { normalizeChatEndpoint, callChatCompletion } from '../aiService.js';

async function makeTempDir() {
  return fs.mkdtemp(path.join(os.tmpdir(), 'mindvault-test-'));
}

test('VaultService indexes notes, wikilinks, backlinks, and inline tags', async () => {
  const dir = await makeTempDir();
  try {
    const vault = new VaultService(dir);
    await vault.createNote({
      folder: '04-Zettelkasten-永久卡片',
      title: '原子笔记',
      content: `---
title: "原子笔记"
type: permanent
status: evergreen
tags:
  - 卡片盒
---

# 原子笔记

核心概念是配合 [[费曼学习法]] 进行写作。#思维模型
`,
    });

    await vault.createNote({
      folder: '04-Zettelkasten-永久卡片',
      title: '费曼学习法',
      content: `---
title: "费曼学习法"
type: permanent
status: growing
tags:
  - 学习
---

# 费曼学习法

用自己的话讲清楚一件事，和 [[原子笔记|Atomic Note]] 相互呼应。
`,
    });

    const feynman = vault.getNote('04-Zettelkasten-永久卡片/费曼学习法.md');
    assert.ok(feynman);
    assert.equal(feynman.backlinks.length, 1);
    assert.equal(feynman.backlinks[0].sourceTitle, '原子笔记');

    const atomic = vault.getNote('04-Zettelkasten-永久卡片/原子笔记.md');
    assert.ok(atomic.tags.includes('卡片盒'));
    assert.ok(atomic.tags.includes('思维模型'));
    assert.equal(atomic.outgoingLinks[0].resolved, true);
    assert.equal(atomic.outgoingLinks[0].targetId, '04-Zettelkasten-永久卡片/费曼学习法.md');

    const hits = vault.search('费曼');
    assert.ok(hits.length >= 2);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('VaultService renames note and rewrites wikilinks across vault', async () => {
  const dir = await makeTempDir();
  try {
    const vault = new VaultService(dir);
    const target = await vault.createNote({
      folder: '00-Inbox-灵感收件箱',
      title: '旧名字',
      content: `---\ntitle: "旧名字"\n---\n\n内容`,
    });
    await vault.createNote({
      folder: '01-Projects-当前项目',
      title: '引用方',
      content: `---\ntitle: "引用方"\n---\n\n参考 [[旧名字]] 和 [[旧名字|别名]]。\n\n\`\`\`\n[[旧名字]]\n\`\`\``,
    });

    const { note, updatedLinksCount } = await vault.renameOrMoveNote(target.id, {
      newTitle: '新名字',
      newFolder: '04-Zettelkasten-永久卡片',
    });

    assert.equal(note.id, '04-Zettelkasten-永久卡片/新名字.md');
    assert.equal(updatedLinksCount, 2);

    const referer = vault.getNote('01-Projects-当前项目/引用方.md');
    assert.match(referer.body, /\[\[新名字\]\]/);
    assert.match(referer.body, /\[\[新名字\|别名\]\]/);
    // Code block link should remain untouched
    assert.match(referer.body, /```\n\[\[旧名字\]\]\n```/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('VaultService blocks path traversal attempts', async () => {
  const dir = await makeTempDir();
  try {
    const vault = new VaultService(dir);
    await assert.rejects(
      () => vault.createNote({ folder: '../outside', title: 'bad' }),
      /非法路径|路径越界/
    );
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('Express API serves overview, CRUD, search, graph, and settings', async () => {
  const root = await makeTempDir();
  const vaultDir = path.join(root, 'vault');
  const dataDir = path.join(root, 'data');

  try {
    const { app } = await createApp({
      vaultDir,
      dataDir,
      clientDistDir: null,
      enableWatcher: false,
    });

    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;

    try {
      const createRes = await fetch(`${base}/api/notes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          folder: '00-Inbox-灵感收件箱',
          title: 'API测试笔记',
          content: `---\ntitle: "API测试笔记"\ntags: [测试]\n---\n\nhello [[未创建的目标]]`,
        }),
      });
      assert.equal(createRes.status, 201);
      const created = await createRes.json();
      assert.equal(created.title, 'API测试笔记');

      const searchRes = await fetch(`${base}/api/search?q=${encodeURIComponent('API测试')}`);
      assert.equal(searchRes.status, 200);
      const searchData = await searchRes.json();
      assert.equal(searchData.total, 1);

      const graphRes = await fetch(`${base}/api/graph`);
      assert.equal(graphRes.status, 200);
      const graphData = await graphRes.json();
      assert.equal(graphData.nodes.length, 2); // 1 real + 1 phantom
      assert.equal(graphData.links.length, 1);

      const settingsRes = await fetch(`${base}/api/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kbName: '我的测试库', ai: { apiKey: 'sk-secret-123456' } }),
      });
      assert.equal(settingsRes.status, 200);
      const settingsJson = await settingsRes.json();
      assert.equal(settingsJson.kbName, '我的测试库');
      assert.equal(settingsJson.ai.hasApiKey, true);
      assert.equal(settingsJson.ai.apiKey, '');
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('aiService normalizes Gemini OpenAI-compatible and native Gemini endpoints', async () => {
  assert.equal(
    normalizeChatEndpoint('https://generativelanguage.googleapis.com/v1beta/openai/'),
    'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions'
  );

  const originalFetch = globalThis.fetch;
  let capturedUrl = '';
  let capturedHeaders = {};
  let capturedBody = null;

  globalThis.fetch = async (url, init) => {
    capturedUrl = String(url);
    capturedHeaders = init.headers;
    capturedBody = JSON.parse(init.body);
    return {
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: 'Gemini 原生接口回答成功' }] } }],
      }),
    };
  };

  try {
    const res = await callChatCompletion({
      aiConfig: {
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
        model: 'gemini-4-hydrogen',
        apiKey: 'AIzaTestKey',
      },
      messages: [
        { role: 'system', content: '系统提示' },
        { role: 'user', content: '你好' },
      ],
    });
    assert.equal(
      capturedUrl,
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent'
    );
    assert.equal(capturedHeaders['x-goog-api-key'], 'AIzaTestKey');
    assert.equal(capturedBody.systemInstruction.parts[0].text, '系统提示');
    assert.equal(res.reply, 'Gemini 原生接口回答成功');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('VaultService supports soft-delete trash, restore, duplicate, and linkMention', async () => {
  const dir = await makeTempDir();
  try {
    const vault = new VaultService(dir);
    const target = await vault.createNote({
      folder: '04-Zettelkasten-永久卡片',
      title: '系统思维',
      content: `---\ntitle: "系统思维"\n---\n\n核心概念`,
    });
    const source = await vault.createNote({
      folder: '00-Inbox-灵感收件箱',
      title: '草稿',
      content: `---\ntitle: "草稿"\n---\n\n今天学习了系统思维，准备深入看看。`,
    });

    await vault.linkMention({ sourceId: source.id, targetTitle: '系统思维' });
    const updatedSource = vault.getNote(source.id);
    assert.match(updatedSource.body, /\[\[系统思维\]\]/);

    const copy = await vault.duplicateNote(target.id);
    assert.equal(copy.title, '系统思维 副本');

    const delRes = await vault.deleteNote(copy.id);
    assert.equal(delRes.trashed, true);
    assert.equal(vault.getNote(copy.id), null);

    const trashItems = await vault.listTrash();
    assert.equal(trashItems.length, 1);
    assert.equal(trashItems[0].title, '系统思维 副本');

    const restored = await vault.restoreFromTrash(trashItems[0].trashId);
    assert.equal(restored.title, '系统思维 副本');
    assert.equal((await vault.listTrash()).length, 0);

    await assert.rejects(() => vault.deleteFolder('04-Zettelkasten-永久卡片'), /文件夹内仍有内容/);
    await vault.createFolder('99-Empty');
    await vault.deleteFolder('99-Empty');
    assert.ok(!vault.folders.includes('99-Empty'));
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('VaultService handles work metadata, bounty calculation, promoteIssueToSkill, and weekly report', async () => {
  const dir = await makeTempDir();
  try {
    const vault = new VaultService(dir);
    const proj = await vault.createNote({
      folder: '01-Projects-当前项目',
      title: '订单服务升级',
      content: `---\ntitle: "订单服务升级"\ntype: project\nstatus: growing\npriority: P0\ndue: "2026-12-31"\n---\n\n# 订单服务升级\n\n- [x] 完成方案评审\n- [ ] 压测上线\n`,
    });
    const issue = await vault.createNote({
      folder: '07-Issues-悬赏问题',
      title: '慢SQL排查',
      content: `---\ntitle: "慢SQL排查"\ntype: issue\nstatus: growing\npriority: P1\nissueStatus: open\nproject: "订单服务升级"\noutcome: "增加联合索引后耗时降至20ms"\n---\n\n# 慢SQL排查\n\n线上查询超时。\n`,
    });

    const projectDetail = vault.getNote(proj.id);
    assert.equal(projectDetail.linkedIssues.length, 1);
    assert.equal(projectDetail.linkedIssues[0].title, '慢SQL排查');

    const skillNote = await vault.promoteIssueToSkill(issue.id);
    assert.equal(skillNote.type, 'skill');
    assert.equal(skillNote.folder, '08-Skills-技能沉淀');

    const updatedIssue = vault.getNote(issue.id);
    assert.equal(updatedIssue.issueStatus, 'resolved');
    assert.match(updatedIssue.body, /\[\[慢SQL排查-经验沉淀\]\]/);

    const overview = vault.getOverview();
    assert.equal(overview.stats.workStats.activeProjects, 1);
    assert.equal(overview.stats.workStats.resolvedIssues, 1);
    assert.equal(overview.stats.workStats.skillsCount, 1);
    assert.ok(overview.stats.bounty.amount > 300_000_000);

    const report = vault.generateWeeklyReport(7);
    assert.equal(report.counts.projects, 1);
    assert.equal(report.counts.resolvedIssues, 1);
    assert.equal(report.counts.skills, 1);
    assert.match(report.markdown, /订单服务升级/);
    assert.match(report.markdown, /慢SQL排查/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('VaultService renames folders and force-deletes non-empty folders safely to trash', async () => {
  const dir = await makeTempDir();
  try {
    const vault = new VaultService(dir);
    await vault.createFolder('项目');
    await vault.createNote({
      folder: '项目',
      title: '测试文档',
      content: '---\ntitle: "测试文档"\n---\n\n内容。\n',
    });

    const renamed = await vault.renameFolder('项目', '重要项目');
    assert.equal(renamed.oldFolder, '项目');
    assert.equal(renamed.newFolder, '重要项目');
    assert.ok(vault.folders.includes('重要项目'));
    assert.ok(!vault.folders.includes('项目'));
    assert.ok(vault.getNote('重要项目/测试文档.md'));

    await assert.rejects(() => vault.deleteFolder('重要项目'), /文件夹内仍有内容/);
    const del = await vault.deleteFolder('重要项目', { force: true });
    assert.equal(del.trashedNotes, 1);
    assert.ok(!vault.folders.includes('重要项目'));
    const trash = await vault.listTrash();
    assert.equal(trash.length, 1);
    assert.equal(trash[0].title, '测试文档');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('VaultService indexes, creates, edits, renames, trashes, and restores work files', async () => {
  const dir = await makeTempDir();
  try {
    const vault = new VaultService(dir);
    await vault.createFolder('01-Projects-当前项目');

    const script = await vault.createTextFile({
      folder: '01-Projects-当前项目',
      fileName: 'deploy.sh',
      content: '#!/bin/bash\necho "hello"\n',
    });
    assert.equal(script.kind, 'script');
    assert.equal(script.editable, true);

    await vault.saveTextFile(script.id, '#!/bin/bash\necho "updated"\n');
    const readBack = await vault.readTextFile(script.id);
    assert.match(readBack.content, /updated/);

    const renamed = await vault.renameOrMoveFile(script.id, { newName: 'release.sh' });
    assert.equal(renamed.fileName, 'release.sh');

    const overview = vault.getOverview();
    assert.equal(overview.stats.totalFiles, 1);
    assert.equal(overview.files[0].fileName, 'release.sh');

    // Simulate binary PDF file inside vault
    const pdfAbs = path.join(dir, '01-Projects-当前项目', '需求规格.pdf');
    const fakePdf = Buffer.from('%PDF-1.4\n%fake\n', 'utf8');
    await fs.writeFile(pdfAbs, fakePdf);
    await vault.rebuildIndex();
    assert.equal(vault.getFile('01-Projects-当前项目/需求规格.pdf')?.kind, 'pdf');

    const del = await vault.deleteFile('01-Projects-当前项目/需求规格.pdf', false);
    assert.equal(del.trashed, true);
    const trashed = await vault.listTrash();
    assert.equal(trashed[0].itemType, 'file');

    const restored = await vault.restoreFromTrash(del.trashId);
    assert.equal(restored.restoredType, 'file');
    assert.equal(restored.file.fileName, '需求规格.pdf');
    assert.deepEqual(await fs.readFile(pdfAbs), fakePdf);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('VaultService extracts todos, adds new todo, and toggles completion in markdown', async () => {
  const dir = await makeTempDir();
  try {
    const vault = new VaultService(dir);
    await vault.createFolder('华数数据采集');
    const added = await vault.addTodo({ text: '确认采集字段清单', folder: '华数数据采集' });
    assert.equal(added.noteId, '华数数据采集/待办清单.md');

    let ov = vault.getOverview();
    assert.equal(ov.todos.length, 1);
    assert.equal(ov.todos[0].done, false);
    assert.equal(ov.stats.pendingTodos, 1);

    await vault.toggleTodo(ov.todos[0].noteId, ov.todos[0].line, true);
    ov = vault.getOverview();
    assert.equal(ov.todos[0].done, true);
    assert.equal(ov.stats.pendingTodos, 0);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
