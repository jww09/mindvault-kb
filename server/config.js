import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const ROOT_DIR = path.resolve(__dirname, '..');
export const DEFAULT_VAULT_DIR = path.join(ROOT_DIR, 'vault');
export const DEFAULT_DATA_DIR = path.join(ROOT_DIR, 'data');
export const CLIENT_DIST_DIR = path.join(ROOT_DIR, 'client', 'dist');
export const DEFAULT_PORT = Number(process.env.PORT || 3456);

export const DEFAULT_SETTINGS = {
  kbName: '伟大航路 · 航海志',
  kbSubtitle: '记录项目攻坚 · 悬赏问题排障 · 霸气技能沉淀',
  captainName: '草帽船长',
  captainAvatar: 'luffy',
  aiAvatar: 'robin',
  theme: 'system', // 'light' | 'dark' | 'system'
  defaultFolder: '00-Inbox-灵感收件箱',
  dailyFolder: '05-Daily-日记复盘',
  dailyTemplate: '_templates/06-每日复盘.md',
  customSpaces: [], // Array<{ id, name, icon, color, folders: string[] }>
  dismissedConflicts: {}, // Record<noteId, { currentType: string; folder: string; dismissedAt: string }>
  ai: {
    enabled: true,
    providerName: 'OpenAI 兼容接口',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    apiKey: '',
    temperature: 0.4,
    systemPrompt:
      '你是用户的工作项目与个人技能知识库 AI 副船长。请严格基于提供的本地笔记上下文进行准确回答、排查分析与总结，并在引用某篇笔记时使用 [[笔记标题]] 格式标注出处。如果笔记库中没有相关信息，请诚实说明。',
  },
};

export const PORTABLE_SETTINGS_FIELDS = [
  'kbName',
  'kbSubtitle',
  'captainName',
  'captainAvatar',
  'aiAvatar',
  'theme',
  'defaultFolder',
  'dailyFolder',
  'dailyTemplate',
  'customSpaces',
  'dismissedConflicts',
];

export function toPortableSettings(settings) {
  const portable = {};
  for (const key of PORTABLE_SETTINGS_FIELDS) {
    if (settings && settings[key] !== undefined) {
      portable[key] = settings[key];
    }
  }
  return portable;
}

export function createSettingsStore(dataDir = DEFAULT_DATA_DIR) {
  const settingsFile = path.join(dataDir, 'settings.json');

  async function loadSettings() {
    try {
      const raw = await fs.readFile(settingsFile, 'utf8');
      const parsed = JSON.parse(raw);
      return {
        ...DEFAULT_SETTINGS,
        ...parsed,
        ai: {
          ...DEFAULT_SETTINGS.ai,
          ...(parsed.ai || {}),
        },
      };
    } catch {
      return structuredClone(DEFAULT_SETTINGS);
    }
  }

  async function saveSettings(patch) {
    const current = await loadSettings();
    const nextAi = {
      ...current.ai,
      ...(patch.ai || {}),
    };
    // Preserve existing API key if UI sends masked placeholder or undefined
    if (patch.ai && (patch.ai.apiKey === undefined || patch.ai.apiKey === '••••••••')) {
      nextAi.apiKey = current.ai.apiKey;
    }

    const merged = {
      ...current,
      ...patch,
      ai: nextAi,
    };

    await fs.mkdir(dataDir, { recursive: true });
    await fs.writeFile(settingsFile, JSON.stringify(merged, null, 2), 'utf8');
    return merged;
  }

  function toClientSettings(settings) {
    const hasApiKey = Boolean(settings.ai?.apiKey && settings.ai.apiKey.trim().length > 0);
    return {
      ...settings,
      ai: {
        ...settings.ai,
        apiKey: '',
        hasApiKey,
        apiKeyPreview: hasApiKey
          ? `${settings.ai.apiKey.slice(0, 4)}...${settings.ai.apiKey.slice(-4)}`
          : '',
      },
    };
  }

  return { loadSettings, saveSettings, toClientSettings };
}
