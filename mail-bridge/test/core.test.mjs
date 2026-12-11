import test from 'node:test';
import assert from 'node:assert/strict';
import { executeMailOperation, kstTodayRange, normalizeCredentials, MailBridgeError } from '../core.mjs';
const input = { account: 'demo', appPassword: 'test-only-app-password' };
function fixture(messages = [], ids = messages.map(m => m.uid)) {
  const state = { calls: [], options: null, closed: 0 };
  const client = {
    on() {}, async connect() { state.calls.push('connect'); },
    async getMailboxLock(mailbox, options) { state.calls.push({ mailbox, options }); return { release() { state.calls.push('release'); } }; },
    async search(query, options) { state.calls.push({ query, options }); return ids; },
    async *fetch(range, fields, options) { state.calls.push({ range, fields, options }); yield* messages; },
    close() { state.closed++; },
  };
  return { state, client, deps: { createClient(options) { state.options = options; return client; }, now: () => new Date('2026-12-11T19:23:00Z') } };
}
test('Naver account and secret input cannot select another host or inject fields', () => {
  assert.deepEqual(normalizeCredentials(input), { account: 'demo@naver.com', appPassword: input.appPassword });
  for (const bad of [{ ...input, host: 'localhost' }, { ...input, account: 'demo@gmail.com' }, { ...input, appPassword: 'bad\npass' }]) assert.throws(() => normalizeCredentials(bad), MailBridgeError);
});
test('Korean day boundary uses the next Korean date before UTC midnight', () => {
  const r = kstTodayRange('2026-12-11T19:23:00Z');
  assert.equal(r.date, '2026-12-12'); assert.equal(r.start.toISOString(), '2026-12-11T15:00:00.000Z'); assert.equal(r.end.toISOString(), '2026-12-12T15:00:00.000Z');
});
test('verification only opens fixed TLS Naver INBOX read-only and never fetches content', async () => {
  const { state, deps } = fixture(); const result = await executeMailOperation('verify', input, deps);
  assert.deepEqual(result, { ok: true, account: 'demo@naver.com', capabilities: ['count_today'] });
  assert.equal(state.options.host, 'imap.naver.com'); assert.equal(state.options.port, 993); assert.equal(state.options.secure, true); assert.equal(state.options.tls.rejectUnauthorized, true); assert.equal(state.options.logger, false); assert.equal(state.options.logRaw, false);
  assert.equal(state.calls.length, 3); assert.equal(state.calls[1].options.readOnly, true); assert.equal(state.closed, 1);
});
test('today count filters exact INTERNALDATE and keeps both KST boundaries precise', async () => {
  const messages = [
    { uid: 1, internalDate: new Date('2026-12-11T14:59:59Z') },
    { uid: 2, internalDate: new Date('2026-12-11T15:00:00Z') },
    { uid: 3, internalDate: new Date('2026-12-12T14:59:59Z') },
    { uid: 4, internalDate: new Date('2026-12-12T15:00:00Z') },
  ];
  const { state, deps } = fixture(messages); const result = await executeMailOperation('count', input, deps);
  assert.equal(result.count, 2); assert.equal(result.date, '2026-12-12'); assert.equal(result.mailbox, 'INBOX');
  assert.deepEqual(state.calls.find(c => c.fields)?.fields, { uid: true, internalDate: true });
  assert.equal(JSON.stringify(result).includes(input.appPassword), false);
});
test('empty search does not fetch an IMAP wildcard and reports a genuine zero', async () => {
  const { state, deps } = fixture(); const result = await executeMailOperation('count', input, deps);
  assert.equal(result.count, 0); assert.equal(state.calls.some(c => c.fields), false);
});
test('failed, oversized or incomplete mailbox queries never produce partial counts', async () => {
  for (const ids of [false, [1, 2, 3]]) {
    const { deps } = fixture([], ids);
    await assert.rejects(executeMailOperation('count', input, { ...deps, maxMessages: 2 }), MailBridgeError);
  }
  await assert.rejects(executeMailOperation('count', input, fixture([], [1]).deps), error => error.code === 'MAILBOX_CHANGED');
});
test('upstream authentication errors are sanitized and client always closes', async () => {
  const { state, client, deps } = fixture();
  client.connect = async () => { const err = new Error(`secret ${input.appPassword}`); err.authenticationFailed = true; throw err; };
  await assert.rejects(executeMailOperation('verify', input, deps), error => error.code === 'NAVER_AUTH_FAILED' && !error.message.includes(input.appPassword));
  assert.equal(state.closed, 1);
});
test('a stalled IMAP connection times out and closes without returning a count', async () => {
  const { state, client, deps } = fixture();
  client.connect = () => new Promise(() => {});
  await assert.rejects(executeMailOperation('count', input, { ...deps, timeoutMs: 5 }), error => error.code === 'MAIL_TIMEOUT');
  assert.ok(state.closed >= 1);
});
