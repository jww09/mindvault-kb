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

test('P0-1: explicit type overrides folder, conflicts reported without mutating note, bounty transparent', async () => {
  const dir = await makeTempDir();
  const dataDir = await makeTempDir();
  try {
    const vault = new VaultService(dir, { dataDir });
    // Reproduce exact real scenario: type=area inside 01-Projects-当前项目
    await vault.createNote({
      folder: '01-Projects-当前项目',
      title: '问题复盘',
      content: `---\ntitle: 问题复盘\ntype: area\nstatus: growing\ntags:\n  - 技术沉淀\n---\n# 问题复盘\n\n## 解决方案\n\n\`\`\`bash\n# 记录最终验证有效的命令或代码\n\`\`\`\n`,
    });
    const ov1 = vault.getOverview();
    assert.equal(ov1.stats.workStats.activeProjects, 0, 'explicit type: area must NOT count as project');
    assert.equal(ov1.stats.bounty.amount, 0, 'area note must NOT inflate bounty');
    assert.equal(ov1.stats.conflicts.length, 1);
    assert.equal(ov1.stats.conflicts[0].currentType, 'area');

    // Create 1 project + 2 linked issues
    await vault.createNote({
      folder: 'ACT模型部署',
      title: 'ACT模型部署',
      content: `---\ntitle: ACT模型部署\ntype: project\nstatus: growing\n---\n# ACT模型部署\n\n真实项目正文。\n`,
    });
    await vault.createNote({
      folder: '07-Issues-悬赏问题',
      title: 'EtherCAT 通信超时',
      content: `---\ntitle: EtherCAT 通信超时\ntype: issue\npriority: P1\nissueStatus: open\nproject: ACT模型部署\ndevice: UR5e\n---\n# EtherCAT 通信超时\n\n\`\`\`text\nACK timeout on /dev/ttyUSB0 192.168.2.16\n\`\`\`\n`,
    });
    await vault.createNote({
      folder: '07-Issues-悬赏问题',
      title: '模型加载报错',
      content: `---\ntitle: 模型加载报错\ntype: issue\npriority: P2\nissueStatus: open\nproject: ACT模型部署\n---\n# 模型加载报错\n\nmissing model.safetensors\n`,
    });

    const ov2 = vault.getOverview();
    assert.equal(ov2.stats.workStats.activeProjects, 1);
    assert.equal(ov2.stats.workStats.openIssues, 2);

    // P0-3: literal full-text search hits code blocks, comments, paths, IPs, filenames!
    for (const q of ['验证有效', 'ACK timeout', '/dev/ttyUSB0', '192.168.2.16', 'model.safetensors']) {
      const hits = vault.search(q);
      assert.ok(hits.length >= 1, `Expected search hit for literal: ${q}`);
    }
    const codeHit = vault.search('验证有效')[0];
    assert.equal(codeHit.matchSource, 'code');
    assert.ok(codeHit.matchLine >= 1);

    // Search editable script content too
    await vault.createTextFile({
      folder: 'ACT模型部署',
      fileName: 'start_ethercat.sh',
      content: '#!/bin/bash\n# bind /dev/ttyUSB0 baud 115200\n',
    });
    const fileHits = await vault.searchFiles('/dev/ttyUSB0');
    assert.equal(fileHits.length, 1);
    assert.equal(fileHits[0].fileName, 'start_ethercat.sh');

    // Search updates after edit/delete
    const issueId = '07-Issues-悬赏问题/模型加载报错.md';
    await vault.updateNote(issueId, { body: '# 模型加载报错\n\n已改为加载 model.bin\n' });
    assert.equal(vault.search('model.safetensors').length, 0);
    assert.equal(vault.search('model.bin').length, 1);

    // P0-4: Version history snapshot saved & restored cleanly
    const hist = await vault.listNoteHistory(issueId);
    assert.equal(hist.length, 1);
    await vault.restoreNoteHistory(issueId, hist[0].versionId);
    assert.equal(vault.search('model.safetensors').length, 1);

    // Workflow: promoteIssueToSkill reuses existing SOP instead of duplicating!
    const sop1 = await vault.promoteIssueToSkill('07-Issues-悬赏问题/EtherCAT 通信超时.md');
    const sop2 = await vault.promoteIssueToSkill('07-Issues-悬赏问题/EtherCAT 通信超时.md');
    assert.equal(sop1.id, sop2.id, 'Repeated SOP generation must reuse existing SOP');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('Round-3 P0-1: history follows renamed/moved/trashed note and never leaks to new note at same path', async () => {
  const dir = await makeTempDir();
  const dataDir = await makeTempDir();
  try {
    const vault = new VaultService(dir, { dataDir });
    const noteA = await vault.createNote({
      folder: '测试目录',
      title: 'A',
      content: '---\ntitle: A\n---\n# A\n\nORIGINAL_A_V1\n',
    });
    await vault.updateNote(noteA.id, { body: '# A\n\nMODIFIED_A_V2\n' });
    const histBeforeRename = await vault.listNoteHistory(noteA.id);
    assert.equal(histBeforeRename.length, 1);
    const oldVersionId = histBeforeRename[0].versionId;

    // Rename A -> B
    const renamed = await vault.renameOrMoveNote(noteA.id, { newTitle: 'B' });
    assert.equal(renamed.note.id, '测试目录/B.md');
    const histB = await vault.listNoteHistory(renamed.note.id);
    assert.equal(histB.length, 1, 'B must keep original A history after rename');
    const snapB = await vault.getNoteHistoryContent(renamed.note.id, oldVersionId);
    assert.match(snapB.content, /ORIGINAL_A_V1/);

    // Create brand-new A at the exact old path
    const newA = await vault.createNote({
      folder: '测试目录',
      title: 'A',
      content: '---\ntitle: A\n---\n# A\n\nBRAND_NEW_A\n',
    });
    const histNewA = await vault.listNoteHistory(newA.id);
    assert.equal(histNewA.length, 0, 'New A must NOT inherit old A history');
    await assert.rejects(
      () => vault.restoreNoteHistory(newA.id, oldVersionId),
      /历史版本不存在|不属于/
    );
    assert.match(vault.getNote(newA.id).body, /BRAND_NEW_A/);
    assert.doesNotMatch(vault.getNote(newA.id).body, /ORIGINAL_A_V1/);

    // Restore original content on B
    await vault.restoreNoteHistory(renamed.note.id, oldVersionId);
    assert.match(vault.getNote(renamed.note.id).body, /ORIGINAL_A_V1/);

    // Move B to another folder + rename parent folder + restart
    const movedB = await vault.renameOrMoveNote(renamed.note.id, { newFolder: '新目录/子目录' });
    assert.ok((await vault.listNoteHistory(movedB.note.id)).length >= 1);
    await vault.renameFolder('新目录', '改名目录');
    const afterFolderId = '改名目录/子目录/B.md';
    assert.ok((await vault.listNoteHistory(afterFolderId)).length >= 1);

    // Duplicate creates independent empty history
    const copyB = await vault.duplicateNote(afterFolderId);
    assert.equal((await vault.listNoteHistory(copyB.id)).length, 0);

    // Trash & recreate same path & restore from trash
    const del = await vault.deleteNote(afterFolderId, { permanent: false });
    const recreated = await vault.createNote({
      folder: '改名目录/子目录',
      title: 'B',
      content: '---\ntitle: B\n---\n# B\n\nRECREATED_B\n',
    });
    assert.equal((await vault.listNoteHistory(recreated.id)).length, 0);
    const restoredB = await vault.restoreFromTrash(del.trashId);
    assert.ok((await vault.listNoteHistory(restoredB.id)).length >= 1, 'Restored note must retain its own history');

    // Restart VaultService instance: history index survives restart
    const restarted = new VaultService(dir, { dataDir });
    await restarted.rebuildIndex();
    assert.ok((await restarted.listNoteHistory(restoredB.id)).length >= 1);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('Round-3 P1 & 5.2: toggleTodo preserves ~~~ fences/EOL/YAML and updateNote rejects stale expectedHash', async () => {
  const dir = await makeTempDir();
  const dataDir = await makeTempDir();
  try {
    const vault = new VaultService(dir, { dataDir });
    const raw = '---\r\ntitle: 保留测试\r\ncustom_key: keep_me\r\n---\r\n# 保留测试\r\n\r\n- [ ] 待办甲\r\n- [ ] 待办乙\r\n\r\n~~~bash\r\necho keep-tildes\r\n~~~\r\n';
    const note = await vault.createNote({ folder: 'P1目录', title: '保留测试', content: raw });
    const ov = vault.getOverview();
    const todo = ov.todos.find((t) => t.text === '待办甲');
    await vault.toggleTodo(todo.noteId, todo.line, true);
    const after = await fs.readFile(path.join(dir, 'P1目录', '保留测试.md'), 'utf8');
    assert.equal(after, raw.replace('- [ ] 待办甲', '- [x] 待办甲'), 'toggleTodo must modify ONLY the target checkbox line');

    // External edit conflict detection via expectedHash
    const loaded = vault.getNote(note.id);
    const externalRaw = after.replace('待办乙', '外部修改了待办乙');
    await fs.writeFile(path.join(dir, 'P1目录', '保留测试.md'), externalRaw, 'utf8');
    await vault.rebuildIndex();
    await assert.rejects(
      () =>
        vault.updateNote(note.id, {
          body: '# 保留测试\n\n网页旧草稿\n',
          expectedHash: loaded.rawHash,
        }),
      /外部修改冲突/
    );
    assert.match(await fs.readFile(path.join(dir, 'P1目录', '保留测试.md'), 'utf8'), /外部修改了待办乙/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('Round-4 P0-1: restore into non-empty library without replaceAll is rejected and preserves C history', async () => {
  const srcDir = await makeTempDir();
  const srcData = await makeTempDir();
  const dstDir = await makeTempDir();
  const dstData = await makeTempDir();
  const { createApp } = await import('../app.js');
  try {
    const srcApp = await createApp({ vaultDir: srcDir, dataDir: srcData, clientDistDir: null, enableWatcher: false });
    const noteA = await srcApp.vaultService.createNote({ folder: 'SRC', title: 'A', content: '---\ntitle: A\n---\n# A\n\nA_CONTENT\n' });
    const noteB = await srcApp.vaultService.createNote({ folder: 'SRC', title: 'B', content: '---\ntitle: B\n---\n# B\n\nB_V1\n' });
    await srcApp.vaultService.updateNote(noteB.id, { body: '# B\n\nB_V2\n' });
    assert.ok(noteA.id && noteB.id);

    const srcServer = await new Promise((r) => { const s = srcApp.app.listen(0, '127.0.0.1', () => r(s)); });
    let zipBuf;
    try {
      const res = await fetch(`http://127.0.0.1:${srcServer.address().port}/api/export/full-backup`);
      assert.equal(res.status, 200);
      zipBuf = Buffer.from(await res.arrayBuffer());
    } finally {
      await new Promise((r) => srcServer.close(r));
    }

    const dstApp = await createApp({ vaultDir: dstDir, dataDir: dstData, clientDistDir: null, enableWatcher: false });
    const noteC = await dstApp.vaultService.createNote({ folder: 'DST', title: 'C', content: '---\ntitle: C\n---\n# C\n\nC_V1\n' });
    await dstApp.vaultService.updateNote(noteC.id, { body: '# C\n\nC_V2\n' });
    assert.equal((await dstApp.vaultService.listNoteHistory(noteC.id)).length, 1);

    const dstServer = await new Promise((r) => { const s = dstApp.app.listen(0, '127.0.0.1', () => r(s)); });
    try {
      const form = new FormData();
      form.append('backup', new Blob([zipBuf], { type: 'application/zip' }), 'full.zip');
      const restoreRes = await fetch(`http://127.0.0.1:${dstServer.address().port}/api/backup/restore`, { method: 'POST', body: form });
      assert.equal(restoreRes.status, 409, 'Restoring into non-empty target without replaceAll must be rejected with 409');
      // C note AND C history MUST remain intact!
      assert.equal((await dstApp.vaultService.listNoteHistory(noteC.id)).length, 1, 'C history must stay linked');
      const snapC = await dstApp.vaultService.getNoteHistoryContent(noteC.id, (await dstApp.vaultService.listNoteHistory(noteC.id))[0].versionId);
      assert.match(snapC.content, /C_V1/);
      assert.equal(dstApp.vaultService.getNote('SRC/A.md'), null, 'A must not be written on rejected restore');
    } finally {
      await new Promise((r) => dstServer.close(r));
    }
  } finally {
    await fs.rm(srcDir, { recursive: true, force: true });
    await fs.rm(srcData, { recursive: true, force: true });
    await fs.rm(dstDir, { recursive: true, force: true });
    await fs.rm(dstData, { recursive: true, force: true });
  }
});

test('Round-4 P0-2: updateNote validates against live disk even when memory index is stale and refuses deleted file', async () => {
  const dir = await makeTempDir();
  const dataDir = await makeTempDir();
  try {
    const vault = new VaultService(dir, { dataDir });
    const noteA = await vault.createNote({ folder: 'P02', title: 'A', content: '---\ntitle: A\n---\n# A\n\ninitial\n' });
    const h0 = noteA.rawHash;
    const absA = path.join(dir, 'P02', 'A.md');

    // External edit WITHOUT calling rebuildIndex()!
    await fs.writeFile(absA, '---\ntitle: A\n---\n# A\n\nexternal\n', 'utf8');
    await assert.rejects(
      () => vault.updateNote(noteA.id, { rawContent: '---\ntitle: A\n---\n# A\n\nweb\n', expectedHash: h0 }),
      (err) => err.conflict === true && /external/.test(err.diskNote?.rawContent || '')
    );
    assert.match(await fs.readFile(absA, 'utf8'), /external/, 'Disk external content must NOT be overwritten');

    // External delete WITHOUT rebuildIndex() must NOT silently recreate A.md
    await fs.unlink(absA);
    await assert.rejects(
      () => vault.updateNote(noteA.id, { rawContent: '---\ntitle: A\n---\n# A\n\nrecreate\n', expectedHash: h0 }),
      /不存在|外部删除/
    );
    await assert.rejects(() => fs.access(absA), /ENOENT/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('Round-4 P0-3: concurrent saves with same expectedHash succeed exactly once and preserve both notes history index', async () => {
  const dir = await makeTempDir();
  const dataDir = await makeTempDir();
  try {
    const vault = new VaultService(dir, { dataDir });
    const noteT = await vault.createNote({ folder: 'P03', title: 'T', content: '---\ntitle: T\n---\n# T\n\nfirst\n' });
    const h0 = noteT.rawHash;

    const results = await Promise.allSettled(
      ['one', 'two'].map((val) =>
        vault.updateNote(noteT.id, {
          rawContent: `---\ntitle: T\n---\n# T\n\n${val}\n`,
          expectedHash: h0,
        })
      )
    );
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    assert.equal(fulfilled.length, 1, 'Exactly one concurrent save with same expectedHash must succeed');
    assert.equal(rejected.length, 1, 'The other concurrent save must be rejected as conflict');
    assert.equal(rejected[0].reason?.conflict, true);

    const diskFinal = await fs.readFile(path.join(dir, 'P03', 'T.md'), 'utf8');
    assert.equal(diskFinal, fulfilled[0].value.rawContent, 'Disk content must match winning response');
    const histT = await vault.listNoteHistory(noteT.id);
    assert.equal(histT.length, 1, 'History must record the replaced first version');
    assert.match((await vault.getNoteHistoryContent(noteT.id, histT[0].versionId)).content, /first/);

    // Concurrent saves on TWO different notes must not lose entries in shared _index.json
    const n1 = await vault.createNote({ folder: 'P03', title: 'N1', content: '---\ntitle: N1\n---\n# N1\n\nv1\n' });
    const n2 = await vault.createNote({ folder: 'P03', title: 'N2', content: '---\ntitle: N2\n---\n# N2\n\nv1\n' });
    await Promise.all([
      vault.updateNote(n1.id, { body: '# N1\n\nv2\n', expectedHash: n1.rawHash }),
      vault.updateNote(n2.id, { body: '# N2\n\nv2\n', expectedHash: n2.rawHash }),
    ]);
    assert.equal((await vault.listNoteHistory(n1.id)).length, 1);
    assert.equal((await vault.listNoteHistory(n2.id)).length, 1);

    // Restart check: history ownership persists cleanly
    const restarted = new VaultService(dir, { dataDir });
    await restarted.rebuildIndex();
    assert.equal((await restarted.listNoteHistory(noteT.id)).length, 1);
    assert.equal((await restarted.listNoteHistory(n1.id)).length, 1);
    assert.equal((await restarted.listNoteHistory(n2.id)).length, 1);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('Round-5 P0-A: PUT /api/notes rejects missing expectedHash with 428 and forceOverwrite cannot bypass mismatch', async () => {
  const dir = await makeTempDir();
  const dataDir = await makeTempDir();
  const { createApp } = await import('../app.js');
  try {
    const { app, vaultService } = await createApp({ vaultDir: dir, dataDir, clientDistDir: null, enableWatcher: false });
    const note = await vaultService.createNote({
      folder: 'P0A',
      title: 'Proj',
      content: '---\ntitle: Proj\ntype: project\nstatus: growing\n---\n# Proj\n\nV1\n',
    });
    const abs = path.join(dir, 'P0A', 'Proj.md');
    await fs.writeFile(abs, '---\ntitle: Proj\ntype: project\nstatus: growing\n---\n# Proj\n\nexternal2\n', 'utf8');

    const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    try {
      const base = `http://127.0.0.1:${server.address().port}`;
      // Missing expectedHash MUST return 428 and keep external2
      const missingRes = await fetch(`${base}/api/notes`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: note.id, rawContent: '---\ntitle: Proj\n---\n# Proj\n\nstale\n' }),
      });
      assert.equal(missingRes.status, 428, 'Missing expectedHash must return 428 Precondition Required');
      assert.match(await fs.readFile(abs, 'utf8'), /external2/);

      // forceOverwrite=true with stale hash MUST still return 409
      const forceRes = await fetch(`${base}/api/notes`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: note.id,
          rawContent: '---\ntitle: Proj\n---\n# Proj\n\nforce_stale\n',
          expectedHash: note.rawHash,
          forceOverwrite: true,
        }),
      });
      assert.equal(forceRes.status, 409, 'forceOverwrite cannot bypass stale expectedHash');
      assert.match(await fs.readFile(abs, 'utf8'), /external2/);

      // Field-only PATCH updates status while preserving external2 body verbatim!
      const patchRes = await fetch(`${base}/api/notes/metadata`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: note.id,
          patch: { status: 'evergreen' },
          expectedFields: { status: 'growing' },
        }),
      });
      assert.equal(patchRes.status, 200, 'PATCH metadata must succeed when target field unchanged');
      const patchedDisk = await fs.readFile(abs, 'utf8');
      assert.match(patchedDisk, /external2/);
      assert.match(patchedDisk, /status: evergreen/);
    } finally {
      await new Promise((r) => server.close(r));
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('Round-5 P0-B: toggleTodo rejects stale swapped lines instead of toggling wrong task', async () => {
  const dir = await makeTempDir();
  const dataDir = await makeTempDir();
  const { createApp } = await import('../app.js');
  try {
    const { app, vaultService } = await createApp({ vaultDir: dir, dataDir, clientDistDir: null, enableWatcher: false });
    await vaultService.createNote({
      folder: 'P0B',
      title: 'Tasks',
      content: '---\ntitle: Tasks\n---\n- [ ] 任务A\n- [ ] 任务B\n',
    });
    const ov = vaultService.getOverview();
    const todoA = ov.todos.find((t) => t.text === '任务A');
    const abs = path.join(dir, 'P0B', 'Tasks.md');

    // Externally swap line order: B becomes line 0, A becomes line 1!
    await fs.writeFile(abs, '---\ntitle: Tasks\n---\n- [ ] 任务B\n- [ ] 任务A\n', 'utf8');
    await vaultService.rebuildIndex();

    const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    try {
      const res = await fetch(`http://127.0.0.1:${server.address().port}/api/todos/toggle`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          noteId: todoA.noteId,
          line: todoA.line,
          done: true,
          expectedHash: todoA.rawHash,
          expectedText: todoA.text,
          expectedDone: todoA.done,
        }),
      });
      assert.equal(res.status, 409, 'Swapped todo line must be rejected with 409');
      const disk = await fs.readFile(abs, 'utf8');
      assert.match(disk, /- \[ \] 任务B/, 'Task B must NOT be accidentally toggled');
      assert.match(disk, /- \[ \] 任务A/, 'Task A must stay unchecked');
    } finally {
      await new Promise((r) => server.close(r));
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('Round-5 P0-C: real restore write-gate blocks concurrent writes with 423 while paused after snapshot', async () => {
  const srcDir = await makeTempDir();
  const srcData = await makeTempDir();
  const dstDir = await makeTempDir();
  const dstData = await makeTempDir();
  const { createApp } = await import('../app.js');
  try {
    const srcApp = await createApp({ vaultDir: srcDir, dataDir: srcData, clientDistDir: null, enableWatcher: false });
    await srcApp.vaultService.createNote({ folder: 'SRC', title: 'S1', content: '---\ntitle: S1\n---\n# S1\n\nBACKUP\n' });
    const srcServer = await new Promise((r) => { const s = srcApp.app.listen(0, '127.0.0.1', () => r(s)); });
    let zipBuf;
    try {
      zipBuf = Buffer.from(await (await fetch(`http://127.0.0.1:${srcServer.address().port}/api/export/full-backup`)).arrayBuffer());
    } finally {
      await new Promise((r) => srcServer.close(r));
    }

    let enteredPause;
    let releasePause;
    const pausedPromise = new Promise((r) => { enteredPause = r; });
    const gatePromise = new Promise((r) => { releasePause = r; });

    const dstApp = await createApp({
      vaultDir: dstDir,
      dataDir: dstData,
      clientDistDir: null,
      enableWatcher: false,
      __testHooks: {
        afterRestoreSnapshot: async () => {
          enteredPause();
          await gatePromise;
        },
      },
    });
    const noteC = await dstApp.vaultService.createNote({
      folder: 'DST',
      title: 'C',
      content: '---\ntitle: C\n---\n- [ ] 待办C\n',
    });
    const todoC = dstApp.vaultService.getOverview().todos[0];
    const dstServer = await new Promise((r) => { const s = dstApp.app.listen(0, '127.0.0.1', () => r(s)); });
    try {
      const base = `http://127.0.0.1:${dstServer.address().port}`;
      const f = new FormData();
      f.append('backup', new Blob([zipBuf], { type: 'application/zip' }), 'full.zip');
      f.append('replaceAll', 'true');
      const restorePromise = fetch(`${base}/api/backup/restore`, { method: 'POST', body: f });

      // Timeout guard: never hang forever if hook is missing or restore fails early
      await Promise.race([
        pausedPromise,
        restorePromise.then((res) => {
          throw new Error(`Restore finished (HTTP ${res.status}) before triggering afterRestoreSnapshot hook`);
        }),
        new Promise((_, reject) => {
          const t = setTimeout(() => reject(new Error('Timed out waiting for afterRestoreSnapshot hook')), 5000);
          t.unref?.();
        }),
      ]);
      // While restore holds exclusive write gate, EVERY business write must return 423!
      const [rTodo, rCreate, rSave, rRename, rSettings] = await Promise.all([
        fetch(`${base}/api/todos/toggle`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ noteId: todoC.noteId, line: todoC.line, done: true, expectedHash: todoC.rawHash, expectedText: todoC.text, expectedDone: todoC.done }),
        }),
        fetch(`${base}/api/notes`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ folder: 'DST', title: 'Blocked' }),
        }),
        fetch(`${base}/api/notes`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: noteC.id, rawContent: 'blocked', expectedHash: noteC.rawHash }),
        }),
        fetch(`${base}/api/notes/rename`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: noteC.id, newTitle: 'BlockedC' }),
        }),
        fetch(`${base}/api/settings`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ kbName: 'SHOULD_NOT_SAVE' }),
        }),
      ]);
      assert.deepEqual(
        [rTodo.status, rCreate.status, rSave.status, rRename.status, rSettings.status],
        [423, 423, 423, 423, 423],
        'All concurrent writes during restore must return 423 Locked'
      );
      releasePause();
      const finalRestore = await restorePromise;
      assert.equal(finalRestore.status, 200);
      assert.equal(dstApp.vaultService.getNote('DST/Blocked.md'), null);
    } finally {
      releasePause?.();
      await new Promise((r) => dstServer.close(r));
    }
  } finally {
    await fs.rm(srcDir, { recursive: true, force: true });
    await fs.rm(srcData, { recursive: true, force: true });
    await fs.rm(dstDir, { recursive: true, force: true });
    await fs.rm(dstData, { recursive: true, force: true });
  }
});

