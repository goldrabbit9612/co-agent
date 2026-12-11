import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createBridgeHandler } from '../http.mjs';
const key = 'only-a-test-key-'.repeat(4);
const auth = { account: 'demo', appPassword: 'test-password' };
async function start(fn, options = {}) {
  const server = createServer(createBridgeHandler({ key, execute: fn, ...options }));
  server.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }) };
}
const post = (url, body = auth, headers = {}) => fetch(url + '/verify', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}`, ...headers }, body: JSON.stringify(body) });
test('bridge requires the server secret and refuses browser-origin calls', async () => {
  let calls = 0; const s = await start(async () => { calls++; return { ok: true }; });
  try { assert.equal((await post(s.url, auth, { Authorization: 'Bearer wrong' })).status, 401); assert.equal((await post(s.url, auth, { Origin: 'https://untrusted.example' })).status, 403); assert.equal(calls, 0); } finally { await s.close(); }
});
test('bridge accepts only bounded account-password input and redacts errors', async () => {
  let calls = 0; const s = await start(async () => { calls++; throw new Error('leaked test-password'); });
  try {
    assert.equal((await post(s.url, { ...auth, host: 'evil.example' })).status, 400);
    assert.equal((await post(s.url, { ...auth, appPassword: 'x'.repeat(5000) })).status, 400);
    const response = await post(s.url); const body = await response.json();
    assert.deepEqual(body, { ok: false, code: 'BRIDGE_ERROR' }); assert.equal(calls, 1); assert.equal(response.headers.get('cache-control'), 'no-store');
  } finally { await s.close(); }
});
test('per-account and global quotas are enforced before another IMAP request', async () => {
  let calls = 0; const s = await start(async () => { calls++; return { ok: true }; }, { accountPerMinute: 1, perMinute: 3 });
  try {
    assert.equal((await post(s.url)).status, 200); assert.equal((await post(s.url)).status, 429);
    assert.equal((await post(s.url, { ...auth, account: 'another' })).status, 200);
    assert.equal((await post(s.url, { ...auth, account: 'third' })).status, 429);
    assert.equal(calls, 2);
  } finally { await s.close(); }
});
