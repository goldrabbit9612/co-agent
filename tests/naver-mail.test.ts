import test from 'node:test';
import assert from 'node:assert/strict';
import { countNaverMailToday, naverMailAvailability, normalizeNaverAccount, verifyNaverMail, connectNaverMailAccount, executeNaverMailAccount, revokeNaverMailAccount, saveConnectorJob, listConnectorJobs } from '../lib/naver-mail.ts';
const env = { NAVER_MAIL_BRIDGE_URL: 'https://mail-bridge.company.com', NAVER_MAIL_BRIDGE_KEY: 'server-test-key-'.repeat(4) };
const creds = { account: 'demo', appPassword: 'test-only-password' };
async function withFetch(run: typeof fetch, work: () => Promise<void>) { const old = globalThis.fetch; globalThis.fetch = run; try { await work(); } finally { globalThis.fetch = old; } }
test('Naver bridge configuration availability never exposes server key or accepts user URLs', () => {
  assert.deepEqual(naverMailAvailability({}), { available: false });
  assert.deepEqual(naverMailAvailability(env), { available: true });
  for (const url of ['http://mail.company.com', 'https://127.0.0.1', 'https://mail.company.com/?key=secret', 'https://name:pass@mail.company.com']) assert.equal(naverMailAvailability({ ...env, NAVER_MAIL_BRIDGE_URL: url }).available, false);
  assert.equal(normalizeNaverAccount(' Demo '), 'demo@naver.com');
});
test('missing server setup makes no outbound credential request', async () => {
  await withFetch(async () => { throw new Error('must not call'); }, async () => { await assert.rejects(verifyNaverMail({}, creds), /준비 중/); });
});
test('Naver verification sends credentials only in fixed server-side HTTPS POST and returns no secret', async () => {
  await withFetch(async (url, init) => {
    assert.equal(url, env.NAVER_MAIL_BRIDGE_URL + '/verify'); assert.equal(init?.method, 'POST'); assert.equal(init?.redirect, 'manual');
    assert.equal(new Headers(init?.headers).get('authorization'), `Bearer ${env.NAVER_MAIL_BRIDGE_KEY}`);
    assert.deepEqual(JSON.parse(String(init?.body)), { account: 'demo@naver.com', appPassword: creds.appPassword });
    return Response.json({ ok: true, account: 'demo@naver.com', capabilities: ['count_today'] });
  }, async () => { const result = await verifyNaverMail(env, creds); assert.equal(result.ok, true); assert.equal(JSON.stringify(result).includes(creds.appPassword), false); });
});
test('redirects are rejected without following or exposing upstream errors', async () => {
  await withFetch(async () => new Response('', { status: 302, headers: { Location: 'https://evil.example' } }), async () => { await assert.rejects(verifyNaverMail(env, creds), /서버 주소/); });
  await withFetch(async () => Response.json({ ok: false, code: 'NAVER_AUTH_FAILED', message: creds.appPassword }, { status: 400 }), async () => { await assert.rejects(verifyNaverMail(env, creds), error => error instanceof Error && !error.message.includes(creds.appPassword)); });
});
test('count response requires exact Korean date interval and actual integer count', async () => {
  const response = { ok: true, account: 'demo@naver.com', date: '2026-12-12', timeZone: 'Asia/Seoul', mailbox: 'INBOX', count: 8, start: '2026-12-11T15:00:00.000Z', end: '2026-12-12T15:00:00.000Z' };
  const now = () => new Date('2026-12-12T12:00:00Z');
  await withFetch(async () => Response.json(response), async () => { assert.equal((await countNaverMailToday(env, creds, now)).count, 8); });
  await withFetch(async () => Response.json({ ...response, start: '2026-12-12T00:00:00.000Z', end: '2026-12-13T00:00:00.000Z' }), async () => { await assert.rejects(countNaverMailToday(env, creds, now), /기준/); });
  await withFetch(async () => Response.json(response), async () => { await assert.rejects(countNaverMailToday(env, creds, () => new Date('2026-12-13T12:00:00Z')), /오늘 메일/); });
});
test('Korean midnight crossing permits the date observed before or after the request', async () => {
  const response = { ok: true, account: 'demo@naver.com', date: '2026-12-13', timeZone: 'Asia/Seoul', mailbox: 'INBOX', count: 1, start: '2026-12-12T15:00:00.000Z', end: '2026-12-13T15:00:00.000Z' };
  let ticks = 0;
  await withFetch(async () => Response.json(response), async () => { assert.equal((await countNaverMailToday(env, creds, () => new Date(ticks++ ? '2026-12-12T15:00:01Z' : '2026-12-12T14:59:59Z'))).count, 1); });
});

