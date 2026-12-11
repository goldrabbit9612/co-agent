import test from 'node:test';
import assert from 'node:assert/strict';
import { publicResearchUrl, runWebResearch, WebResearchError } from '../lib/web-research.ts';

const input = { provider: 'openai' as const, model: 'gpt-6.3-astra', key: 'private-test-key', query: '의정부 평일 사회복지 실습처 모집 공고를 찾아줘' };
const openai = (overrides = {}) => ({ status: 'completed', usage: { input_tokens: 120, output_tokens: 80 }, output: [
  { type: 'web_search_call', status: 'completed', action: { type: 'search', query: '의정부 실습', sources: [{ url: 'https://welfare.net/notice', title: '실습 모집 원문' }] } },
  { type: 'message', content: [{ type: 'output_text', text: '공식 모집 공고를 찾았어요.', annotations: [{ type: 'url_citation', url: 'https://welfare.net/notice', title: '실습 모집 원문', end_index: 15 }] }] },
], ...overrides });
function mocked(data: unknown, status = 200, inspect?: (url: string, init: RequestInit) => void): typeof fetch {
  return (async (url: string | URL | Request, init?: RequestInit) => { inspect?.(String(url), init || {}); return Response.json(data, { status }); }) as typeof fetch;
}

test('OpenAI invokes actual bounded native search and returns clickable source evidence', async () => {
  let requests = 0;
  const result = await runWebResearch(input, mocked(openai(), 200, (url, init) => {
    requests++; assert.equal(url, 'https://api.openai.com/v1/responses');
    assert.equal(init.redirect, 'manual'); assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${input.key}`);
    const body = JSON.parse(String(init.body));
    assert.equal(body.model, input.model); assert.equal(body.tools[0].type, 'web_search');
    assert.equal(body.tool_choice, 'required'); assert.equal(body.max_tool_calls, 2); assert.equal(body.max_output_tokens, 3_000);
    assert.deepEqual(body.include, ['web_search_call.action.sources']); assert.equal(body.store, false);
  }));
  assert.equal(requests, 1); assert.equal(result.searchCalls, 1);
  assert.deepEqual(result.usage, { inputTokens: 120, outputTokens: 80 });
  assert.deepEqual(result.sources, [{ title: '실습 모집 원문', url: 'https://welfare.net/notice' }]);
  assert.match(result.text, /\[실습 모집 원문\]\(https:\/\/welfare.net\/notice\)/);
  assert.ok(!JSON.stringify(result).includes(input.key));
});

test('a model-only answer is rejected even with fabricated markdown sources', async () => {
  await assert.rejects(runWebResearch(input, mocked(openai({ output: [{ type: 'message', content: [{ type: 'output_text', text: '[모집](https://made-up.org/post)' }] }] }))), error => {
    assert.ok(error instanceof WebResearchError); assert.equal(error.code, 'no_sources');
    assert.equal(error.usageKnown, true); assert.deepEqual(error.usage, { inputTokens: 120, outputTokens: 80 }); return true;
  });
});

test('incomplete search retains usage and does not retry paid requests', async () => {
  let requests = 0;
  await assert.rejects(runWebResearch(input, mocked(openai({ status: 'incomplete' }), 200, () => { requests++; })), error => {
    assert.ok(error instanceof WebResearchError); assert.equal(error.code, 'incomplete'); assert.equal(error.searchCalls, 1);
    assert.equal(error.usage.inputTokens, 120); return true;
  });
  assert.equal(requests, 1);
});

test('Anthropic requires a matching server search result and accounts cache tokens', async () => {
  const data = { stop_reason: 'end_turn', usage: { input_tokens: 20, output_tokens: 50, cache_read_input_tokens: 100, cache_creation_input_tokens: 10, server_tool_use: { web_search_requests: 2 } }, content: [
    { type: 'server_tool_use', name: 'web_search', id: 'search-1', input: { query: '실습 공고' } },
    { type: 'web_search_tool_result', tool_use_id: 'search-1', content: [{ type: 'web_search_result', url: 'https://welfare.net/notice', title: '원문', encrypted_content: 'DO-NOT-EXPOSE' }] },
    { type: 'text', text: '모집 조건을 확인했어요.', citations: [{ type: 'web_search_result_location', url: 'https://welfare.net/notice', title: '원문' }] },
  ] };
  const result = await runWebResearch({ ...input, provider: 'anthropic', model: 'claude-sonnet-5-5' }, mocked(data, 200, (url, init) => {
    assert.equal(url, 'https://api.anthropic.com/v1/messages');
    const body = JSON.parse(String(init.body)); assert.equal(body.tools[0].max_uses, 2);
  }));
  assert.equal(result.searchCalls, 2); assert.deepEqual(result.usage, { inputTokens: 130, outputTokens: 50 });
  assert.ok(!JSON.stringify(result).includes('DO-NOT-EXPOSE'));
  data.content[1].tool_use_id = 'unmatched';
  await assert.rejects(runWebResearch({ ...input, provider: 'anthropic' }, mocked(data)), { code: 'no_sources' });
});

test('Google consumes grounding metadata, excludes thoughts and preserves required suggestions', async () => {
  const suggestions = '<style>.chip{color:#222}</style><a target="_blank" href="https://www.google.com/search?q=실습">실습</a>';
  const data = { usageMetadata: { promptTokenCount: 70, candidatesTokenCount: 40, thoughtsTokenCount: 10 }, candidates: [{ finishReason: 'STOP', content: { parts: [{ thought: true, text: 'DO-NOT-EXPOSE-THOUGHTS' }, { text: '공고를 찾았어요.' }] }, groundingMetadata: {
    webSearchQueries: ['의정부 실습 공고'], searchEntryPoint: { renderedContent: suggestions },
    groundingChunks: [{ web: { uri: 'https://welfare.net/notice', title: '원문' } }],
    groundingSupports: [{ segment: { partIndex: 1, startIndex: 0, endIndex: Buffer.byteLength('공고를 찾았어요.') }, groundingChunkIndices: [0] }],
  } }] };
  const result = await runWebResearch({ ...input, provider: 'google', model: 'gemini-4-hydrogen' }, mocked(data, 200, (url, init) => {
    assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent');
    assert.ok(!url.includes(input.key)); assert.equal(new Headers(init.headers).get('x-goog-api-key'), input.key);
    assert.deepEqual(JSON.parse(String(init.body)).tools, [{ google_search: {} }]);
  }));
  assert.equal(result.searchSuggestionsHtml, suggestions); assert.equal(result.searchCalls, 1);
  assert.deepEqual(result.usage, { inputTokens: 70, outputTokens: 50 });
  assert.ok(!result.text.includes('THOUGHTS')); assert.equal(result.sources.length, 1);
});

test('Google maps Korean and emoji byte offsets within each original part', async () => {
  const firstClaim = '의정부 🏥 모집 중이에요.';
  const secondClaim = '서울 기관은 다음 달 시작해요.';
  const data = { candidates: [{ finishReason: 'STOP', content: { parts: [
    { text: firstClaim + ' 비용은 확인이 필요해요.\n\n' },
    { thought: true, text: '비공개 생각' },
    { text: secondClaim + ' 일정은 별도 확인해 주세요.' },
  ] }, groundingMetadata: {
    webSearchQueries: ['사회복지 실습 공고'],
    groundingChunks: [{ web: { uri: 'https://welfare.net/a', title: '첫 공고' } }, { web: { uri: 'https://welfare.net/b', title: '둘째 공고' } }],
    groundingSupports: [
      { segment: { startIndex: 0, endIndex: Buffer.byteLength(firstClaim) }, groundingChunkIndices: [0] },
      { segment: { partIndex: 1, endIndex: Buffer.byteLength('비공개 생각') }, groundingChunkIndices: [0] },
      { segment: { partIndex: 2, startIndex: 0, endIndex: Buffer.byteLength(secondClaim) }, groundingChunkIndices: [1] },
      { segment: { partIndex: 2, endIndex: 1 }, groundingChunkIndices: [0] },
    ],
  } }] };
  const result = await runWebResearch({ ...input, provider: 'google' }, mocked(data));
  assert.equal(result.text, `${firstClaim} [첫 공고](https://welfare.net/a) 비용은 확인이 필요해요.\n\n${secondClaim} [둘째 공고](https://welfare.net/b) 일정은 별도 확인해 주세요.`);
  assert.ok(!result.text.includes('비공개'));
});

test('rejects unsafe public citation URLs, including normalized IP aliases', () => {
  for (const url of ['file:///etc/passwd', 'javascript:alert(1)', 'https://127.0.0.1/test', 'http://2130706433', 'http://0x7f000001', 'https://[::1]/', 'https://localhost/a', 'https://host.internal/a', 'https://example.org:444/a', 'https://user:pass@example.org/a', 'https://example.org/a\n']) assert.equal(publicResearchUrl(url), null, url);
  assert.equal(publicResearchUrl('https://www.welfare.net/notice?q=실습'), 'https://www.welfare.net/notice?q=%EC%8B%A4%EC%8A%B5');
});

test('native sources are bounded and model-invented markdown links are removed', async () => {
  const data = openai();
  data.output[1].content![0].text += ' [가짜 공고](https://fake-post.org/a)';
  data.output[0].action!.sources = Array.from({ length: 40 }, (_, i) => ({ url: `https://welfare.net/post/${i}`, title: `공고 ${i}` }));
  const result = await runWebResearch(input, mocked(data));
  assert.equal(result.sources.length, 12); assert.ok(!result.text.includes('https://fake-post.org'));
});

test('upstream errors never expose keys, response bodies or raw network errors', async () => {
  for (const fetcher of [mocked({ error: { message: input.key } }, 403), (async () => { throw new Error(`network ${input.key}`); }) as typeof fetch]) {
    await assert.rejects(runWebResearch(input, fetcher), error => {
      assert.ok(error instanceof WebResearchError); assert.ok(!error.message.includes(input.key)); return true;
    });
  }
});

test('oversized requests are rejected before spending and oversized responses are bounded', async () => {
  let requests = 0;
  await assert.rejects(runWebResearch({ ...input, query: 'x'.repeat(6_001) }, mocked({}, 200, () => { requests++; })), { code: 'invalid_input' });
  assert.equal(requests, 0);
  const tooLarge = (async () => new Response('x', { headers: { 'content-length': String(3 * 1024 * 1024) } })) as typeof fetch;
  await assert.rejects(runWebResearch(input, tooLarge), { code: 'response_limit' });
});

test('caller budgets are honored and capped before native calls', async () => {
  for (const [maxOutputTokens, maxSearchCalls, expectedTokens, expectedCalls] of [[900, 1, 900, 1], [100_000, 50, 4_000, 4]]) {
    await runWebResearch({ ...input, maxOutputTokens, maxSearchCalls }, mocked(openai(), 200, (_url, init) => {
      const body = JSON.parse(String(init.body)); assert.equal(body.max_output_tokens, expectedTokens); assert.equal(body.max_tool_calls, expectedCalls);
    }));
  }
});

test('search never follows a redirect on Workers-compatible fetch', async () => {
  let calls = 0;
  await assert.rejects(runWebResearch(input, async (_url, init) => {
    calls++;
    assert.equal(init?.redirect, 'manual');
    return new Response(null, {status: 302, headers: {location: 'https://example.org/redirect'}});
  }), (error: unknown) => error instanceof WebResearchError && error.code === 'redirect');
  assert.equal(calls, 1);
});
