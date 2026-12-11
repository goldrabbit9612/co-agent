type Provider = 'openai' | 'anthropic' | 'google';
type Json = Record<string, any>;

const MAX_STREAM_BYTES = 4 * 1024 * 1024;

export class ProviderStreamError extends Error {
  constructor(message = '답변을 받아오는 연결이 잠시 끊겼어요. 다시 시도해 주세요!') {
    super(message);
    this.name = 'ProviderStreamError';
  }
}

const invalid = () => new ProviderStreamError('AI의 응답을 끝까지 읽지 못했어요. 다시 시도해 주세요!');
const object = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value);
const indexOf = (value: unknown) => Number.isInteger(value) && Number(value) >= 0 && Number(value) < 10000 ? Number(value) : -1;

/** Consume SSE incrementally. Never include upstream bytes in a public error. */
async function consumeSse(response: Response, consume: (event: string, data: Json | '[DONE]') => boolean | void) {
  if (!response.ok || !response.body) throw new ProviderStreamError('AI 연결이 잠시 원활하지 않아요. 조금 뒤에 다시 시도해 주세요!');
  if (!/^text\/event-stream\b/i.test(response.headers.get('content-type') || '')) throw invalid();
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let buffer = '';
  let event = '';
  let data: string[] = [];
  let stopped = false;

  const dispatch = () => {
    if (!data.length) { event = ''; return; }
    const raw = data.join('\n');
    data = [];
    const kind = event;
    event = '';
    if (raw.trim() === '[DONE]') { stopped = consume(kind, '[DONE]') === true; return; }
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { throw invalid(); }
    if (!object(parsed)) throw invalid();
    if (kind === 'error' || parsed.type === 'error' || parsed.error) {
      throw new ProviderStreamError('AI가 답변을 이어가지 못했어요. 잠시 후 다시 시도해 주세요!');
    }
    stopped = consume(kind, parsed) === true;
  };
  const line = (value: string) => {
    if (!value) { dispatch(); return; }
    if (value.startsWith(':')) return;
    const colon = value.indexOf(':');
    const name = colon < 0 ? value : value.slice(0, colon);
    let content = colon < 0 ? '' : value.slice(colon + 1);
    if (content.startsWith(' ')) content = content.slice(1);
    if (name === 'event') event = content;
    else if (name === 'data') data.push(content);
  };
  const drain = (eof = false) => {
    while (!stopped) {
      const at = buffer.search(/[\r\n]/);
      if (at < 0) break;
      if (buffer[at] === '\r' && at === buffer.length - 1 && !eof) break;
      const width = buffer[at] === '\r' && buffer[at + 1] === '\n' ? 2 : 1;
      const value = buffer.slice(0, at);
      buffer = buffer.slice(at + width);
      line(value);
    }
    if (eof && !stopped) {
      if (buffer) { line(buffer); buffer = ''; }
      dispatch();
    }
  };

  try {
    while (!stopped) {
      const next = await reader.read();
      if (next.done) { buffer += decoder.decode(); drain(true); break; }
      size += next.value.byteLength;
      if (size > MAX_STREAM_BYTES) throw new ProviderStreamError('응답이 너무 길어 연결을 멈췄어요. 요청을 조금 나눠서 보내 주세요!');
      buffer += decoder.decode(next.value, { stream: true });
      drain();
    }
  } catch (error) {
    if (error instanceof ProviderStreamError) throw error;
    throw invalid();
  } finally {
    try { await reader.cancel(); } catch { /* A failed upstream can already be closed. */ }
    reader.releaseLock();
  }
}

