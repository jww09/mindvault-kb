import React, { useEffect, useRef, useState } from 'react';
import { BookOpen, Loader2, Send, Settings, Trash2 } from 'lucide-react';
import type { AiChatMessage, AiSourceRef, AppSettings, NoteSummary } from '../types';
import { api } from '../api';
import { MarkdownPreview } from './MarkdownPreview';
import { CharacterAvatar } from './CharacterAvatar';
import { getCharacterById } from '../data/onePieceCharacters';

interface AiVaultViewProps {
  isDark: boolean;
  notes: NoteSummary[];
  settings: AppSettings | null;
  onOpenNote: (id: string) => void;
  onOpenWikiLink: (target: string) => void;
  onSelectTag: (tag: string) => void;
  onOpenSettings: () => void;
}

const STORAGE_KEY = 'mindvault-ai-chat-history';

const SUGGESTED_QUESTIONS = [
  '我的知识库里有哪些关于卡片盒笔记法和费曼学习法的核心思路？',
  '帮我总结当前知识库里的所有待办项目与行动计划',
  'PARA 结构中 Projects、Areas、Resources、Archives 各自怎么用？',
];

export const AiVaultView: React.FC<AiVaultViewProps> = ({
  isDark,
  notes,
  settings,
  onOpenNote,
  onOpenWikiLink,
  onSelectTag,
  onOpenSettings,
}) => {
  const [messages, setMessages] = useState<AiChatMessage[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved ? (JSON.parse(saved) as AiChatMessage[]) : [];
    } catch {
      return [];
    }
  });
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const streamTokenRef = useRef(0);
  const streamAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      streamTokenRef.current += 1;
      streamAbortRef.current?.abort();
      streamAbortRef.current = null;
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(messages.slice(-30)));
    } catch {
      // ignore storage quota
    }
  }, [messages]);

  const aiChar = getCharacterById(settings?.aiAvatar || 'robin');
  const hasRemoteKey = Boolean(settings?.ai?.hasApiKey);
  const isLocalUrl = Boolean(
    settings?.ai?.baseUrl &&
      (settings.ai.baseUrl.includes('localhost') || settings.ai.baseUrl.includes('127.0.0.1'))
  );
  const aiConfigured = hasRemoteKey || isLocalUrl;

  const sendQuestion = async (questionText: string) => {
    const q = questionText.trim();
    if (!q || loading) return;

    streamTokenRef.current += 1;
    const token = streamTokenRef.current;
    streamAbortRef.current?.abort();
    const controller = new AbortController();
    streamAbortRef.current = controller;

    const userMsg: AiChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: q,
      timestamp: Date.now(),
    };
    const assistantId = `a-${Date.now()}`;
    const placeholderAssistant: AiChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      timestamp: Date.now(),
    };

    const nextHistory = [...messages, userMsg];
    setMessages([...nextHistory, placeholderAssistant]);
    setInput('');
    setLoading(true);

    let streamedContent = '';
    let streamedSources: AiSourceRef[] = [];
    let streamedMode = 'llm';
    let streamedModel: string | undefined;
    let streamedRequestedModel: string | undefined;
    let streamedFallbackUsed = false;
    let streamedFallbackReason: string | undefined;

    const updateAssistant = (patch: Partial<AiChatMessage>) => {
      if (token !== streamTokenRef.current) return;
      setMessages((prev) =>
        prev.map((m) => (m.id === assistantId ? { ...m, ...patch } : m))
      );
    };

    try {
      await api.aiChatStream(
        {
          messages: nextHistory.map((m) => ({ role: m.role, content: m.content })),
          scope: 'vault',
        },
        {
          onSources: (sources, mode, model) => {
            streamedSources = sources;
            streamedMode = mode;
            streamedModel = model;
            updateAssistant({ sources, mode, model });
          },
          onFallback: ({ requestedModel, model, reason }) => {
            streamedRequestedModel = requestedModel;
            streamedModel = model;
            streamedFallbackUsed = true;
            streamedFallbackReason = reason;
            updateAssistant({
              requestedModel,
              model,
              fallbackUsed: true,
              fallbackReason: reason,
            });
          },
          onDelta: (delta) => {
            if (token !== streamTokenRef.current) return;
            streamedContent += delta;
            updateAssistant({ content: streamedContent });
            bottomRef.current?.scrollIntoView({ behavior: 'auto' });
          },
          onDone: (mode, model, meta) => {
            updateAssistant({
              content: streamedContent,
              sources: streamedSources,
              mode: mode || streamedMode,
              model: model || streamedModel,
              requestedModel: meta?.requestedModel || streamedRequestedModel,
              fallbackUsed: meta?.fallbackUsed ?? streamedFallbackUsed,
              fallbackReason: meta?.fallbackReason || streamedFallbackReason,
            });
          },
          onError: (errMsg) => {
            updateAssistant({
              content: streamedContent
                ? `${streamedContent}\n\n> ⚠️ ${errMsg}`
                : `请求失败：${errMsg}`,
            });
          },
        },
        { signal: controller.signal }
      );
      if (token === streamTokenRef.current) {
        setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 40);
      }
    } catch (err) {
      if (token !== streamTokenRef.current) return;
      if (err instanceof DOMException && err.name === 'AbortError') return;
      updateAssistant({
        content: `请求失败：${err instanceof Error ? err.message : '未知错误'}`,
      });
    } finally {
      if (token === streamTokenRef.current) {
        streamAbortRef.current = null;
        setLoading(false);
      }
    }
  };

  return (
    <div className="h-full flex flex-col">
      <header className="h-12 px-4 border-b border-[var(--border-subtle)] bg-[var(--bg-app)] flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2.5">
          <CharacterAvatar character={aiChar} size="sm" rounded="full" />
          <h2 className="text-sm font-semibold">AI 副船长 · {aiChar.name.replace(/^.*·/, '')}</h2>
          <span
            className={`text-[11px] px-2 py-0.5 rounded-full ${
              aiConfigured
                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                : 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
            }`}
          >
            {aiConfigured
              ? `已连接 · ${settings?.ai.model || 'LLM'}`
              : '本地检索模式（未配置远程 API Key）'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => {
                streamTokenRef.current += 1;
                streamAbortRef.current?.abort();
                streamAbortRef.current = null;
                setLoading(false);
                setMessages([]);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>清空对话</span>
            </button>
          )}
          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5" />
            <span>配置模型 / API Key</span>
          </button>
        </div>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto px-4 py-6">
        <div className="max-w-3xl mx-auto space-y-5">
          {messages.length === 0 && (
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-6 space-y-4">
              <div className="flex items-start gap-3">
                <CharacterAvatar character={aiChar} size="lg" rounded="xl" className="op-portrait-tint" />
                <div>
                  <h3 className="text-base font-semibold">向你的 AI 副船长 {aiChar.name} 提问（流式回答 + 引用留痕）</h3>
                  <p className="text-xs text-[var(--text-muted)] mt-1 leading-relaxed">
                    系统会自动从本地 {notes.length} 篇 Markdown 笔记中检索最相关的上下文作为回答依据。点击下方引用笔记跳转查看后，对话记录会自动保留不会丢失。
                  </p>
                </div>
              </div>

              <div className="space-y-2 pt-2">
                <div className="text-xs font-medium text-[var(--text-muted)]">试试这样问：</div>
                <div className="flex flex-col gap-2">
                  {SUGGESTED_QUESTIONS.map((sq, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => void sendQuestion(sq)}
                      className="text-left px-3.5 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] hover:border-violet-500 text-xs text-[var(--text-primary)] transition-colors cursor-pointer"
                    >
                      {sq}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              {msg.role === 'assistant' && (
                <div className="flex items-center gap-1.5 mb-1 pl-1">
                  <CharacterAvatar character={aiChar} size="xs" rounded="full" />
                  <span className="text-[11px] font-medium text-[var(--text-muted)]">
                    {aiChar.name} · AI 副船长
                  </span>
                </div>
              )}
              <div
                className={`max-w-[90%] rounded-2xl px-4 py-3 text-sm ${
                  msg.role === 'user'
                    ? 'bg-[var(--accent)] text-white'
                    : 'bg-[var(--bg-elevated)] border border-[var(--border-subtle)] w-full'
                }`}
              >
                {msg.role === 'user' ? (
                  <div className="whitespace-pre-wrap">{msg.content}</div>
                ) : (
                  <div className="space-y-3">
                    {msg.fallbackUsed && msg.model && (
                      <div className="rounded-lg border border-amber-500/30 bg-amber-500/8 px-2.5 py-1.5 text-[11px] text-amber-700 dark:text-amber-300">
                        已从 {msg.requestedModel || '原模型'} 自动切换至 <strong>{msg.model}</strong>
                        {msg.fallbackReason ? `（${msg.fallbackReason}）` : ''}
                      </div>
                    )}
                    {msg.content ? (
                      <MarkdownPreview
                        content={msg.content}
                        isDark={isDark}
                        notes={notes}
                        onOpenWikiLink={onOpenWikiLink}
                        onSelectTag={onSelectTag}
                        className="!text-[14.5px]"
                      />
                    ) : (
                      <div className="flex items-center gap-2 text-xs text-violet-500 py-1">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>正在检索本地知识库并实时生成...</span>
                      </div>
                    )}
                    {msg.sources && msg.sources.length > 0 && (
                      <div className="pt-3 border-t border-[var(--border-subtle)]">
                        <div className="text-[11px] font-medium text-[var(--text-muted)] mb-2 flex items-center gap-1.5">
                          <BookOpen className="w-3.5 h-3.5" />
                          <span>引用参考的本地笔记 ({msg.sources.length})</span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {msg.sources.map((src) => (
                            <button
                              key={src.id}
                              type="button"
                              onClick={() => onOpenNote(src.id)}
                              className="px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] hover:border-[var(--accent)] text-xs text-[var(--text-secondary)] hover:text-[var(--accent)] cursor-pointer"
                            >
                              {src.title}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}
          <div ref={bottomRef} />
        </div>
      </div>

      <div className="p-4 border-t border-[var(--border-subtle)] bg-[var(--bg-app)] shrink-0">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendQuestion(input);
          }}
          className="max-w-3xl mx-auto flex items-center gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 focus-within:border-violet-500 shadow-sm"
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="输入问题，基于你的本地笔记库进行流式提问与总结..."
            className="flex-1 bg-transparent text-sm focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-violet-600 text-white text-xs font-medium disabled:opacity-40 hover:opacity-90 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span>发送</span>
          </button>
        </form>
      </div>
    </div>
  );
};