const connectionId = '12345678-1234-4234-8234-123456789abc';
test('native creation uses a caller-known ID and authenticated subject without exposing secrets', async () => {
  await withFetch(async (url, init) => {
    assert.equal(url, env.NAVER_MAIL_BRIDGE_URL + '/v1/connections'); assert.equal(init?.method, 'POST'); assert.equal(new Headers(init?.headers).get('x-jamong-user'), 'trusted-session-user');
    assert.deepEqual(JSON.parse(String(init?.body)), { id: connectionId, adapter: 'naver-mail', credentials: { account: 'demo@naver.com', appPassword: creds.appPassword }, permissions: ['count_today'] });
    return Response.json({ ok: true, connection: { id: connectionId, adapter: 'naver-mail', permissions: ['count_today'] } });
  }, async () => { const result = await connectNaverMailAccount(env, { ...creds, subject: 'trusted-session-user', connectionId, create: true }); assert.equal(result.id, connectionId); assert.equal(JSON.stringify(result).includes(creds.appPassword), false); });
});
test('native count refuses results for a replaced or missing expected account', async () => {
  const data = { ok: true, account: 'other@naver.com', date: '2026-12-12', timeZone: 'Asia/Seoul', mailbox: 'INBOX', count: 8, start: '2026-12-11T15:00:00.000Z', end: '2026-12-12T15:00:00.000Z' };
  const input = { subject: 'trusted-session-user', connectionId, operation: 'count_today' as const, account: 'demo@naver.com' };
  await withFetch(async () => Response.json(data), async () => { await assert.rejects(executeNaverMailAccount(env, input, () => new Date('2026-12-12T00:00:00Z')), /계정이 바뀌었어요/); });
  await withFetch(async () => Response.json({ ...data, account: undefined }), async () => { await assert.rejects(executeNaverMailAccount(env, input), /계정이 바뀌었어요/); });
});
test('schedule creation preserves enabled false and unknown future capabilities do not break the list', async () => {
  const row = { id: connectionId, connectionId, capability: 'count_today', schedule: { timeZone: 'Asia/Seoul', hour: 9, minute: 30 }, enabled: false, nextRunAt: 1797035400000 };
  await withFetch(async (_url, init) => { assert.equal(JSON.parse(String(init?.body)).enabled, false); return Response.json({ ok: true, job: row }); }, async () => { assert.equal((await saveConnectorJob(env, 'trusted-session-user', { connectionId, time: '09:30', enabled: false })).enabled, false); });
  await withFetch(async () => Response.json({ ok: true, jobs: [row, { capability: 'future_adapter_job' }] }), async () => { assert.equal((await listConnectorJobs(env, 'trusted-session-user')).jobs.length, 1); });
});
test('revoke can address a known ID even when create response was lost', async () => {
  await withFetch(async (url, init) => { assert.equal(url, env.NAVER_MAIL_BRIDGE_URL + '/v1/connections/' + connectionId); assert.equal(init?.method, 'DELETE'); assert.equal(init?.body, undefined); return Response.json({ ok: true }); }, async () => { await revokeNaverMailAccount(env, { subject: 'trusted-session-user', connectionId }); });
});