test('Round-5 P1: external edit between history snapshot and rename aborts save and cleans fake snapshot', async () => {
  const dir = await makeTempDir();
  const dataDir = await makeTempDir();
  try {
    const abs = path.join(dir, 'WIN', 'N.md');
    let injected = false;
    const vault = new VaultService(dir, {
      dataDir,
      __testHooks: {
        afterSnapshot: async () => {
          if (!injected) {
            injected = true;
            await fs.writeFile(abs, '---\ntitle: N\n---\n# N\n\nEXTERNAL_RACE_WIN\n', 'utf8');
          }
        },
      },
    });
    const note = await vault.createNote({ folder: 'WIN', title: 'N', content: '---\ntitle: N\n---\n# N\n\nV1\n' });
    await assert.rejects(
      () => vault.updateNote(note.id, { rawContent: '---\ntitle: N\n---\n# N\n\nWEB_LOSE\n', expectedHash: note.rawHash }),
      (err) => err.conflict === true
    );
    assert.match(await fs.readFile(abs, 'utf8'), /EXTERNAL_RACE_WIN/);
    assert.equal((await vault.listNoteHistory(note.id)).length, 0, 'Aborted save must NOT leave a fake history snapshot');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('Round-6 P0-1: history restore requires current expectedHash (428 missing, 409 stale)', async () => {
  const dir = await makeTempDir();
  const dataDir = await makeTempDir();
  const { createApp } = await import('../app.js');
  try {
    const { app, vaultService } = await createApp({ vaultDir: dir, dataDir, clientDistDir: null, enableWatcher: false });
    const note = await vaultService.createNote({
      folder: 'R6P1',
      title: 'T',
      content: '---\ntitle: T\n---\n# T\n\nV1_HIST\n',
    });
    const updated = await vaultService.updateNote(note.id, { body: '# T\n\nV2_PREVIEW\n', expectedHash: note.rawHash });
    const previewHash = updated.rawHash;
    const versionId = (await vaultService.listNoteHistory(note.id))[0].versionId;
    const abs = path.join(dir, 'R6P1', 'T.md');

    // External edit after preview
    await fs.writeFile(abs, '---\ntitle: T\n---\n# T\n\nexternal after preview\n', 'utf8');

    const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    try {
      const base = `http://127.0.0.1:${server.address().port}`;
      // Missing expectedHash -> 428
      const rMissing = await fetch(`${base}/api/notes/history/restore`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: note.id, versionId }),
      });
      assert.equal(rMissing.status, 428, 'Missing expectedHash on history restore must return 428');
      assert.match(await fs.readFile(abs, 'utf8'), /external after preview/);

      // Stale expectedHash -> 409
      const rStale = await fetch(`${base}/api/notes/history/restore`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: note.id, versionId, expectedHash: previewHash }),
      });
      assert.equal(rStale.status, 409, 'Stale expectedHash on history restore must return 409');
      assert.match(await fs.readFile(abs, 'utf8'), /external after preview/);
      assert.equal((await vaultService.listNoteHistory(note.id)).length, 1, 'No fake history entry added');

      // Normal restore using live disk hash succeeds and preserves pre-restore external content in history
      await vaultService.rebuildIndex();
      const liveHash = vaultService.getNote(note.id).rawHash;
      const rOk = await fetch(`${base}/api/notes/history/restore`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: note.id, versionId, expectedHash: liveHash }),
      });
      assert.equal(rOk.status, 200);
      assert.match(await fs.readFile(abs, 'utf8'), /V1_HIST/);
      assert.equal((await vaultService.listNoteHistory(note.id)).length, 2);
    } finally {
      await new Promise((r) => server.close(r));
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('Round-6 P0-2: PATCH /api/notes/metadata requires full basis and checks every patched field', async () => {
  const dir = await makeTempDir();
  const dataDir = await makeTempDir();
  const { createApp } = await import('../app.js');
  try {
    const { app, vaultService } = await createApp({ vaultDir: dir, dataDir, clientDistDir: null, enableWatcher: false });
    const note = await vaultService.createNote({
      folder: 'R6P2',
      title: 'T',
      content: '---\ntitle: T\ntype: issue\nissueStatus: pending\nstatus: archived\n---\n# T\n\nKEEP_BODY\n',
    });
    const abs = path.join(dir, 'R6P2', 'T.md');
    const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    try {
      const base = `http://127.0.0.1:${server.address().port}`;
      // No expectedHash & no expectedFields -> 428
      const rNone = await fetch(`${base}/api/notes/metadata`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: note.id, patch: { status: 'evergreen' } }),
      });
      assert.equal(rNone.status, 428, 'PATCH without version basis must return 428');

      // Partial expectedFields (only checks issueStatus, misses status=archived) -> 428
      const rPartial = await fetch(`${base}/api/notes/metadata`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: note.id,
          patch: { issueStatus: 'resolved', status: 'evergreen' },
          expectedFields: { issueStatus: 'pending' },
        }),
      });
      assert.equal(rPartial.status, 428, 'PATCH missing expected value for status must return 428');
      assert.match(await fs.readFile(abs, 'utf8'), /status: archived/);

      // Complete expectedFields with stale status -> 409, nothing changed
      const rStale = await fetch(`${base}/api/notes/metadata`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: note.id,
          patch: { issueStatus: 'resolved', status: 'evergreen' },
          expectedFields: { issueStatus: 'pending', status: 'growing' },
        }),
      });
      assert.equal(rStale.status, 409);
      const diskAfterStale = await fs.readFile(abs, 'utf8');
      assert.match(diskAfterStale, /issueStatus: pending/);
      assert.match(diskAfterStale, /status: archived/);

      // First-time set of absent field using __MISSING__, then clear it, plus array tags equality & pinned false
      const rSetAbsent = await fetch(`${base}/api/notes/metadata`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: note.id,
          patch: { device: 'UR5e', tags: ['a', 'b'], pinned: true },
          expectedFields: { device: '__MISSING__', tags: '__MISSING__', pinned: '__MISSING__' },
        }),
      });
      assert.equal(rSetAbsent.status, 200);
      // Distinguish false vs __MISSING__, "" vs null, and structural array comparison
      const rWrongTags = await fetch(`${base}/api/notes/metadata`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: note.id,
          patch: { tags: ['x'] },
          expectedFields: { tags: ['b', 'a'] },
        }),
      });
      assert.equal(rWrongTags.status, 409, 'Tag array order/content mismatch must return 409');
      const rClearAndUnpin = await fetch(`${base}/api/notes/metadata`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: note.id,
          patch: { device: null, pinned: false, tags: ['a', 'b', 'c'] },
          expectedFields: { device: 'UR5e', pinned: true, tags: ['a', 'b'] },
        }),
      });
      assert.equal(rClearAndUnpin.status, 200);
      const diskFinal = await fs.readFile(abs, 'utf8');
      assert.match(diskFinal, /KEEP_BODY/);
      assert.doesNotMatch(diskFinal, /device:/);
      assert.match(diskFinal, /pinned: false/);
    } finally {
      await new Promise((r) => server.close(r));
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('Round-6 P0-3: restore lock is released even when fs.mkdtemp fails', async () => {
  const dir = await makeTempDir();
  const dataDir = await makeTempDir();
  const { createApp } = await import('../app.js');
  const origMkdtemp = fs.mkdtemp.bind(fs);
  try {
    const { app, vaultService } = await createApp({ vaultDir: dir, dataDir, clientDistDir: null, enableWatcher: false });
    const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    try {
      const base = `http://127.0.0.1:${server.address().port}`;
      // Inject mkdtemp failure ONLY inside this test
      fs.mkdtemp = async () => {
        throw new Error('simulated mkdtemp failure');
      };
      const form = new FormData();
      form.append('backup', new Blob([Buffer.from('dummy')], { type: 'application/zip' }), 'fake.zip');
      const rFail = await fetch(`${base}/api/backup/restore`, { method: 'POST', body: form });
      assert.ok(rFail.status >= 400);
      // Restore original mkdtemp immediately
      fs.mkdtemp = origMkdtemp;
      assert.equal(vaultService.restoreInProgress, false, 'Exclusive lock MUST be released after mkdtemp failure');
      const rCreate = await fetch(`${base}/api/notes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folder: 'R6P3', title: 'AfterMkdtempFail' }),
      });
      assert.equal(rCreate.status, 201, 'New note creation must work immediately without restart');
    } finally {
      fs.mkdtemp = origMkdtemp;
      await new Promise((r) => server.close(r));
    }
  } finally {
    fs.mkdtemp = origMkdtemp;
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

// Helper: export a full backup ZIP buffer from a source vault/data directory
async function exportFullBackupZipFrom(srcDir, srcData) {
  const srcApp = await createApp({ vaultDir: srcDir, dataDir: srcData, clientDistDir: null, enableWatcher: false });
  const srcServer = await new Promise((r) => { const s = srcApp.app.listen(0, '127.0.0.1', () => r(s)); });
  try {
    const res = await fetch(`http://127.0.0.1:${srcServer.address().port}/api/export/full-backup`);
    assert.equal(res.status, 200);
    return Buffer.from(await res.arrayBuffer());
  } finally {
    await new Promise((r) => srcServer.close(r));
  }
}

async function waitWithTimeout(promise, ms, label) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Timed out (${ms}ms): ${label}`)), ms);
        timer.unref?.();
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

test('Round-7 P0-1: empty library restore failure actually rolls back files, history, settings, and index', async () => {
  const srcDir = await makeTempDir();
  const srcData = await makeTempDir();
  const dstDir = await makeTempDir();
  const dstData = await makeTempDir();
  try {
    const srcVault = new VaultService(srcDir, { dataDir: srcData });
    const srcNote = await srcVault.createNote({
      folder: 'SRC',
      title: 'New',
      content: '---\ntitle: New\n---\n# New\n\nV1\n',
    });
    await srcVault.updateNote(srcNote.id, { body: '# New\n\nV2\n', expectedHash: srcNote.rawHash });
    await fs.writeFile(
      path.join(srcData, 'settings.json'),
      JSON.stringify({ kbName: 'ImportedName', theme: 'dark' }, null, 2),
      'utf8'
    );
    const zipBuf = await exportFullBackupZipFrom(srcDir, srcData);

    const { app, vaultService } = await createApp({ vaultDir: dstDir, dataDir: dstData, clientDistDir: null, enableWatcher: false });
    const origRebuild = vaultService.rebuildIndex.bind(vaultService);
    let injected = false;
    vaultService.rebuildIndex = async () => {
      if (!injected) {
        injected = true;
        throw new Error('simulated post-restore rebuildIndex failure');
      }
      return origRebuild();
    };
    const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    try {
      const base = `http://127.0.0.1:${server.address().port}`;
      const form = new FormData();
      form.append('backup', new Blob([zipBuf], { type: 'application/zip' }), 'full.zip');
      form.append('replaceAll', 'true');
      const res = await fetch(`${base}/api/backup/restore`, { method: 'POST', body: form });
      const body = await res.json();
      assert.equal(res.status, 500, `Internal restore failure should return 500, got ${res.status}: ${body.error}`);
      assert.equal(body.committed, false);
      assert.equal(body.rolledBack, true);

      // Verify disk is truly empty (no New.md, no imported history, no imported settings)
      const existsNew = await fs.access(path.join(dstDir, 'SRC', 'New.md')).then(() => true, () => false);
      const existsHist = await fs.access(path.join(dstData, 'history')).then(() => true, () => false);
      const existsSet = await fs.access(path.join(dstData, 'settings.json')).then(() => true, () => false);
      assert.equal(existsNew, false, 'New.md must NOT remain on disk after rolled-back empty restore');
      assert.equal(existsHist, false, 'Imported history must NOT remain on disk after rolled-back empty restore');
      assert.equal(existsSet, false, 'Imported settings.json must NOT remain on disk after rolled-back empty restore');
      assert.equal(vaultService.notes.size, 0, 'In-memory index must stay empty');

      // Verify fresh restart sees empty vault
      const restarted = new VaultService(dstDir, { dataDir: dstData });
      await restarted.rebuildIndex();
      assert.equal(restarted.notes.size, 0, 'Restarted service must still see 0 notes');
    } finally {
      vaultService.rebuildIndex = origRebuild;
      await new Promise((r) => server.close(r));
    }
  } finally {
    await fs.rm(srcDir, { recursive: true, force: true });
    await fs.rm(srcData, { recursive: true, force: true });
    await fs.rm(dstDir, { recursive: true, force: true });
    await fs.rm(dstData, { recursive: true, force: true });
  }
});

