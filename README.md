# 知屿 · MindVault 个人知识库

一个完全本地优先、隐私可控的现代个人知识库应用。结合 **PARA 行动组织法** 与 **Zettelkasten 卡片盒笔记法**，所有笔记均以标准 `.md` 文件保存在本地 `vault/` 目录中，并支持双栏 Markdown 实时编辑、双向链接与知识图谱、秒级全文检索及可配置 AI 知识助手。

## 目录结构

- `vault/`：你的纯本地 Markdown 笔记库（支持直接用 Obsidian / VS Code / Git 同步）
  - `00-Inbox-灵感收件箱/`
  - `01-Projects-当前项目/`
  - `02-Areas-长期领域/`
  - `03-Resources-知识资源/`
  - `04-Zettelkasten-永久卡片/`
  - `05-Daily-日记复盘/`
  - `06-Archives-归档库/`
  - `_templates/`：可复用笔记模板
  - `_assets/`：本地粘贴/上传的图片附件
- `data/`：本地个性化设置与 AI 配置（`settings.json`）
- `server/`：本地 Node.js + Express 索引、文件监听与 API 服务
- `client/`：React + TypeScript + Tailwind + CodeMirror 6 前端工作台

## 启动方式

### 方式一：一键启动（推荐）
直接双击根目录下的 `一键启动知识库.bat`，会自动启动本地服务并打开浏览器访问 `http://127.0.0.1:3456`。

### 方式二：命令行启动
```powershell
# 启动生产服务（访问 http://127.0.0.1:3456）
npm.cmd start

# 或开发模式（同时启动前后端热更新）
npm.cmd run dev
```

### 运行测试与构建
```powershell
npm.cmd test
npm.cmd run build
```
