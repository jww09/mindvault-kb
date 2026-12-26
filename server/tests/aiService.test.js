import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GEMINI_FALLBACK_MODELS,
  buildModelCandidates,
  callChatCompletion,
  fetchWithRetry,
  streamChatWithVault,
  testAiConnection,
} from '../aiService.js';

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function sseResponse(events, { status = 200, errorAfter = null } = {}) {
  const encoder = new TextEncoder();
  let idx = 0;
  const stream = new ReadableStream({
    pull(controller) {
      if (idx < events.length) {
        const evt = events[idx++];
        controller.enqueue(
          encoder.encode(`data: ${typeof evt === 'string' ? evt : JSON.stringify(evt)}\n\n`)
        );
        return;
      }
      if (errorAfter) {
        controller.error(errorAfter);
      } else {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    status,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

function fakeVault() {
  return {
    findRelevantNotesForQuery: () => [
      {
        id: 'Docs/测试.md',
        title: '测试笔记',
        folder: 'Docs',
        tags: ['测试'],
        excerpt: '摘要内容',
        body: '正文内容',
      },
    ],
    notes: new Map(),
  };
}

const noSleep = async () => {};

test('buildModelCandidates deduplicates Gemini fallbacks and leaves non-Gemini untouched', () => {
  const gem = buildModelCandidates('models/gemini-4-hydrogen', 'https://generativelanguage.googleapis.com/v1beta/openai');
  assert.equal(gem[0], 'gemini-4-hydrogen');
  assert.deepEqual(gem.slice(1), GEMINI_FALLBACK_MODELS);

  const gemSame = buildModelCandidates('gemini-3.5-flash-lite', 'https://generativelanguage.googleapis.com/v1beta/openai');
  assert.equal(gemSame.filter((m) => m === 'gemini-3.5-flash-lite').length, 1);

  const deepseek = buildModelCandidates('deepseek-chat', 'https://api.deepseek.com/v1');
  assert.deepEqual(deepseek, ['deepseek-chat']);

  const disabled = buildModelCandidates('gemini-4-hydrogen', 'https://generativelanguage.googleapis.com/v1beta/openai', false);
  assert.deepEqual(disabled, ['gemini-4-hydrogen']);
});

test('fetchWithRetry creates a fresh AbortSignal on each attempt', async () => {
  const seenSignals = [];
  let calls = 0;
  const fetchImpl = async (_url, init) => {
    calls += 1;
    seenSignals.push(init.signal);
    if (calls === 1) {
      return jsonResponse(503, { error: { message: 'busy' } });
    }
    assert.equal(init.signal.aborted, false);
    return jsonResponse(200, { ok: true });
  };

  const res = await fetchWithRetry(
    'https://example.test/api',
    { method: 'POST' },
    { retries: 1, timeoutMs: 5000, retryDelayMs: 0, fetchImpl, sleepFn: noSleep }
  );
  assert.equal(res.status, 200);
  assert.equal(calls, 2);
  assert.notEqual(seenSignals[0], seenSignals[1]);
});

test('fetchWithRetry retries network errors with fresh signal and stops immediately on external abort', async () => {
  let calls = 0;
  const seenSignals = [];
  const fetchImpl = async (_url, init) => {
    calls += 1;
    seenSignals.push(init.signal);
    if (calls === 1) {
      const err = new Error('temporary reset');
      throw err;
    }
    return jsonResponse(200, { ok: true });
  };

  const res = await fetchWithRetry(
    'https://example.test/api',
    { method: 'POST' },
    { retries: 1, timeoutMs: 5000, retryDelayMs: 0, fetchImpl, sleepFn: noSleep }
  );
  assert.equal(res.status, 200);
  assert.equal(calls, 2);
  assert.notEqual(seenSignals[0], seenSignals[1]);

  const controller = new AbortController();
  controller.abort();
  let abortCalls = 0;
  await assert.rejects(
    () =>
      fetchWithRetry(
        'https://example.test/api',
        { method: 'POST' },
        {
          retries: 2,
          timeoutMs: 5000,
          signal: controller.signal,
          fetchImpl: async () => {
            abortCalls += 1;
            return jsonResponse(200, {});
          },
          sleepFn: noSleep,
        }
      ),
    (err) => Boolean(err?.isAbort)
  );
  assert.equal(abortCalls, 0);
});

test('callChatCompletion retries primary 503 then falls back to gemini-3.5-flash-lite', async () => {
  const modelsCalled = [];
  const fetchImpl = async (_url, init) => {
    const body = JSON.parse(init.body);
    modelsCalled.push(body.model);
    if (body.model === 'gemini-4-hydrogen') {
      return jsonResponse(503, { error: { message: 'This model is currently experiencing high demand.' } });
    }
    return jsonResponse(200, {
      model: body.model,
      choices: [{ message: { content: 'fallback ok' } }],
    });
  };

  const result = await callChatCompletion({
    aiConfig: {
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
      model: 'gemini-4-hydrogen',
      apiKey: 'test-key-not-real',
    },
    messages: [{ role: 'user', content: 'hi' }],
    fetchImpl,
    sleepFn: noSleep,
    retryDelayMs: 0,
  });

  assert.deepEqual(modelsCalled, ['gemini-4-hydrogen', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite']);
  assert.equal(result.reply, 'fallback ok');
  assert.equal(result.model, 'gemini-3.5-flash-lite');
  assert.equal(result.requestedModel, 'gemini-4-hydrogen');
  assert.equal(result.fallbackUsed, true);
  assert.match(result.fallbackReason, /503/);
});

test('callChatCompletion falls back on TimeoutError and 429, but never on 401/403/404 or non-Gemini', async () => {
  // TimeoutError falls back on Gemini
  const timeoutModels = [];
  const resTimeout = await callChatCompletion({
    aiConfig: {
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
      model: 'gemini-4-hydrogen',
      apiKey: 'test-key',
    },
    messages: [{ role: 'user', content: 'hi' }],
    sleepFn: noSleep,
    retryDelayMs: 0,
    fetchImpl: async (_url, init) => {
      const { model } = JSON.parse(init.body);
      timeoutModels.push(model);
      if (model === 'gemini-4-hydrogen') {
        throw new DOMException('timeout', 'TimeoutError');
      }
      return jsonResponse(200, { model, choices: [{ message: { content: 'recovered' } }] });
    },
  });
  assert.deepEqual(timeoutModels, ['gemini-4-hydrogen', 'gemini-3.5-flash-lite']);
  assert.equal(resTimeout.fallbackUsed, true);
  assert.match(resTimeout.fallbackReason, /超时/);

  // 429 falls back on Gemini
  const quotaModels = [];
  const res429 = await callChatCompletion({
    aiConfig: {
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
      model: 'gemini-4-carbon',
      apiKey: 'test-key',
    },
    messages: [{ role: 'user', content: 'hi' }],
    sleepFn: noSleep,
    retryDelayMs: 0,
    fetchImpl: async (_url, init) => {
      const { model } = JSON.parse(init.body);
      quotaModels.push(model);
      if (model === 'gemini-4-carbon') {
        return jsonResponse(429, { error: { message: 'RESOURCE_EXHAUSTED' } });
      }
      return jsonResponse(200, { model, choices: [{ message: { content: 'quota fallback' } }] });
    },
  });
  assert.deepEqual(quotaModels, ['gemini-4-carbon', 'gemini-3.5-flash-lite']);
  assert.equal(res429.fallbackUsed, true);

  // 401/403/404 do not fall back
  for (const status of [401, 403, 404]) {
    const called = [];
    await assert.rejects(() =>
      callChatCompletion({
        aiConfig: {
          baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
          model: 'gemini-4-hydrogen',
          apiKey: 'test-key',
        },
        messages: [{ role: 'user', content: 'hi' }],
        sleepFn: noSleep,
        retryDelayMs: 0,
        fetchImpl: async (_url, init) => {
          called.push(JSON.parse(init.body).model);
          return jsonResponse(status, { error: { message: `err ${status}` } });
        },
      })
    );
    assert.deepEqual(called, ['gemini-4-hydrogen']);
  }

  // Non-Gemini 503 retries once and does NOT switch to Gemini models
  const nonGemCalled = [];
  await assert.rejects(() =>
    callChatCompletion({
      aiConfig: {
        baseUrl: 'https://api.deepseek.com/v1',
        model: 'deepseek-chat',
        apiKey: 'test-key',
      },
      messages: [{ role: 'user', content: 'hi' }],
      sleepFn: noSleep,
      retryDelayMs: 0,
      fetchImpl: async (_url, init) => {
        nonGemCalled.push(JSON.parse(init.body).model);
        return jsonResponse(503, { error: { message: 'busy' } });
      },
    })
  );
  assert.deepEqual(nonGemCalled, ['deepseek-chat', 'deepseek-chat']);
});

test('callChatCompletion summarizes all failed Gemini candidates without exposing API key', async () => {
  const secret = 'AQ.FAKE_SECRET_TOKEN_SHOULD_NEVER_LEAK';
  await assert.rejects(
    () =>
      callChatCompletion({
        aiConfig: {
          baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
          model: 'gemini-4-hydrogen',
          apiKey: secret,
        },
        messages: [{ role: 'user', content: 'hi' }],
        sleepFn: noSleep,
        retryDelayMs: 0,
        fetchImpl: async () => jsonResponse(503, { error: { message: 'high demand' } }),
      }),
    (err) => {
      assert.match(err.message, /主模型 gemini-4-hydrogen 暂不可用/);
      assert.match(err.message, /gemini-3\.5-flash-lite/);
      assert.match(err.message, /gemini-3\.1-flash-lite/);
      assert.match(err.message, /gemini-3\.6-flash/);
      assert.equal(err.message.includes(secret), false);
      return true;
    }
  );
});

test('callChatCompletion supports native Gemini endpoint fallback and appends /v1beta when omitted', async () => {
  const urls = [];
  const res = await callChatCompletion({
    aiConfig: {
      baseUrl: 'https://generativelanguage.googleapis.com',
      model: 'gemini-4-hydrogen',
      apiKey: 'test-key',
    },
    messages: [{ role: 'user', content: 'hi' }],
    sleepFn: noSleep,
    retryDelayMs: 0,
    fetchImpl: async (url) => {
      urls.push(url);
      if (url.includes('gemini-4-hydrogen')) {
        return jsonResponse(503, { error: { message: 'overloaded' } });
      }
      return jsonResponse(200, {
        candidates: [{ content: { parts: [{ text: 'native fallback ok' }] } }],
      });
    },
  });
  assert.equal(res.reply, 'native fallback ok');
  assert.equal(res.fallbackUsed, true);
  assert.equal(res.model, 'gemini-3.5-flash-lite');
  assert.ok(urls.every((u) => u.startsWith('https://generativelanguage.googleapis.com/v1beta/models/')));
});

test('testAiConnection reports selected model failure honestly and suggests reachable fallback', async () => {
  const calls = [];
  await assert.rejects(
    () =>
      testAiConnection(
        {
          baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
          model: 'gemini-4-hydrogen',
          apiKey: 'test-key',
        },
        {
          sleepFn: noSleep,
          retryDelayMs: 0,
          fetchImpl: async (_url, init) => {
            const { model } = JSON.parse(init.body);
            calls.push(model);
            if (model === 'gemini-4-hydrogen') {
              return jsonResponse(503, { error: { message: 'high demand' } });
            }
            return jsonResponse(200, {
              model,
              choices: [{ message: { content: '连接成功' } }],
            });
          },
        }
      ),
    (err) => {
      assert.equal(err.errorCode, 'MODEL_UNAVAILABLE_WITH_FALLBACK');
      assert.equal(err.requestedModel, 'gemini-4-hydrogen');
      assert.equal(err.suggestedModel, 'gemini-3.5-flash-lite');
      assert.match(err.message, /API Key 正常/);
      return true;
    }
  );
  assert.deepEqual(calls, ['gemini-4-hydrogen', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite']);
});

test('streamChatWithVault falls back cleanly on 503 and inline SSE error before emitting delta', async () => {
  const events = [];
  const models = [];
  await streamChatWithVault({
    messages: [{ role: 'user', content: '测试提问' }],
    vaultService: fakeVault(),
    settings: {
      ai: {
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
        model: 'gemini-4-hydrogen',
        apiKey: 'test-key',
      },
    },
    onEvent: (e) => events.push(e),
    sleepFn: noSleep,
    retryDelayMs: 0,
    fetchImpl: async (_url, init) => {
      const { model } = JSON.parse(init.body);
      models.push(model);
      if (model === 'gemini-4-hydrogen') {
        return jsonResponse(503, { error: { message: 'busy' } });
      }
      if (model === 'gemini-3.5-flash-lite') {
        return sseResponse([{ error: { code: 503, message: 'stream overloaded' } }]);
      }
      return sseResponse([
        { choices: [{ delta: { content: '你好' } }] },
        { choices: [{ delta: { content: '世界' } }] },
        '[DONE]',
      ]);
    },
  });

  assert.deepEqual(models, [
    'gemini-4-hydrogen',
    'gemini-4-hydrogen',
    'gemini-3.5-flash-lite',
    'gemini-3.1-flash-lite',
  ]);
  const fallbackEvents = events.filter((e) => e.type === 'fallback');
  assert.equal(fallbackEvents.length, 1);
  assert.equal(fallbackEvents[0].requestedModel, 'gemini-4-hydrogen');
  assert.equal(fallbackEvents[0].model, 'gemini-3.1-flash-lite');
  assert.equal(
    events
      .filter((e) => e.type === 'delta')
      .map((e) => e.text)
      .join(''),
    '你好世界'
  );
  const doneEvent = events.find((e) => e.type === 'done');
  assert.equal(doneEvent.fallbackUsed, true);
  assert.equal(doneEvent.model, 'gemini-3.1-flash-lite');
});

test('streamChatWithVault does NOT fall back after partial delta has streamed', async () => {
  const events = [];
  const models = [];
  await assert.rejects(() =>
    streamChatWithVault({
      messages: [{ role: 'user', content: '测试提问' }],
      vaultService: fakeVault(),
      settings: {
        ai: {
          baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
          model: 'gemini-4-hydrogen',
          apiKey: 'test-key',
        },
      },
      onEvent: (e) => events.push(e),
      sleepFn: noSleep,
      retryDelayMs: 0,
      fetchImpl: async (_url, init) => {
        models.push(JSON.parse(init.body).model);
        return sseResponse([{ choices: [{ delta: { content: '前半句' } }] }], {
          errorAfter: new Error('socket reset'),
        });
      },
    })
  );
  assert.deepEqual(models, ['gemini-4-hydrogen']);
  assert.equal(events.filter((e) => e.type === 'fallback').length, 0);
  assert.equal(
    events
      .filter((e) => e.type === 'delta')
      .map((e) => e.text)
      .join(''),
    '前半句'
  );
});

test('streamChatWithVault handles empty HTTP 200 SSE response and external abort cleanly', async () => {
  await assert.rejects(
    () =>
      streamChatWithVault({
        messages: [{ role: 'user', content: '测试提问' }],
        vaultService: fakeVault(),
        settings: {
          ai: {
            baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
            model: 'gemini-3.5-flash-lite',
            apiKey: 'test-key',
          },
        },
        onEvent: () => {},
        sleepFn: noSleep,
        retryDelayMs: 0,
        fetchImpl: async () => sseResponse(['[DONE]']),
      }),
    /未返回有效文本内容/
  );

  const controller = new AbortController();
  controller.abort();
  let calls = 0;
  await assert.rejects(
    () =>
      streamChatWithVault({
        messages: [{ role: 'user', content: '测试提问' }],
        vaultService: fakeVault(),
        settings: {
          ai: {
            baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
            model: 'gemini-4-hydrogen',
            apiKey: 'test-key',
          },
        },
        signal: controller.signal,
        onEvent: () => {},
        sleepFn: noSleep,
        fetchImpl: async () => {
          calls += 1;
          return jsonResponse(200, {});
        },
      }),
    (err) => Boolean(err?.isAbort)
  );
  assert.equal(calls, 0);
});