test('Round-7 P0-2: client aborting POST /api/notes/rename keeps WriteGate held until rename actually finishes', async () => {
  const srcDir = await makeTempDir();
  const srcData = await makeTempDir();
  const dstDir = await makeTempDir();
  const dstData = await makeTempDir();
  let releaseRename;
  try {
    const srcVault = new VaultService(srcDir, { dataDir: srcData });
    await srcVault.createNote({ folder: 'SRC', title: 'Replacement', content: '---\ntitle: Replacement\n---\nREPLACED\n' });
    const zipBuf = await exportFullBackupZipFrom(srcDir, srcData);

    const events = [];
    let renameEnteredResolve;
    const renameEnteredPromise = new Promise((r) => { renameEnteredResolve = r; });
    const renameGate = new Promise((r) => { releaseRename = r; });
    let snapshotStartedResolve;
    const snapshotStartedPromise = new Promise((r) => { snapshotStartedResolve = r; });

    const { app, vaultService } = await createApp({
      vaultDir: dstDir,
      dataDir: dstData,
      clientDistDir: null,
      enableWatcher: false,
      __testHooks: {
        afterRestoreSnapshot: async () => {
          events.push('restore_snapshot_started');
          snapshotStartedResolve();
        },
      },
    });
    const note = await vaultService.createNote({ folder: 'DST', title: 'Orig', content: '---\ntitle: Orig\n---\nORIG\n' });
    const origRename = vaultService.renameOrMoveNote.bind(vaultService);
    vaultService.renameOrMoveNote = async (...args) => {
      events.push('rename_entered');
      renameEnteredResolve();
      await renameGate;
      try {
        return await origRename(...args);
      } finally {
        events.push('rename_finished');
      }
    };

    const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    try {
      const base = `http://127.0.0.1:${server.address().port}`;
      const ac = new AbortController();
      const renameReq = fetch(`${base}/api/notes/rename`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: note.id, newTitle: 'RenamedAfterAbort' }),
        signal: ac.signal,
      }).catch(() => null);

      await waitWithTimeout(renameEnteredPromise, 5000, 'rename_entered');
      ac.abort();
      events.push('client_aborted');
      await renameReq;
      // Allow socket close event to propagate to Express
      await new Promise((r) => setTimeout(r, 80));

      const f = new FormData();
      f.append('backup', new Blob([zipBuf], { type: 'application/zip' }), 'full.zip');
      f.append('replaceAll', 'true');
      events.push('restore_requested');
      const restorePromise = fetch(`${base}/api/backup/restore`, { method: 'POST', body: f });

      // While rename is paused and restore is waiting, new writes MUST be rejected with 423
      await new Promise((r) => setTimeout(r, 80));
      assert.equal(
        events.includes('restore_snapshot_started'),
        false,
        `Restore snapshot must NOT start before rename finishes! events=${JSON.stringify(events)}`
      );
      const blockedWrite = await fetch(`${base}/api/notes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folder: 'DST', title: 'ShouldBlock' }),
      });
      assert.equal(blockedWrite.status, 423, 'New writes during restore drain must return 423');

      releaseRename();
      await waitWithTimeout(snapshotStartedPromise, 5000, 'restore_snapshot_started');
      const restoreRes = await waitWithTimeout(restorePromise, 5000, 'restore_finished');
      assert.equal(restoreRes.status, 200);
      assert.ok(
        events.indexOf('rename_finished') !== -1 &&
          events.indexOf('rename_finished') < events.indexOf('restore_snapshot_started'),
        `rename_finished must precede restore_snapshot_started, got ${JSON.stringify(events)}`
      );
      assert.equal(vaultService.restoreInProgress, false);
    } finally {
      releaseRename?.();
      await new Promise((r) => server.close(r));
    }
  } finally {
    releaseRename?.();
    await fs.rm(srcDir, { recursive: true, force: true });
    await fs.rm(srcData, { recursive: true, force: true });
    await fs.rm(dstDir, { recursive: true, force: true });
    await fs.rm(dstData, { recursive: true, force: true });
  }
});

test('Round-7 P1-1: temp dir cleanup failure after commit still returns 200 committed with cleanupWarning', async () => {
  const srcDir = await makeTempDir();
  const srcData = await makeTempDir();
  const dstDir = await makeTempDir();
  const dstData = await makeTempDir();
  const origRm = fs.rm.bind(fs);
  const leakedDirs = [];
  try {
    const srcVault = new VaultService(srcDir, { dataDir: srcData });
    await srcVault.createNote({ folder: 'SRC', title: 'New', content: '---\ntitle: New\n---\nNEW_DATA\n' });
    const zipBuf = await exportFullBackupZipFrom(srcDir, srcData);

    const { app, vaultService } = await createApp({ vaultDir: dstDir, dataDir: dstData, clientDistDir: null, enableWatcher: false });
    await vaultService.createNote({ folder: 'DST', title: 'Original', content: '---\ntitle: Original\n---\nORIG_DATA\n' });
    const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    try {
      const base = `http://127.0.0.1:${server.address().port}`;
      fs.rm = async (target, opts) => {
        if (typeof target === 'string' && path.basename(target).startsWith('kb-restore-')) {
          leakedDirs.push(target);
          throw new Error('simulated EBUSY cleaning kb-restore temp dir');
        }
        return origRm(target, opts);
      };
      const f = new FormData();
      f.append('backup', new Blob([zipBuf], { type: 'application/zip' }), 'full.zip');
      f.append('replaceAll', 'true');
      const res = await fetch(`${base}/api/backup/restore`, { method: 'POST', body: f });
      fs.rm = origRm;
      const body = await res.json();
      assert.equal(res.status, 200, `Committed restore with cleanup fail must return 200, got ${res.status}: ${body.error}`);
      assert.equal(body.ok, true);
      assert.equal(body.committed, true);
      assert.equal(body.rolledBack, false);
      assert.match(String(body.cleanupWarning || ''), /清理|EBUSY/);
      assert.ok(body.safetyBackupDir, 'safetyBackupDir should still be reported');
      assert.equal(vaultService.restoreInProgress, false, 'Lock must be released even if temp cleanup fails');

      const existsNew = await fs.access(path.join(dstDir, 'SRC', 'New.md')).then(() => true, () => false);
      const existsOrig = await fs.access(path.join(dstDir, 'DST', 'Original.md')).then(() => true, () => false);
      assert.equal(existsNew, true);
      assert.equal(existsOrig, false);

      const restarted = new VaultService(dstDir, { dataDir: dstData });
      await restarted.rebuildIndex();
      assert.ok(restarted.getNote('SRC/New.md'));
      assert.equal(restarted.getNote('DST/Original.md'), null);
    } finally {
      fs.rm = origRm;
      await new Promise((r) => server.close(r));
    }
  } finally {
    fs.rm = origRm;
    for (const d of leakedDirs) await origRm(d, { recursive: true, force: true }).catch(() => {});
    await origRm(srcDir, { recursive: true, force: true });
    await origRm(srcData, { recursive: true, force: true });
    await origRm(dstDir, { recursive: true, force: true });
    await origRm(dstData, { recursive: true, force: true });
  }
});

