---
title: Markdown与双链语法速查手册
type: resource
status: evergreen
tags:
  - Markdown
  - 效率工具
  - 速查
created: '2026-12-17'
updated: '2026-12-17'
---

# Markdown 与双链语法速查手册

这份文档展示当前知识库编辑器与阅读器支持的所有富文本排版能力。

## 1. 双向链接与标签

- 直接链接笔记：`[[费曼学习法]]` -> [[费曼学习法]]
- 带别名链接：`[[卡片盒笔记法核心原则|Zettelkasten 核心原则]]` -> [[卡片盒笔记法核心原则|Zettelkasten 核心原则]]
- 行内标签：在正文中写 `#知识管理` 或 `#效率` 也会自动被标签索引识别！

## 2. Callout 提示块

> [!NOTE] 笔记提示
> 适合记录背景说明或补充概念。

> [!TIP] 实用技巧
> 直接把截图粘贴（`Ctrl + V`）或拖拽到编辑区，图片会自动保存在本地 `vault/_assets/` 目录中！

> [!WARNING] 注意事项
> 重命名笔记时，系统会自动更新其他笔记中指向它的 `[[双链]]`，保持引用不断裂。

## 3. 代码块高亮

```typescript
interface KnowledgeNote {
  id: string;
  title: string;
  tags: string[];
  links: string[];
}

export function connectIdeas(a: KnowledgeNote, b: KnowledgeNote) {
  return `${a.title} <--> ${b.title}`;
}
```

## 4. 数学公式（KaTeX）

行内公式：质能方程 $E = mc^2$ ，信息熵公式 $H(X) = -\sum_{i=1}^{n} P(x_i) \log_2 P(x_i)$。

块级公式（例如正态分布概率密度）：

$$
f(x) = \frac{1}{\sigma\sqrt{2\pi}} \exp\left(-\frac{(x - \mu)^2}{2\sigma^2}\right)
$$

## 5. Mermaid 图表

```mermaid
graph TD
    Inbox[00-Inbox 灵感收集] --> Filter{加工提炼}
    Filter -->|原子概念| Card[04-Zettelkasten 永久卡片]
    Filter -->|有截止期| Project[01-Projects 项目]
    Card --> Graph((双向链接知识图谱))
    Project --> Archive[06-Archives 归档]
```

## 6. 交互式任务清单

你可以在阅读模式下直接点击复选框完成任务，系统会自动回写 `.md` 文件：

- [x] 支持 GitHub Flavored Markdown 表格与任务列表
- [ ] 尝试在右侧点击本复选框并观察自动保存
