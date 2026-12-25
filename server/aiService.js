export function normalizeChatEndpoint(baseUrl) {
  const clean = String(baseUrl || 'https://api.openai.com/v1').trim().replace(/\/+$/, '');
  if (clean.endsWith('/chat/completions')) return clean;
  if (clean.endsWith('/v1')) return `${clean}/chat/completions`;
  return `${clean}/chat/completions`;
}

function isNativeGeminiEndpoint(baseUrl) {
  const clean = String(baseUrl || '').trim().toLowerCase().replace(/\/+$/, '');
  return clean.includes('generativelanguage.googleapis.com') && !clean.includes('/openai');
}

function isLocalEndpoint(baseUrl) {
  try {
    const u = new URL(baseUrl);
    return u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '::1';
  } catch {
    return false;
  }
}

function formatUpstreamError(status, errText, providerLabel = 'AI 接口') {
  let detail = '';
  try {
    const parsed = JSON.parse(errText);
    const errObj = Array.isArray(parsed) ? parsed[0]?.error : parsed?.error;
    if (errObj?.message) {
      detail = errObj.message;
    }
  } catch {
    detail = String(errText || '').replace(/\s+/g, ' ').trim();
  }
  const shortDetail = (detail || errText || '').slice(0, 220);

  if (status === 401 || status === 403) {
    return `${providerLabel}鉴权失败 (${status})：API Key 无效、已过期或未开通对应模型权限。(${shortDetail})`;
  }
  if (status === 404) {
    return `${providerLabel}地址或模型不存在 (404)：请检查 Base URL 或模型名称是否正确。(${shortDetail})`;
  }
  if (status === 429) {
    return `${providerLabel}触发限流或配额不足 (429)：请稍后重试或检查账户额度。(${shortDetail})`;
  }
  if (status === 503) {
    return `${providerLabel}当前高负载繁忙 (503)：该模型临时拥堵，建议切换其它模型（如 gemini-3.5-flash-lite / gemini-3.8-flash）或稍后重试。(${shortDetail})`;
  }
  return `${providerLabel}返回错误 (${status}): ${shortDetail}`;
}

async function fetchWithRetry(url, init, retries = 1) {
  let lastRes = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, init);
      if (res.status === 503 && attempt < retries) {
        lastRes = res;
        await new Promise((r) => setTimeout(r, 700));
        continue;
      }
      return res;
    } catch (err) {
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 500));
        continue;
      }
      const msg = err?.name === 'TimeoutError' ? '请求超时，请检查网络连接或代理设置' : err.message;
      throw new Error(`无法连接到接口：${msg}`);
    }
  }
  return lastRes;
}

async function callNativeGemini({ aiConfig, messages, temperature, timeoutMs = 45000 }) {
  const base = String(aiConfig.baseUrl || 'https://generativelanguage.googleapis.com/v1beta')
    .trim()
    .replace(/\/+$/, '');
  const model = (aiConfig.model || 'gemini-4-hydrogen').replace(/^models\//, '');
  const endpoint = `${base}/models/${encodeURIComponent(model)}:generateContent`;
  const apiKey = (aiConfig.apiKey || '').trim();
  if (!apiKey) throw new Error('NO_API_KEY');

  const systemParts = [];
  const contents = [];
  for (const m of messages || []) {
    if (m.role === 'system') {
      systemParts.push({ text: String(m.content || '') });
    } else {
      contents.push({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: String(m.content || '') }],
      });
    }
  }

  const body = {
    contents,
    generationConfig: {
      temperature: temperature ?? aiConfig.temperature ?? 0.4,
    },
  };
  if (systemParts.length > 0) {
    body.systemInstruction = { parts: systemParts };
  }

  const response = await fetchWithRetry(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(formatUpstreamError(response.status, errText, 'Gemini 接口'));
  }

  const json = await response.json();
  const parts = json?.candidates?.[0]?.content?.parts || [];
  const reply = parts.map((p) => p.text || '').join('').trim();
  if (!reply) {
    throw new Error('Gemini 接口未返回有效文本内容');
  }
  return {
    reply,
    usage: json.usageMetadata || null,
    model,
  };
}