test('Round-7 P1-2: summary exposes rawFields so missing YAML pinned/status/issueStatus do not cause false 409', async () => {
  const dir = await makeTempDir();
  const dataDir = await makeTempDir();
  try {
    const { app, vaultService } = await createApp({ vaultDir: dir, dataDir, clientDistDir: null, enableWatcher: false });
    const plain = await vaultService.createNote({
      folder: 'R7P2',
      title: 'NoPinned',
      content: '---\ntitle: NoPinned\n---\n# NoPinned\n\nBody\n',
    });
    const proj = await vaultService.createNote({
      folder: '01-Projects-当前项目',
      title: 'NoStatusProj',
      content: '---\ntitle: NoStatusProj\ntype: project\n---\n# NoStatusProj\n\nBody\n',
    });
    const issue = await vaultService.createNote({
      folder: '07-Issues-悬赏问题',
      title: 'NoStatusIssue',
      content: '---\ntitle: NoStatusIssue\ntype: issue\n---\n# NoStatusIssue\n\nBody\n',
    });
    const explicitFalse = await vaultService.createNote({
      folder: 'R7P2',
      title: 'ExplicitFalse',
      content: '---\ntitle: ExplicitFalse\npinned: false\nstatus: seed\n---\n# ExplicitFalse\n',
    });

    const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    try {
      const base = `http://127.0.0.1:${server.address().port}`;
      const ov = await (await fetch(`${base}/api/vault/overview`)).json();
      const sPlain = ov.notes.find((n) => n.id === plain.id);
      const sProj = ov.notes.find((n) => n.id === proj.id);
      const sIssue = ov.notes.find((n) => n.id === issue.id);
      const sFalse = ov.notes.find((n) => n.id === explicitFalse.id);

      assert.equal(sPlain.pinned, false, 'Display default stays false');
      assert.equal(sProj.status, 'seed', 'Display default stays seed');
      assert.equal(sPlain.rawFields?.pinned, '__MISSING__', 'Missing YAML pinned must be marked __MISSING__');
      assert.equal(sProj.rawFields?.status, '__MISSING__', 'Missing YAML status must be marked __MISSING__');
      assert.equal(sIssue.rawFields?.issueStatus, '__MISSING__');
      assert.equal(sFalse.rawFields?.pinned, false, 'Explicit false must stay false, not __MISSING__');
      assert.equal(sFalse.rawFields?.status, 'seed', 'Explicit seed must stay seed, not __MISSING__');

      // First pin/unpin without YAML pinned
      const rPin = await fetch(`${base}/api/notes/metadata`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: plain.id, patch: { pinned: true }, expectedFields: { pinned: sPlain.rawFields.pinned } }),
      });
      assert.equal(rPin.status, 200);
      const rUnpin = await fetch(`${base}/api/notes/metadata`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: plain.id, patch: { pinned: false }, expectedFields: { pinned: true } }),
      });
      assert.equal(rUnpin.status, 200);

      // First stage change on project without YAML status
      const rStage = await fetch(`${base}/api/notes/metadata`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: proj.id, patch: { status: 'growing' }, expectedFields: { status: sProj.rawFields.status } }),
      });
      assert.equal(rStage.status, 200);

      // First issueStatus set without YAML issueStatus/status
      const rIssue = await fetch(`${base}/api/notes/metadata`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: issue.id,
          patch: { issueStatus: 'investigating', status: 'growing' },
          expectedFields: { issueStatus: sIssue.rawFields.issueStatus, status: sIssue.rawFields.status },
        }),
      });
      assert.equal(rIssue.status, 200);

      // External real change MUST still return 409!
      const absProj = path.join(dir, '01-Projects-当前项目', 'NoStatusProj.md');
      await fs.writeFile(absProj, '---\ntitle: NoStatusProj\ntype: project\nstatus: evergreen\n---\n# NoStatusProj\n', 'utf8');
      const rConflict = await fetch(`${base}/api/notes/metadata`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: proj.id, patch: { status: 'seed' }, expectedFields: { status: 'growing' } }),
      });
      assert.equal(rConflict.status, 409, 'Real external modification must still return 409');
    } finally {
      await new Promise((r) => server.close(r));
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('Round-8 P0: rename, move, link rewrite, and trash never lose unindexed disk writes or overwrite target', async () => {
  const dir = await makeTempDir();
  const dataDir = await makeTempDir();
  try {
    const { app, vaultService } = await createApp({ vaultDir: dir, dataDir, clientDistDir: null, enableWatcher: false });
    const alpha = await vaultService.createNote({
      folder: 'R8',
      title: 'Alpha',
      content: '---\ntitle: Alpha\n---\n# Alpha\n\nBASE_ALPHA\n',
    });
    const ref = await vaultService.createNote({
      folder: 'R8',
      title: 'Ref',
      content: '---\ntitle: Ref\n---\n# Ref\n\nSee [[Alpha]].\n',
    });
    const source = await vaultService.createNote({
      folder: 'R8',
      title: 'Source',
      content: '---\ntitle: Source\n---\n# Source\n\nSRC_BODY\n',
    });
    const moveMe = await vaultService.createNote({
      folder: 'R8',
      title: 'MoveMe',
      content: '---\ntitle: MoveMe\n---\n# MoveMe\n\nMOVE_BASE\n',
    });
    const trashMe = await vaultService.createNote({
      folder: 'R8',
      title: 'TrashMe',
      content: '---\ntitle: TrashMe\n---\n# TrashMe\n\nTRASH_BASE\n',
    });
    const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    try {
      const base = `http://127.0.0.1:${server.address().port}`;

      // Case A: external edit on Alpha + Ref while index is stale, then rename Alpha -> Beta
      await fs.appendFile(path.join(dir, 'R8', 'Alpha.md'), '\nEXTERNAL V2 ALPHA\n', 'utf8');
      await fs.appendFile(path.join(dir, 'R8', 'Ref.md'), '\nEXTERNAL V2 REF\n', 'utf8');
      const rRename = await fetch(`${base}/api/notes/rename`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: alpha.id, newTitle: 'Beta' }),
      });
      assert.equal(rRename.status, 200);
      const betaDisk = await fs.readFile(path.join(dir, 'R8', 'Beta.md'), 'utf8');
      const refDisk = await fs.readFile(path.join(dir, 'R8', 'Ref.md'), 'utf8');
      assert.match(betaDisk, /EXTERNAL V2 ALPHA/, 'Renamed Beta.md must preserve external edit on Alpha');
      assert.match(refDisk, /EXTERNAL V2 REF/, 'Ref.md must preserve external edit after wikilink rewrite');
      assert.match(refDisk, /\[\[Beta\]\]/, 'Ref.md wikilink must be rewritten to [[Beta]]');

      // Case B: external unindexed Target.md exists before renaming Source -> Target -> must return 409!
      const absTarget = path.join(dir, 'R8', 'Target.md');
      await fs.writeFile(absTarget, '---\ntitle: Target\n---\nEXTERNAL NEW\n', 'utf8');
      const rCollide = await fetch(`${base}/api/notes/rename`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: source.id, newTitle: 'Target' }),
      });
      assert.equal(rCollide.status, 409, 'Renaming onto unindexed existing file must return 409');
      assert.match(await fs.readFile(absTarget, 'utf8'), /EXTERNAL NEW/, 'Target.md must NOT be overwritten');
      assert.match(await fs.readFile(path.join(dir, 'R8', 'Source.md'), 'utf8'), /SRC_BODY/, 'Source.md must remain intact');

      // Case C: move-only (newFolder) after external write
      await fs.appendFile(path.join(dir, 'R8', 'MoveMe.md'), '\nEXTERNAL V2 MOVE\n', 'utf8');
      const rMove = await fetch(`${base}/api/notes/rename`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: moveMe.id, newFolder: 'R8_MOVED' }),
      });
      assert.equal(rMove.status, 200);
      assert.match(await fs.readFile(path.join(dir, 'R8_MOVED', 'MoveMe.md'), 'utf8'), /EXTERNAL V2 MOVE/, 'Moved file must preserve external edit');

      // Case D: soft-delete then restore after external write
      await fs.appendFile(path.join(dir, 'R8', 'TrashMe.md'), '\nEXTERNAL V2 TRASH\n', 'utf8');
      const rDel = await fetch(`${base}/api/notes?id=${encodeURIComponent(trashMe.id)}`, { method: 'DELETE' });
      assert.equal(rDel.status, 200);
      const delBody = await rDel.json();
      const trashList = await vaultService.listTrash();
      const trashEntry = trashList.find((t) => t.trashId === delBody.trashId);
      assert.ok(trashEntry);
      assert.match(
        await fs.readFile(path.join(dir, '.trash', trashEntry.trashFileName), 'utf8'),
        /EXTERNAL V2 TRASH/,
        'Trash copy must preserve external edit byte-for-byte'
      );
      const rRest = await fetch(`${base}/api/trash/restore`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trashId: delBody.trashId }),
      });
      assert.equal(rRest.status, 200);
      assert.match(await fs.readFile(path.join(dir, 'R8', 'TrashMe.md'), 'utf8'), /EXTERNAL V2 TRASH/, 'Restored file must preserve external edit');
    } finally {
      await new Promise((r) => server.close(r));
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('Round-8 P1 (sec 4): restore baseline preserves empty user dirs and nested _templates indexing', async () => {
  const srcDir = await makeTempDir();
  const srcData = await makeTempDir();
  try {
    const srcVault = new VaultService(srcDir, { dataDir: srcData });
    await srcVault.createNote({ folder: 'SRC', title: 'Incoming', content: '---\ntitle: Incoming\n---\nINCOMING\n' });
    const zipBuf = await exportFullBackupZipFrom(srcDir, srcData);

    // 4A: Only empty nested user directories
    {
      const dstDir = await makeTempDir();
      const dstData = await makeTempDir();
      try {
        await fs.mkdir(path.join(dstDir, '空目录', '二级'), { recursive: true });
        const { app, vaultService } = await createApp({ vaultDir: dstDir, dataDir: dstData, clientDistDir: null, enableWatcher: false });
        const origRb = vaultService.rebuildIndex.bind(vaultService);
        let failOnce = true;
        vaultService.rebuildIndex = async () => {
          if (failOnce) {
            failOnce = false;
            throw new Error('simulated rebuild fail');
          }
          return origRb();
        };
        const s = await new Promise((r) => { const x = app.listen(0, '127.0.0.1', () => r(x)); });
        try {
          const f = new FormData();
          f.append('backup', new Blob([zipBuf], { type: 'application/zip' }), 'full.zip');
          f.append('replaceAll', 'true');
          const res = await fetch(`http://127.0.0.1:${s.address().port}/api/backup/restore`, { method: 'POST', body: f });
          const body = await res.json();
          assert.equal(res.status, 500);
          assert.equal(body.rolledBack, true);
          const dirOk = await fs.access(path.join(dstDir, '空目录', '二级')).then(() => true, () => false);
          assert.equal(dirOk, true, 'Empty user directory 空目录/二级 must be preserved after rollback');
        } finally {
          vaultService.rebuildIndex = origRb;
          await new Promise((r) => s.close(r));
        }
      } finally {
        await fs.rm(dstDir, { recursive: true, force: true });
        await fs.rm(dstData, { recursive: true, force: true });
      }
    }

    // 4B: Nested 项目/_templates/Test.md must NOT trigger false 503 restore_failed_lock
    {
      const dstDir = await makeTempDir();
      const dstData = await makeTempDir();
      try {
        await fs.mkdir(path.join(dstDir, '项目', '_templates'), { recursive: true });
        await fs.writeFile(path.join(dstDir, '项目', '_templates', 'Test.md'), '---\ntitle: Test\n---\nNESTED_TPL\n', 'utf8');
        await fs.mkdir(path.join(dstDir, '_templates'), { recursive: true });
        await fs.writeFile(path.join(dstDir, '_templates', 'RootTpl.md'), '---\ntitle: RootTpl\n---\nROOT_TPL\n', 'utf8');
        const { app, vaultService } = await createApp({ vaultDir: dstDir, dataDir: dstData, clientDistDir: null, enableWatcher: false });
        assert.equal(vaultService.notes.size, 1, 'Nested 项目/_templates/Test.md counts as 1 indexed note');
        const origRb = vaultService.rebuildIndex.bind(vaultService);
        let failOnce = true;
        vaultService.rebuildIndex = async () => {
          if (failOnce) {
            failOnce = false;
            throw new Error('simulated rebuild fail');
          }
          return origRb();
        };
        const s = await new Promise((r) => { const x = app.listen(0, '127.0.0.1', () => r(x)); });
        try {
          const f = new FormData();
          f.append('backup', new Blob([zipBuf], { type: 'application/zip' }), 'full.zip');
          f.append('replaceAll', 'true');
          const res = await fetch(`http://127.0.0.1:${s.address().port}/api/backup/restore`, { method: 'POST', body: f });
          const body = await res.json();
          assert.equal(res.status, 500, `Expected 500 restore_rolled_back, got ${res.status}: ${body.error}`);
          assert.equal(body.rolledBack, true);
          assert.equal(vaultService.restoreFailedLock, false, 'Must NOT falsely lock vault on nested _templates');
          assert.equal(vaultService.notes.size, 1);
          assert.ok(vaultService.getNote('项目/_templates/Test.md'));
        } finally {
          vaultService.rebuildIndex = origRb;
          await new Promise((r) => s.close(r));
        }
      } finally {
        await fs.rm(dstDir, { recursive: true, force: true });
        await fs.rm(dstData, { recursive: true, force: true });
      }
    }
  } finally {
    await fs.rm(srcDir, { recursive: true, force: true });
    await fs.rm(srcData, { recursive: true, force: true });
  }
});

test('Round-8 P1 (sec 5.1): reused path with new document rejects stale PATCH via docToken', async () => {
  const dir = await makeTempDir();
  const dataDir = await makeTempDir();
  try {
    const { app, vaultService } = await createApp({ vaultDir: dir, dataDir, clientDistDir: null, enableWatcher: false });
    const projA = await vaultService.createNote({
      folder: '01-Projects-当前项目',
      title: 'A',
      content: '---\ntitle: A\ntype: project\n---\n# A\n\nOLD_PROJECT\n',
    });
    const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    try {
      const base = `http://127.0.0.1:${server.address().port}`;
      const ovBefore = await (await fetch(`${base}/api/vault/overview`)).json();
      const staleSummary = ovBefore.notes.find((n) => n.id === projA.id);
      assert.ok(staleSummary.docToken, 'NoteSummary must expose docToken');

      // Rename A -> B, then create brand-new note at A.md (also missing status)
      const rRen = await fetch(`${base}/api/notes/rename`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: projA.id, newTitle: 'B' }),
      });
      assert.equal(rRen.status, 200);
      await vaultService.createNote({
        folder: '01-Projects-当前项目',
        title: 'A',
        content: '---\ntitle: A\ntype: note\n---\n# A\n\nBRAND_NEW_DOC\n',
      });

      const rStale = await fetch(`${base}/api/notes/metadata`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: projA.id,
          patch: { status: 'evergreen' },
          expectedFields: { status: staleSummary.rawFields.status },
          expectedDocToken: staleSummary.docToken,
        }),
      });
      assert.equal(rStale.status, 409, 'Stale PATCH targeting reused path must return 409');
      const newADisk = await fs.readFile(path.join(dir, '01-Projects-当前项目', 'A.md'), 'utf8');
      assert.doesNotMatch(newADisk, /status:\s*evergreen/, 'New document at A.md must NOT be modified');
    } finally {
      await new Promise((r) => server.close(r));
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('Round-8 P1 (sec 5.2): filenames containing double dots round-trip through full backup', async () => {
  const srcDir = await makeTempDir();
  const srcData = await makeTempDir();
  const dstDir = await makeTempDir();
  const dstData = await makeTempDir();
  try {
    const srcVault = new VaultService(srcDir, { dataDir: srcData });
    await srcVault.createNote({
      folder: 'R8DD',
      title: '任务..终版',
      content: '---\ntitle: 任务..终版\n---\n# 任务..终版\n\nDOTDOT_OK\n',
    });
    const zipBuf = await exportFullBackupZipFrom(srcDir, srcData);

    const { app, vaultService } = await createApp({ vaultDir: dstDir, dataDir: dstData, clientDistDir: null, enableWatcher: false });
    const s = await new Promise((r) => { const x = app.listen(0, '127.0.0.1', () => r(x)); });
    try {
      const f = new FormData();
      f.append('backup', new Blob([zipBuf], { type: 'application/zip' }), 'full.zip');
      const res = await fetch(`http://127.0.0.1:${s.address().port}/api/backup/restore`, { method: 'POST', body: f });
      const body = await res.json();
      assert.equal(res.status, 200, `Double-dot filename restore must succeed, got ${res.status}: ${body.error}`);
      assert.ok(vaultService.getNote('R8DD/任务..终版.md'));
      assert.match(await fs.readFile(path.join(dstDir, 'R8DD', '任务..终版.md'), 'utf8'), /DOTDOT_OK/);
    } finally {
      await new Promise((r) => s.close(r));
    }
  } finally {
    await fs.rm(srcDir, { recursive: true, force: true });
    await fs.rm(srcData, { recursive: true, force: true });
    await fs.rm(dstDir, { recursive: true, force: true });
    await fs.rm(dstData, { recursive: true, force: true });
  }
});

test('Round-8 P2 (sec 5.3): metadata PATCH preserves YAML comments, date literals, and CRLF', async () => {
  const dir = await makeTempDir();
  const dataDir = await makeTempDir();
  try {
    const raw =
      '---\r\n' +
      '# 独立注释\r\n' +
      'title: 测试\r\n' +
      'due: 2026-12-31 # 行尾注释\r\n' +
      '---\r\n' +
      '# 测试\r\n\r\n正文第一行\r\n';
    const { app, vaultService } = await createApp({ vaultDir: dir, dataDir, clientDistDir: null, enableWatcher: false });
    const note = await vaultService.createNote({ folder: 'R8YAML', title: '测试', content: raw });
    const s = await new Promise((r) => { const x = app.listen(0, '127.0.0.1', () => r(x)); });
    try {
      const res = await fetch(`http://127.0.0.1:${s.address().port}/api/notes/metadata`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: note.id,
          patch: { pinned: true },
          expectedFields: { pinned: '__MISSING__' },
        }),
      });
      assert.equal(res.status, 200);
      const after = await fs.readFile(path.join(dir, 'R8YAML', '测试.md'), 'utf8');
      assert.match(after, /# 独立注释/, 'Standalone YAML comment must be preserved');
      assert.match(after, /due: 2026-12-31 # 行尾注释/, 'Date literal and inline comment must be preserved');
      assert.match(after, /pinned: true/);
      assert.equal(after.includes('\r\n'), true, 'CRLF must be preserved');
      assert.doesNotMatch(after.replace(/\r\n/g, ''), /\n/, 'No stray bare LF should be mixed into a CRLF file');
    } finally {
      await new Promise((r) => s.close(r));
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('Round-8 P0 extra: mid-rename referrer failure rolls back safely without clobbering concurrent edits', async () => {
  const dir = await makeTempDir();
  const dataDir = await makeTempDir();
  let modifyRef1 = false;
  try {
    const { vaultService } = await createApp({
      vaultDir: dir,
      dataDir,
      clientDistDir: null,
      enableWatcher: false,
      __testHooks: {
        beforeRefWrite: async ({ index, refId }) => {
          if (index === 1) {
            if (modifyRef1) {
              await fs.appendFile(path.join(dir, 'R8RB', 'Ref1.md'), '\nCONCURRENT_EXT\n', 'utf8');
            }
            throw new Error(`simulated failure writing ${refId}`);
          }
        },
      },
    });
    const a = await vaultService.createNote({ folder: 'R8RB', title: 'Alpha', content: '---\ntitle: Alpha\n---\nV1\n' });
    await vaultService.updateNote(a.id, { body: 'V2\n', expectedHash: a.rawHash });
    await vaultService.createNote({ folder: 'R8RB', title: 'Ref1', content: '---\ntitle: Ref1\n---\n[[Alpha]]\n' });
    await vaultService.createNote({ folder: 'R8RB', title: 'Ref2', content: '---\ntitle: Ref2\n---\n[[Alpha]]\n' });

    await assert.rejects(() => vaultService.renameOrMoveNote(a.id, { newTitle: 'Beta' }), /simulated failure/);
    assert.equal(await fs.access(path.join(dir, 'R8RB', 'Alpha.md')).then(() => true, () => false), true);
    assert.equal(await fs.access(path.join(dir, 'R8RB', 'Beta.md')).then(() => false, () => true), true);
    assert.match(await fs.readFile(path.join(dir, 'R8RB', 'Ref1.md'), 'utf8'), /\[\[Alpha\]\]/);
    assert.match(await fs.readFile(path.join(dir, 'R8RB', 'Ref2.md'), 'utf8'), /\[\[Alpha\]\]/);
    assert.equal((await vaultService.listNoteHistory(a.id)).length, 1);

    modifyRef1 = true;
    await assert.rejects(() => vaultService.renameOrMoveNote(a.id, { newTitle: 'Beta' }), /已保留外部内容/);
    assert.match(await fs.readFile(path.join(dir, 'R8RB', 'Ref1.md'), 'utf8'), /CONCURRENT_EXT/);
    assert.equal(await fs.access(path.join(dir, 'R8RB', 'Alpha.md')).then(() => true, () => false), true);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('Round-8 P0 extra: case-only rename, trash collision auto-suffix, and file rename 409', async () => {
  const dir = await makeTempDir();
  const dataDir = await makeTempDir();
  try {
    const { app, vaultService } = await createApp({ vaultDir: dir, dataDir, clientDistDir: null, enableWatcher: false });
    const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    try {
      const base = `http://127.0.0.1:${server.address().port}`;
      const n = await vaultService.createNote({ folder: 'CASE', title: 'alpha', content: '---\ntitle: alpha\n---\nC1\n' });
      await vaultService.updateNote(n.id, { body: 'C2\n', expectedHash: n.rawHash });
      const renamed = await vaultService.renameOrMoveNote(n.id, { newTitle: 'Alpha' });
      assert.equal(renamed.note.id, 'CASE/Alpha.md');
      assert.deepEqual(await fs.readdir(path.join(dir, 'CASE')), ['Alpha.md']);
      assert.equal((await vaultService.listNoteHistory('CASE/Alpha.md')).length, 1);

      const doc = await vaultService.createNote({ folder: 'TR', title: 'Doc', content: '---\ntitle: Doc\n---\nTRASH_ORIG\n' });
      const del = await vaultService.deleteNote(doc.id);
      await fs.writeFile(path.join(dir, 'TR', 'Doc.md'), '---\ntitle: Doc\n---\nOCCUPIED\n', 'utf8');
      const restored = await vaultService.restoreFromTrash(del.trashId);
      assert.equal(restored.id, 'TR/Doc-恢复.md');
      assert.match(await fs.readFile(path.join(dir, 'TR', 'Doc.md'), 'utf8'), /OCCUPIED/);
      assert.match(await fs.readFile(path.join(dir, 'TR', 'Doc-恢复.md'), 'utf8'), /TRASH_ORIG/);

      const f1 = await vaultService.createTextFile({ folder: 'TR', fileName: 'a.txt', content: 'FILE_A' });
      await fs.writeFile(path.join(dir, 'TR', 'b.txt'), 'FILE_B', 'utf8');
      const rCol = await fetch(`${base}/api/files/rename`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: f1.id, newName: 'b.txt' }),
      });
      assert.equal(rCol.status, 409);
      assert.equal(await fs.readFile(path.join(dir, 'TR', 'b.txt'), 'utf8'), 'FILE_B');
    } finally {
      await new Promise((r) => server.close(r));
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('Round-8 P0 extra: real chokidar watcher preserves external writes 50ms before HTTP rename', async () => {
  const dir = await makeTempDir();
  const dataDir = await makeTempDir();
  const { app, vaultService } = await createApp({ vaultDir: dir, dataDir, clientDistDir: null, enableWatcher: true });
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  try {
    const n = await vaultService.createNote({ folder: 'W', title: 'Live', content: '---\ntitle: Live\n---\nINIT\n' });
    await vaultService.createNote({ folder: 'W', title: 'LiveRef', content: '---\ntitle: LiveRef\n---\n[[Live]]\n' });
    await new Promise((r) => setTimeout(r, 1100));
    await fs.appendFile(path.join(dir, 'W', 'Live.md'), '\nWATCHER_EXT_LIVE\n', 'utf8');
    await fs.appendFile(path.join(dir, 'W', 'LiveRef.md'), '\nWATCHER_EXT_REF\n', 'utf8');
    await new Promise((r) => setTimeout(r, 50));
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/notes/rename`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: n.id, newTitle: 'LiveRenamed' }),
    });
    assert.equal(res.status, 200);
    await new Promise((r) => setTimeout(r, 600));
    assert.match(await fs.readFile(path.join(dir, 'W', 'LiveRenamed.md'), 'utf8'), /WATCHER_EXT_LIVE/);
    assert.match(await fs.readFile(path.join(dir, 'W', 'LiveRef.md'), 'utf8'), /WATCHER_EXT_REF/);
    assert.match(await fs.readFile(path.join(dir, 'W', 'LiveRef.md'), 'utf8'), /\[\[LiveRenamed\]\]/);
  } finally {
    await vaultService.stopWatcher();
    await new Promise((r) => server.close(r));
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('Round-8 P1 extra: docToken survives restart to block reused path PATCH, and raw ZIP traversal stays rejected', async () => {
  const dir = await makeTempDir();
  const dataDir = await makeTempDir();
  const { extractZipBufferCrossPlatform } = await import('../zipExtractor.js');
  const buildRawZip = (entryName) => {
    const name = Buffer.from(entryName, 'utf8');
    const data = Buffer.from('EVIL', 'utf8');
    const lfh = Buffer.alloc(30 + name.length);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt32LE(data.length, 18);
    lfh.writeUInt32LE(data.length, 22);
    lfh.writeUInt16LE(name.length, 26);
    name.copy(lfh, 30);
    const cd = Buffer.alloc(46 + name.length);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt32LE(data.length, 20);
    cd.writeUInt32LE(data.length, 24);
    cd.writeUInt16LE(name.length, 28);
    name.copy(cd, 46);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(1, 8);
    eocd.writeUInt16LE(1, 10);
    eocd.writeUInt32LE(cd.length, 12);
    eocd.writeUInt32LE(lfh.length + data.length, 16);
    return Buffer.concat([lfh, data, cd, eocd]);
  };
  try {
    const v1 = new VaultService(dir, { dataDir });
    await v1.rebuildIndex();
    const projA = await v1.createNote({
      folder: '01-Projects-当前项目',
      title: 'A',
      content: '---\ntitle: A\ntype: project\n---\nOLD_A\n',
    });
    const oldToken = projA.docToken;
    await v1.renameOrMoveNote(projA.id, { newTitle: 'B' });
    await v1.createNote({
      folder: '01-Projects-当前项目',
      title: 'A',
      content: '---\ntitle: A\ntype: note\n---\nNEW_A\n',
    });

    // Simulate full server restart with fresh VaultService instance
    const { app } = await createApp({ vaultDir: dir, dataDir, clientDistDir: null, enableWatcher: false });
    const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    try {
      const res = await fetch(`http://127.0.0.1:${server.address().port}/api/notes/metadata`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: projA.id,
          patch: { status: 'evergreen' },
          expectedFields: { status: '__MISSING__' },
          expectedDocToken: oldToken,
        }),
      });
      assert.equal(res.status, 409, 'Pre-restart docToken must still reject reused path after restart');
      const outDir = await makeTempDir();
      try {
        await assert.rejects(() => extractZipBufferCrossPlatform(buildRawZip('../evil.md'), outDir), /zip_corrupt|非法路径/);
        await assert.rejects(() => extractZipBufferCrossPlatform(buildRawZip('dir/../../evil.md'), outDir), /zip_corrupt|非法路径/);
      } finally {
        await fs.rm(outDir, { recursive: true, force: true });
      }
    } finally {
      await new Promise((r) => server.close(r));
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('Round-9 P0 (sec 2): empty YAML frontmatter never mutates body across horizontal rule on pin or rename', async () => {
  const dir = await makeTempDir();
  const dataDir = await makeTempDir();
  try {
    const rawPin = '---\n---\n# Note\npinned: BODY\n---\nend\n';
    const rawPinCrlf = '---\r\n---\r\n# Note\r\npinned: BODY\r\n---\r\nend\r\n';
    const rawRen = '---\n---\n# Doc\ntitle: KEEP\n---\nsecond\n---\nend\n';
    const { app, vaultService } = await createApp({ vaultDir: dir, dataDir, clientDistDir: null, enableWatcher: false });
    const n1 = await vaultService.createNote({ folder: 'R9Y', title: 'Y', content: rawPin });
    const n2 = await vaultService.createNote({ folder: 'R9Y', title: 'YCrlf', content: rawPinCrlf });
    const n3 = await vaultService.createNote({ folder: 'R9Y', title: 'Doc', content: rawRen });
    const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    try {
      const base = `http://127.0.0.1:${server.address().port}`;
      // Pin LF empty-header note
      const r1 = await fetch(`${base}/api/notes/metadata`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: n1.id,
          patch: { pinned: true },
          expectedFields: { pinned: '__MISSING__' },
          expectedDocToken: n1.docToken,
        }),
      });
      assert.equal(r1.status, 200);
      const after1 = await fs.readFile(path.join(dir, 'R9Y', 'Y.md'), 'utf8');
      assert.equal(after1.slice(after1.indexOf('# Note')), '# Note\npinned: BODY\n---\nend\n', 'LF body must be byte-for-byte identical');
      assert.equal(vaultService.getNote(n1.id).pinned, true, 'Parsed frontmatter must have pinned: true');

      // Pin CRLF empty-header note
      const r2 = await fetch(`${base}/api/notes/metadata`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: n2.id,
          patch: { pinned: true },
          expectedFields: { pinned: '__MISSING__' },
          expectedDocToken: n2.docToken,
        }),
      });
      assert.equal(r2.status, 200);
      const after2 = await fs.readFile(path.join(dir, 'R9Y', 'YCrlf.md'), 'utf8');
      assert.equal(after2.slice(after2.indexOf('# Note')), '# Note\r\npinned: BODY\r\n---\r\nend\r\n', 'CRLF body must be byte-for-byte identical');
      assert.doesNotMatch(after2.replace(/\r\n/g, ''), /\n/, 'No bare LF mixed into CRLF');
      assert.equal(vaultService.getNote(n2.id).pinned, true);

      // Rename empty-header note with `title: KEEP` in body
      const r3 = await fetch(`${base}/api/notes/rename`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: n3.id, newTitle: 'New' }),
      });
      assert.equal(r3.status, 200);
      const after3 = await fs.readFile(path.join(dir, 'R9Y', 'New.md'), 'utf8');
      assert.equal(after3.slice(after3.indexOf('# Doc')), '# Doc\ntitle: KEEP\n---\nsecond\n---\nend\n', 'Rename body must stay byte-for-byte identical');
      assert.equal(vaultService.getNote('R9Y/New.md').frontmatter.title, 'New');
    } finally {
      await new Promise((r) => server.close(r));
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('Round-9 P0 (sec 3.1): case-only rename never overwrites external file appearing after staging and survives history failure', async () => {
  const dir = await makeTempDir();
  const dataDir = await makeTempDir();
  const origRename = fs.rename.bind(fs);
  try {
    const { vaultService } = await createApp({ vaultDir: dir, dataDir, clientDistDir: null, enableWatcher: false });
    const n = await vaultService.createNote({ folder: 'R9C', title: 'Case', content: '---\ntitle: Case\n---\nORIGINAL\n' });
    await vaultService.updateNote(n.id, { body: 'ORIGINAL_V2\n', expectedHash: n.rawHash });
    const absCase = path.join(dir, 'R9C', 'Case.md');
    const absLower = path.join(dir, 'R9C', 'case.md');

    // Inject external `case.md` right after original is moved to `.caseold-*`
    let injected = false;
    fs.rename = async (src, dst) => {
      await origRename(src, dst);
      if (!injected && typeof dst === 'string' && path.basename(dst).startsWith('.caseold-')) {
        injected = true;
        await fs.writeFile(absLower, '---\ntitle: case\n---\nEXTERNAL_INTRUDER\n', 'utf8');
      }
    };
    let caughtErr;
    try {
      await vaultService.renameOrMoveNote(n.id, { newTitle: 'case' });
    } catch (err) {
      caughtErr = err;
    } finally {
      fs.rename = origRename;
    }
    assert.ok(caughtErr, 'Case-only rename must fail when external file appears at target path');
    const curLower = await fs.readFile(absLower, 'utf8');
    assert.match(curLower, /EXTERNAL_INTRUDER/, 'External file created after staging must NOT be overwritten');
    const filesLeft = await fs.readdir(path.join(dir, 'R9C'));
    let origRecoverable = Boolean(caughtErr?.rescuePath && (await fs.readFile(caughtErr.rescuePath, 'utf8').catch(() => '')).includes('ORIGINAL_V2'));
    if (!origRecoverable) {
      const backupExists = await Promise.all(filesLeft.map(async (f) => {
        const c = await fs.readFile(path.join(dir, 'R9C', f), 'utf8').catch(() => '');
        return c.includes('ORIGINAL_V2');
      }));
      origRecoverable = backupExists.some(Boolean);
    }
    assert.ok(origRecoverable, `Original content must still be recoverable on disk or data/rescue, files=${JSON.stringify(filesLeft)}, rescuePath=${caughtErr?.rescuePath}`);
    // Clean staged files before history-failure check
    for (const f of filesLeft) {
      if (f.startsWith('.caseold-')) await fs.rm(path.join(dir, 'R9C', f), { force: true });
    }

    // History migration failure keeps recoverable original
    const n2 = await vaultService.createNote({ folder: 'R9C2', title: 'Hist', content: '---\ntitle: Hist\n---\nHIST_ORIG\n' });
    await vaultService.updateNote(n2.id, { body: 'HIST_ORIG_V2\n', expectedHash: n2.rawHash });
    const origMoveHist = vaultService.moveHistoryIdentity.bind(vaultService);
    vaultService.moveHistoryIdentity = async () => { throw new Error('simulated case history fail'); };
    try {
      await assert.rejects(() => vaultService.renameOrMoveNote(n2.id, { newTitle: 'hist' }), /simulated case history fail/);
    } finally {
      vaultService.moveHistoryIdentity = origMoveHist;
    }
    const r9c2Files = await fs.readdir(path.join(dir, 'R9C2'));
    const hasHistOrig = await Promise.all(r9c2Files.map(async (f) => (await fs.readFile(path.join(dir, 'R9C2', f), 'utf8')).includes('HIST_ORIG_V2')));
    assert.ok(hasHistOrig.some(Boolean), 'Recoverable original must remain after case-only history failure');
  } finally {
    fs.rename = origRename;
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('Round-9 P0 (sec 3.2): normal rename history failure keeps target copy when old path is occupied by external file', async () => {
  const dir = await makeTempDir();
  const dataDir = await makeTempDir();
  try {
    const { vaultService } = await createApp({ vaultDir: dir, dataDir, clientDistDir: null, enableWatcher: false });
    const h = await vaultService.createNote({ folder: 'R9H', title: 'H', content: '---\ntitle: H\n---\nORIGINAL\n' });
    await vaultService.updateNote(h.id, { body: 'ORIGINAL_V2\n', expectedHash: h.rawHash });
    await vaultService.createNote({ folder: 'R9H', title: 'Ref', content: '---\ntitle: Ref\n---\n[[H]]\n' });

    const origMoveHist = vaultService.moveHistoryIdentity.bind(vaultService);
    vaultService.moveHistoryIdentity = async () => {
      await fs.writeFile(path.join(dir, 'R9H', 'H.md'), '---\ntitle: H\n---\nOTHER_EXTERNAL\n', 'utf8');
      throw new Error('history failure');
    };
    let caught;
    try {
      await vaultService.renameOrMoveNote(h.id, { newTitle: 'I' });
    } catch (err) {
      caught = err;
    } finally {
      vaultService.moveHistoryIdentity = origMoveHist;
    }
    assert.ok(caught);
    assert.match(await fs.readFile(path.join(dir, 'R9H', 'H.md'), 'utf8'), /OTHER_EXTERNAL/, 'External file at H.md must NOT be overwritten');
    const existsI = await fs.access(path.join(dir, 'R9H', 'I.md')).then(() => true, () => false);
    assert.equal(existsI, true, 'Target I.md MUST remain as the only surviving copy of ORIGINAL_V2');
    assert.match(await fs.readFile(path.join(dir, 'R9H', 'I.md'), 'utf8'), /ORIGINAL_V2/);
    assert.match(caught.message, /I\.md|副本|未完成/);
    assert.match(await fs.readFile(path.join(dir, 'R9H', 'Ref.md'), 'utf8'), /\[\[I\]\]/, 'Ref must stay pointing to surviving copy I rather than intruder OTHER');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('Round-9 P1 (sec 5): externally moving Z -> ZZ and creating new Z invalidates old docToken while atomic save stays allowed', async () => {
  const dir = await makeTempDir();
  const dataDir = await makeTempDir();
  try {
    const { app, vaultService } = await createApp({ vaultDir: dir, dataDir, clientDistDir: null, enableWatcher: false });
    const z = await vaultService.createNote({ folder: 'R9Z', title: 'Z', content: '---\ntitle: Z\n---\nOLD_Z\n' });
    const oldToken = z.docToken;
    const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    try {
      const base = `http://127.0.0.1:${server.address().port}`;
      // External move Z -> ZZ + brand-new Z
      await fs.rename(path.join(dir, 'R9Z', 'Z.md'), path.join(dir, 'R9Z', 'ZZ.md'));
      await fs.writeFile(path.join(dir, 'R9Z', 'Z.md'), '---\ntitle: Z\n---\nNEW_Z\n', 'utf8');
      await vaultService.rebuildIndex();

      const rOld = await fetch(`${base}/api/notes/metadata`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: z.id,
          patch: { pinned: true },
          expectedFields: { pinned: '__MISSING__' },
          expectedDocToken: oldToken,
        }),
      });
      assert.equal(rOld.status, 409, 'Old docToken after external Z->ZZ + new Z MUST return 409');
      assert.doesNotMatch(await fs.readFile(path.join(dir, 'R9Z', 'Z.md'), 'utf8'), /pinned:\s*true/);

      // New page token succeeds
      const newToken = vaultService.getNote(z.id).docToken;
      const rNew = await fetch(`${base}/api/notes/metadata`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: z.id,
          patch: { pinned: true },
          expectedFields: { pinned: '__MISSING__' },
          expectedDocToken: newToken,
        }),
      });
      assert.equal(rNew.status, 200);

      // External atomic save (temp -> rename) on SAME document preserves docToken and allows metadata merge!
      const tmpSave = path.join(dir, 'R9Z', 'Z.atomic.tmp');
      await fs.writeFile(tmpSave, '---\ntitle: Z\npinned: true\n---\nNEW_Z UPDATED_ATOMICALLY\n', 'utf8');
      await fs.rename(tmpSave, path.join(dir, 'R9Z', 'Z.md'));
      await vaultService.rebuildIndex();
      const rAtomic = await fetch(`${base}/api/notes/metadata`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: z.id,
          patch: { status: 'growing' },
          expectedFields: { status: '__MISSING__' },
          expectedDocToken: newToken,
        }),
      });
      assert.equal(rAtomic.status, 200, 'External atomic save of same doc must keep docToken valid');
      assert.match(await fs.readFile(path.join(dir, 'R9Z', 'Z.md'), 'utf8'), /UPDATED_ATOMICALLY/);
    } finally {
      await new Promise((r) => server.close(r));
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('Round-9 P1 (sec 6): backup inspect targetNonEmpty includes nested _templates while ignoring root _templates', async () => {
  const srcDir = await makeTempDir();
  const srcData = await makeTempDir();
  const dstDir = await makeTempDir();
  const dstData = await makeTempDir();
  const rootTplDir = await makeTempDir();
  const rootTplData = await makeTempDir();
  try {
    const sv = new VaultService(srcDir, { dataDir: srcData });
    await sv.createNote({ folder: 'D/_templates', title: 'Test', content: '---\ntitle: Test\n---\nINCOMING\n' });
    const zipBuf = await exportFullBackupZipFrom(srcDir, srcData);

    // Target with ONLY nested D/_templates/Test.md -> targetNonEmpty MUST be true and existingNotes === 1!
    await fs.mkdir(path.join(dstDir, 'D', '_templates'), { recursive: true });
    await fs.writeFile(path.join(dstDir, 'D', '_templates', 'Test.md'), '---\ntitle: Test\n---\nEXISTING\n', 'utf8');
    const { app } = await createApp({ vaultDir: dstDir, dataDir: dstData, clientDistDir: null, enableWatcher: false });
    const srv = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    try {
      const f = new FormData();
      f.append('backup', new Blob([zipBuf], { type: 'application/zip' }), 'full.zip');
      const inspect = await (await fetch(`http://127.0.0.1:${srv.address().port}/api/backup/inspect`, { method: 'POST', body: f })).json();
      assert.equal(inspect.targetNonEmpty, true, 'Nested D/_templates/Test.md must make targetNonEmpty=true');
      assert.equal(inspect.targetSummary.existingNotes, 1);
      assert.equal(inspect.conflictsCount, 1);
    } finally {
      await new Promise((r) => srv.close(r));
    }

    // Target with ONLY root _templates/Root.md -> targetNonEmpty stays false!
    await fs.mkdir(path.join(rootTplDir, '_templates'), { recursive: true });
    await fs.writeFile(path.join(rootTplDir, '_templates', 'Root.md'), '---\ntitle: Root\n---\nROOT_TPL\n', 'utf8');
    const { app: app2 } = await createApp({ vaultDir: rootTplDir, dataDir: rootTplData, clientDistDir: null, enableWatcher: false });
    const srv2 = await new Promise((r) => { const s = app2.listen(0, '127.0.0.1', () => r(s)); });
    try {
      const f2 = new FormData();
      f2.append('backup', new Blob([zipBuf], { type: 'application/zip' }), 'full.zip');
      const inspect2 = await (await fetch(`http://127.0.0.1:${srv2.address().port}/api/backup/inspect`, { method: 'POST', body: f2 })).json();
      assert.equal(inspect2.targetNonEmpty, false, 'Root _templates only must NOT count as non-empty user library');
      assert.equal(inspect2.targetSummary.existingNotes, 0);
    } finally {
      await new Promise((r) => srv2.close(r));
    }
  } finally {
    await fs.rm(srcDir, { recursive: true, force: true });
    await fs.rm(srcData, { recursive: true, force: true });
    await fs.rm(dstDir, { recursive: true, force: true });
    await fs.rm(dstData, { recursive: true, force: true });
    await fs.rm(rootTplDir, { recursive: true, force: true });
    await fs.rm(rootTplData, { recursive: true, force: true });
  }
});

test('Round-9 P1 (sec 7): pure move rewrites explicit path wikilinks preserving aliases, anchors, code, and same-name notes in other folders', async () => {
  const dir = await makeTempDir();
  const dataDir = await makeTempDir();
  try {
    const { app, vaultService } = await createApp({ vaultDir: dir, dataDir, clientDistDir: null, enableWatcher: false });
    const moved = await vaultService.createNote({ folder: 'X', title: 'A', content: '---\ntitle: A\n---\n# A\n\nMOVED\n' });
    await vaultService.createNote({ folder: 'Y', title: 'A', content: '---\ntitle: A\n---\n# A\n\nOTHER_FOLDER_A\n' });
    await vaultService.createNote({
      folder: 'R9L',
      title: 'L',
      content:
        '---\ntitle: L\n---\n' +
        'Path: [[X/A]]\n' +
        'Alias: [[X/A|显示名]]\n' +
        'Anchor: [[X/A#第一节]]\n' +
        'Both: [[X/A#第一节|节别名]]\n' +
        'Other: [[Y/A]]\n' +
        'Inline: `[[X/A]]`\n' +
        '```\n[[X/A]]\n```\n',
    });
    const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    try {
      const res = await fetch(`http://127.0.0.1:${server.address().port}/api/notes/rename`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: moved.id, newFolder: 'W' }),
      });
      assert.equal(res.status, 200);
      const lDisk = await fs.readFile(path.join(dir, 'R9L', 'L.md'), 'utf8');
      assert.match(lDisk, /Path: \[\[W\/A\]\]/);
      assert.match(lDisk, /Alias: \[\[W\/A\|显示名\]\]/);
      assert.match(lDisk, /Anchor: \[\[W\/A#第一节\]\]/);
      assert.match(lDisk, /Both: \[\[W\/A#第一节\|节别名\]\]/);
      assert.match(lDisk, /Other: \[\[Y\/A\]\]/, 'Same-name note in Y/ must NOT be altered');
      assert.match(lDisk, /Inline: `\[\[X\/A\]\]`/, 'Inline code must NOT be rewritten');
      assert.match(lDisk, /```\n\[\[X\/A\]\]\n```/, 'Code fence must NOT be rewritten');
      assert.ok(vaultService.getNote('W/A.md').backlinks.some((b) => b.sourceId === 'R9L/L.md'));
    } finally {
      await new Promise((r) => server.close(r));
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('Round-10 P0-2: work file save requires expectedHash (428) and rejects external edit/atomic-replace/delete/file-swap (409)', async () => {
  const dir = await makeTempDir();
  const dataDir = await makeTempDir();
  try {
    const { app, vaultService } = await createApp({ vaultDir: dir, dataDir, clientDistDir: null, enableWatcher: false });
    const f = await vaultService.createTextFile({ folder: 'Docs', fileName: 'work.txt', content: 'OLDFILE' });
    const srv = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    try {
      const base = `http://127.0.0.1:${srv.address().port}`;
      const loaded = await (await fetch(`${base}/api/files/text?id=${encodeURIComponent(f.id)}`)).json();
      assert.ok(loaded.rawHash, 'GET /api/files/text must return rawHash');
      assert.ok(loaded.fileToken, 'GET /api/files/text must return fileToken');

      // Missing expectedHash -> 428
      const rMissing = await fetch(`${base}/api/files/text`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: f.id, content: 'NO_HASH' }),
      });
      assert.equal(rMissing.status, 428);

      // External overwrite -> 409 preserving EXTERNAL
      await fs.writeFile(path.join(dir, 'Docs', 'work.txt'), 'EXTERNAL', 'utf8');
      const rConflict = await fetch(`${base}/api/files/text`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: f.id, content: 'OLDFILE_DRAFT', expectedHash: loaded.rawHash, expectedFileToken: loaded.fileToken }),
      });
      assert.equal(rConflict.status, 409);
      assert.equal(await fs.readFile(path.join(dir, 'Docs', 'work.txt'), 'utf8'), 'EXTERNAL');

      // External atomic replace -> 409
      const loaded2 = await (await fetch(`${base}/api/files/text?id=${encodeURIComponent(f.id)}`)).json();
      const tmp = path.join(dir, 'Docs', 'work.atomic.tmp');
      await fs.writeFile(tmp, 'EXTERNAL_ATOMIC', 'utf8');
      await fs.rename(tmp, path.join(dir, 'Docs', 'work.txt'));
      const rAtomic = await fetch(`${base}/api/files/text`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: f.id, content: 'STALE_2', expectedHash: loaded2.rawHash, expectedFileToken: loaded2.fileToken }),
      });
      assert.equal(rAtomic.status, 409);
      assert.equal(await fs.readFile(path.join(dir, 'Docs', 'work.txt'), 'utf8'), 'EXTERNAL_ATOMIC');

      // External move + same-path replacement -> 409 file_identity_changed
      const loaded3 = await (await fetch(`${base}/api/files/text?id=${encodeURIComponent(f.id)}`)).json();
      await fs.rename(path.join(dir, 'Docs', 'work.txt'), path.join(dir, 'Docs', 'work-moved.txt'));
      await fs.writeFile(path.join(dir, 'Docs', 'work.txt'), 'NEW_SWAPPED', 'utf8');
      await vaultService.rebuildIndex();
      const rSwap = await fetch(`${base}/api/files/text`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: f.id, content: 'STALE_3', expectedHash: loaded3.rawHash, expectedFileToken: loaded3.fileToken }),
      });
      assert.equal(rSwap.status, 409);
      const rSwapBody = await rSwap.json();
      assert.equal(rSwapBody.errorCode, 'file_identity_changed');
      assert.ok(rSwapBody.diskFileToken && rSwapBody.diskFileToken !== loaded3.fileToken, '409 file_identity_changed must return rotated diskFileToken');
      assert.equal(await fs.readFile(path.join(dir, 'Docs', 'work.txt'), 'utf8'), 'NEW_SWAPPED');

      // External delete -> 409 deletedExternally, never silently recreates
      const loaded4 = await (await fetch(`${base}/api/files/text?id=${encodeURIComponent(f.id)}`)).json();
      await fs.unlink(path.join(dir, 'Docs', 'work.txt'));
      const rDel = await fetch(`${base}/api/files/text`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: f.id, content: 'RECREATE_NO', expectedHash: loaded4.rawHash, expectedFileToken: loaded4.fileToken }),
      });
      assert.equal(rDel.status, 409);
      assert.equal(await fs.access(path.join(dir, 'Docs', 'work.txt')).then(() => true, () => false), false);

      // Two concurrent saves with same expectedHash: exactly one 200 and one 409
      const f2 = await vaultService.createTextFile({ folder: 'Docs', fileName: 'dual.txt', content: 'BASE' });
      const lDual = await (await fetch(`${base}/api/files/text?id=${encodeURIComponent(f2.id)}`)).json();
      const [s1, s2] = await Promise.all([
        fetch(`${base}/api/files/text`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: f2.id, content: 'TAB_A', expectedHash: lDual.rawHash, expectedFileToken: lDual.fileToken }),
        }),
        fetch(`${base}/api/files/text`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: f2.id, content: 'TAB_B', expectedHash: lDual.rawHash, expectedFileToken: lDual.fileToken }),
        }),
      ]);
      assert.deepEqual([s1.status, s2.status].sort(), [200, 409]);
    } finally {
      await new Promise((r) => srv.close(r));
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('Round-10 P0-3: Windows work file case-only rename never overwrites external file appearing after staging', async () => {
  const dir = await makeTempDir();
  const dataDir = await makeTempDir();
  const origRename = fs.rename.bind(fs);
  try {
    const { app, vaultService } = await createApp({ vaultDir: dir, dataDir, clientDistDir: null, enableWatcher: false });
    const f = await vaultService.createTextFile({ folder: 'R10F', fileName: 'Case.txt', content: 'ORIGINAL' });
    const absLower = path.join(dir, 'R10F', 'case.txt');
    const srv = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    try {
      let injected = false;
      fs.rename = async (src, dst) => {
        await origRename(src, dst);
        if (!injected && typeof dst === 'string' && /\.fcase/.test(path.basename(dst))) {
          injected = true;
          await fs.writeFile(absLower, 'EXTERNAL_TXT', 'utf8');
        }
      };
      const res = await fetch(`http://127.0.0.1:${srv.address().port}/api/files/rename`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: f.id, newName: 'case.txt' }),
      });
      fs.rename = origRename;
      const body = await res.json();
      assert.equal(res.status, 409, `Case-only work file collision must return 409, got ${res.status}`);
      assert.equal(await fs.readFile(absLower, 'utf8'), 'EXTERNAL_TXT', 'External case.txt must NOT be overwritten');
      let origRecoverable = Boolean(body.rescuePath && (await fs.readFile(body.rescuePath, 'utf8').catch(() => '')) === 'ORIGINAL');
      const left = await fs.readdir(path.join(dir, 'R10F'));
      if (!origRecoverable) {
        const foundOrig = await Promise.all(left.map(async (name) => (await fs.readFile(path.join(dir, 'R10F', name), 'utf8')) === 'ORIGINAL'));
        origRecoverable = foundOrig.some(Boolean);
      }
      assert.ok(origRecoverable, `Original content must remain recoverable in rescuePath or folder, files=${JSON.stringify(left)}, rescuePath=${body.rescuePath}`);
    } finally {
      fs.rename = origRename;
      await new Promise((r) => srv.close(r));
    }
  } finally {
    fs.rename = origRename;
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('Round-10 P0-4: atomic replacement of source path during trash, move, or rename never deletes the new external object', async () => {
  const dir = await makeTempDir();
  const dataDir = await makeTempDir();
  const origLink = fs.link.bind(fs);
  const origUnlink = fs.unlink.bind(fs);
  const atomicReplace = async (target, content) => {
    const tmp = `${target}.ext.tmp`;
    await fs.writeFile(tmp, content, 'utf8');
    await fs.rename(tmp, target);
  };
  try {
    const { app, vaultService } = await createApp({ vaultDir: dir, dataDir, clientDistDir: null, enableWatcher: false });
    const tNote = await vaultService.createNote({ folder: 'R10T', title: 'T', content: '---\ntitle: T\n---\nOLD_T\n' });
    const mFile = await vaultService.createTextFile({ folder: 'R10M', fileName: 'Move.txt', content: 'OLD_M' });
    const aNote = await vaultService.createNote({ folder: 'R10A', title: 'A', content: '---\ntitle: A\n---\nOLD_A\n' });
    const srv = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    try {
      const base = `http://127.0.0.1:${srv.address().port}`;

      // 4A: Soft delete T.md — replace T.md atomically right after fs.link!
      let replacedT = false;
      fs.link = async (src, dst) => {
        await origLink(src, dst);
        if (!replacedT && typeof src === 'string' && src.endsWith(path.join('R10T', 'T.md'))) {
          replacedT = true;
          await atomicReplace(path.join(dir, 'R10T', 'T.md'), '---\ntitle: T\n---\nEXTERNAL_T\n');
        }
      };
      // If staging is used instead of linking T.md directly, unlink of T.md never happens; either way EXTERNAL_T must survive if it appeared!
      await fetch(`${base}/api/notes?id=${encodeURIComponent(tNote.id)}`, { method: 'DELETE' });
      fs.link = origLink;
      if (replacedT) {
        assert.match(await fs.readFile(path.join(dir, 'R10T', 'T.md'), 'utf8'), /EXTERNAL_T/, 'Soft-delete must NOT unlink newly replaced T.md');
      }

      // 4B: Move Move.txt — replace Move.txt atomically right after fs.link!
      let replacedM = false;
      fs.link = async (src, dst) => {
        await origLink(src, dst);
        if (!replacedM && typeof src === 'string' && src.endsWith(path.join('R10M', 'Move.txt'))) {
          replacedM = true;
          await atomicReplace(path.join(dir, 'R10M', 'Move.txt'), 'EXTERNAL_M');
        }
      };
      await fetch(`${base}/api/files/rename`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: mFile.id, newFolder: 'R10M_TGT' }),
      });
      fs.link = origLink;
      if (replacedM) {
        assert.equal(await fs.readFile(path.join(dir, 'R10M', 'Move.txt'), 'utf8'), 'EXTERNAL_M', 'Work file move must NOT unlink newly replaced Move.txt');
      }

      // 4C: Rename A.md -> Alpha.md — replace A.md atomically right before unlink(A.md)!
      let replacedA = false;
      fs.unlink = async (target) => {
        if (!replacedA && typeof target === 'string' && target.endsWith(path.join('R10A', 'A.md'))) {
          replacedA = true;
          await atomicReplace(path.join(dir, 'R10A', 'A.md'), '---\ntitle: A\n---\nEXTERNAL_A\n');
          return origUnlink(target);
        }
        return origUnlink(target);
      };
      await fetch(`${base}/api/notes/rename`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: aNote.id, newTitle: 'Alpha' }),
      });
      fs.unlink = origUnlink;
      if (replacedA) {
        assert.match(await fs.readFile(path.join(dir, 'R10A', 'A.md'), 'utf8'), /EXTERNAL_A/, 'Rename must NOT unlink newly replaced A.md');
      }
      assert.equal(replacedT || replacedM || replacedA, false, 'With private staging, source path is NEVER directly linked or unlinked after snapshot check');
    } finally {
      fs.link = origLink;
      fs.unlink = origUnlink;
      await new Promise((r) => srv.close(r));
    }
  } finally {
    fs.link = origLink;
    fs.unlink = origUnlink;
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('Round-10 P0-5: external drift after afterRestoreSnapshot aborts restore and preserves new/modified files (and rollback rescues mid-restore writes)', async () => {
  const srcDir = await makeTempDir();
  const srcData = await makeTempDir();
  const dstDir = await makeTempDir();
  const dstData = await makeTempDir();
  try {
    const sv = new VaultService(srcDir, { dataDir: srcData });
    await sv.createNote({ folder: 'S', title: 'Incoming', content: '---\ntitle: Incoming\n---\nINCOMING\n' });
    const zipBuf = await exportFullBackupZipFrom(srcDir, srcData);

    // 5A: External edit + new Extra.md right after safety snapshot -> restore MUST abort with 409 keeping both!
    {
      const { app, vaultService } = await createApp({
        vaultDir: dstDir,
        dataDir: dstData,
        clientDistDir: null,
        enableWatcher: false,
        __testHooks: {
          afterRestoreSnapshot: async () => {
            await fs.writeFile(path.join(dstDir, 'D', 'Old.md'), '---\ntitle: Old\n---\nEXTERNAL_AFTER_SNAP\n', 'utf8');
            await fs.writeFile(path.join(dstDir, 'D', 'Extra.md'), '---\ntitle: Extra\n---\nEXTRA_AFTER_SNAP\n', 'utf8');
          },
        },
      });
      await vaultService.createNote({ folder: 'D', title: 'Old', content: '---\ntitle: Old\n---\nBASE\n' });
      const srv = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
      try {
        const f = new FormData();
        f.append('backup', new Blob([zipBuf], { type: 'application/zip' }), 'full.zip');
        f.append('replaceAll', 'true');
        const res = await fetch(`http://127.0.0.1:${srv.address().port}/api/backup/restore`, { method: 'POST', body: f });
        const body = await res.json();
        assert.equal(res.status, 409, `Post-snapshot drift must abort restore with 409, got ${res.status}: ${body.error}`);
        assert.equal(body.errorCode, 'external_drift_detected');
        assert.match(await fs.readFile(path.join(dstDir, 'D', 'Old.md'), 'utf8'), /EXTERNAL_AFTER_SNAP/);
        assert.match(await fs.readFile(path.join(dstDir, 'D', 'Extra.md'), 'utf8'), /EXTRA_AFTER_SNAP/);
      } finally {
        await new Promise((r) => srv.close(r));
      }
    }

    // 5B: Mid-apply external Extra2.md written right after vault copy -> rollback rescues Extra2.md into safetyBackupDir/external-changes!
    {
      const dst2 = await makeTempDir();
      const dst2D = await makeTempDir();
      try {
        const { app, vaultService } = await createApp({
          vaultDir: dst2,
          dataDir: dst2D,
          clientDistDir: null,
          enableWatcher: false,
          __testHooks: {
            onRestoreStage: async (stage) => {
              if (stage === 'after_vault_copy') {
                await fs.mkdir(path.join(dst2, 'D'), { recursive: true });
                await fs.writeFile(path.join(dst2, 'D', 'Extra2.md'), '---\ntitle: Extra2\n---\nMID_APPLY_EXTERNAL\n', 'utf8');
                throw new Error('simulated mid-apply fail');
              }
            },
          },
        });
        await vaultService.createNote({ folder: 'D', title: 'Old', content: '---\ntitle: Old\n---\nBASE2\n' });
        const srv = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
        try {
          const f = new FormData();
          f.append('backup', new Blob([zipBuf], { type: 'application/zip' }), 'full.zip');
          f.append('replaceAll', 'true');
          const res = await fetch(`http://127.0.0.1:${srv.address().port}/api/backup/restore`, { method: 'POST', body: f });
          const body = await res.json();
          assert.equal(res.status, 503, `Rollback encountering mid-apply external write must NOT silently discard it, got ${res.status}`);
          assert.ok(body.safetyBackupDir);
          const rescued = await fs.readFile(path.join(body.safetyBackupDir, 'external-changes', 'D', 'Extra2.md'), 'utf8');
          assert.match(rescued, /MID_APPLY_EXTERNAL/);
        } finally {
          await new Promise((r) => srv.close(r));
        }
      } finally {
        await fs.rm(dst2, { recursive: true, force: true });
        await fs.rm(dst2D, { recursive: true, force: true });
      }
    }
  } finally {
    await fs.rm(srcDir, { recursive: true, force: true });
    await fs.rm(srcData, { recursive: true, force: true });
    await fs.rm(dstDir, { recursive: true, force: true });
    await fs.rm(dstData, { recursive: true, force: true });
  }
});

test('Round-10 P1-1: stale docToken rejected BEFORE watcher/rebuildIndex refreshes when Z is moved to ZZ and replaced', async () => {
  const dir = await makeTempDir();
  const dataDir = await makeTempDir();
  try {
    const { app, vaultService } = await createApp({ vaultDir: dir, dataDir, clientDistDir: null, enableWatcher: false });
    const z = await vaultService.createNote({ folder: 'R10Z', title: 'Z', content: '---\ntitle: Z\n---\nOLD_Z\n' });
    const oldToken = z.docToken;
    const srv = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    try {
      const base = `http://127.0.0.1:${srv.address().port}`;
      // Externally move Z -> ZZ and create brand-new Z WITHOUT calling rebuildIndex()!
      await fs.rename(path.join(dir, 'R10Z', 'Z.md'), path.join(dir, 'R10Z', 'ZZ.md'));
      await fs.writeFile(path.join(dir, 'R10Z', 'Z.md'), '---\ntitle: Z\n---\nNEW_Z\n', 'utf8');
      const rOld = await fetch(`${base}/api/notes/metadata`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: z.id,
          patch: { pinned: true },
          expectedFields: { pinned: '__MISSING__' },
          expectedDocToken: oldToken,
        }),
      });
      assert.equal(rOld.status, 409, 'Old docToken MUST be rejected even before watcher refreshes index');
      assert.doesNotMatch(await fs.readFile(path.join(dir, 'R10Z', 'Z.md'), 'utf8'), /pinned:\s*true/);
    } finally {
      await new Promise((r) => srv.close(r));
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('Round-10 P1-2: pure move of X/D.md (title: Custom) keeps [[Custom]] resolving to Y/D.md when root D.md exists', async () => {
  const dir = await makeTempDir();
  const dataDir = await makeTempDir();
  try {
    const { app, vaultService } = await createApp({ vaultDir: dir, dataDir, clientDistDir: null, enableWatcher: false });
    const xd = await vaultService.createNote({ folder: 'X', title: 'D', content: '---\ntitle: Custom\n---\n# Custom\n\nMOVED_CUSTOM\n' });
    await vaultService.createNote({ folder: '', title: 'D', content: '---\ntitle: D\n---\n# D\n\nROOT_D\n' });
    await vaultService.createNote({
      folder: 'R10P2',
      title: 'Ref',
      content: '---\ntitle: Ref\n---\nTitle: [[Custom]] Path: [[X/D]] Anchor: [[X/D#sec|a]]\n',
    });
    const srv = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    try {
      const res = await fetch(`http://127.0.0.1:${srv.address().port}/api/notes/rename`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: xd.id, newFolder: 'Y' }),
      });
      assert.equal(res.status, 200);
      const refDisk = await fs.readFile(path.join(dir, 'R10P2', 'Ref.md'), 'utf8');
      assert.match(refDisk, /Title: \[\[Custom\]\]/, 'Pure move MUST preserve [[Custom]] instead of rewriting to [[D]]');
      assert.match(refDisk, /Path: \[\[Y\/D\]\]/);
      assert.match(refDisk, /Anchor: \[\[Y\/D#sec\|a\]\]/);
      const refNote = vaultService.getNote('R10P2/Ref.md');
      const customLink = refNote.outgoingLinks.find((l) => l.target === 'Custom');
      assert.equal(customLink?.targetId, 'Y/D.md', '[[Custom]] must still resolve to Y/D.md, not root D.md');
    } finally {
      await new Promise((r) => srv.close(r));
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('Round-10 P1-3: quoted YAML keys ("pinned": false / \'pinned\': false) update in place without duplicates and reject duplicate keys', async () => {
  const dir = await makeTempDir();
  const dataDir = await makeTempDir();
  try {
    const { app, vaultService } = await createApp({ vaultDir: dir, dataDir, clientDistDir: null, enableWatcher: false });
    const q1 = await vaultService.createNote({
      folder: 'R10Q',
      title: 'Q1',
      content: '---\r\n"pinned": false # 注释\r\ndue: 2026-12-31\r\n---\r\nBody\r\n',
    });
    const q2 = await vaultService.createNote({
      folder: 'R10Q',
      title: 'Q2',
      content: "---\n'pinned': false\n---\nBody2\n",
    });
    const dup = await vaultService.createNote({
      folder: 'R10Q',
      title: 'Dup',
      content: '---\n"pinned": false\npinned: false\n---\nBody3\n',
    });
    const srv = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    try {
      const base = `http://127.0.0.1:${srv.address().port}`;
      const r1 = await fetch(`${base}/api/notes/metadata`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: q1.id, patch: { pinned: true }, expectedFields: { pinned: false }, expectedDocToken: q1.docToken }),
      });
      assert.equal(r1.status, 200);
      assert.equal(vaultService.getNote(q1.id).pinned, true, 'Parsed pinned must actually become true');
      const d1 = await fs.readFile(path.join(dir, 'R10Q', 'Q1.md'), 'utf8');
      assert.equal((d1.match(/pinned/g) || []).length, 1, 'No duplicate pinned key allowed');
      assert.match(d1, /# 注释/);
      assert.match(d1, /due: 2026-12-31/);
      assert.doesNotMatch(d1.replace(/\r\n/g, ''), /\n/);

      const r2 = await fetch(`${base}/api/notes/metadata`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: q2.id, patch: { pinned: true }, expectedFields: { pinned: false }, expectedDocToken: q2.docToken }),
      });
      assert.equal(r2.status, 200);
      assert.equal(vaultService.getNote(q2.id).pinned, true);
      assert.equal(((await fs.readFile(path.join(dir, 'R10Q', 'Q2.md'), 'utf8')).match(/pinned/g) || []).length, 1);

      const rDup = await fetch(`${base}/api/notes/metadata`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: dup.id, patch: { pinned: true }, expectedFields: { pinned: false }, expectedDocToken: dup.docToken }),
      });
      assert.ok(rDup.status >= 400, 'Duplicate semantic YAML keys must be rejected cleanly without corrupting file');
      assert.match(await fs.readFile(path.join(dir, 'R10Q', 'Dup.md'), 'utf8'), /"pinned": false\npinned: false/);
    } finally {
      await new Promise((r) => srv.close(r));
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('Round-10 self-audit: cross-folder unindexed work-file move-and-replace returns rotated diskFileToken and allows retry', async () => {
  const dir = await makeTempDir();
  const dataDir = await makeTempDir();
  try {
    const { app, vaultService } = await createApp({ vaultDir: dir, dataDir, clientDistDir: null, enableWatcher: false });
    const f1 = await vaultService.createTextFile({ folder: 'Docs', fileName: 'cross.txt', content: 'SAME' });
    const f2 = await vaultService.createTextFile({ folder: 'Docs', fileName: 'cross2.txt', content: 'ORIG_CROSS2' });
    await fs.mkdir(path.join(dir, 'Other'), { recursive: true });
    const srv = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    try {
      const base = `http://127.0.0.1:${srv.address().port}`;

      // Case 1: Cross-folder move + new file with SAME content BEFORE rebuildIndex (detected by inode)
      const l1 = await (await fetch(`${base}/api/files/text?id=${encodeURIComponent(f1.id)}`)).json();
      await fs.rename(path.join(dir, 'Docs', 'cross.txt'), path.join(dir, 'Other', 'cross.txt'));
      await fs.writeFile(path.join(dir, 'Docs', 'cross.txt'), 'SAME', 'utf8');
      const r1 = await fetch(`${base}/api/files/text`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: f1.id, content: 'STALE_CROSS1', expectedHash: l1.rawHash, expectedFileToken: l1.fileToken }),
      });
      assert.equal(r1.status, 409);
      const b1 = await r1.json();
      assert.equal(b1.errorCode, 'file_identity_changed');
      assert.ok(b1.diskFileToken && b1.diskFileToken !== l1.fileToken);
      assert.equal(b1.diskContent, 'SAME');
      const r1Retry = await fetch(`${base}/api/files/text`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: f1.id, content: 'RETRY_OK_1', expectedHash: b1.diskHash, expectedFileToken: b1.diskFileToken }),
      });
      assert.equal(r1Retry.status, 200);
      assert.equal(await fs.readFile(path.join(dir, 'Docs', 'cross.txt'), 'utf8'), 'RETRY_OK_1');
      assert.equal(await fs.readFile(path.join(dir, 'Other', 'cross.txt'), 'utf8'), 'SAME');

      // Case 2: Cross-folder copy + in-place overwrite with different content BEFORE rebuildIndex (detected by rawHash)
      const l2 = await (await fetch(`${base}/api/files/text?id=${encodeURIComponent(f2.id)}`)).json();
      await fs.copyFile(path.join(dir, 'Docs', 'cross2.txt'), path.join(dir, 'Other', 'cross2.txt'));
      await fs.writeFile(path.join(dir, 'Docs', 'cross2.txt'), 'REPLACED_CROSS2', 'utf8');
      const r2 = await fetch(`${base}/api/files/text`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: f2.id, content: 'STALE_CROSS2', expectedHash: l2.rawHash, expectedFileToken: l2.fileToken }),
      });
      assert.equal(r2.status, 409);
      const b2 = await r2.json();
      assert.equal(b2.errorCode, 'file_identity_changed');
      assert.ok(b2.diskFileToken && b2.diskFileToken !== l2.fileToken);
      assert.equal(b2.diskContent, 'REPLACED_CROSS2');
      const r2Retry = await fetch(`${base}/api/files/text`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: f2.id, content: 'RETRY_OK_2', expectedHash: b2.diskHash, expectedFileToken: b2.diskFileToken }),
      });
      assert.equal(r2Retry.status, 200);
      assert.equal(await fs.readFile(path.join(dir, 'Docs', 'cross2.txt'), 'utf8'), 'RETRY_OK_2');
      assert.equal(await fs.readFile(path.join(dir, 'Other', 'cross2.txt'), 'utf8'), 'ORIG_CROSS2');
    } finally {
      await new Promise((r) => srv.close(r));
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('Round-11 P0-1: backup restore catches drift after verifyRestoreBaseline via moved-out tree and COPYFILE_EXCL', async () => {
  const srcDir = await makeTempDir();
  const srcData = await makeTempDir();
  try {
    const sv = new VaultService(srcDir, { dataDir: srcData });
    await sv.createNote({ folder: 'S', title: 'Probe', content: '---\ntitle: Probe\n---\nINCOMING\n' });
    const zipBuf = await exportFullBackupZipFrom(srcDir, srcData);

    // 1A: External edit + new Extra.md right at markInternalWrite() (after verifyRestoreBaseline, before swap)
    {
      const dstDir = await makeTempDir();
      const dstData = await makeTempDir();
      try {
        const { app, vaultService } = await createApp({ vaultDir: dstDir, dataDir: dstData, clientDistDir: null, enableWatcher: false });
        await vaultService.createNote({ folder: 'D', title: 'Old', content: '---\ntitle: Old\n---\nBASE\n' });
        const origMark = vaultService.markInternalWrite.bind(vaultService);
        const fsSync = await import('node:fs');
        let injected = false;
        vaultService.markInternalWrite = () => {
          if (!injected) {
            injected = true;
            fsSync.writeFileSync(path.join(dstDir, 'D', 'Old.md'), '---\ntitle: Old\n---\nEXTERNAL_AT_SWAP\n', 'utf8');
            fsSync.writeFileSync(path.join(dstDir, 'D', 'Extra.md'), '---\ntitle: Extra\n---\nEXTRA_AT_SWAP\n', 'utf8');
          }
          return origMark();
        };
        const srv = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
        try {
          const f = new FormData();
          f.append('backup', new Blob([zipBuf], { type: 'application/zip' }), 'full.zip');
          f.append('replaceAll', 'true');
          const res = await fetch(`http://127.0.0.1:${srv.address().port}/api/backup/restore`, { method: 'POST', body: f });
          const body = await res.json();
          assert.equal(injected, true, 'Injection at markInternalWrite must fire');
          assert.equal(res.status, 409, `Expected 409 drift abort, got ${res.status}: ${body.error}`);
          assert.equal(body.errorCode, 'external_drift_detected');
          assert.equal(body.committed, false);
          assert.match(await fs.readFile(path.join(dstDir, 'D', 'Old.md'), 'utf8'), /EXTERNAL_AT_SWAP/);
          assert.match(await fs.readFile(path.join(dstDir, 'D', 'Extra.md'), 'utf8'), /EXTRA_AT_SWAP/);
          assert.ok(body.externalChangesDir);
          assert.match(await fs.readFile(path.join(body.externalChangesDir, 'D', 'Old.md'), 'utf8'), /EXTERNAL_AT_SWAP/);
          assert.match(await fs.readFile(path.join(body.externalChangesDir, 'D', 'Extra.md'), 'utf8'), /EXTRA_AT_SWAP/);
        } finally {
          await new Promise((r) => srv.close(r));
        }
      } finally {
        await fs.rm(dstDir, { recursive: true, force: true });
        await fs.rm(dstData, { recursive: true, force: true });
      }
    }

    // 1B: External file recreated right AFTER move-out (before COPYFILE_EXCL) -> refuses overwrite, locks 503
    {
      const dstDir = await makeTempDir();
      const dstData = await makeTempDir();
      try {
        let hitAfterMoveOut = false;
        const { app, vaultService } = await createApp({
          vaultDir: dstDir,
          dataDir: dstData,
          clientDistDir: null,
          enableWatcher: false,
          __testHooks: {
            afterRestoreMoveOut: async () => {
              hitAfterMoveOut = true;
              await fs.mkdir(path.join(dstDir, 'S'), { recursive: true });
              await fs.writeFile(path.join(dstDir, 'S', 'Probe.md'), '---\ntitle: Probe\n---\nCONCURRENT_NEW\n', 'utf8');
            },
          },
        });
        await vaultService.createNote({ folder: 'D', title: 'Old', content: '---\ntitle: Old\n---\nBASE\n' });
        const srv = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
        try {
          const f = new FormData();
          f.append('backup', new Blob([zipBuf], { type: 'application/zip' }), 'full.zip');
          f.append('replaceAll', 'true');
          const res = await fetch(`http://127.0.0.1:${srv.address().port}/api/backup/restore`, { method: 'POST', body: f });
          const body = await res.json();
          assert.equal(hitAfterMoveOut, true, 'afterRestoreMoveOut hook must fire');
          assert.equal(res.status, 503);
          assert.equal(body.errorCode, 'restore_external_conflict');
          assert.match(await fs.readFile(path.join(dstDir, 'S', 'Probe.md'), 'utf8'), /CONCURRENT_NEW/);
          assert.match(await fs.readFile(path.join(body.externalChangesDir, 'S', 'Probe.md'), 'utf8'), /CONCURRENT_NEW/);
          assert.match(await fs.readFile(path.join(dstDir, 'D', 'Old.md'), 'utf8'), /BASE/);
          const lockedWrite = await fetch(`http://127.0.0.1:${srv.address().port}/api/notes`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ title: 'Blocked', folder: 'D', content: 'X' }),
          });
          assert.equal(lockedWrite.status, 503);
        } finally {
          await new Promise((r) => srv.close(r));
        }
      } finally {
        await fs.rm(dstDir, { recursive: true, force: true });
        await fs.rm(dstData, { recursive: true, force: true });
      }
    }

    // 1C: after_vault_copy modifies Probe.md + adds Extra.md without throwing -> 200 and both survive
    {
      const dstDir = await makeTempDir();
      const dstData = await makeTempDir();
      try {
        let hitStage = false;
        const { app, vaultService } = await createApp({
          vaultDir: dstDir,
          dataDir: dstData,
          clientDistDir: null,
          enableWatcher: false,
          __testHooks: {
            onRestoreStage: async (stage) => {
              if (stage === 'after_vault_copy') {
                hitStage = true;
                await fs.writeFile(path.join(dstDir, 'S', 'Probe.md'), '---\ntitle: Probe\n---\nEDITED\n', 'utf8');
                await fs.writeFile(path.join(dstDir, 'S', 'Extra.md'), '---\ntitle: Extra\n---\nEXTRA\n', 'utf8');
              }
            },
          },
        });
        await vaultService.createNote({ folder: 'D', title: 'Old', content: '---\ntitle: Old\n---\nBASE\n' });
        const srv = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
        try {
          const f = new FormData();
          f.append('backup', new Blob([zipBuf], { type: 'application/zip' }), 'full.zip');
          f.append('replaceAll', 'true');
          const res = await fetch(`http://127.0.0.1:${srv.address().port}/api/backup/restore`, { method: 'POST', body: f });
          assert.equal(hitStage, true);
          assert.equal(res.status, 200);
          assert.match(await fs.readFile(path.join(dstDir, 'S', 'Probe.md'), 'utf8'), /EDITED/);
          assert.match(await fs.readFile(path.join(dstDir, 'S', 'Extra.md'), 'utf8'), /EXTRA/);
        } finally {
          await new Promise((r) => srv.close(r));
        }
      } finally {
        await fs.rm(dstDir, { recursive: true, force: true });
        await fs.rm(dstData, { recursive: true, force: true });
      }
    }
  } finally {
    await fs.rm(srcDir, { recursive: true, force: true });
    await fs.rm(srcData, { recursive: true, force: true });
  }
});

