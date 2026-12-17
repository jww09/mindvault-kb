import { createApp } from './app.js';
import { DEFAULT_PORT, DEFAULT_VAULT_DIR } from './config.js';

const { app, vaultService } = await createApp();

const server = app.listen(DEFAULT_PORT, '127.0.0.1', () => {
  console.log(`\n  [知屿 MindVault] 本地个人知识库已启动`);
  console.log(`  - 访问地址: http://127.0.0.1:${DEFAULT_PORT}`);
  console.log(`  - 笔记目录: ${DEFAULT_VAULT_DIR}`);
  console.log(`  - 已索引笔记: ${vaultService.notes.size} 篇\n`);
});

const shutdown = async () => {
  await vaultService.stopWatcher();
  server.close(() => process.exit(0));
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
