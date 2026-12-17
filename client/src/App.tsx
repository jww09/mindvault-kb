import { useCallback, useEffect, useState } from 'react';
import { PanelLeftOpen } from 'lucide-react';
import type {
  AppSettings,
  EditorLayout,
  NoteDetail,
  ThemeMode,
  VaultOverview,
  ViewMode,
} from './types';
import { api } from './api';
import { LeftSidebar } from './components/LeftSidebar';
import { HomeDashboard } from './components/HomeDashboard';
import { NoteWorkspace } from './components/NoteWorkspace';
import { GraphView } from './components/GraphView';
import { AiVaultView } from './components/AiVaultView';
import { CommandPalette } from './components/CommandPalette';
import {
  CreateFolderModal,
  CreateNoteModal,
  ImportModal,
  RenameMoveModal,
  SettingsModal,
} from './components/Modals';

export default function App() {
  const [overview, setOverview] = useState<VaultOverview | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [systemDark, setSystemDark] = useState(() =>
    window.matchMedia('(prefers-color-scheme: dark)').matches
  );

  const [activeView, setActiveView] = useState<ViewMode>('dashboard');
  const [activeNote, setActiveNote] = useState<NoteDetail | null>(null);
  const [editorLayout, setEditorLayout] = useState<EditorLayout>('split');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [selectedTag, setSelectedTag] = useState<string | null>(null);

  // Modals
  const [commandOpen, setCommandOpen] = useState(false);
  const [createNoteState, setCreateNoteState] = useState<{
    open: boolean;
    folder?: string;
    templateId?: string;
  }>({ open: false });
  const [renameOpen, setRenameOpen] = useState(false);
  const [createFolderOpen, setCreateFolderOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2800);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Listen to system dark mode preference
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  const themeMode: ThemeMode = settings?.theme || 'system';
  const isDark = themeMode === 'dark' || (themeMode === 'system' && systemDark);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
  }, [isDark]);

  const refreshOverview = useCallback(async () => {
    const data = await api.getOverview();
    setOverview(data);
    return data;
  }, []);

  // Initial load & SSE subscription
  useEffect(() => {
    void (async () => {
      try {
        const [ov, st] = await Promise.all([api.getOverview(), api.getSettings()]);
        setOverview(ov);
        setSettings(st);
        document.title = st.kbName || '知屿 · MindVault';
      } catch (err) {
        showToast(err instanceof Error ? err.message : '加载知识库失败');
      }
    })();

    const unsubscribe = api.subscribeVaultEvents(() => {
      void refreshOverview();
      setActiveNote((curr) => {
        if (!curr) return null;
        void api
          .getNote(curr.id)
          .then((fresh) => setActiveNote(fresh))
          .catch(() => setActiveNote(null));
        return curr;
      });
    });
    return unsubscribe;
  }, [refreshOverview, showToast]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((o) => !o);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'e') {
        if (activeView === 'note') {
          e.preventDefault();
          setEditorLayout((prev) =>
            prev === 'split' ? 'read' : prev === 'read' ? 'edit' : 'split'
          );
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeView]);

  const openNoteById = useCallback(
    async (id: string) => {
      try {
        const detail = await api.getNote(id);
        setActiveNote(detail);
        setActiveView('note');
      } catch (err) {
        showToast(err instanceof Error ? err.message : '打开笔记失败');
      }
    },
    [showToast]
  );

  const handleOpenWikiLink = useCallback(
    async (target: string) => {
      const normalized = target.replace(/\\/g, '/').replace(/\.md$/i, '').toLowerCase();
      const notes = overview?.notes || [];
      const match = notes.find(
        (n) =>
          n.id.replace(/\.md$/i, '').toLowerCase() === normalized ||
          n.baseName.toLowerCase() === normalized ||
          n.title.toLowerCase() === normalized
      );

      if (match) {
        await openNoteById(match.id);
        return;
      }

      // Create missing note seamlessly
      const titleOnly = target.split('/').pop() || target;
      const folder = target.includes('/')
        ? target.split('/').slice(0, -1).join('/')
        : settings?.defaultFolder || '00-Inbox-灵感收件箱';
      try {
        const created = await api.createNote({
          folder,
          title: titleOnly,
          frontmatter: { type: 'permanent', status: 'seed' },
        });
        await refreshOverview();
        setActiveNote(created);
        setActiveView('note');
        showToast(`已创建并打开双链笔记：${created.title}`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : '创建双链笔记失败');
      }
    },
    [overview?.notes, openNoteById, refreshOverview, settings?.defaultFolder, showToast]
  );

  const handleOpenDailyNote = useCallback(async () => {
    try {
      const res = await api.ensureDailyNote();
      await refreshOverview();
      setActiveNote(res.note);
      setActiveView('note');
      if (res.created) showToast('已为你创建今日日记模板');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '打开今日日记失败');
    }
  }, [refreshOverview, showToast]);

  const handleQuickCapture = useCallback(
    async (text: string) => {
      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(
        now.getHours()
      )}:${pad(now.getMinutes())}`;
      const firstLine = text.split(/\r?\n/)[0].replace(/^#+\s*/, '').slice(0, 26);
      const title = firstLine || `闪念-${stamp.replace(/[: ]/g, '-')}`;

      const created = await api.createNote({
        folder: settings?.defaultFolder || '00-Inbox-灵感收件箱',
        title,
        content: `---\ntitle: "${title.replace(/"/g, '\\"')}"\ntype: fleeting\nstatus: seed\ntags:\n  - 闪念\ncreated: "${stamp.slice(0, 10)}"\nupdated: "${stamp.slice(0, 10)}"\n---\n\n# ${title}\n\n${text}\n`,
      });
      await refreshOverview();
      showToast(`已存入收件箱：${created.title}`);
    },
    [refreshOverview, settings?.defaultFolder, showToast]
  );

  const handleDeleteNote = useCallback(
    async (id: string) => {
      try {
        await api.deleteNote(id);
        await refreshOverview();
        setActiveNote(null);
        setActiveView('dashboard');
        showToast('笔记已删除');
      } catch (err) {
        showToast(err instanceof Error ? err.message : '删除失败');
      }
    },
    [refreshOverview, showToast]
  );

  const handleToggleTheme = useCallback(async () => {
    const nextTheme: ThemeMode = isDark ? 'light' : 'dark';
    try {
      const saved = await api.saveSettings({ theme: nextTheme });
      setSettings(saved);
    } catch {
      setSettings((prev) => (prev ? { ...prev, theme: nextTheme } : prev));
    }
  }, [isDark]);

  const kbName = settings?.kbName || '知屿 · MindVault';
  const kbSubtitle = settings?.kbSubtitle || '你的本地个人第二大脑';

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-[var(--bg-app)] text-[var(--text-primary)]">
      {/* Left Navigation Sidebar */}
      {!sidebarCollapsed && (
        <LeftSidebar
          overview={overview}
          kbName={kbName}
          activeView={activeView}
          activeNoteId={activeNote?.id || null}
          selectedTag={selectedTag}
          theme={themeMode}
          isDark={isDark}
          onChangeView={setActiveView}
          onSelectNote={(id) => void openNoteById(id)}
          onSelectTag={(tag) => setSelectedTag(tag)}
          onOpenCommandPalette={() => setCommandOpen(true)}
          onOpenCreateNote={(folder) =>
            setCreateNoteState({
              open: true,
              folder: folder || settings?.defaultFolder || '00-Inbox-灵感收件箱',
            })
          }
          onOpenCreateFolder={() => setCreateFolderOpen(true)}
          onOpenDailyNote={() => void handleOpenDailyNote()}
          onOpenImport={() => setImportOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
          onToggleTheme={() => void handleToggleTheme()}
          onCollapse={() => setSidebarCollapsed(true)}
        />
      )}

      {/* Main Content Workspace */}
      <main className="relative flex-1 min-w-0 h-full overflow-hidden">
        {sidebarCollapsed && (
          <button
            type="button"
            onClick={() => setSidebarCollapsed(false)}
            title="展开侧边栏"
            className="fixed left-3 bottom-3 z-30 p-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-md hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <PanelLeftOpen className="w-4 h-4" />
          </button>
        )}

        {activeView === 'dashboard' && (
          <HomeDashboard
            overview={overview}
            kbName={kbName}
            kbSubtitle={kbSubtitle}
            onQuickCapture={handleQuickCapture}
            onSelectNote={(id) => void openNoteById(id)}
            onOpenCreateNote={(folder, templateId) =>
              setCreateNoteState({
                open: true,
                folder: folder || settings?.defaultFolder || '00-Inbox-灵感收件箱',
                templateId,
              })
            }
            onOpenDailyNote={() => void handleOpenDailyNote()}
            onChangeView={setActiveView}
            onRefreshOverview={() => void refreshOverview()}
          />
        )}

        {activeView === 'note' && activeNote && (
          <NoteWorkspace
            note={activeNote}
            notes={overview?.notes || []}
            isDark={isDark}
            layout={editorLayout}
            onChangeLayout={setEditorLayout}
            onNoteUpdated={(updated) => {
              setActiveNote(updated);
              void refreshOverview();
            }}
            onOpenNote={(id) => void openNoteById(id)}
            onOpenWikiLink={(target) => void handleOpenWikiLink(target)}
            onSelectTag={(tag) => {
              setSelectedTag(tag);
              setSidebarCollapsed(false);
            }}
            onOpenRenameModal={() => setRenameOpen(true)}
            onDeleteNote={(id) => void handleDeleteNote(id)}
            onToast={showToast}
          />
        )}

        {activeView === 'graph' && (
          <GraphView
            isDark={isDark}
            onOpenNote={(id) => void openNoteById(id)}
            onCreateMissingNote={(title) => void handleOpenWikiLink(title)}
          />
        )}

        {activeView === 'ai' && (
          <AiVaultView
            isDark={isDark}
            notes={overview?.notes || []}
            settings={settings}
            onOpenNote={(id) => void openNoteById(id)}
            onOpenWikiLink={(target) => void handleOpenWikiLink(target)}
            onSelectTag={(tag) => {
              setSelectedTag(tag);
              setSidebarCollapsed(false);
            }}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        )}
      </main>

      {/* Modals & Command Palette */}
      <CommandPalette
        open={commandOpen}
        isDark={isDark}
        onClose={() => setCommandOpen(false)}
        onSelectNote={(id) => void openNoteById(id)}
        onChangeView={setActiveView}
        onOpenCreateNote={() =>
          setCreateNoteState({
            open: true,
            folder: settings?.defaultFolder || '00-Inbox-灵感收件箱',
          })
        }
        onOpenDailyNote={() => void handleOpenDailyNote()}
        onToggleTheme={() => void handleToggleTheme()}
      />

      <CreateNoteModal
        open={createNoteState.open}
        folders={overview?.folders || []}
        templates={overview?.templates || []}
        defaultFolder={createNoteState.folder || '00-Inbox-灵感收件箱'}
        defaultTemplateId={createNoteState.templateId}
        onClose={() => setCreateNoteState({ open: false })}
        onCreated={(created) => {
          void refreshOverview();
          setActiveNote(created);
          setActiveView('note');
          showToast(`已创建笔记：${created.title}`);
        }}
      />

      <RenameMoveModal
        open={renameOpen}
        note={activeNote}
        folders={overview?.folders || []}
        onClose={() => setRenameOpen(false)}
        onRenamed={(updated, updatedLinksCount) => {
          setActiveNote(updated);
          void refreshOverview();
          showToast(
            updatedLinksCount > 0
              ? `已更新名称/目录，并同步修复 ${updatedLinksCount} 处双向链接`
              : '笔记名称与目录已更新'
          );
        }}
      />

      <CreateFolderModal
        open={createFolderOpen}
        onClose={() => setCreateFolderOpen(false)}
        onCreated={() => {
          void refreshOverview();
          showToast('文件夹已创建');
        }}
      />

      <ImportModal
        open={importOpen}
        folders={overview?.folders || []}
        onClose={() => setImportOpen(false)}
        onImported={(count) => {
          void refreshOverview();
          showToast(`成功导入 ${count} 篇 Markdown 笔记`);
        }}
      />

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        onClose={() => setSettingsOpen(false)}
        onSaved={(next) => {
          setSettings(next);
          document.title = next.kbName || '知屿 · MindVault';
          showToast('设置已保存');
        }}
      />

      {/* Toast Notification */}
      {toast && (
        <div className="fixed right-5 bottom-5 z-50 px-4 py-2.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-xs font-medium text-[var(--text-primary)] shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
}