export async function callChatCompletion({
  aiConfig,
  messages,
  temperature,
  timeoutMs = 45000,
  reasoningEffort,
}) {
  if (isNativeGeminiEndpoint(aiConfig.baseUrl)) {
    return callNativeGemini({ aiConfig, messages, temperature, timeoutMs });
  }

  const endpoint = normalizeChatEndpoint(aiConfig.baseUrl);
  const apiKey = (aiConfig.apiKey || '').trim();

  if (!apiKey && !isLocalEndpoint(endpoint)) {
    throw new Error('NO_API_KEY');
  }

  const headers = {
    'Content-Type': 'application/json',
  };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const payload = {
    model: aiConfig.model || 'gpt-4o-mini',
    messages,
    temperature: temperature ?? aiConfig.temperature ?? 0.4,
  };
  if (reasoningEffort && String(aiConfig.baseUrl || '').includes('generativelanguage.googleapis.com')) {
    payload.reasoning_effort = reasoningEffort;
  }

  const response = await fetchWithRetry(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(formatUpstreamError(response.status, errText, 'AI 接口'));
  }

  const json = await response.json();
  const reply = json?.choices?.[0]?.message?.content;
  if (!reply) {
    throw new Error('AI 接口未返回有效文本内容');
  }
  return {
    reply: String(reply).trim(),
    usage: json.usage || null,
    model: json.model || aiConfig.model,
  };
}

export async function testAiConnection(aiConfig) {
  const result = await callChatCompletion({
    aiConfig,
    messages: [
      { role: 'system', content: '你是一个测试助手。' },
      { role: 'user', content: '请回复：连接成功' },
    ],
    temperature: 0,
    timeoutMs: 25000,
    reasoningEffort: 'low',
  });
  return result;
}

export async function chatWithVault({ messages, currentNoteId, scope = 'vault', vaultService, settings }) {
  const lastUserMsg = [...(messages || [])].reverse().find((m) => m.role === 'user')?.content || '';
  const limit = scope === 'note' ? 1 : 6;
  const relevantNotes = vaultService.findRelevantNotesForQuery(lastUserMsg, limit, currentNoteId);

  const sources = relevantNotes.map((n) => ({
    id: n.id,
    title: n.title,
    folder: n.folder,
    tags: n.tags,
    excerpt: n.excerpt,
  }));

  const aiConfig = settings.ai || {};
  const hasKey = Boolean(aiConfig.apiKey?.trim()) || isLocalEndpoint(aiConfig.baseUrl);

  if (!hasKey) {
    // Graceful built-in local retrieval fallback when user hasn't configured an API Key yet
    const lines = [
      '你尚未配置远程 AI API Key（或本地 Ollama 地址），已为你自动启用 **本地检索问答模式**，从你的笔记库中匹配到以下最相关内容：',
      '',
    ];
    if (sources.length === 0) {
      lines.push('暂未在笔记库中匹配到与该问题直接相关的笔记。');
    } else {
      for (const s of sources) {
        lines.push(`- **[[${s.title}]]**（目录：\`${s.folder || '根目录'}\`）`);
        if (s.excerpt) lines.push(`  > ${s.excerpt}`);
      }
    }
    lines.push('');
    lines.push('💡 点击右上角 **「设置」→「AI 助手配置」** 填入 OpenAI / DeepSeek / 硅基流动 / Kimi 或本地 Ollama 地址，即可启用完整大模型总结与对话推理。');
    return {
      reply: lines.join('\n'),
      sources,
      mode: 'local-retrieval',
    };
  }

  const contextBlocks = relevantNotes.map((n, idx) => {
    const trimmedBody = n.body.slice(0, 3200);
    return `### 参考笔记 ${idx + 1}：[[${n.title}]]\n路径：${n.id}\n标签：${n.tags.join(', ') || '无'}\n内容：\n${trimmedBody}`;
  });

  const systemContent = [
    aiConfig.systemPrompt ||
      '你是用户的个人知识库 AI 助手。请基于提供的本地笔记上下文回答问题，并在引用笔记时使用 [[笔记标题]] 格式标注出处。',
    '',
    '以下是与用户问题最相关的本地笔记内容：',
    contextBlocks.join('\n\n---\n\n'),
  ].join('\n');

  const conversation = (messages || [])
    .slice(-10)
    .map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '') }));

  const result = await callChatCompletion({
    aiConfig,
    messages: [{ role: 'system', content: systemContent }, ...conversation],
  });

  return {
    reply: result.reply,
    sources,
    mode: 'llm',
    model: result.model,
  };
}

