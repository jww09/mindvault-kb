import { createApp } from './app.js';
import { DEFAULT_PORT, DEFAULT_VAULT_DIR } from './config.js';

const { app, vaultService } = await createApp();

const server = app.listen(DEFAULT_PORT, '127.0.0.1', () => {
  console.log(`\n  [知屿 MindVault] 本地个人知识库已启动`);
  console.log(`  - 访问地址: http://127.0.0.1:${DEFAULT_PORT}`);
  console.log(`  - 笔记目录: ${DEFAULT_VAULT_DIR}`);
  console.log(`  - 已索引笔记: ${vaultService.notes.size} 篇\n`);
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\n  [提示] 端口 ${DEFAULT_PORT} 已被占用，知识库服务可能已在运行中：http://127.0.0.1:${DEFAULT_PORT}\n`);
    process.exit(0);
  }
  console.error('服务启动失败:', err);
  process.exit(1);
});

const shutdown = async () => {
  await vaultService.stopWatcher();
  server.close(() => process.exit(0));
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