test('Round-11 P0-2: work file save uses detach-verify-exclusive-publish and handles publish/compensation collisions', async () => {
  const dir = await makeTempDir();
  const dataDir = await makeTempDir();
  const origLink = fs.link.bind(fs);
  const origRename = fs.rename.bind(fs);
  const atomicReplace = async (target, content) => {
    const tmp = `${target}.ext-${Date.now()}-${Math.random().toString(36).slice(2, 5)}.tmp`;
    await fs.writeFile(tmp, content, 'utf8');
    await origRename(tmp, target);
  };
  try {
    let hookMode = 'none';
    let stageHit = 0;
    let publishHit = 0;
    const { app, vaultService } = await createApp({
      vaultDir: dir,
      dataDir,
      clientDistDir: null,
      enableWatcher: false,
      __testHooks: {
        beforeWorkFileStage: async ({ absPath }) => {
          if (hookMode === 'pre-stage-replace' || hookMode === 'comp-collision') {
            stageHit += 1;
            await atomicReplace(absPath, 'EXTERNAL_BEFORE_STAGE');
          }
        },
        beforeWorkFilePublish: async ({ absPath }) => {
          if (hookMode === 'publish-occupied') {
            publishHit += 1;
            await fs.writeFile(absPath, 'EXTERNAL_AT_PUBLISH', 'utf8');
          }
        },
      },
    });
    const w = await vaultService.createTextFile({ folder: 'Docs', fileName: 'W.txt', content: 'BASE' });
    const absW = path.join(dir, 'Docs', 'W.txt');
    const srv = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    try {
      const base = `http://127.0.0.1:${srv.address().port}`;

      // 2A: External atomic replace right before staging W.txt -> 409, EXTERNAL preserved
      let loaded = await (await fetch(`${base}/api/files/text?id=${encodeURIComponent(w.id)}`)).json();
      hookMode = 'pre-stage-replace';
      const r1 = await fetch(`${base}/api/files/text`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: w.id, content: 'DRAFT', expectedHash: loaded.rawHash, expectedFileToken: loaded.fileToken }),
      });
      hookMode = 'none';
      const b1 = await r1.json();
      assert.equal(stageHit, 1, 'beforeWorkFileStage must fire');
      assert.equal(r1.status, 409);
      assert.equal(b1.diskContent, 'EXTERNAL_BEFORE_STAGE');
      assert.equal(await fs.readFile(absW, 'utf8'), 'EXTERNAL_BEFORE_STAGE');

      // 2B: External new file created at W.txt right before exclusive publish fs.link -> 409, EXTERNAL untouched, BASE rescued
      loaded = await (await fetch(`${base}/api/files/text?id=${encodeURIComponent(w.id)}`)).json();
      hookMode = 'publish-occupied';
      const r2 = await fetch(`${base}/api/files/text`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: w.id, content: 'DRAFT2', expectedHash: loaded.rawHash, expectedFileToken: loaded.fileToken }),
      });
      hookMode = 'none';
      const b2 = await r2.json();
      assert.equal(publishHit, 1, 'beforeWorkFilePublish must fire');
      assert.equal(r2.status, 409);
      assert.equal(await fs.readFile(absW, 'utf8'), 'EXTERNAL_AT_PUBLISH');
      assert.ok(b2.rescuePath, 'Detached previous object must be rescued to data/rescue');
      assert.equal(await fs.readFile(b2.rescuePath, 'utf8'), 'EXTERNAL_BEFORE_STAGE');

      // 2C: Compensation collision: W.txt replaced with EXTERNAL_BEFORE_STAGE before stage, then THIRD created before restore link!
      loaded = await (await fetch(`${base}/api/files/text?id=${encodeURIComponent(w.id)}`)).json();
      hookMode = 'comp-collision';
      let compHit = 0;
      fs.link = async (src, dst) => {
        if (compHit === 0 && typeof src === 'string' && /\.wsold-/.test(path.basename(src)) && dst === absW) {
          compHit += 1;
          await fs.writeFile(absW, 'THIRD_INTRUDER', 'utf8');
        }
        return origLink(src, dst);
      };
      const r3 = await fetch(`${base}/api/files/text`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: w.id, content: 'DRAFT3', expectedHash: loaded.rawHash, expectedFileToken: loaded.fileToken }),
      });
      fs.link = origLink;
      hookMode = 'none';
      const b3 = await r3.json();
      assert.equal(stageHit, 2);
      assert.equal(compHit, 1, 'Compensation collision injection must fire');
      assert.equal(r3.status, 409);
      assert.equal(await fs.readFile(absW, 'utf8'), 'THIRD_INTRUDER');
      assert.ok(b3.rescuePath);
      assert.equal(await fs.readFile(b3.rescuePath, 'utf8'), 'EXTERNAL_BEFORE_STAGE');

      // 2D: Two concurrent saves with identical expectedHash -> exactly one 200 and one 409
      loaded = await (await fetch(`${base}/api/files/text?id=${encodeURIComponent(w.id)}`)).json();
      const [c1, c2] = await Promise.all([
        fetch(`${base}/api/files/text`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: w.id, content: 'WIN_A', expectedHash: loaded.rawHash, expectedFileToken: loaded.fileToken }),
        }),
        fetch(`${base}/api/files/text`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: w.id, content: 'WIN_B', expectedHash: loaded.rawHash, expectedFileToken: loaded.fileToken }),
        }),
      ]);
      assert.deepEqual([c1.status, c2.status].sort((a, b) => a - b), [200, 409]);
    } finally {
      fs.link = origLink;
      fs.rename = origRename;
      await new Promise((r) => srv.close(r));
    }
  } finally {
    fs.link = origLink;
    fs.rename = origRename;
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('Round-11 P0-3: staging read failure compensates or rescues; Draft.tmp and staged originals survive inspect/backup/restart', async () => {
  const srcDir = await makeTempDir();
  const srcData = await makeTempDir();
  const dir = await makeTempDir();
  const dataDir = await makeTempDir();
  const origReadFile = fs.readFile.bind(fs);
  const origRename = fs.rename.bind(fs);
  try {
    const sv = new VaultService(srcDir, { dataDir: srcData });
    await sv.createNote({ folder: 'S', title: 'Incoming', content: '---\ntitle: Incoming\n---\nINCOMING\n' });
    const zipBuf = await exportFullBackupZipFrom(srcDir, srcData);

    const { app, vaultService } = await createApp({ vaultDir: dir, dataDir, clientDistDir: null, enableWatcher: false });
    const srv = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    try {
      const base = `http://127.0.0.1:${srv.address().port}`;

      // 3A: Err.txt rename staging read failure -> restored back to Err.txt!
      const f1 = await vaultService.createTextFile({ folder: '', fileName: 'Err.txt', content: 'ORIGINAL' });
      let hitTxt = 0;
      fs.readFile = async (p, ...rest) => {
        if (hitTxt === 0 && typeof p === 'string' && /\.fcase-/.test(path.basename(p))) {
          hitTxt += 1;
          throw new Error('simulated fcase read fail');
        }
        return origReadFile(p, ...rest);
      };
      const rTxt = await fetch(`${base}/api/files/rename`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: f1.id, newName: 'Other.txt' }),
      });
      fs.readFile = origReadFile;
      assert.equal(hitTxt, 1);
      assert.equal(rTxt.status, 400);
      assert.equal(await fs.readFile(path.join(dir, 'Err.txt'), 'utf8'), 'ORIGINAL');

      // 3B: Err.txt rename staging read failure + occupied source + rescue rename failure (secondary failure!)
      // -> staged .fcase-* stays intact, inspect sees targetNonEmpty=true, replaceAll creates safety snapshot containing .fcase-*!
      let hitTxt2 = 0;
      let hitRescueFail = 0;
      fs.readFile = async (p, ...rest) => {
        if (hitTxt2 === 0 && typeof p === 'string' && /\.fcase-/.test(path.basename(p))) {
          hitTxt2 += 1;
          await fs.writeFile(path.join(dir, 'Err.txt'), 'OCCUPIER', 'utf8');
          throw new Error('simulated fcase read fail 2');
        }
        return origReadFile(p, ...rest);
      };
      fs.rename = async (src, dst) => {
        if (hitRescueFail === 0 && typeof dst === 'string' && dst.includes(`${path.sep}rescue${path.sep}`)) {
          hitRescueFail += 1;
          throw new Error('simulated rescue rename fail');
        }
        return origRename(src, dst);
      };
      const rTxt2 = await fetch(`${base}/api/files/rename`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: f1.id, newName: 'Other2.txt' }),
      });
      fs.readFile = origReadFile;
      fs.rename = origRename;
      const bTxt2 = await rTxt2.json();
      assert.equal(hitTxt2, 1);
      assert.equal(hitRescueFail, 1);
      assert.ok(bTxt2.stagedPath);
      assert.equal(await fs.readFile(bTxt2.stagedPath, 'utf8'), 'ORIGINAL');

      // Remove OCCUPIER so ONLY the residual .fcase-* original remains in vault!
      await fs.unlink(path.join(dir, 'Err.txt'));
      await vaultService.rebuildIndex();
      const inspForm = new FormData();
      inspForm.append('backup', new Blob([zipBuf], { type: 'application/zip' }), 'full.zip');
      const insp = await (await fetch(`${base}/api/backup/inspect`, { method: 'POST', body: inspForm })).json();
      assert.equal(insp.targetNonEmpty, true, 'Residual staged original must make library non-empty');
      assert.equal(insp.targetSummary.existingStagedOriginals, 1);

      const rstForm = new FormData();
      rstForm.append('backup', new Blob([zipBuf], { type: 'application/zip' }), 'full.zip');
      rstForm.append('replaceAll', 'true');
      const rstRes = await fetch(`${base}/api/backup/restore`, { method: 'POST', body: rstForm });
      const rstBody = await rstRes.json();
      assert.equal(rstRes.status, 200);
      assert.ok(rstBody.safetyBackupDir, 'replaceAll with only residual .fcase-* MUST create safetyBackupDir');
      const snapStaged = path.join(rstBody.safetyBackupDir, 'vault', path.basename(bTxt2.stagedPath));
      assert.equal(await fs.readFile(snapStaged, 'utf8'), 'ORIGINAL');

      // 3C: Err.md soft-delete staging read failure -> restored back to Err.md; when occupied, rescued to data/rescue!
      const errNote = await vaultService.createNote({ folder: '', title: 'Err', content: '---\ntitle: Err\n---\nORIGINAL_MD\n' });
      let hitMd = 0;
      fs.readFile = async (p, ...rest) => {
        if (hitMd === 0 && typeof p === 'string' && /\.tstage-/.test(path.basename(p))) {
          hitMd += 1;
          await fs.writeFile(path.join(dir, 'Err.md'), '---\ntitle: Err\n---\nEXTERNAL_OCCUPIER\n', 'utf8');
          throw new Error('simulated tstage read fail');
        }
        return origReadFile(p, ...rest);
      };
      const delRes = await fetch(`${base}/api/notes?id=${encodeURIComponent(errNote.id)}`, { method: 'DELETE' });
      fs.readFile = origReadFile;
      const delBody = await delRes.json();
      assert.equal(hitMd, 1);
      assert.equal(delRes.status, 400);
      assert.match(await fs.readFile(path.join(dir, 'Err.md'), 'utf8'), /EXTERNAL_OCCUPIER/);
      assert.ok(delBody.rescuePath);
      assert.match(await fs.readFile(delBody.rescuePath, 'utf8'), /ORIGINAL_MD/);
      const meta = JSON.parse(await fs.readFile(`${delBody.rescuePath}.meta.json`, 'utf8'));
      assert.equal(meta.originalRelPath, 'Err.md');

      // 3D: User Draft.tmp survives inspect, export, rollback, and restart!
      const tmpDir = await makeTempDir();
      const tmpData = await makeTempDir();
      try {
        const { app: appT, vaultService: vsT } = await createApp({
          vaultDir: tmpDir,
          dataDir: tmpData,
          clientDistDir: null,
          enableWatcher: false,
          __testHooks: {
            onRestoreStage: async (stage) => {
              if (stage === 'after_vault_copy') {
                await fs.writeFile(path.join(tmpDir, 'MidDraft.tmp'), 'MID_USER_TMP', 'utf8');
                throw new Error('simulated fail after Draft.tmp');
              }
            },
          },
        });
        await fs.writeFile(path.join(tmpDir, 'Draft.tmp'), 'USER_DRAFT_TMP', 'utf8');
        await vsT.rebuildIndex();
        const srvT = await new Promise((r) => { const s = appT.listen(0, '127.0.0.1', () => r(s)); });
        try {
          const baseT = `http://127.0.0.1:${srvT.address().port}`;
          const inspT = new FormData();
          inspT.append('backup', new Blob([zipBuf], { type: 'application/zip' }), 'full.zip');
          const inspBody = await (await fetch(`${baseT}/api/backup/inspect`, { method: 'POST', body: inspT })).json();
          assert.equal(inspBody.targetNonEmpty, true);
          assert.equal(inspBody.targetSummary.existingFiles, 1);

          const expZip = await (await fetch(`${baseT}/api/export/full-backup`)).arrayBuffer();
          assert.ok(Buffer.from(expZip).includes(Buffer.from('Draft.tmp')));

          const rstT = new FormData();
          rstT.append('backup', new Blob([zipBuf], { type: 'application/zip' }), 'full.zip');
          rstT.append('replaceAll', 'true');
          const rstTRes = await fetch(`${baseT}/api/backup/restore`, { method: 'POST', body: rstT });
          const rstTBody = await rstTRes.json();
          assert.equal(rstTRes.status, 503);
          assert.equal(await fs.readFile(path.join(tmpDir, 'Draft.tmp'), 'utf8'), 'USER_DRAFT_TMP');
          assert.equal(await fs.readFile(path.join(rstTBody.externalChangesDir, 'MidDraft.tmp'), 'utf8'), 'MID_USER_TMP');
        } finally {
          await new Promise((r) => srvT.close(r));
        }

        // Restart check: Draft.tmp still indexed
        const restarted = new VaultService(tmpDir, { dataDir: tmpData });
        await restarted.rebuildIndex();
        assert.ok(restarted.getFile('Draft.tmp'));
      } finally {
        await fs.rm(tmpDir, { recursive: true, force: true });
        await fs.rm(tmpData, { recursive: true, force: true });
      }
    } finally {
      fs.readFile = origReadFile;
      fs.rename = origRename;
      await new Promise((r) => srv.close(r));
    }
  } finally {
    fs.readFile = origReadFile;
    fs.rename = origRename;
    await fs.rm(srcDir, { recursive: true, force: true });
    await fs.rm(srcData, { recursive: true, force: true });
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('Round-11 P1-2: swapped/rotated indexed paths reject stale docToken and fileToken (incl. restart), normal atomic save allowed', async () => {
  const dir = await makeTempDir();
  const dataDir = await makeTempDir();
  const atomicReplace = async (target, content) => {
    const tmp = `${target}.atom-${Date.now()}.tmp`;
    await fs.writeFile(tmp, content, 'utf8');
    await fs.rename(tmp, target);
  };
  try {
    const { app, vaultService } = await createApp({ vaultDir: dir, dataDir, clientDistDir: null, enableWatcher: false });
    const z = await vaultService.createNote({ folder: 'R11', title: 'Z', content: '---\ntitle: Z\n---\nOLD_Z\n' });
    const b = await vaultService.createNote({ folder: 'R11', title: 'B', content: '---\ntitle: B\n---\nOTHER_B\n' });
    const srv = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    try {
      const base = `http://127.0.0.1:${srv.address().port}`;
      const zPath = path.join(dir, 'R11', 'Z.md');
      const bPath = path.join(dir, 'R11', 'B.md');
      const mid = path.join(dir, 'R11', 'mid.swap.tmp');
      await fs.rename(zPath, mid);
      await fs.rename(bPath, zPath);
      await fs.rename(mid, bPath);

      // Both stale tokens (Z and B) rejected with 409 BEFORE rebuildIndex!
      const rZ = await fetch(`${base}/api/notes/metadata`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: z.id, patch: { pinned: true }, expectedFields: { pinned: '__MISSING__' }, expectedDocToken: z.docToken }),
      });
      assert.equal(rZ.status, 409);
      assert.equal((await rZ.json()).errorCode, 'doc_identity_changed');

      const rB = await fetch(`${base}/api/notes/metadata`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: b.id, patch: { pinned: true }, expectedFields: { pinned: '__MISSING__' }, expectedDocToken: b.docToken }),
      });
      assert.equal(rB.status, 409);
      assert.equal((await rB.json()).errorCode, 'doc_identity_changed');
      assert.doesNotMatch(await fs.readFile(zPath, 'utf8'), /pinned/);
      assert.doesNotMatch(await fs.readFile(bPath, 'utf8'), /pinned/);

      // Normal atomic save on a third note keeps its docToken valid!
      const n = await vaultService.createNote({ folder: 'R11', title: 'Norm', content: '---\ntitle: Norm\n---\nNORM_1\n' });
      await atomicReplace(path.join(dir, 'R11', 'Norm.md'), '---\ntitle: Norm\n---\nNORM_2\n');
      const rNorm = await fetch(`${base}/api/notes/metadata`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: n.id, patch: { pinned: true }, expectedFields: { pinned: '__MISSING__' }, expectedDocToken: n.docToken }),
      });
      assert.equal(rNorm.status, 200);

      // 3-way rotation A -> B -> C -> A
      const a3 = await vaultService.createNote({ folder: 'R11Rot', title: 'A', content: '---\ntitle: A\n---\nBODY_A\n' });
      const b3 = await vaultService.createNote({ folder: 'R11Rot', title: 'B', content: '---\ntitle: B\n---\nBODY_B\n' });
      const c3 = await vaultService.createNote({ folder: 'R11Rot', title: 'C', content: '---\ntitle: C\n---\nBODY_C\n' });
      const pA = path.join(dir, 'R11Rot', 'A.md');
      const pB = path.join(dir, 'R11Rot', 'B.md');
      const pC = path.join(dir, 'R11Rot', 'C.md');
      const m3 = path.join(dir, 'R11Rot', 'mid3.tmp');
      await fs.rename(pA, m3);
      await fs.rename(pC, pA);
      await fs.rename(pB, pC);
      await fs.rename(m3, pB);
      for (const item of [a3, b3, c3]) {
        const rr = await fetch(`${base}/api/notes/metadata`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: item.id, patch: { pinned: true }, expectedFields: { pinned: '__MISSING__' }, expectedDocToken: item.docToken }),
        });
        assert.equal(rr.status, 409, `Rotated ${item.id} stale token must be 409`);
      }

      // Indexed work-file swap W1 <-> W2 rejected with 409
      const w1 = await vaultService.createTextFile({ folder: 'R11W', fileName: 'W1.txt', content: 'CONT_W1' });
      const w2 = await vaultService.createTextFile({ folder: 'R11W', fileName: 'W2.txt', content: 'CONT_W2' });
      const lw1 = await (await fetch(`${base}/api/files/text?id=${encodeURIComponent(w1.id)}`)).json();
      const pw1 = path.join(dir, 'R11W', 'W1.txt');
      const pw2 = path.join(dir, 'R11W', 'W2.txt');
      const mw = path.join(dir, 'R11W', 'midw.tmp');
      await fs.rename(pw1, mw);
      await fs.rename(pw2, pw1);
      await fs.rename(mw, pw2);
      const rw1 = await fetch(`${base}/api/files/text`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: w1.id, content: 'STALE', expectedHash: lw1.rawHash, expectedFileToken: lw1.fileToken }),
      });
      assert.equal(rw1.status, 409);
      assert.equal((await rw1.json()).errorCode, 'file_identity_changed');
      assert.equal(await fs.readFile(pw1, 'utf8'), 'CONT_W2');
      assert.equal(await fs.readFile(pw2, 'utf8'), 'CONT_W1');

      // Swap while server stopped -> restart detects swap via persisted metaByPath!
      const s1 = await vaultService.createNote({ folder: 'R11S', title: 'S1', content: '---\ntitle: S1\n---\nSLEEP_1\n' });
      const s2 = await vaultService.createNote({ folder: 'R11S', title: 'S2', content: '---\ntitle: S2\n---\nSLEEP_2\n' });
      await vaultService.rebuildIndex();
      const ps1 = path.join(dir, 'R11S', 'S1.md');
      const ps2 = path.join(dir, 'R11S', 'S2.md');
      const ms = path.join(dir, 'R11S', 'mids.tmp');
      await fs.rename(ps1, ms);
      await fs.rename(ps2, ps1);
      await fs.rename(ms, ps2);

      const { app: app2 } = await createApp({ vaultDir: dir, dataDir, clientDistDir: null, enableWatcher: false });
      const srv2 = await new Promise((r) => { const s = app2.listen(0, '127.0.0.1', () => r(s)); });
      try {
        const base2 = `http://127.0.0.1:${srv2.address().port}`;
        const rRest = await fetch(`${base2}/api/notes/metadata`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: s1.id, patch: { pinned: true }, expectedFields: { pinned: '__MISSING__' }, expectedDocToken: s1.docToken }),
        });
        assert.equal(rRest.status, 409);
        assert.equal((await rRest.json()).errorCode, 'doc_identity_changed');
        const freshS1 = await (await fetch(`${base2}/api/notes/get?id=${encodeURIComponent(s1.id)}`)).json();
        const rFresh = await fetch(`${base2}/api/notes/metadata`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: s1.id, patch: { pinned: true }, expectedFields: { pinned: '__MISSING__' }, expectedDocToken: freshS1.docToken }),
        });
        assert.equal(rFresh.status, 200);
      } finally {
        await new Promise((r) => srv2.close(r));
      }
    } finally {
      await new Promise((r) => srv.close(r));
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});