function buildVaultChatPrompt({ messages, currentNoteId, scope, vaultService, settings }) {
  const lastUserMsg = [...(messages || [])].reverse().find((m) => m.role === 'user')?.content || '';
  const limit = scope === 'note' ? 1 : 6;
  const relevantNotes = vaultService.findRelevantNotesForQuery(lastUserMsg, limit, currentNoteId);
  const sources = relevantNotes.map((n) => ({
    id: n.id,
    title: n.title,
    folder: n.folder,
    tags: n.tags,
    excerpt: n.excerpt,
  }));

  const aiConfig = settings.ai || {};
  const contextBlocks = relevantNotes.map((n, idx) => {
    const trimmedBody = n.body.slice(0, 3200);
    return `### 参考笔记 ${idx + 1}：[[${n.title}]]\n路径：${n.id}\n标签：${n.tags.join(', ') || '无'}\n内容：\n${trimmedBody}`;
  });

  const systemContent = [
    aiConfig.systemPrompt ||
      '你是用户的个人知识库 AI 助手。请基于提供的本地笔记上下文回答问题，并在引用笔记时使用 [[笔记标题]] 格式标注出处。',
    '',
    '以下是与用户问题最相关的本地笔记内容：',
    contextBlocks.join('\n\n---\n\n'),
  ].join('\n');

  const conversation = (messages || [])
    .slice(-10)
    .map((m) => ({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: String(m.content || ''),
    }));

  return { sources, systemContent, conversation, aiConfig };
}

