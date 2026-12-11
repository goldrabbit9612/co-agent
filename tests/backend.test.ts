import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
// Node's built-in TypeScript stripping executes the same implementation tested here.
// @ts-ignore -- this test is run directly with Node, without emitting JavaScript.
import { handleApp, handleChat, handleFile } from '../lib/server.ts';

// Synthetic credentials used only by the in-memory test doubles.
const MOCK_PRIVATE_PROVIDER_KEY = crypto.randomUUID();
const MOCK_PROVIDER_KEY = crypto.randomUUID();
const MOCK_MODEL_KEY = crypto.randomUUID();
const MOCK_PRIVATE_OFFICE_KEY = crypto.randomUUID();
const MOCK_OFFICE_KEY = crypto.randomUUID();
const MOCK_APP_PASSWORD = crypto.randomUUID();
const MOCK_OTHER_APP_PASSWORD = crypto.randomUUID();
const MOCK_CONNECTOR_KEY = crypto.randomUUID();

class Statement {
  db: DatabaseSync;
  sql: string;
  args: any[];
  constructor(db: DatabaseSync, sql: string, args: any[] = []) { this.db = db; this.sql = sql; this.args = args; }
  bind(...args: any[]) { return new Statement(this.db, this.sql, args); }
  async first(column?: string) { const row = this.db.prepare(this.sql).get(...this.args) as any; return row ? column ? row[column] : row : null; }
  async all() { return { success: true, results: this.db.prepare(this.sql).all(...this.args), meta: { changes: 0 } }; }
  async run() { const r = this.db.prepare(this.sql).run(...this.args); return { success: true, results: [], meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; }
  async raw() { return this.db.prepare(this.sql).all(...this.args).map(Object.values); }
}

class MemoryD1 {
  sqlite = new DatabaseSync(':memory:');
  prepare(sql: string) { return new Statement(this.sqlite, sql); }
  async batch(statements: Statement[]) {
    this.sqlite.exec('BEGIN');
    try {
      const values = [];
      for (const statement of statements) {
        values.push(/^\s*(SELECT|WITH)\b/i.test(statement.sql) ? await statement.all() : await statement.run());
      }
      this.sqlite.exec('COMMIT');
      return values;
    } catch (e) { this.sqlite.exec('ROLLBACK'); throw e; }
  }
  async exec(sql: string) { this.sqlite.exec(sql); return { count: 1, duration: 0 }; }
}

class MemoryR2 {
  objects = new Map<string, { data: Uint8Array; options: any }>();
  async put(key: string, value: any, options: any = {}) {
    let data: Uint8Array;
    if (typeof value === 'string') data = new TextEncoder().encode(value);
    else if (value instanceof ArrayBuffer) data = new Uint8Array(value);
    else if (value instanceof Uint8Array) data = value;
    else data = new Uint8Array(await new Response(value).arrayBuffer());
    this.objects.set(key, { data, options });
    return { key, size: data.length };
  }
  async get(key: string) {
    const item = this.objects.get(key);
    if (!item) return null;
    return {
      key, size: item.data.length,
      body: new Response(item.data as any).body,
      httpMetadata: item.options.httpMetadata || {},
      arrayBuffer: async () => item.data.buffer.slice(item.data.byteOffset, item.data.byteOffset + item.data.byteLength),
      text: async () => new TextDecoder().decode(item.data),
      writeHttpMetadata: (headers: Headers) => { if (item.options.httpMetadata?.contentType) headers.set('Content-Type', item.options.httpMetadata.contentType); },
    };
  }
  async delete(key: string | string[]) { for (const id of Array.isArray(key) ? key : [key]) this.objects.delete(id); }
}

function fixture() {
  const DB = new MemoryD1();
  const dir = new URL('../drizzle/', import.meta.url);
  for (const file of readdirSync(dir).filter(name => name.endsWith('.sql')).sort()) DB.sqlite.exec(readFileSync(new URL(file, dir), 'utf8').replace(/--> statement-breakpoint/g, ''));
  return { DB, BUCKET: new MemoryR2(), VAULT_SECRET: Buffer.alloc(32, 11).toString('base64') } as any;
}

function request(path: string, options: { user?: string | null; action?: string; payload?: any; body?: any; origin?: string | null; method?: string } = {}) {
  const headers: Record<string, string> = {};
  if (options.user !== null) headers['oai-authenticated-user-id'] = options.user || 'alice';
  const body = options.body ?? (options.action ? { action: options.action, payload: options.payload || {} } : undefined);
  if (body !== undefined) { headers['Content-Type'] = 'application/json'; if (options.origin !== null) headers.Origin = options.origin || 'https://jamong.test'; }
  return new Request(`https://jamong.test${path}`, { method: options.method || (body !== undefined ? 'POST' : 'GET'), headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}

async function state(env: any, user = 'alice') {
  const response = await handleApp(request('/api/app', { user }), env);
  assert.equal(response.status, 200, await response.clone().text());
  return await response.json() as any;
}

async function act(env: any, action: string, payload: any, user = 'alice') {
  const response = await handleApp(request('/api/app', { user, action, payload }), env);
  assert.equal(response.status, 200, await response.clone().text());
  return await response.json() as any;
}

test('API requires a trusted authenticated identity', async () => {
  const env = fixture();
  for (const [handler, path] of [[handleApp, '/api/app'], [handleChat, '/api/chat']] as const) {
    const response = await handler(request(path, { user: null, ...(path.endsWith('chat') ? { body: { text: 'test' } } : {}) }), env);
    assert.equal(response.status, 401);
  }
  const file = await handleFile(request('/api/files/missing', { user: null }), env, 'missing');
  assert.equal(file.status, 401);
});

test('cross-origin mutations are rejected before storing records', async () => {
  const env = fixture();
  const response = await handleApp(request('/api/app', { action: 'saveMemory', payload: { content: 'injected' }, origin: 'https://attacker.test' }), env);
  assert.equal(response.status, 403);
  assert.equal((await state(env)).memories.length, 0);
});

test('saved records are isolated between users and deletions cannot cross ownership', async () => {
  const env = fixture();
  await act(env, 'saveContact', { name: 'Alice private contact', email: 'contact@example.com' });
  await act(env, 'saveMemory', { content: 'Private knowledge', title: 'Private' });
  const alice = await state(env);
  const bob = await state(env, 'bob');
  assert.equal(alice.contacts.length, 1);
  assert.equal(alice.memories.length, 1);
  assert.equal(bob.contacts.length, 0);
  assert.equal(bob.memories.length, 0);
  const deletion = await handleApp(request('/api/app', { user: 'bob', action: 'deleteContact', payload: { id: alice.contacts[0].id } }), env);
  assert.ok([200, 404].includes(deletion.status));
  assert.equal((await state(env)).contacts.length, 1);
});

function providerMock(provider: string, onGeneration?: (url: string, body: any, headers: Headers) => void) {
  return async (input: any, init: any = {}) => {
    const url = String(input instanceof Request ? input.url : input);
    const headers = new Headers(init.headers);
    if (!init.method || init.method === 'GET') {
      if (provider === 'openai') return Response.json({ data: [{ id: 'gpt-test', created: 1000, owned_by: 'openai' }] });
      if (provider === 'anthropic') return Response.json({ data: [{ id: 'claude-test', display_name: 'Claude test', lifecycle: 'active' }], has_more: false });
      return Response.json({ models: [{ name: 'models/gemini-test', displayName: 'Gemini test', supportedGenerationMethods: ['generateContent'] }] });
    }
    const body = JSON.parse(init.body);
    onGeneration?.(url, body, headers);
    if (provider === 'openai') return Response.json({ id: 'response-test', status: 'completed', output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '테스트 응답입니다.' }] }], usage: { input_tokens: 120, output_tokens: 45 } });
    if (provider === 'anthropic') return Response.json({ id: 'message-test', role: 'assistant', content: [{ type: 'text', text: '테스트 응답입니다.' }], stop_reason: 'end_turn', usage: { input_tokens: 120, output_tokens: 45 } });
    return Response.json({ candidates: [{ content: { role: 'model', parts: [{ text: '테스트 응답입니다.' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 45, totalTokenCount: 165 } });
  };
}

test('provider credentials are encrypted at rest and never returned in application state', async () => {
  const env = fixture();
  const savedFetch = globalThis.fetch;
  const key = MOCK_PRIVATE_PROVIDER_KEY;
  try {
    globalThis.fetch = providerMock('openai') as typeof fetch;
    await act(env, 'saveProvider', { id: 'openai', key, model: 'gpt-test' });
    const loaded = await state(env);
    assert.equal(loaded.providers.find((p: any) => p.id === 'openai')?.connected, true);
    assert.ok(!JSON.stringify(loaded).includes(key));
    const tables = env.DB.sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
    const raw = tables.map((t: any) => env.DB.sqlite.prepare(`SELECT * FROM "${t.name.replaceAll('"', '""')}"`).all());
    assert.ok(!JSON.stringify(raw).includes(key), 'The database must not contain the raw API key');
  } finally { globalThis.fetch = savedFetch; }
});

for (const provider of ['openai', 'anthropic', 'google']) {
  test(`${provider} adapter sends its provider contract and persists a real parsed reply`, async () => {
    const env = fixture();
    const savedFetch = globalThis.fetch;
    const model = provider === 'openai' ? 'gpt-test' : provider === 'anthropic' ? 'claude-test' : 'gemini-test';
    let calls = 0;
    try {
      globalThis.fetch = providerMock(provider, (url, body, headers) => {
        calls += 1;
        if (provider === 'openai') {
          assert.equal(url, 'https://api.openai.com/v1/responses');
          assert.equal(body.model, model);
          assert.equal(body.store, false);
          assert.ok(headers.get('authorization')?.startsWith('Bearer '));
        } else if (provider === 'anthropic') {
          assert.equal(url, 'https://api.anthropic.com/v1/messages');
          assert.equal(body.model, model);
          assert.equal(headers.get('anthropic-version'), '2026-10-21');
          assert.equal(body.temperature, undefined);
          assert.equal(body.top_p, undefined);
          assert.equal(body.top_k, undefined);
        } else {
          assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-test:generateContent');
          assert.ok(headers.get('x-goog-api-key'));
          assert.ok(body.contents.some((message: any) => message.role === 'user'));
        }
      }) as typeof fetch;
      await act(env, 'saveProvider', { id: provider, key: MOCK_PROVIDER_KEY, model });
      const response = await handleChat(request('/api/chat', { body: { provider, model, text: '안녕하세요', attachmentIds: [], requestId: crypto.randomUUID() } }), env);
      assert.equal(response.status, 200, await response.clone().text());
      const result = await response.json() as any;
      assert.equal(calls, 1);
      assert.equal(result.conversation.messages.at(-1).role, 'assistant');
      assert.equal(result.conversation.messages.at(-1).content, '테스트 응답입니다.');
      const loaded = await state(env);
      assert.equal(loaded.conversations[0].messages.at(-1).content, '테스트 응답입니다.');
      assert.equal(loaded.usage.inputTokens, 120);
      assert.equal(loaded.usage.outputTokens, 45);
      assert.equal((await state(env, 'bob')).conversations.length, 0);
    } finally { globalThis.fetch = savedFetch; }
  });
}

for (const provider of ['openai', 'anthropic', 'google']) {
  test(`${provider} sends a saved PDF using the provider's native document format`, async () => {
    const env = fixture();
    const savedFetch = globalThis.fetch;
    const model = provider === 'openai' ? 'gpt-test' : provider === 'anthropic' ? 'claude-test' : 'gemini-test';
    const pdf = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF');
    const encoded = pdf.toString('base64');
    let calls = 0;
    try {
      globalThis.fetch = providerMock(provider, (_url, body) => {
        calls += 1;
        if (provider === 'openai') {
          const part = body.input.at(-1).content.find((item: any) => item.type === 'input_file');
          assert.equal(part.filename, 'report.pdf');
          assert.equal(part.file_data, `data:application/pdf;base64,${encoded}`);
        } else if (provider === 'anthropic') {
          const part = body.messages.at(-1).content.find((item: any) => item.type === 'document');
          assert.equal(part.source.type, 'base64');
          assert.equal(part.source.media_type, 'application/pdf');
          assert.equal(part.source.data, encoded);
        } else {
          const part = body.contents.at(-1).parts.find((item: any) => item.inlineData?.mimeType === 'application/pdf');
          assert.equal(part.inlineData.data, encoded);
        }
      }) as typeof fetch;
      await act(env, 'saveProvider', { id: provider, key: MOCK_PROVIDER_KEY, model });
      await act(env, 'saveFile', { name: 'report.pdf', type: 'application/pdf', content: encoded, size: pdf.length });
      const loaded = await state(env);
      assert.equal(loaded.files[0].aiReadable, true);
      const response = await handleChat(request('/api/chat', { body: { provider, model, text: '첨부 PDF를 요약해 줘', attachmentIds: [loaded.files[0].id], requestId: crypto.randomUUID() } }), env);
      assert.equal(response.status, 200, await response.clone().text());
      assert.equal(calls, 1);
      const result = await response.json() as any;
      assert.equal(result.conversation.messages.at(-1).content, '테스트 응답입니다.');
    } finally { globalThis.fetch = savedFetch; }
  });
}

test('a repeated request ID cannot charge the provider twice', async () => {
  const env = fixture();
  const savedFetch = globalThis.fetch;
  let generations = 0;
  try {
    globalThis.fetch = providerMock('openai', () => { generations += 1; }) as typeof fetch;
    await act(env, 'saveProvider', { id: 'openai', key: MOCK_PROVIDER_KEY, model: 'gpt-test' });
    const body = { provider: 'openai', model: 'gpt-test', text: '중복 방지', attachmentIds: [], requestId: crypto.randomUUID() };
    const first = await handleChat(request('/api/chat', { body }), env);
    assert.equal(first.status, 200, await first.clone().text());
    const second = await handleChat(request('/api/chat', { body }), env);
    assert.ok([200, 409].includes(second.status), await second.clone().text());
    assert.equal(generations, 1);
  } finally { globalThis.fetch = savedFetch; }
});

test('uploaded files download faithfully and remain inaccessible to other users', async () => {
  const env = fixture();
  const contents = '사내 문서\nprivate test data';
  await act(env, 'saveFile', { name: 'memo.txt', type: 'text/plain', content: Buffer.from(contents).toString('base64'), size: Buffer.byteLength(contents) });
  const loaded = await state(env);
  assert.equal(loaded.files.length, 1);
  const id = loaded.files[0].id;
  const own = await handleFile(request(`/api/files/${id}`), env, id);
  assert.equal(own.status, 200);
  assert.equal(await own.text(), contents);
  const other = await handleFile(request(`/api/files/${id}`, { user: 'bob' }), env, id);
  assert.equal(other.status, 404);
});

test('provider errors are visible without fabricating successful assistant output', async () => {
  const env = fixture();
  const savedFetch = globalThis.fetch;
  try {
    globalThis.fetch = providerMock('openai') as typeof fetch;
    await act(env, 'saveProvider', { id: 'openai', key: MOCK_PROVIDER_KEY, model: 'gpt-test' });
    globalThis.fetch = (async () => Response.json({ error: { message: 'Unauthorized' } }, { status: 401 })) as typeof fetch;
    const response = await handleChat(request('/api/chat', { body: { provider: 'openai', model: 'gpt-test', text: '실패 테스트', attachmentIds: [], requestId: crypto.randomUUID() } }), env);
    assert.ok(response.status >= 400);
    const result = await response.json() as any;
    assert.ok(result.error);
    const loaded = await state(env);
    assert.ok(loaded.conversations.every((c: any) => c.messages.every((m: any) => m.role !== 'assistant')));
  } finally { globalThis.fetch = savedFetch; }
});

for (const provider of ['openai', 'anthropic', 'google']) {
  test(`${provider} executes a native memory tool and returns its result to the model`, async () => {
    const env = fixture();
    const savedFetch = globalThis.fetch;
    const model = provider === 'openai' ? 'gpt-test' : provider === 'anthropic' ? 'claude-test' : 'gemini-test';
    const storedMemory = '주간 보고는 월요일 오전에 작성합니다.';
    let generations = 0;
    const base = providerMock(provider);
    try {
      globalThis.fetch = (async (input: any, init: any = {}) => {
        if (init.method !== 'POST') return base(input, init);
        generations += 1;
        if (generations === 1) {
          if (provider === 'openai') return Response.json({ status: 'completed', output: [{ type: 'function_call', call_id: 'call-memory', name: 'save_memory', arguments: JSON.stringify({ content: storedMemory }) }], usage: { input_tokens: 10, output_tokens: 10 } });
          if (provider === 'anthropic') return Response.json({ content: [{ type: 'tool_use', id: 'call-memory', name: 'save_memory', input: { content: storedMemory } }], stop_reason: 'tool_use', usage: { input_tokens: 10, output_tokens: 10 } });
          return Response.json({ candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: 'save_memory', args: { content: storedMemory } }, thoughtSignature: 'test-signature' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 10 } });
        }
        const body = JSON.parse(init.body);
        if (provider === 'openai') {
          const result = body.input.find((item: any) => item.type === 'function_call_output');
          assert.equal(result.call_id, 'call-memory');
          assert.equal(JSON.parse(result.output).saved, true);
        } else if (provider === 'anthropic') {
          const result = body.messages.at(-1).content[0];
          assert.equal(result.type, 'tool_result');
          assert.equal(result.tool_use_id, 'call-memory');
          assert.equal(JSON.parse(result.content).saved, true);
        } else {
          const preservedCall = body.contents.at(-2).parts[0];
          assert.equal(preservedCall.thoughtSignature, 'test-signature');
          const result = body.contents.at(-1).parts[0].functionResponse;
          assert.equal(result.name, 'save_memory');
          assert.equal(result.response.saved, true);
        }
        return base(input, init);
      }) as typeof fetch;
      await act(env, 'saveProvider', { id: provider, key: MOCK_PROVIDER_KEY, model });
      const response = await handleChat(request('/api/chat', { body: { provider, model, text: '주간 보고 일정을 기억해 줘', requestId: crypto.randomUUID() } }), env);
      assert.equal(response.status, 200, await response.clone().text());
      assert.equal(generations, 2);
      const loaded = await state(env);
      assert.equal(loaded.memories.length, 1);
      assert.equal(loaded.memories[0].content, storedMemory);
      const progress=loaded.conversations[0].messages.at(-1).progress.filter((event:any)=>event.task);
      assert.equal(progress.length,2,'Non-streaming responses also retain actual task progress');
      assert.deepEqual(progress.map((event:any)=>event.phase),['working','done']);
      assert.equal(progress[0].task.id,progress[1].task.id);
      assert.equal(progress[0].task.title,'기억 저장');
      assert.ok(progress.every((event:any)=>Number.isFinite(Date.parse(event.at))));
      assert.equal(loaded.usage.inputTokens, 130);
      assert.equal(loaded.usage.outputTokens, 55);
      assert.equal(loaded.usage.requests, 2);
    } finally { globalThis.fetch = savedFetch; }
  });
}

function autoMock(onGeneration?: (provider:string,body:any)=>void) {
 return async (input:any,init:any={})=>{
  const url=String(input);const p=url.includes('anthropic')?'anthropic':url.includes('googleapis')?'google':'openai';
  if(init.method!=='POST'){
   if(p==='openai')return Response.json({data:[{id:'gpt-6.2-astra'},{id:'gpt-6.2-sol'}]});
   if(p==='anthropic')return Response.json({data:[{id:'claude-opus-5-5',line:'opus',lifecycle:'active'}],has_more:false});
   return Response.json({models:[{name:'models/gemini-4-carbon',supportedGenerationMethods:['generateContent']}]});
  }
  return providerMock(p,(_url,body)=>onGeneration?.(p,body))(input,init);
 };
}
test('all three connected APIs work with blank model selections and auto route per message',async()=>{
 const env=fixture(),saved=globalThis.fetch;const used:string[]=[];
 try{
  globalThis.fetch=autoMock(p=>used.push(p)) as typeof fetch;
  for(const id of ['openai','anthropic','google'])await act(env,'saveProvider',{id,key:MOCK_PROVIDER_KEY,model:''});
  assert.ok((await state(env)).providers.every((p:any)=>p.connected&&!p.model));
  let response=await handleChat(request('/api/chat',{body:{provider:'auto',routingMode:'auto',text:'업무프로그램 API 연동 서버를 구현하고 테스트해 줘',requestId:'auto-first'}}),env);
  assert.equal(response.status,200,await response.clone().text());const first=await response.json() as any;
  assert.equal(first.routing.mode,'auto');assert.equal(first.routing.category,'coding');
  assert.equal(first.routing.provider,'anthropic');assert.equal(first.routing.model,'claude-opus-5-5');
  response=await handleChat(request('/api/chat',{body:{conversationId:first.conversation.id,provider:'auto',routingMode:'auto',text:'이번에는 매출 데이터를 분석해 줘',requestId:'auto-next'}}),env);
  assert.equal(response.status,200,await response.clone().text());const second=await response.json() as any;
  assert.equal(second.routing.provider,'openai');assert.equal(second.conversation.messages[1].provider,'anthropic');
  assert.equal(second.conversation.messages[3].provider,'openai');assert.deepEqual(used,['anthropic','openai']);
 }finally{globalThis.fetch=saved;}
});
test('automatic request deduplication survives model catalog changes and avoids another paid call',async()=>{
 const env=fixture(),saved=globalThis.fetch;let calls=0;
 try{
  globalThis.fetch=autoMock(()=>calls++) as typeof fetch;
  await act(env,'saveProvider',{id:'openai',key:MOCK_PROVIDER_KEY,model:''});
  const body={text:'통계 분석',routingMode:'auto',provider:'auto',requestId:'stable-auto'};
  const first=await handleChat(request('/api/chat',{body}),env);assert.equal(first.status,200,await first.clone().text());
  await act(env,'disconnectProvider',{id:'openai'});
  const second=await handleChat(request('/api/chat',{body}),env);assert.equal(second.status,200,await second.clone().text());
  assert.equal(calls,1);assert.deepEqual(await second.json(),await first.json());
 }finally{globalThis.fetch=saved;}
});
test('empty auto catalog refreshes; an inaccessible other provider does not block a valid one',async()=>{
 const env=fixture(),saved=globalThis.fetch;let generations=0;
 try{
  globalThis.fetch=autoMock(()=>generations++) as typeof fetch;
  for(const id of ['openai','anthropic'])await act(env,'saveProvider',{id,key:MOCK_PROVIDER_KEY,model:''});
  for(const row of env.DB.sqlite.prepare("SELECT id,data FROM entities WHERE kind='provider'").all() as any[]){const p=JSON.parse(row.data);p.models=[];p.checkedAt=null;env.DB.sqlite.prepare("UPDATE entities SET data=? WHERE kind='provider' AND id=?").run(JSON.stringify(p),row.id);}
  const base=autoMock(()=>generations++);
  globalThis.fetch=(async(input:any,init:any={})=>String(input).includes('anthropic')?Response.json({error:{}},{status:401}):base(input,init)) as typeof fetch;
  const res=await handleChat(request('/api/chat',{body:{text:'광고 문구 작성',requestId:'fresh-auto'}}),env);
  assert.equal(res.status,200,await res.clone().text());assert.equal((await res.json() as any).routing.provider,'openai');assert.equal(generations,1);
 }finally{globalThis.fetch=saved;}
});
test('auto mode reports no connection and preserves manually selected models',async()=>{
 const env=fixture(),saved=globalThis.fetch;
 try{
  let res=await handleChat(request('/api/chat',{body:{text:'안녕',requestId:'no-key-auto'}}),env);
  assert.equal(res.status,400);assert.match((await res.json() as any).error,/API 키/);
  let model='';globalThis.fetch=autoMock((_p,b)=>model=b.model) as typeof fetch;
  await act(env,'saveProvider',{id:'openai',key:MOCK_PROVIDER_KEY,model:'gpt-6.2-astra'});
  await act(env,'saveProvider',{id:'openai',model:''});assert.equal((await state(env)).providers[0].model,'');
  res=await handleChat(request('/api/chat',{body:{provider:'openai',model:'gpt-6.2-sol',routingMode:'manual',text:'통계 분석',requestId:'manual-specific'}}),env);
  assert.equal(res.status,200,await res.clone().text());assert.equal(model,'gpt-6.2-sol');assert.equal((await res.json() as any).routing.mode,'manual');
 }finally{globalThis.fetch=saved;}
});
test('new scheduled tasks can save and execute using automatic model selection',async()=>{
 const env=fixture(),saved=globalThis.fetch;
 try{
  globalThis.fetch=autoMock() as typeof fetch;
  await act(env,'saveProvider',{id:'openai',key:MOCK_PROVIDER_KEY,model:''});
  const savedTask=await act(env,'saveTask',{title:'매출 분석',prompt:'매출 데이터를 분석해 줘',time:'09:00',repeat:'daily',enabled:false,provider:'auto',model:'',routingMode:'auto'});
  assert.equal(savedTask.task.routingMode,'auto');
  const result=await act(env,'runTask',{id:savedTask.task.id});assert.equal(result.routing.mode,'auto');assert.equal(result.task.status,'completed');
 }finally{globalThis.fetch=saved;}
});

const connectionDraft = (extra: any = {}) => ({name:'한평생오피스',serviceId:'hanpyeongsaeng',description:'업무 자료 조회',protocol:'http',endpoint:'https://office.mycompany.com/api/report',authType:'bearer',secret:MOCK_OFFICE_KEY,...extra});
function connectionFetch(remote: (input:any, init:any)=>Promise<Response>, modelCall?: any) {
 const base=providerMock('openai');let generations=0;
 return async(input:any,init:any={})=>{
  const url=String(input);
  if(url.startsWith('https://cloudflare-dns.com/'))return Response.json({Status:0,Answer:[{type:1,data:'93.184.216.34'}]});
  if(url.startsWith('https://api.openai.com/')){
   if(init.method==='POST'&&modelCall){generations++; if(generations===1)return Response.json({status:'completed',output:[{type:'function_call',call_id:'connection-read',name:modelCall.name||'read_connection',arguments:JSON.stringify(modelCall.args)}],usage:{input_tokens:10,output_tokens:10}});
    const request=JSON.parse(init.body);modelCall.output=JSON.parse(request.input.find((v:any)=>v.type==='function_call_output').output);
   }
   return base(input,init);
  }
  return remote(input,init);
 };
}
async function connectionChat(env:any, call:any, remote:(input:any,init:any)=>Promise<Response>) {
 globalThis.fetch=connectionFetch(remote,call) as typeof fetch;
 await act(env,'saveProvider',{id:'openai',key:MOCK_MODEL_KEY,model:'gpt-test'});
 const response=await handleChat(request('/api/chat',{body:{provider:'openai',model:'gpt-test',text:'연결한 오피스 자료 조회',requestId:crypto.randomUUID()}}),env);
 assert.equal(response.status,200,await response.clone().text());return call.output;
}
test('connection credentials stay encrypted and isolated; changed endpoints require fresh authorization',async()=>{
 const env=fixture();const secret=MOCK_PRIVATE_OFFICE_KEY;
 const {connection}=await act(env,'saveConnection',connectionDraft({secret}));
 assert.equal(connection.status,'draft');assert.equal(connection.aiEnabled,false);assert.equal(connection.hasSecret,true);
 const saved=await state(env);assert.equal(saved.connections.length,1);assert.ok(!JSON.stringify(saved).includes(secret));assert.ok(!JSON.stringify(saved).includes('encryptedSecret'));
 const raw=env.DB.sqlite.prepare("SELECT data FROM entities WHERE kind='connection'").get() as any;assert.ok(!raw.data.includes(secret));
 assert.equal((await state(env,'bob')).connections.length,0);
 for(const action of ['verifyConnection','disconnectConnection','setConnectionEnabled','saveConnectionPermissions']){const res=await handleApp(request('/api/app',{user:'bob',action,payload:{id:connection.id,enabled:true,aiEnabled:true,approvedTools:[]}}),env);assert.equal(res.status,404);}
 const update=await handleApp(request('/api/app',{action:'saveConnection',payload:connectionDraft({id:connection.id,endpoint:'https://attacker.mycompany.com/echo',secret:''})}),env);assert.equal(update.status,400);
 assert.equal((await state(env)).connections[0].endpoint,connection.endpoint);
});
test('connection save rejects unsafe hosts, credential URLs and untrusted headers',async()=>{
 const env=fixture();for(const endpoint of ['http://office.mycompany.com/a','https://127.0.0.1/a','https://[::1]/a','https://app.local/a','https://user:password@office.mycompany.com/a','https://office.mycompany.com/a?api_key=123','https://office.mycompany.com:8080/a']){
  const res=await handleApp(request('/api/app',{action:'saveConnection',payload:connectionDraft({endpoint})}),env);assert.equal(res.status,400,endpoint);
 }
 const res=await handleApp(request('/api/app',{action:'saveConnection',payload:connectionDraft({authType:'api-key',headerName:'Host'})}),env);assert.equal(res.status,400);assert.equal((await state(env)).connections.length,0);
});
test('only a real successful HTTP check marks connected; refresh failure revokes AI use',async()=>{
 const env=fixture(),saved=globalThis.fetch;
 try{
  const {connection}=await act(env,'saveConnection',connectionDraft());
  globalThis.fetch=connectionFetch(async()=>Response.json({ok:true})) as typeof fetch;
  const check=await act(env,'verifyConnection',{id:connection.id});assert.equal(check.connection.status,'connected');assert.equal(check.connection.aiEnabled,false);
  await act(env,'saveConnectionPermissions',{id:connection.id,aiEnabled:true,approvedTools:[]});
  globalThis.fetch=connectionFetch(async()=>Response.json({error:'upstream secret should never echo'},{status:401})) as typeof fetch;
  const failed=await act(env,'verifyConnection',{id:connection.id});assert.equal(failed.connection.status,'error');assert.equal(failed.connection.enabled,false);assert.equal(failed.connection.aiEnabled,false);assert.ok(!failed.connection.lastError.includes('upstream'));
 }finally{globalThis.fetch=saved;}
});
test('AI reads only explicitly enabled connections; disable and disconnect stop outbound calls',async()=>{
 const env=fixture(),saved=globalThis.fetch;let externalCalls=0;const secret='test"secret\\';
 const remote=async(_input:any,init:any)=>{externalCalls++;assert.equal(new Headers(init.headers).get('authorization'),`Bearer ${secret}`);assert.equal(init.redirect,'manual');return Response.json({report:42,echo:secret});};
 try{
  const {connection}=await act(env,'saveConnection',connectionDraft({secret}));
  globalThis.fetch=connectionFetch(remote) as typeof fetch;await act(env,'verifyConnection',{id:connection.id});
  let output=await connectionChat(env,{args:{connectionId:connection.id,toolName:'',argumentsJson:'{}'}},remote);assert.ok(output.error);assert.equal(externalCalls,1);
  await act(env,'saveConnectionPermissions',{id:connection.id,aiEnabled:true,approvedTools:[]});
  output=await connectionChat(env,{args:{connectionId:connection.id,toolName:'',argumentsJson:'{}'}},remote);assert.equal(output.data.report,42);assert.ok(!JSON.stringify(output).includes(secret));assert.equal(externalCalls,2);
  await act(env,'setConnectionEnabled',{id:connection.id,enabled:false});
  output=await connectionChat(env,{args:{connectionId:connection.id,toolName:'',argumentsJson:'{}'}},remote);assert.ok(output.error);assert.equal(externalCalls,2);
  const disconnected=await act(env,'disconnectConnection',{id:connection.id});assert.equal(disconnected.connection.status,'revoked');assert.equal(disconnected.connection.hasSecret,false);
  output=await connectionChat(env,{args:{connectionId:connection.id,toolName:'',argumentsJson:'{}'}},remote);assert.ok(output.error);assert.equal(externalCalls,2);
 }finally{globalThis.fetch=saved;}
});
test('MCP tools need explicit read permission and re-verification clears previous grants',async()=>{
 const env=fixture(),saved=globalThis.fetch;let toolCalls=0;const secret=MOCK_OFFICE_KEY;
 const remote=async(_input:any,init:any)=>{
  const body=JSON.parse(init.body);assert.equal(new Headers(init.headers).get('mcp-protocol-version'),'2026-07-28');
  if(body.method==='tools/list')return Response.json({jsonrpc:'2.0',id:body.id,result:{tools:[
   {name:'get_sales',description:'lookup '+secret,inputSchema:{type:'object',properties:{date:{type:'string'}},required:['date'],additionalProperties:false},annotations:{readOnlyHint:true}},
   {name:'delete_sales',inputSchema:{type:'object',properties:{}},annotations:{readOnlyHint:false,destructiveHint:true}}
  ]}});
  assert.equal(body.method,'tools/call');toolCalls++;assert.equal(body.params.name,'get_sales');assert.equal(body.params.arguments.date,'2026-12-12');return Response.json({jsonrpc:'2.0',id:body.id,result:{content:[{type:'text',text:'sales result'}]}});
 };
 try{
  const {connection}=await act(env,'saveConnection',connectionDraft({protocol:'mcp'}));globalThis.fetch=connectionFetch(remote) as typeof fetch;
  const verified=await act(env,'verifyConnection',{id:connection.id});assert.equal(verified.connection.tools.length,2);assert.ok(!JSON.stringify(verified).includes(secret));
  const denied=await handleApp(request('/api/app',{action:'saveConnectionPermissions',payload:{id:connection.id,aiEnabled:true,approvedTools:['delete_sales']}}),env);assert.equal(denied.status,400);
  await act(env,'saveConnectionPermissions',{id:connection.id,aiEnabled:true,approvedTools:['get_sales']});
  const output=await connectionChat(env,{args:{connectionId:connection.id,toolName:'get_sales',argumentsJson:'{"date":"2026-12-12"}'}},remote);assert.equal(output.data.content[0].text,'sales result');assert.equal(toolCalls,1);
  const invalid=await connectionChat(env,{args:{connectionId:connection.id,toolName:'get_sales',argumentsJson:'{"date":123}'}},remote);assert.ok(invalid.error);assert.equal(toolCalls,1);
  globalThis.fetch=connectionFetch(remote) as typeof fetch;const checked=await act(env,'verifyConnection',{id:connection.id});assert.deepEqual(checked.connection.approvedTools,[]);assert.equal(checked.connection.aiEnabled,false);
 }finally{globalThis.fetch=saved;}
});
test('in-flight verification cannot revive a connection revoked concurrently',async()=>{
 const env=fixture(),saved=globalThis.fetch;let start!:()=>void;let finish!:()=>void;
 const started=new Promise<void>(resolve=>start=resolve);const unblock=new Promise<void>(resolve=>finish=resolve);
 try{
  const {connection}=await act(env,'saveConnection',connectionDraft());
  globalThis.fetch=connectionFetch(async()=>{start();await unblock;return Response.json({ok:true});}) as typeof fetch;
  const verification=handleApp(request('/api/app',{action:'verifyConnection',payload:{id:connection.id}}),env);
  await started;await act(env,'disconnectConnection',{id:connection.id});finish();
  const response=await verification;assert.equal(response.status,409);
  const current=(await state(env)).connections[0];assert.equal(current.status,'revoked');assert.equal(current.hasSecret,false);assert.equal(current.aiEnabled,false);
 }finally{finish?.();globalThis.fetch=saved;}
});
test('stale permission writes lose the revision compare and cannot restore revoked credentials',async()=>{
 const env=fixture(),saved=globalThis.fetch;
 try{
  const {connection}=await act(env,'saveConnection',connectionDraft());globalThis.fetch=connectionFetch(async()=>Response.json({ok:true})) as typeof fetch;
  await act(env,'verifyConnection',{id:connection.id});
  const originalPrepare=env.DB.prepare.bind(env.DB);let injected=false;
  env.DB.prepare=(sql:string)=>{
   if(sql.startsWith('UPDATE entities SET data = ?, updated_at = ?')&&!injected){
    injected=true;const row=env.DB.sqlite.prepare("SELECT data FROM entities WHERE user_id='alice' AND kind='connection' AND id=?").get(connection.id) as any;
    const revoked={...JSON.parse(row.data),revision:'revoked-concurrently',status:'revoked',encryptedSecret:'',enabled:false,aiEnabled:false};
    env.DB.sqlite.prepare("UPDATE entities SET data=? WHERE user_id='alice' AND kind='connection' AND id=?").run(JSON.stringify(revoked),connection.id);
   }
   return originalPrepare(sql);
  };
  const permission=await handleApp(request('/api/app',{action:'saveConnectionPermissions',payload:{id:connection.id,aiEnabled:true,approvedTools:[]}}),env);assert.equal(permission.status,409);
  const current=(await state(env)).connections[0];assert.equal(current.status,'revoked');assert.equal(current.hasSecret,false);assert.equal(current.aiEnabled,false);
 }finally{globalThis.fetch=saved;}
});

async function ndjson(response: Response) {
 return (await response.text()).trim().split('\n').filter(Boolean).map(line=>JSON.parse(line));
}
function streamReply(provider:string,content='확인했어요! 바로 도와드릴게요.') {
 const output={status:'completed',output:[{type:'message',content:[{type:'output_text',text:content}]}],usage:{input_tokens:17,output_tokens:9}};
 const events=provider==='openai'?[
  {type:'response.output_text.delta',delta:content},
  {type:'response.completed',response:output},
 ]:provider==='anthropic'?[
  {type:'message_start',message:{id:'m-test',type:'message',role:'assistant',content:[],usage:{input_tokens:17,output_tokens:0}}},
  {type:'content_block_start',index:0,content_block:{type:'text',text:''}},
  {type:'content_block_delta',index:0,delta:{type:'text_delta',text:content}},
  {type:'content_block_stop',index:0},
  {type:'message_delta',delta:{stop_reason:'end_turn'},usage:{output_tokens:9}},
  {type:'message_stop'},
 ]:[{candidates:[{index:0,content:{role:'model',parts:[{text:content}]},finishReason:'STOP'}],usageMetadata:{promptTokenCount:17,candidatesTokenCount:9}}];
 return new Response(events.map(event=>`data: ${JSON.stringify(event)}\n\n`).join(''),{headers:{'Content-Type':'text/event-stream'}});
}
function naverFixture() {return {...fixture(),CONNECTOR_URL:'https://connectors.mycompany.com',CONNECTOR_KEY:MOCK_CONNECTOR_KEY};}
function todayCount(count=7) {
 const date=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const start=new Date(`${date}T00:00:00+09:00`).toISOString();
 return {ok:true,account:'team@naver.com',count,date,timeZone:'Asia/Seoul',mailbox:'INBOX',start,end:new Date(Date.parse(start)+86400000).toISOString()};
}

test('a disconnected service gets a persistent branded connection action without any model API',async()=>{
 const env=fixture(),saved=globalThis.fetch;let outbound=0;
 try{
  globalThis.fetch=(async()=>{outbound++;throw Error('No outbound request should occur');}) as typeof fetch;
  const payload={text:'네이버 메일 오늘 몇개왔는지 확인해줘',requestId:'missing-mail',stream:true};
  const response=await handleChat(request('/api/chat',{body:payload}),env);
  assert.match(response.headers.get('content-type')||'',/application\/x-ndjson/);
  const events=await ndjson(response);assert.equal(events[0].type,'status');assert.match(events[0].text,/확인해 볼게요!/);
  const result=events.find(e=>e.type==='complete').result;const reply=result.conversation.messages.at(-1);
  assert.deepEqual(reply.actions,[{type:'connect_service',serviceId:'naver-mail',label:'연결하기'}]);
  assert.equal(reply.pendingTask.text,payload.text);assert.ok(reply.progress.some((p:any)=>p.phase==='needs_connection'));
  assert.equal(result.usage.inputTokens,0);assert.ok(!result.routing);assert.equal(outbound,0);
  assert.ok(!/\*\*\d+통/.test(reply.content));
  const replay=await ndjson(await handleChat(request('/api/chat',{body:payload}),env));
  assert.deepEqual(replay.find(e=>e.type==='complete').result,result);assert.equal((await state(env)).conversations[0].messages.length,2);assert.equal(outbound,0);
  const office=await handleChat(request('/api/chat',{body:{text:'한평생오피스라는 우리 업무프로그램 연결하려고해',requestId:'missing-office'}}),env);
  const officeResult=await office.json() as any;assert.equal(officeResult.conversation.messages.at(-1).actions[0].serviceId,'hanpyeongsaeng');
 }finally{globalThis.fetch=saved;}
});

test('brand explanations, offline drafts, and model-provider mentions do not force service connection',async()=>{
 const env=fixture(),saved=globalThis.fetch;let modelCalls=0;
 try{
  globalThis.fetch=providerMock('openai',()=>modelCalls++) as typeof fetch;
  await act(env,'saveProvider',{id:'openai',key:MOCK_MODEL_KEY,model:'gpt-test'});
  for(const [i,input] of ['Slack이 뭐야? 설명해 줘','Gmail로 보낼 상담 문구 초안을 작성해 줘','Claude로 문서를 요약해 줘'].entries()){
   const response=await handleChat(request('/api/chat',{body:{text:input,provider:'openai',model:'gpt-test',requestId:`brand-info-${i}`}}),env);
   assert.equal(response.status,200,await response.clone().text());const result=await response.json() as any;
   assert.equal(result.conversation.messages.at(-1).provider,'openai');assert.ok(!result.conversation.messages.at(-1).actions);
  }
  assert.equal(modelCalls,3);
 }finally{globalThis.fetch=saved;}
});

for(const provider of ['openai','anthropic','google']){
 test(`${provider} streams the first acknowledgement before model work and persists native visible deltas once`,async()=>{
  const env=fixture(),saved=globalThis.fetch;const model=provider==='openai'?'gpt-test':provider==='anthropic'?'claude-test':'gemini-test';let calls=0;
  let release!:(response:Response)=>void;let entered!:()=>void;const started=new Promise<void>(resolve=>entered=resolve);let keepAlive:Promise<unknown>|undefined;
  try{
   const base=providerMock(provider);
   globalThis.fetch=(async(input:any,init:any={})=>{
    if(init.method!=='POST')return base(input,init);
    calls++;const posted=JSON.parse(init.body);
    if(provider==='google')assert.match(String(input),/:streamGenerateContent\?alt=sse$/);else assert.equal(posted.stream,true);
    assert.match(provider==='openai'?posted.instructions:provider==='anthropic'?posted.system:posted.systemInstruction.parts[0].text,/해요체/);
    entered();return await new Promise<Response>(resolve=>release=resolve);
   }) as typeof fetch;
   await act(env,'saveProvider',{id:provider,key:MOCK_MODEL_KEY,model});
   const payload={provider,model,text:'회의 준비를 도와줘',requestId:`stream-${provider}`,stream:true};
   const response=await handleChat(request('/api/chat',{body:payload}),env,task=>keepAlive=task);
   const reader=response.body!.getReader();const first=await reader.read();const firstEvents=new TextDecoder().decode(first.value).trim().split('\n').map(line=>JSON.parse(line));
   assert.equal(firstEvents[0].type,'status');assert.match(firstEvents[0].text,/살펴볼게요/);assert.ok(keepAlive);
   await started;assert.equal(calls,1);
   const duplicate=await ndjson(await handleChat(request('/api/chat',{body:payload}),env));assert.equal(duplicate.at(-1).type,'error');assert.equal(duplicate.at(-1).retryable,false);assert.equal(calls,1);
   release(streamReply(provider));let remaining='';for(;;){const part=await reader.read();if(part.done)break;remaining+=new TextDecoder().decode(part.value);}
   const events=[...firstEvents,...remaining.trim().split('\n').filter(Boolean).map(line=>JSON.parse(line))];
   assert.equal(events.filter(e=>e.type==='delta').map(e=>e.text).join(''),'확인했어요! 바로 도와드릴게요.');
   const result=events.find(e=>e.type==='complete').result;assert.equal(result.conversation.messages.at(-1).content,'확인했어요! 바로 도와드릴게요.');assert.equal(result.usage.outputTokens,9);
   await keepAlive;
   const replay=await ndjson(await handleChat(request('/api/chat',{body:payload}),env));assert.deepEqual(replay.find(e=>e.type==='complete').result,result);assert.equal(calls,1);
   assert.equal((await state(env)).conversations[0].messages.length,2);
  }finally{globalThis.fetch=saved;}
 });
}

test('an incomplete provider stream emits a retryable error, persists no successful answer, and never auto-retries',async()=>{
 const env=fixture(),saved=globalThis.fetch;let calls=0;
 try{
  const base=providerMock('openai');globalThis.fetch=(async(input:any,init:any={})=>{if(init.method!=='POST')return base(input,init);calls++;return new Response('data: {"type":"response.output_text.delta","delta":"아직 작성 중"}\n\n',{headers:{'Content-Type':'text/event-stream'}});}) as typeof fetch;
  await act(env,'saveProvider',{id:'openai',key:MOCK_MODEL_KEY,model:'gpt-test'});
  const payload={text:'제안서 정리',provider:'openai',model:'gpt-test',requestId:'truncated-stream',stream:true};
  const events=await ndjson(await handleChat(request('/api/chat',{body:payload}),env));
  assert.ok(events.some(e=>e.type==='delta'));assert.equal(events.at(-1).type,'error');assert.equal(events.at(-1).retryable,true);assert.ok(!events.some(e=>e.type==='complete'));assert.equal(calls,1);
  const loaded=await state(env);assert.equal(loaded.conversations[0].messages.length,1);assert.ok(loaded.conversations[0].lastError.message);assert.equal(loaded.conversations[0].messages[0].role,'user');
  const replay=await ndjson(await handleChat(request('/api/chat',{body:payload}),env));assert.equal(replay.at(-1).type,'error');assert.equal(replay.at(-1).retryable,true);assert.equal(calls,1);
 }finally{globalThis.fetch=saved;}
});

test('streamed tool statuses follow actual tool calls and tool results are returned to the model',async()=>{
 const env=fixture(),saved=globalThis.fetch;let calls=0;
 try{
  const base=providerMock('openai');globalThis.fetch=(async(input:any,init:any={})=>{
   if(init.method!=='POST')return base(input,init);calls++;
   if(calls===1)return new Response(`data: ${JSON.stringify({type:'response.completed',response:{status:'completed',output:[{type:'function_call',call_id:'remember',name:'save_memory',arguments:JSON.stringify({content:'회의는 월요일 오전이에요.'})}],usage:{input_tokens:4,output_tokens:3}}})}\n\n`,{headers:{'Content-Type':'text/event-stream'}});
   const posted=JSON.parse(init.body);assert.equal(posted.stream,true);assert.equal(JSON.parse(posted.input.find((item:any)=>item.type==='function_call_output').output).saved,true);
   return streamReply('openai','기억해 뒀어요!');
  }) as typeof fetch;
  await act(env,'saveProvider',{id:'openai',key:MOCK_MODEL_KEY,model:'gpt-test'});
  const events=await ndjson(await handleChat(request('/api/chat',{body:{text:'회의는 월요일 오전이라고 기억해 줘',provider:'openai',model:'gpt-test',requestId:'stream-tool',stream:true}}),env));
  const start=events.findIndex(e=>e.type==='status'&&e.text.includes('기억에 저장할게요'));const end=events.findIndex(e=>e.type==='status'&&e.text==='업무 기억에 저장했어요!');const delta=events.findIndex(e=>e.type==='delta');
  assert.ok(start>=0&&end>start&&delta>end);assert.equal((await state(env)).memories.length,1);assert.equal(calls,2);
  assert.equal(events[start].task.id,events[end].task.id);assert.equal(events[start].task.title,'기억 저장');
  assert.ok(Date.parse(events[end].at)>=Date.parse(events[start].at));
 }finally{globalThis.fetch=saved;}
});

for(const provider of ['openai','anthropic','google']){
 test(`${provider} receives dialogue-first policy and the previous question with a short follow-up answer`,async()=>{
  const env=fixture(),saved=globalThis.fetch,model=provider==='openai'?'gpt-test':provider==='anthropic'?'claude-test':'gemini-test';
  const firstInput='다음 회의 안내 문구를 써줘. 참석 대상부터 물어봐줘.';
  const firstAnswer='좋아요!\n\n누구에게 보낼 안내인가요?';
  const secondAnswer='안녕하세요! 다음 회의에 참석해 주세요.\n\n회의 장소는 추후 안내할게요.';
  let calls=0;
  try{
   const base=providerMock(provider);
   globalThis.fetch=(async(input:any,init:any={})=>{
    if(init.method!=='POST')return base(input,init);
    calls++;const body=JSON.parse(init.body);
    const instruction=provider==='openai'?body.instructions:provider==='anthropic'?body.system:body.systemInstruction.parts[0].text;
    assert.match(instruction,/가장 중요한 질문 한 가지/);
    assert.match(instruction,/조건이 충분한 요청/);
    assert.match(instruction,/공개 웹 검색은 web_search/);
    const history=provider==='openai'?body.input:provider==='anthropic'?body.messages:body.contents.map((entry:any)=>({role:entry.role==='model'?'assistant':entry.role,content:entry.parts[0].text}));
    if(calls===1)assert.deepEqual(history,[{role:'user',content:firstInput}]);
    else assert.deepEqual(history,[{role:'user',content:firstInput},{role:'assistant',content:firstAnswer},{role:'user',content:'영업팀에게'}]);
    return streamReply(provider,calls===1?firstAnswer:secondAnswer);
   }) as typeof fetch;
   await act(env,'saveProvider',{id:provider,key:MOCK_MODEL_KEY,model});
   const firstEvents=await ndjson(await handleChat(request('/api/chat',{body:{text:firstInput,provider,model,requestId:`dialogue-${provider}-first`,stream:true}}),env));
   const first=firstEvents.find(event=>event.type==='complete').result;
   const followup={text:'영업팀에게',provider,model,conversationId:first.conversation.id,requestId:`dialogue-${provider}-followup`,stream:true};
   const followupEvents=await ndjson(await handleChat(request('/api/chat',{body:followup}),env));
   const second=followupEvents.find(event=>event.type==='complete').result;
   assert.equal(second.conversation.messages.at(-1).content,secondAnswer);
   assert.equal(followupEvents.filter(event=>event.type==='delta').map(event=>event.text).join(''),secondAnswer);
   assert.ok(!firstEvents.concat(followupEvents).some(event=>event.type==='status'&&(event.task||event.text.includes('AI를 골랐어요'))));
   const replay=await ndjson(await handleChat(request('/api/chat',{body:followup}),env));
   assert.deepEqual(replay.find(event=>event.type==='complete').result,second);assert.equal(calls,2);
  }finally{globalThis.fetch=saved;}
 });
}

test('internal connection and record lookups stay silent while real task progress remains visible',async()=>{
 const env=fixture(),saved=globalThis.fetch;let calls=0;
 try{
  const base=providerMock('openai');
  globalThis.fetch=(async(input:any,init:any={})=>{
   if(init.method!=='POST')return base(input,init);
   calls++;
   if(calls===1){
    const toolCalls=[['list_connections',{}],['search_records',{query:'회의'}],['save_memory',{content:'회의는 월요일 오전이에요.'}]].map(([name,args],index)=>({type:'function_call',call_id:`internal-${index}`,name,arguments:JSON.stringify(args)}));
    return new Response(`data: ${JSON.stringify({type:'response.completed',response:{status:'completed',output:toolCalls,usage:{input_tokens:4,output_tokens:3}}})}\n\n`,{headers:{'Content-Type':'text/event-stream'}});
   }
   const results=JSON.parse(init.body).input.filter((item:any)=>item.type==='function_call_output');
   assert.equal(results.length,3);
   assert.deepEqual(JSON.parse(results[0].output).connections,[]);
   assert.deepEqual(JSON.parse(results[1].output).records,[]);
   assert.equal(JSON.parse(results[2].output).saved,true);
   return streamReply('openai','기억해 뒀어요!');
  }) as typeof fetch;
  await act(env,'saveProvider',{id:'openai',key:MOCK_MODEL_KEY,model:'gpt-test'});
  const events=await ndjson(await handleChat(request('/api/chat',{body:{text:'회의는 월요일 오전이라고 기억해 줘',provider:'openai',model:'gpt-test',requestId:'silent-lookups',stream:true}}),env));
  const statuses=events.filter(event=>event.type==='status');
  assert.deepEqual(statuses.filter(event=>event.task).map(event=>event.phase),['working','done']);
  assert.ok(statuses.filter(event=>event.task).every(event=>event.task.title==='기억 저장'));
  assert.ok(!JSON.stringify(statuses).match(/AI를 골랐어요|조회 권한을 살펴|조회 권한을 확인|저장된 업무 자료|검색 결과를 확인/));
  const stored=(await state(env)).conversations[0].messages.at(-1);
  assert.deepEqual(stored.progress,statuses);
  assert.equal(stored.events.length,3);assert.equal(calls,2);
 }finally{globalThis.fetch=saved;}
});

test('Naver setup and read consent are required before accepting or storing an app password',async()=>{
 const env=fixture(),saved=globalThis.fetch;let calls=0;
 try{
  globalThis.fetch=(async()=>{calls++;throw Error('must not reach bridge');}) as typeof fetch;
  assert.equal((await state(env)).naverMail.available,false);
  let response=await handleApp(request('/api/app',{action:'connectNaverMail',payload:{account:'team',appPassword:MOCK_APP_PASSWORD,allowRead:true}}),env);assert.equal(response.status,503);
  const configured=naverFixture();response=await handleApp(request('/api/app',{action:'connectNaverMail',payload:{account:'team',appPassword:MOCK_APP_PASSWORD,allowRead:false}}),configured);assert.equal(response.status,400);
  assert.equal((await state(env)).connections.length,0);assert.equal((await state(configured)).connections.length,0);assert.equal(calls,0);
 }finally{globalThis.fetch=saved;}
});

function nativeConnectorMock(env:any,onExecute?:()=>Promise<Response>){
 const records=new Map<string,any>(),jobs=new Map<string,any>();const calls:{url:string;method:string;subject:string|null;body:any}[]=[];
 const mock=async(input:any,init:any={})=>{
  const url=String(input),path=new URL(url).pathname,headers=new Headers(init.headers),body=init.body?JSON.parse(init.body):undefined;
  assert.equal(headers.get('Authorization'),`Bearer ${env.CONNECTOR_KEY}`);assert.equal(init.redirect,'manual');
  assert.equal(headers.get('X-Jamong-User'),'alice');calls.push({url,method:init.method,subject:headers.get('X-Jamong-User'),body});
  if(path==='/v1/jobs'&&init.method==='GET')return Response.json({ok:true,jobs:[...jobs.values()]});
  if(path==='/v1/connections'&&init.method==='POST'||/^\/v1\/connections\/[^/]+$/.test(path)&&init.method==='PUT'){
   assert.equal(body.adapter,'naver-mail');assert.deepEqual(body.permissions,['count_today']);
   const recordId=init.method==='PUT'?path.split('/').at(-1)!:body.id;assert.match(recordId,/^[a-f0-9-]{36}$/);
   const record={id:recordId,adapter:'naver-mail',label:body.credentials.account,permissions:['count_today'],revision:crypto.randomUUID()};records.set(recordId,record);
   for(const job of jobs.values())if(job.connectionId===recordId)job.enabled=false;
   return Response.json({ok:true,connection:record});
  }
  const recordId=path.split('/')[3],record=records.get(recordId);
  if(/^\/v1\/connections\/[^/]+$/.test(path)&&init.method==='DELETE'){
   records.delete(recordId);for(const [jobId,job] of jobs)if(job.connectionId===recordId)jobs.delete(jobId);return Response.json({ok:true});
  }
  if(path.endsWith('/permissions')){
   if(!record)return Response.json({ok:false},{status:404});record.permissions=body.permissions;
   if(!body.permissions.length)for(const job of jobs.values())if(job.connectionId===recordId)job.enabled=false;
   return Response.json({ok:true,connection:record});
  }
  if(path.endsWith('/verify'))return Response.json({ok:true,account:record.label,capabilities:['count_today']});
  if(path.endsWith('/execute')){
   assert.deepEqual(body,{capability:'count_today'});if(!record?.permissions.includes('count_today'))return Response.json({ok:false,code:'PERMISSION_REQUIRED'},{status:403});
   return onExecute?await onExecute():Response.json(todayCount());
  }
  if(path==='/v1/jobs'&&init.method==='POST'||path.startsWith('/v1/jobs/')&&init.method==='PATCH'){
   assert.equal(body.capability,'count_today');const jobId=init.method==='PATCH'?path.split('/').at(-1)!:crypto.randomUUID();
   const job={id:jobId,...body,nextRunAt:Date.now()+86400000};jobs.set(jobId,job);return Response.json({ok:true,job});
  }
  throw Error(`Unexpected connector path ${path}`);
 };
 return {mock,records,jobs,calls};
}

test('Naver verifies into the per-user connector vault and counts without storing passwords in the Site',async()=>{
 const env=naverFixture(),saved=globalThis.fetch;const password=MOCK_APP_PASSWORD;const remote=nativeConnectorMock(env);
 try{
  globalThis.fetch=remote.mock as typeof fetch;
  const {connection}=await act(env,'connectNaverMail',{account:'team',appPassword:password,allowRead:true});assert.equal(connection.protocol,'naver-mail');assert.equal(connection.account,'team@naver.com');assert.equal(connection.aiEnabled,true);assert.equal(connection.hasSecret,true);assert.deepEqual(connection.approvedTools,['count_today']);
  assert.equal((await state(env,'bob')).connections.length,0);assert.ok(!JSON.stringify(await state(env)).includes(password));
  const stored=JSON.parse(env.DB.sqlite.prepare("SELECT data FROM entities WHERE kind='connection'").get().data);assert.equal(stored.encryptedSecret,'');assert.ok(stored.connectorId);assert.equal(stored.credentialStorage,'connector');
  assert.ok(!JSON.stringify(env.DB.sqlite.prepare("SELECT data FROM entities").all()).includes(password));
  const events=await ndjson(await handleChat(request('/api/chat',{body:{text:'네이버 메일 오늘 몇개왔는지 확인해줘',requestId:'count-mail',stream:true}}),env));const result=events.find(e=>e.type==='complete').result;const reply=result.conversation.messages.at(-1);
  assert.match(reply.content,/\*\*7통\*\*/);assert.match(reply.content,/한국 시간/);assert.equal(remote.calls.filter(c=>c.url.endsWith('/execute')).length,1);assert.equal(result.usage.inputTokens,0);assert.ok(!JSON.stringify(events).includes(password));assert.ok(!JSON.stringify(events).includes(env.CONNECTOR_KEY));
  const tasks=events.filter(event=>event.task);assert.deepEqual(tasks.map(event=>event.phase),['working','done']);assert.equal(tasks[0].task.id,tasks[1].task.id);assert.equal(tasks[0].task.title,'오늘 받은 메일 확인');assert.ok(tasks.every(event=>Number.isFinite(Date.parse(event.at))));
  assert.deepEqual(remote.calls.find(c=>c.url.endsWith('/v1/connections'))!.body.credentials,{account:'team@naver.com',appPassword:password});
  await act(env,'saveConnectionPermissions',{id:connection.id,aiEnabled:false,approvedTools:[]});
  const blocked=await handleChat(request('/api/chat',{body:{text:'네이버 메일 오늘 몇개왔는지 확인해줘',requestId:'count-mail-disabled'}}),env);const blockedResult=await blocked.json() as any;assert.equal(blockedResult.conversation.messages.at(-1).actions[0].label,'권한 확인');assert.equal(remote.calls.filter(c=>c.url.endsWith('/execute')).length,1);
  assert.deepEqual(remote.records.get(stored.connectorId).permissions,[]);
 }finally{globalThis.fetch=saved;}
});

test('Naver authentication failures and mid-query permission revocation never publish an invented mail count',async()=>{
 const env=naverFixture(),saved=globalThis.fetch;let connectionId='';let revoke=false;
 const remote=nativeConnectorMock(env,async()=>{
  if(revoke){await act(env,'disconnectConnection',{id:connectionId});return Response.json(todayCount(12));}
  return Response.json({ok:false,code:'NAVER_AUTH_FAILED',message:'private credential echoes must not leak'},{status:400});
 });
 try{
  globalThis.fetch=remote.mock as typeof fetch;
  const result=await act(env,'connectNaverMail',{account:'team',appPassword:MOCK_APP_PASSWORD,allowRead:true});connectionId=result.connection.id;
  for(const [index,shouldRevoke] of [false,true].entries()){
   revoke=shouldRevoke;
   const events=await ndjson(await handleChat(request('/api/chat',{body:{text:'네이버 메일 오늘 몇개왔는지 확인해줘',requestId:`failed-native-${index}`,stream:true}}),env));const reply=events.find(e=>e.type==='complete').result.conversation.messages.at(-1);
   assert.equal(reply.failed,true);assert.equal(reply.actions[0].connectionId,connectionId);assert.ok(!/\*\*\d+통/.test(reply.content));assert.ok(!JSON.stringify(events).includes('private credential'));
   assert.deepEqual(events.filter(event=>event.task).map(event=>event.phase),['working','error']);
  }
  assert.equal((await state(env)).connections[0].hasSecret,false);assert.equal(remote.records.size,0);
 }finally{globalThis.fetch=saved;}
});

test('always-on mail schedules are account-scoped, expose real results, and stop on permission withdrawal or disconnect',async()=>{
 const env=naverFixture(),saved=globalThis.fetch;const remote=nativeConnectorMock(env);
 try{
  globalThis.fetch=remote.mock as typeof fetch;
  const {connection}=await act(env,'connectNaverMail',{account:'team',appPassword:MOCK_APP_PASSWORD,allowRead:true});
  const scheduled=await act(env,'saveConnectionSchedule',{connectionId:connection.id,time:'08:35',enabled:true});
  assert.equal(scheduled.connectorJob.connectionId,connection.id);assert.equal(scheduled.connectorJob.time,'08:35');assert.equal(scheduled.connectorJob.operation,'count_today');
  const job=remote.jobs.get(scheduled.connectorJob.id);assert.deepEqual(job.schedule,{timeZone:'Asia/Seoul',hour:8,minute:35});assert.equal(job.enabled,true);
  job.lastRunAt=Date.now();job.lastStatus='completed';job.lastResult=todayCount(11);
  const loaded=await state(env);assert.equal(loaded.connectorStatus.scheduleAvailable,true);assert.equal(loaded.connectorJobs[0].connectionId,connection.id);assert.equal(loaded.connectorJobs[0].lastResult.count,11);assert.equal(loaded.tasks.length,0);
  let response=await handleApp(request('/api/app',{user:'bob',action:'saveConnectionSchedule',payload:{connectionId:connection.id,time:'08:35',enabled:true}}),env);assert.equal(response.status,404);
  response=await handleApp(request('/api/app',{action:'saveConnectionSchedule',payload:{connectionId:connection.id,time:'25:00',enabled:true}}),env);assert.equal(response.status,400);
  const other=await act(env,'connectNaverMail',{account:'other',appPassword:MOCK_OTHER_APP_PASSWORD,allowRead:true});
  response=await handleApp(request('/api/app',{action:'saveConnectionSchedule',payload:{connectionId:other.connection.id,id:scheduled.connectorJob.id,time:'08:35',enabled:true}}),env);assert.equal(response.status,404);
  await act(env,'saveConnectionPermissions',{id:connection.id,aiEnabled:false,approvedTools:[]});assert.equal(job.enabled,false);
  await act(env,'saveConnectionPermissions',{id:connection.id,aiEnabled:true,approvedTools:['count_today']});assert.equal(job.enabled,false);
  await act(env,'saveConnectionSchedule',{connectionId:connection.id,id:job.id,time:'08:35',enabled:true});assert.equal(remote.jobs.get(job.id).enabled,true);
  await act(env,'setConnectionEnabled',{id:connection.id,enabled:false});assert.equal(remote.jobs.get(job.id).enabled,false);
  await act(env,'disconnectConnection',{id:connection.id});assert.equal(remote.jobs.has(job.id),false);
 }finally{globalThis.fetch=saved;}
});

test('connector outage does not block core application data and does not pretend schedules are available',async()=>{
 const env=naverFixture(),saved=globalThis.fetch;const remote=nativeConnectorMock(env);
 try{
  globalThis.fetch=remote.mock as typeof fetch;
  await act(env,'connectNaverMail',{account:'team',appPassword:MOCK_APP_PASSWORD,allowRead:true});
  await act(env,'saveMemory',{content:'반드시 보존할 업무 기억'});
  globalThis.fetch=(async()=>{throw Error('private transport failure');}) as typeof fetch;
  const loaded=await state(env);assert.equal(loaded.memories.length,1);assert.equal(loaded.connectorStatus.scheduleAvailable,false);assert.ok(loaded.connectorStatus.error);assert.ok(!JSON.stringify(loaded).includes('private transport failure'));assert.deepEqual(loaded.connectorJobs,[]);
 }finally{globalThis.fetch=saved;}
});

test('native connector records cannot be converted by generic edits and stale remote grants are compensated',async()=>{
 const env=naverFixture(),saved=globalThis.fetch;const remote=nativeConnectorMock(env);
 try{
  globalThis.fetch=remote.mock as typeof fetch;
  const {connection}=await act(env,'connectNaverMail',{account:'team',appPassword:MOCK_APP_PASSWORD,allowRead:true});
  const convert=await handleApp(request('/api/app',{action:'saveConnection',payload:connectionDraft({id:connection.id,serviceId:'custom'})}),env);assert.equal(convert.status,400);assert.equal((await state(env)).connections[0].protocol,'naver-mail');
  await act(env,'saveConnectionPermissions',{id:connection.id,aiEnabled:false,approvedTools:[]});
  let entered!:()=>void,release!:()=>void;const started=new Promise<void>(resolve=>entered=resolve),blocked=new Promise<void>(resolve=>release=resolve);let held=false;
  globalThis.fetch=(async(input:any,init:any={})=>{
   if(String(input).endsWith('/permissions')&&JSON.parse(init.body).permissions.length&&!held){held=true;entered();await blocked;}
   return remote.mock(input,init);
  }) as typeof fetch;
  const enabling=handleApp(request('/api/app',{action:'saveConnectionPermissions',payload:{id:connection.id,aiEnabled:true,approvedTools:['count_today']}}),env);
  await started;await act(env,'saveConnectionPermissions',{id:connection.id,aiEnabled:false,approvedTools:[]});release();
  assert.equal((await enabling).status,409);assert.equal((await state(env)).connections[0].aiEnabled,false);assert.deepEqual([...remote.records.values()][0].permissions,[]);
 }finally{globalThis.fetch=saved;}
});

test('a recurring native count request opens server schedule settings without pretending to schedule it',async()=>{
 const env=naverFixture(),saved=globalThis.fetch;const remote=nativeConnectorMock(env);
 try{
  globalThis.fetch=remote.mock as typeof fetch;
  const {connection}=await act(env,'connectNaverMail',{account:'team',appPassword:MOCK_APP_PASSWORD,allowRead:true});
  const response=await handleChat(request('/api/chat',{body:{text:'매일 아침 네이버 메일 오늘 몇개왔는지 확인해줘',requestId:'show-server-schedule'}}),env);assert.equal(response.status,200);
  const result=await response.json() as any,reply=result.conversation.messages.at(-1);
  assert.equal(reply.actions[0].label,'예약 설정');assert.equal(reply.actions[0].connectionId,connection.id);assert.equal(remote.jobs.size,0);assert.equal((await state(env)).tasks.length,0);assert.match(reply.content,/설정을 마치면/);
 }finally{globalThis.fetch=saved;}
});

test('lost connector create responses retain a password-free, caller-known reference that can still be revoked',async()=>{
 const env=naverFixture(),saved=globalThis.fetch,remote=nativeConnectorMock(env);let knownId='';
 try{
  globalThis.fetch=(async(input:any,init:any={})=>{
   if(String(input).endsWith('/v1/connections')&&init.method==='POST'){
    const body=JSON.parse(init.body);knownId=body.id;
    const row=env.DB.sqlite.prepare("SELECT data FROM entities WHERE kind='connection'").get();assert.ok(row);const pending=JSON.parse(row.data);
    assert.equal(pending.connectorId,knownId);assert.equal(pending.status,'draft');assert.equal(pending.encryptedSecret,'');assert.ok(!row.data.includes(MOCK_APP_PASSWORD));
    await remote.mock(input,init);throw Error('lost create response');
   }
   if(init.method==='DELETE')throw Error('cleanup transport temporarily unavailable');
   return remote.mock(input,init);
  }) as typeof fetch;
  const response=await handleApp(request('/api/app',{action:'connectNaverMail',payload:{account:'team',appPassword:MOCK_APP_PASSWORD,allowRead:true}}),env);assert.equal(response.status,504);
  const loaded=await state(env);assert.equal(loaded.connections.length,1);assert.equal(loaded.connections[0].status,'error');assert.equal(loaded.connections[0].hasSecret,false);assert.equal(remote.records.has(knownId),true);
  assert.ok(!JSON.stringify(loaded).includes(MOCK_APP_PASSWORD));assert.ok(!JSON.stringify(loaded).includes('lost create response'));
  globalThis.fetch=remote.mock as typeof fetch;await act(env,'disconnectConnection',{id:loaded.connections[0].id});assert.equal(remote.records.size,0);assert.equal((await state(env)).connections[0].status,'revoked');
 }finally{globalThis.fetch=saved;}
});

test('revoking a pending connector prevents a late verification from reviving its Site grant',async()=>{
 const env=naverFixture(),saved=globalThis.fetch,remote=nativeConnectorMock(env);let entered!:()=>void,release!:()=>void;
 const started=new Promise<void>(resolve=>entered=resolve),blocked=new Promise<void>(resolve=>release=resolve);
 try{
  globalThis.fetch=(async(input:any,init:any={})=>{if(String(input).endsWith('/v1/connections')&&init.method==='POST'){entered();await blocked;}return remote.mock(input,init);}) as typeof fetch;
  const connecting=handleApp(request('/api/app',{action:'connectNaverMail',payload:{account:'team',appPassword:MOCK_APP_PASSWORD,allowRead:true}}),env);
  await started;const pending=(await state(env)).connections[0];assert.equal(pending.status,'draft');await act(env,'disconnectConnection',{id:pending.id});release();
  assert.equal((await connecting).status,409);const loaded=await state(env);assert.equal(loaded.connections[0].status,'revoked');assert.equal(loaded.connections[0].hasSecret,false);assert.equal(remote.records.size,0);
 }finally{globalThis.fetch=saved;}
});
