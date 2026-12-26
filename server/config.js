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

export const DEFAULT_CODEX_SETTINGS = {
  source: 'auto', // 'auto' | 'desktop' | 'npm'
  model: '', // empty = source default
  effort: '', // empty = model default reasoning effort
  consentAcknowledged: false,
  defaultScope: 'none', // 'none' | 'note' | 'selected'
};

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
    transport: 'openai-compatible', // 'openai-compatible' | 'codex-app-server'
    providerName: 'OpenAI 兼容接口',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    apiKey: '',
    temperature: 0.4,
    systemPrompt:
      '你是用户的工作项目与个人技能知识库 AI 副船长。请严格基于提供的本地笔记上下文进行准确回答、排查分析与总结，并在引用某篇笔记时使用 [[笔记标题]] 格式标注出处。如果笔记库中没有相关信息，请诚实说明。',
    codex: { ...DEFAULT_CODEX_SETTINGS },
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

function sanitizeShortString(val, maxLen = 120) {
  if (typeof val !== 'string') return '';
  return val.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, maxLen);
}

export function normalizeCodexSource(source) {
  return source === 'desktop' || source === 'npm' ? source : 'auto';
}

export function sanitizeCodexSettings(input, fallback = DEFAULT_CODEX_SETTINGS) {
  const src = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const fb = fallback && typeof fallback === 'object' ? fallback : DEFAULT_CODEX_SETTINGS;
  const sourceRaw = src.source !== undefined ? src.source : fb.source;
  const source = normalizeCodexSource(sourceRaw);
  const scopeRaw = src.defaultScope !== undefined ? src.defaultScope : fb.defaultScope;
  const defaultScope = scopeRaw === 'note' || scopeRaw === 'selected' ? scopeRaw : 'none';
  return {
    source,
    model:
      src.model !== undefined ? sanitizeShortString(src.model, 120) : sanitizeShortString(fb.model, 120),
    effort:
      src.effort !== undefined ? sanitizeShortString(src.effort, 40) : sanitizeShortString(fb.effort, 40),
    consentAcknowledged:
      src.consentAcknowledged !== undefined ? Boolean(src.consentAcknowledged) : Boolean(fb.consentAcknowledged),
    defaultScope,
  };
}

export function normalizeTransport(transport) {
  return transport === 'codex-app-server' ? 'codex-app-server' : 'openai-compatible';
}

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
      const parsedAi = parsed.ai && typeof parsed.ai === 'object' ? parsed.ai : {};
      return {
        ...DEFAULT_SETTINGS,
        ...parsed,
        ai: {
          ...DEFAULT_SETTINGS.ai,
          ...parsedAi,
          // Backward compatibility: old configs without `transport` always stay on openai-compatible
          transport: normalizeTransport(parsedAi.transport),
          codex: sanitizeCodexSettings(parsedAi.codex, DEFAULT_CODEX_SETTINGS),
        },
      };
    } catch {
      return structuredClone(DEFAULT_SETTINGS);
    }
  }

  async function saveSettings(patch) {
    const current = await loadSettings();
    const patchAi = patch?.ai && typeof patch.ai === 'object' ? patch.ai : null;
    let nextAi = { ...current.ai };

    if (patchAi) {
      const nextTransport =
        patchAi.transport !== undefined
          ? normalizeTransport(patchAi.transport)
          : normalizeTransport(current.ai.transport);

      if (nextTransport === 'codex-app-server' && patchAi.transport === 'codex-app-server') {
        // Switching/saving Codex mode: preserve legacy OpenAI-compatible credentials & URL untouched!
        nextAi = {
          ...current.ai,
          transport: 'codex-app-server',
          enabled: patchAi.enabled !== undefined ? Boolean(patchAi.enabled) : current.ai.enabled,
          codex: sanitizeCodexSettings(patchAi.codex, current.ai.codex),
        };
      } else {
        const merged = {
          ...current.ai,
          ...patchAi,
          transport: nextTransport,
          codex: sanitizeCodexSettings(patchAi.codex, current.ai.codex),
        };
        // Preserve existing API key if UI sends masked placeholder or undefined
        if (patchAi.apiKey === undefined || patchAi.apiKey === '••••••••') {
          merged.apiKey = current.ai.apiKey;
        }
        nextAi = merged;
      }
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
        transport: normalizeTransport(settings.ai?.transport),
        apiKey: '',
        hasApiKey,
        apiKeyPreview: hasApiKey
          ? `${settings.ai.apiKey.slice(0, 4)}...${settings.ai.apiKey.slice(-4)}`
          : '',
        codex: sanitizeCodexSettings(settings.ai?.codex, DEFAULT_CODEX_SETTINGS),
      },
    };
  }

  return { loadSettings, saveSettings, toClientSettings };
}