/** Aggregate provider SSE for the existing tool loop while publishing only answer text. */
export async function readProviderStream(provider: Provider, response: Response, onText: (text: string) => void): Promise<any> {
  let completed = false;
  let result: Json = {};
  const items = new Map<number, Json>();
  const blocks = new Map<number, Json>();
  const openBlocks = new Set<number>();
  const argumentsByBlock = new Map<number, string>();
  const candidates = new Map<number, Json>();
  let claudeStarted = false;

  await consumeSse(response, (event, data) => {
    if (data === '[DONE]') {
      if (!completed) throw invalid();
      return true;
    }
    const type = data.type || event;
    if (provider === 'openai') {
      if (type === 'response.failed' || type === 'response.cancelled') throw new ProviderStreamError('AI가 답변을 마치지 못했어요. 다시 시도해 주세요!');
      if (type === 'response.created' && object(data.response)) result = data.response;
      const index = indexOf(data.output_index);
      if ((type === 'response.output_item.added' || type === 'response.output_item.done') && index >= 0 && object(data.item)) items.set(index, data.item);
      if (type === 'response.function_call_arguments.delta' && index >= 0 && typeof data.delta === 'string') {
        const item = items.get(index);
        if (item) item.arguments = (item.arguments || '') + data.delta;
      }
      if (type === 'response.function_call_arguments.done' && index >= 0 && typeof data.arguments === 'string') {
        const item = items.get(index);
        if (item) item.arguments = data.arguments;
      }
      if (type === 'response.output_text.delta' && typeof data.delta === 'string') {
        if (data.delta) onText(data.delta);
      }
      if (type === 'response.completed' || type === 'response.incomplete') {
        if (!object(data.response)) throw invalid();
        result = { ...data.response };
        if (!Array.isArray(result.output)) result.output = [...items.entries()].sort(([a], [b]) => a - b).map(([, item]) => item);
        if (!result.status) result.status = type === 'response.completed' ? 'completed' : 'incomplete';
        completed = true;
        return true;
      }
      return;
    }

    if (provider === 'anthropic') {
      if (type === 'message_start') {
        if (claudeStarted || !object(data.message)) throw invalid();
        claudeStarted = true;
        result = { ...data.message, content: [] };
      } else if (type === 'content_block_start') {
        const index = indexOf(data.index);
        if (!claudeStarted || index < 0 || blocks.has(index) || !object(data.content_block)) throw invalid();
        const block = { ...data.content_block };
        blocks.set(index, block);
        openBlocks.add(index);
        if (block.type === 'text' && typeof block.text === 'string' && block.text) onText(block.text);
      } else if (type === 'content_block_delta') {
        const index = indexOf(data.index);
        const block = blocks.get(index);
        if (!block || !openBlocks.has(index) || !object(data.delta)) throw invalid();
        const delta = data.delta;
        if (delta.type === 'text_delta' && block.type === 'text' && typeof delta.text === 'string') {
          block.text = (block.text || '') + delta.text;
          if (delta.text) onText(delta.text);
        } else if (delta.type === 'input_json_delta' && typeof delta.partial_json === 'string') {
          argumentsByBlock.set(index, (argumentsByBlock.get(index) || '') + delta.partial_json);
        } else if (delta.type === 'thinking_delta' && typeof delta.thinking === 'string') {
          // Kept only for the next tool request; never sent through onText.
          block.thinking = (block.thinking || '') + delta.thinking;
        } else if (delta.type === 'signature_delta' && typeof delta.signature === 'string') {
          block.signature = (block.signature || '') + delta.signature;
        } else if (delta.type === 'citations_delta' && object(delta.citation)) {
          block.citations = [...(block.citations || []), delta.citation];
        }
      } else if (type === 'content_block_stop') {
        const index = indexOf(data.index);
        const block = blocks.get(index);
        if (!block || !openBlocks.has(index)) throw invalid();
        const partial = argumentsByBlock.get(index);
        if (partial) {
          try { block.input = JSON.parse(partial); } catch { throw invalid(); }
          if (!object(block.input)) throw invalid();
        }
        openBlocks.delete(index);
      } else if (type === 'message_delta') {
        if (!claudeStarted) throw invalid();
        result = { ...result, ...(object(data.delta) ? data.delta : {}), usage: { ...(result.usage || {}), ...(object(data.usage) ? data.usage : {}) } };
      } else if (type === 'message_stop') {
        if (!claudeStarted || openBlocks.size || !result.stop_reason) throw invalid();
        result.content = [...blocks.entries()].sort(([a], [b]) => a - b).map(([, block]) => block);
        completed = true;
        return true;
      }
      return;
    }

    // Gemini streams complete response-shaped chunks. Finish metadata/usage may
    // follow answer text, so retain the last cumulative usage through EOF.
    for (const [key, value] of Object.entries(data)) if (key !== 'candidates') result[key] = value;
    for (const incoming of Array.isArray(data.candidates) ? data.candidates : []) {
      const index = incoming.index === undefined ? 0 : indexOf(incoming.index);
      if (!object(incoming) || index < 0) throw invalid();
      const previous = candidates.get(index) || { index, content: { role: 'model', parts: [] } };
      const parts: Json[] = previous.content.parts;
      for (const part of Array.isArray(incoming.content?.parts) ? incoming.content.parts : []) {
        if (!object(part)) throw invalid();
        if (index === 0 && !part.thought && typeof part.text === 'string' && part.text) onText(part.text);
        const last = parts[parts.length - 1];
        // Merge plain token fragments so downstream extraction doesn't insert
        // line breaks between tokens. Signed parts keep their exact boundaries.
        const plain = (v: Json) => typeof v.text === 'string' && Object.keys(v).every(k => k === 'text' || k === 'thought');
        if (last && plain(last) && plain(part) && !!last.thought === !!part.thought) last.text += part.text;
        else parts.push({ ...part });
      }
      candidates.set(index, { ...previous, ...incoming, content: { ...previous.content, ...(incoming.content || {}), parts } });
    }
    if (candidates.size) completed = [...candidates.values()].every(candidate => !!candidate.finishReason);
    else if (result.promptFeedback?.blockReason) completed = true;
  });

  if (!completed) throw invalid();
  if (provider === 'google') result.candidates = [...candidates.entries()].sort(([a], [b]) => a - b).map(([, candidate]) => candidate);
  return result;
}