export async function streamChatWithVault({
  messages,
  currentNoteId,
  scope = 'vault',
  vaultService,
  settings,
  onEvent,
}) {
  const { sources, systemContent, conversation, aiConfig } = buildVaultChatPrompt({
    messages,
    currentNoteId,
    scope,
    vaultService,
    settings,
  });

  const hasKey = Boolean(aiConfig.apiKey?.trim()) || isLocalEndpoint(aiConfig.baseUrl);
  if (!hasKey) {
    onEvent({ type: 'sources', sources, mode: 'local-retrieval' });
    const lines = [
      '你尚未配置远程 AI API Key（或本地 Ollama 地址），已为你自动启用 **本地检索问答模式**，从你的笔记库中匹配到以下最相关内容：',
      '',
    ];
    if (sources.length === 0) {
      lines.push('暂未在笔记库中匹配到与该问题直接相关的笔记。');
    } else {
      for (const s of sources) {
        lines.push(`- **[[${s.title}]]**（目录：\`${s.folder || '根目录'}\`）`);
        if (s.excerpt) lines.push(`  > ${s.excerpt}`);
      }
    }
    lines.push('');
    lines.push('💡 点击左下角 **「设置」→「AI 助手配置」** 填入 API Key（如 Google Gemini / DeepSeek）或本地 Ollama 地址，即可启用实时流式大模型问答。');
    onEvent({ type: 'delta', text: lines.join('\n') });
    onEvent({ type: 'done', mode: 'local-retrieval' });
    return;
  }

  onEvent({ type: 'sources', sources, mode: 'llm', model: aiConfig.model });

  const allMessages = [{ role: 'system', content: systemContent }, ...conversation];
  const apiKey = (aiConfig.apiKey || '').trim();

  if (isNativeGeminiEndpoint(aiConfig.baseUrl)) {
    const base = String(aiConfig.baseUrl || 'https://generativelanguage.googleapis.com/v1beta')
      .trim()
      .replace(/\/+$/, '');
    const model = (aiConfig.model || 'gemini-3.5-flash-lite').replace(/^models\//, '');
    const endpoint = `${base}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
    const contents = conversation.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemContent }] },
        contents,
        generationConfig: { temperature: aiConfig.temperature ?? 0.4 },
      }),
      signal: AbortSignal.timeout(60000),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(formatUpstreamError(response.status, errText, 'Gemini 接口'));
    }

    await consumeSseStream(response.body, (dataStr) => {
      try {
        const chunk = JSON.parse(dataStr);
        const text = (chunk?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
        if (text) onEvent({ type: 'delta', text });
      } catch {
        // ignore partial lines
      }
    });
    onEvent({ type: 'done', mode: 'llm', model });
    return;
  }

  const endpoint = normalizeChatEndpoint(aiConfig.baseUrl);
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: aiConfig.model || 'gpt-4o-mini',
      messages: allMessages,
      temperature: aiConfig.temperature ?? 0.4,
      stream: true,
    }),
    signal: AbortSignal.timeout(60000),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(formatUpstreamError(response.status, errText, 'AI 接口'));
  }

  await consumeSseStream(response.body, (dataStr) => {
    if (dataStr === '[DONE]') return;
    try {
      const chunk = JSON.parse(dataStr);
      const delta = chunk?.choices?.[0]?.delta?.content;
      if (delta) onEvent({ type: 'delta', text: delta });
    } catch {
      // ignore keepalives
    }
  });
  onEvent({ type: 'done', mode: 'llm', model: aiConfig.model });
}

async function consumeSseStream(readableStream, onData) {
  if (!readableStream) return;
  const reader = readableStream.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed.startsWith('data:')) {
        const dataStr = trimmed.slice(5).trim();
        if (dataStr) onData(dataStr);
      }
    }
  }
  if (buffer.trim().startsWith('data:')) {
    const dataStr = buffer.trim().slice(5).trim();
    if (dataStr) onData(dataStr);
  }
}

export async function runNoteAiAction({ action, note, selectedText = '', vaultService, settings }) {
  const aiConfig = settings.ai || {};
  const allTitles = Array.from(vaultService.notes.values())
    .filter((n) => n.id !== note.id)
    .map((n) => n.title)
    .slice(0, 60);

  const prompts = {
    summarize: `请为以下笔记生成一份精炼的结构化摘要，包含「一句话核心观点」和「3-5条关键要点」（使用 Markdown 输出）：\n\n标题：${note.title}\n\n${note.body.slice(0, 5000)}`,
    suggest: `请阅读以下笔记，结合知识库中已有的其它笔记标题列表，推荐：
1. 3-5 个合适的中文标签（#标签 格式）
2. 最值得建立双向链接的 2-5 个现有笔记（请直接用 [[笔记标题]] 格式写出，并说明连接原因）
3. 1-2 个可以继续延伸撰写的子主题建议

已有笔记列表：${allTitles.join('、') || '暂无'}

当前笔记：《${note.title}》
${note.body.slice(0, 4500)}`,
    polish: `请帮我把这篇笔记润色整理为更清晰、原子化的 Zettelkasten 永久卡片风格 Markdown（保留原有信息与 [[双链]]，优化标题层级与表达清晰度，不要编造事实）：\n\n${note.body.slice(0, 5000)}`,
    flashcards: `请根据以下笔记内容，提炼 3-5 组可用于主动回忆复盘的「问题 -> 答案」问答卡片（使用 Markdown 列表输出）：\n\n标题：${note.title}\n\n${note.body.slice(0, 5000)}`,
    rewrite_selection: `请直接改写润色以下选中的笔记片段，使其表达更精炼准确（只返回改写后的 Markdown 正文，不要加多余解释或前后引号）：\n\n${String(selectedText).slice(0, 3000)}`,
    expand_selection: `请顺着以下选中的笔记片段思路，补充展开 1-2 段有深度的说明或举例（只返回可直接替换或接续的 Markdown 内容）：\n\n${String(selectedText).slice(0, 3000)}`,
  };

  const prompt = prompts[action];
  if (!prompt) {
    throw new Error(`不支持的 AI 操作: ${action}`);
  }

  const hasKey = Boolean(aiConfig.apiKey?.trim()) || isLocalEndpoint(aiConfig.baseUrl);
  if (!hasKey) {
    throw new Error('请先在「设置 → AI 助手配置」中填写 API Key（或配置本地 Ollama 地址）后再使用智能分析功能。');
  }

  const result = await callChatCompletion({
    aiConfig,
    messages: [
      {
        role: 'system',
        content: '你是个人知识管理与卡片盒笔记专家，擅长提炼概念、发现知识连接并用中文清晰输出 Markdown。',
      },
      { role: 'user', content: prompt },
    ],
  });

  return {
    reply: result.reply,
    model: result.model,
  };
}
