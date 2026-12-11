import test from 'node:test';
import assert from 'node:assert/strict';
import { ProviderStreamError, readProviderStream } from '../lib/provider-stream.ts';

const encode = new TextEncoder();
const frame = (data: unknown, name = '', newline = '\n') => `${name ? `event: ${name}${newline}` : ''}data: ${JSON.stringify(data)}${newline}${newline}`;
function response(text: string, chunkSize = 7) {
  const bytes = encode.encode(text);
  let offset = 0;
  return new Response(new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset >= bytes.length) { controller.close(); return; }
      controller.enqueue(bytes.slice(offset, offset += chunkSize));
    },
  }), { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } });
}

test('OpenAI emits real UTF-8 deltas before completion and returns authoritative output and usage', async () => {
  let control!: ReadableStreamDefaultController<Uint8Array>;
  let seen!: () => void;
  const firstDelta = new Promise<void>(resolve => { seen = resolve; });
  let cancelled = false;
  const source = new Response(new ReadableStream<Uint8Array>({ start(c) { control = c; }, cancel() { cancelled = true; } }), { headers: { 'Content-Type': 'text/event-stream' } });
  const chunks: string[] = [];
  let finished = false;
  const pending = readProviderStream('openai', source, text => { chunks.push(text); seen(); }).then(value => { finished = true; return value; });
  control.enqueue(encode.encode(frame({ type: 'response.output_text.delta', delta: '확인해 볼게요!' })));
  await firstDelta;
  assert.equal(finished, false);
  assert.deepEqual(chunks, ['확인해 볼게요!']);
  const final = { id: 'resp_1', status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: '확인해 볼게요!' }] }], usage: { input_tokens: 10, output_tokens: 4 } };
  control.enqueue(encode.encode(frame({ type: 'response.completed', response: final })));
  assert.deepEqual(await pending, final);
  assert.equal(cancelled, true);
});

test('OpenAI retains fragmented function arguments while suppressing reasoning events', async () => {
  const values: string[] = [];
  const source = ': heartbeat\r\n\r\n' + [
    { type: 'response.created', response: { id: 'resp_tool' } },
    { type: 'response.output_item.added', output_index: 0, item: { type: 'function_call', call_id: 'call_1', name: 'list_connections', arguments: '' } },
    { type: 'response.function_call_arguments.delta', output_index: 0, delta: '{"kind":' },
    { type: 'response.function_call_arguments.delta', output_index: 0, delta: '"네이버"}' },
    { type: 'response.reasoning_summary_text.delta', delta: 'private thought' },
    { type: 'response.completed', response: { id: 'resp_tool', status: 'completed', usage: { input_tokens: 9, output_tokens: 2 } } },
  ].map(value => frame(value, value.type, '\r\n')).join('');
  const result = await readProviderStream('openai', response(source, 1), text => values.push(text));
  assert.deepEqual(values, []);
  assert.equal(result.output[0].arguments, '{"kind":"네이버"}');
  assert.equal(result.output[0].call_id, 'call_1');
});

test('OpenAI handles explicit incomplete terminal response and never invents answer chunks', async () => {
  const values: string[] = [];
  const result = await readProviderStream('openai', response(frame({ type: 'response.incomplete', response: { status: 'incomplete', output: [{ type: 'message', content: [{ type: 'output_text', text: '부분 답변' }] }], incomplete_details: { reason: 'max_output_tokens' } } })), value => values.push(value));
  assert.equal(result.status, 'incomplete');
  assert.deepEqual(values, []);
});

const claudeStart = { type: 'message_start', message: { id: 'msg_1', role: 'assistant', type: 'message', model: 'test-model', content: [], usage: { input_tokens: 20, cache_read_input_tokens: 3, output_tokens: 1 } } };
test('Claude aggregates text, fragmented tool JSON and cumulative usage without revealing thoughts', async () => {
  const values: string[] = [];
  const events = [
    claudeStart,
    { type: 'ping' },
    { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'private thought' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'opaque-signature' } },
    { type: 'content_block_stop', index: 0 },
    { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: '메일을 ' } },
    { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: '확인할게요!' } },
    { type: 'content_block_stop', index: 1 },
    { type: 'content_block_start', index: 2, content_block: { type: 'tool_use', id: 'tool_1', name: 'count_mail', input: {} } },
    { type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: '{"date":' } },
    { type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: '"2026-12-12"}' } },
    { type: 'content_block_stop', index: 2 },
    { type: 'message_delta', delta: { stop_reason: 'tool_use', stop_sequence: null }, usage: { output_tokens: 12 } },
    { type: 'message_stop' },
  ];
  const result = await readProviderStream('anthropic', response(events.map(value => frame(value)).join(''), 2), value => values.push(value));
  assert.equal(values.join(''), '메일을 확인할게요!');
  assert.deepEqual(result.content[2].input, { date: '2026-12-12' });
  assert.equal(result.content[0].signature, 'opaque-signature');
  assert.deepEqual(result.usage, { input_tokens: 20, cache_read_input_tokens: 3, output_tokens: 12 });
  assert.equal(result.stop_reason, 'tool_use');
});

