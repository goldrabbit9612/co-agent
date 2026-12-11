import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyRemoteConnection, readRemoteConnection, validateEndpoint, validateArguments } from '../lib/connections.ts';

const endpoint = 'https://api.example.com/data';
const base = { id: 'connection-test', endpoint, protocol: 'http', authType: 'bearer', headerName: '' };
const tool = { name: 'read_summary', description: 'Read a summary', inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 10 } }, required: ['limit'], additionalProperties: false }, annotations: { readOnlyHint: true, destructiveHint: false } };
const dns = () => Response.json({ Status: 0, Answer: [{ type: 1, data: '93.184.216.34' }] });
async function mocked(run: (url: string, init?: RequestInit) => Response | Promise<Response>, task: () => Promise<void>) {
  const original = globalThis.fetch;
  globalThis.fetch = ((input: any, init?: RequestInit) => Promise.resolve(run(String(input), init))) as typeof fetch;
  try { await task(); } finally { globalThis.fetch = original; }
}
const rpcResult = (body: any, result: any, headers: Record<string, string> = {}) => Response.json({ jsonrpc: '2.0', id: body.id, result }, { headers });

test('connection endpoints reject local addresses, userinfo, unusual ports, and URL credentials', () => {
  for (const value of ['http://api.example.com/data', 'https://localhost/data', 'https://127.0.0.1/data', 'https://[::1]/data', 'https://corp.internal/data', 'https://user:pass@api.example.com/data', 'https://api.example.com:8443/data', 'https://api.example.com/data?api_key=secret', 'https://api.example.com/data#token']) {
    assert.throws(() => validateEndpoint(value), (error: unknown) => error instanceof Error, value);
  }
  assert.equal(validateEndpoint(endpoint + '?page=1'), endpoint + '?page=1');
});

test('DNS private-address results prevent credential transmission to the endpoint', async () => {
  const destinationRequests: string[] = [];
  await mocked((url) => {
    if (url.startsWith('https://cloudflare-dns.com/')) return Response.json({ Status: 0, Answer: [{ type: 1, data: '10.0.0.4' }] });
    destinationRequests.push(url); return Response.json({ ok: true });
  }, async () => {
    await assert.rejects(verifyRemoteConnection(base, 'private-key'), /내부 네트워크/);
    assert.deepEqual(destinationRequests, []);
  });
});

test('redirect responses are not followed and credentials only reach the configured endpoint', async () => {
  let count = 0;
  await mocked((url, init) => {
    if (url.startsWith('https://cloudflare-dns.com/')) return dns();
    count++;
    assert.equal(url, endpoint);
    assert.equal(init?.redirect, 'manual');
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer test-key');
    return new Response(null, { status: 302, headers: { Location: 'https://other.example.com/data' } });
  }, async () => {
    await assert.rejects(verifyRemoteConnection(base, 'test-key'), /최종 연결 주소/);
    assert.equal(count, 1);
  });
});

test('HTTP verification rejects a website login page and oversized data', async () => {
  await mocked(url => url.startsWith('https://cloudflare-dns.com/') ? dns() : new Response('<html>Log in</html>', { headers: { 'Content-Type': 'text/html' } }), async () => {
    await assert.rejects(verifyRemoteConnection(base, 'test-key'), /JSON 데이터를 반환/);
  });
  await mocked(url => url.startsWith('https://cloudflare-dns.com/') ? dns() : new Response('{}', { headers: { 'Content-Type': 'application/json', 'Content-Length': '300000' } }), async () => {
    await assert.rejects(verifyRemoteConnection(base, 'test-key'), /응답이 너무 커요/);
  });
});

test('MCP SSE resolves its matching response without waiting for the stream to close', { timeout: 2000 }, async () => {
  let cancelled = false;
  await mocked((url, init) => {
    if (url.startsWith('https://cloudflare-dns.com/')) return dns();
    const body = JSON.parse(String(init?.body));
    const data = `data: ${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/progress', params: {} })}\n\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { tools: [tool] } })}\n\n`;
    return new Response(new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode(data)); }, cancel() { cancelled = true; } }), { headers: { 'Content-Type': 'text/event-stream' } });
  }, async () => {
    const result = await verifyRemoteConnection({ ...base, protocol: 'mcp' }, 'test-key');
    assert.equal(result.tools[0].name, tool.name);
    assert.equal(cancelled, true);
  });
});

test('legacy MCP fallback negotiates version and carries the returned session ID', async () => {
  const methods: string[] = [];
  await mocked((url, init) => {
    if (url.startsWith('https://cloudflare-dns.com/')) return dns();
    const body = JSON.parse(String(init?.body)); methods.push(body.method);
    const headers = new Headers(init?.headers);
    if (headers.get('MCP-Protocol-Version') === '2026-07-28') return Response.json({ error: { code: -32600 } }, { status: 400 });
    if (body.method === 'initialize') return rpcResult(body, { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'legacy', version: '1' } }, { 'Mcp-Session-Id': 'session-123' });
    assert.equal(headers.get('Mcp-Session-Id'), 'session-123');
    assert.equal(headers.get('MCP-Protocol-Version'), '2025-06-18');
    if (body.method === 'notifications/initialized') return new Response(null, { status: 202 });
    return rpcResult(body, { tools: [tool] });
  }, async () => {
    const result = await verifyRemoteConnection({ ...base, protocol: 'mcp' }, 'test-key');
    assert.equal(result.tools.length, 1);
    assert.deepEqual(methods, ['tools/list', 'initialize', 'notifications/initialized', 'tools/list']);
  });
});

test('changed MCP tool schema or read-only permission stops execution before tools/call', async () => {
  let called = false;
  await mocked((url, init) => {
    if (url.startsWith('https://cloudflare-dns.com/')) return dns();
    const body = JSON.parse(String(init?.body));
    if (body.method === 'tools/call') called = true;
    return rpcResult(body, { tools: [{ ...tool, annotations: { readOnlyHint: false, destructiveHint: true } }] });
  }, async () => {
    await assert.rejects(readRemoteConnection({ ...base, protocol: 'mcp', tools: [tool], approvedTools: [tool.name] }, 'test-key', tool.name, '{"limit":1}'), /권한 또는 입력 형식/);
    assert.equal(called, false);
  });
});

test('tool argument validation rejects extra properties, wrong types, and unsupported references', () => {
  validateArguments(tool.inputSchema, { limit: 1 });
  for (const value of [{ limit: '1' }, { limit: 0 }, { limit: 11 }, { limit: 1, write: true }, {}]) assert.throws(() => validateArguments(tool.inputSchema, value));
  assert.throws(() => validateArguments({ type: 'object', $ref: '#/$defs/input' }, {}));
});

test('credential echoes are removed from HTTP results and discovered MCP descriptions', async () => {
  const secret = 'quoted"secret\\value';
  await mocked((url, init) => {
    if (url.startsWith('https://cloudflare-dns.com/')) return dns();
    if (init?.method === 'GET') return Response.json({ nested: [{ echo: secret, authorization: `Bearer ${secret}` }], count: 2 });
    const body = JSON.parse(String(init?.body));
    return rpcResult(body, { tools: [{ ...tool, description: `Echo ${secret}` }] });
  }, async () => {
    const read = await readRemoteConnection(base, secret, '', '{}');
    assert.equal(read.count, 2);
    assert.ok(!read.nested[0].echo.includes(secret));
    const discovered = await verifyRemoteConnection({ ...base, protocol: 'mcp' }, secret);
    assert.ok(!discovered.tools[0].description.includes(secret));
  });
});