test('Claude rejects malformed tool arguments and unfinished content blocks', async () => {
  const start = [claudeStart, { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'tool_1', name: 'count_mail', input: {} } }];
  for (const ending of [
    [{ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '{"bad":' } }, { type: 'content_block_stop', index: 0 }],
    [{ type: 'message_delta', delta: { stop_reason: 'tool_use' } }, { type: 'message_stop' }],
  ]) await assert.rejects(readProviderStream('anthropic', response([...start, ...ending].map(value => frame(value)).join('')), () => {}), ProviderStreamError);
});

test('Gemini merges visible token fragments, retains signed calls and captures final cumulative usage', async () => {
  const values: string[] = [];
  const call = { functionCall: { name: 'count_mail', args: { date: '2026-12-12' } }, thoughtSignature: 'opaque-signature' };
  const events = [
    { candidates: [{ index: 0, content: { role: 'model', parts: [{ thought: true, text: 'private thought' }] } }], usageMetadata: { promptTokenCount: 10 } },
    { candidates: [{ index: 0, content: { parts: [{ text: '확인해 ' }] } }] },
    { candidates: [{ index: 0, content: { parts: [{ text: '볼게요!' }] } }] },
    { candidates: [{ index: 0, content: { parts: [call] }, finishReason: 'STOP' }] },
    { usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 8, thoughtsTokenCount: 4, totalTokenCount: 22 }, modelVersion: 'test-model' },
  ];
  const result = await readProviderStream('google', response(events.map(value => frame(value)).join(''), 1), value => values.push(value));
  assert.deepEqual(values, ['확인해 ', '볼게요!']);
  assert.deepEqual(result.candidates[0].content.parts, [{ thought: true, text: 'private thought' }, { text: '확인해 볼게요!' }, call]);
  assert.equal(result.usageMetadata.totalTokenCount, 22);
  assert.equal(result.modelVersion, 'test-model');
});

test('Gemini handles multiline SSE data and only streams the primary candidate', async () => {
  const values: string[] = [];
  const raw = 'data: {"candidates": [\r\ndata: {"index":0,"content":{"parts":[{"text":"첫 답변"}]},"finishReason":"STOP"},\r\ndata: {"index":1,"content":{"parts":[{"text":"다른 답변"}]},"finishReason":"STOP"}]}\r\n\r\ndata: [DONE]\r\n\r\n';
  const result = await readProviderStream('google', response(raw, 3), text => values.push(text));
  assert.deepEqual(values, ['첫 답변']);
  assert.equal(result.candidates.length, 2);
});

test('Gemini blocked prompt is a terminal response, without a fabricated answer', async () => {
  const values: string[] = [];
  const result = await readProviderStream('google', response(frame({ promptFeedback: { blockReason: 'SAFETY' } })), text => values.push(text));
  assert.deepEqual(result.candidates, []);
  assert.equal(result.promptFeedback.blockReason, 'SAFETY');
  assert.deepEqual(values, []);
});

test('all providers reject truncation rather than returning partial success', async () => {
  const samples = {
    openai: { type: 'response.output_text.delta', delta: 'partial' },
    anthropic: claudeStart,
    google: { candidates: [{ content: { parts: [{ text: 'partial' }] } }] },
  } as const;
  for (const provider of ['openai', 'anthropic', 'google'] as const) {
    await assert.rejects(readProviderStream(provider, response(frame(samples[provider])), () => {}), ProviderStreamError);
    await assert.rejects(readProviderStream(provider, response(frame(samples[provider]) + 'data: [DONE]\n\n'), () => {}), ProviderStreamError);
  }
});

test('provider failures and transport errors never expose upstream private messages', async () => {
  for (const provider of ['openai', 'anthropic', 'google'] as const) {
    await assert.rejects(readProviderStream(provider, response(frame({ error: { message: 'sk-secret private upstream detail' } }, 'error')), () => {}), error => error instanceof ProviderStreamError && !error.message.includes('sk-secret'));
  }
  await assert.rejects(readProviderStream('openai', response(frame({ type: 'response.failed', response: { error: { message: 'sk-secret' } } })), () => {}), error => error instanceof ProviderStreamError && !error.message.includes('sk-secret'));
  const broken = new Response(new ReadableStream({ start(controller) { controller.error(new Error('sk-secret transport')); } }), { headers: { 'Content-Type': 'text/event-stream' } });
  await assert.rejects(readProviderStream('openai', broken, () => {}), error => error instanceof ProviderStreamError && !error.message.includes('sk-secret'));
});

test('malformed JSON, wrong content type and oversized streams fail safely', async () => {
  await assert.rejects(readProviderStream('openai', response('data: {"bad":\n\n'), () => {}), ProviderStreamError);
  await assert.rejects(readProviderStream('openai', new Response('{"output":[]}', { headers: { 'Content-Type': 'application/json' } }), () => {}), ProviderStreamError);
  await assert.rejects(readProviderStream('google', response(':' + 'x'.repeat(4 * 1024 * 1024), 65536), () => {}), error => error instanceof ProviderStreamError && error.message.includes('너무 길어'));
});
