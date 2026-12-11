import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConnectorVault, nextDailyRun, ownerId } from '../vault.mjs';
import { ConnectorService } from '../connector.mjs';
import { normalizeCredentials } from '../core.mjs';
const key = Buffer.alloc(32, 67).toString('base64');
const alice = ownerId('alice-session-user'), bob = ownerId('bob-session-user');
const input = { adapter: 'naver-mail', credentials: { account: 'alice', appPassword: 'SECRET_TEST_APP_PASSWORD' }, permissions: ['count_today'] };
function fixture(options = {}) {
  let clock = Date.parse('2026-12-12T00:00:00Z'); let calls = 0;
  const vault = new ConnectorVault({ key, memory: true, now: () => clock, ...options });
  const adapter = { id: 'naver-mail', label: '네이버메일', capabilities: { count_today: { scheduled: true, effect: 'read' }, write_mail: { scheduled: true, effect: 'write' } }, normalize: normalizeCredentials, async verify(credentials) { return { ok: true, account: credentials.account }; }, async execute() { calls++; return { ok: true, date: '2026-12-13', timeZone: 'Asia/Seoul', mailbox: 'INBOX', count: 3, start: '2026-12-12T15:00:00.000Z', end: '2026-12-13T15:00:00.000Z' }; } };
  const service = new ConnectorService({ vault, adapters: new Map([[adapter.id, adapter]]), now: () => clock });
  return { vault, service, adapter, setClock(value) { clock = value; }, calls: () => calls };
}
test('vault encrypts credentials with owner-record binding and isolates every lookup', async t => {
  const f = fixture(); t.after(() => f.vault.close());
  const one = await f.service.connect(alice, input), two = await f.service.connect(bob, { ...input, credentials: { ...input.credentials, account: 'bob' } });
  assert.equal(f.vault.credentials(alice, one.id).appPassword, input.credentials.appPassword);
  assert.equal(JSON.stringify(f.vault.listConnections(alice)).includes(input.credentials.appPassword), false);
  const raw = f.vault.db.prepare('SELECT credentials FROM connections WHERE id=?').get(one.id).credentials;
  assert.equal(raw.includes(input.credentials.appPassword), false); assert.equal(raw.includes('alice@naver.com'), false);
  assert.throws(() => f.vault.credentials(bob, one.id), e => e.code === 'CONNECTION_NOT_FOUND');
  f.vault.removeConnection(bob, one.id); assert.equal(f.vault.getConnection(alice, one.id).id, one.id);
  assert.throws(() => f.vault.setPermissions(bob, one.id, []), e => e.code === 'CONNECTION_NOT_FOUND');
  f.vault.db.prepare('UPDATE connections SET credentials=? WHERE id=?').run(raw, two.id);
  assert.throws(() => f.vault.credentials(bob, two.id), e => e.code === 'VAULT_UNAVAILABLE');
});
test('unverified credentials are never persisted and unregistered capabilities are rejected', async t => {
  const f = fixture(); t.after(() => f.vault.close());
  f.adapter.verify = async () => { throw new Error('secret from upstream'); };
  await assert.rejects(f.service.connect(alice, input)); assert.equal(f.vault.listConnections(alice).length, 0);
  await assert.rejects(f.service.connect(alice, { ...input, permissions: ['send_mail'] }), e => e.code === 'INVALID_PERMISSIONS');
  await assert.rejects(f.service.connect(alice, { ...input, adapter: '../../malicious' }), e => e.code === 'UNSUPPORTED_ADAPTER');
});
test('Korean daily job and encrypted results survive restart, without duplicate catch-up', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'jamong-vault-')); t.after(() => rmSync(directory, { recursive: true, force: true }));
  const f = fixture({ dataDir: directory, memory: false });
  const connection = await f.service.connect(alice, input);
  const job = f.service.addJob(alice, { connectionId: connection.id, capability: 'count_today', schedule: { timeZone: 'Asia/Seoul', hour: 9, minute: 1 }, enabled: true });
  assert.equal(job.nextRunAt, Date.parse('2026-12-12T00:01:00Z')); f.vault.close();
  const restored = fixture({ dataDir: directory, memory: false }); t.after(() => restored.vault.close());
  restored.setClock(Date.parse('2026-12-13T00:01:01Z')); await restored.service.tick(); await restored.service.tick();
  assert.equal(restored.calls(), 1); const saved = restored.vault.listJobs(alice)[0];
  assert.equal(saved.lastStatus, 'completed'); assert.equal(saved.lastResult.count, 3); assert.equal(saved.nextRunAt, Date.parse('2026-12-14T00:01:00Z'));
  for (const file of readdirSync(directory)) { const bytes = readFileSync(join(directory, file)); assert.equal(bytes.includes(Buffer.from(input.credentials.appPassword)), false); assert.equal(bytes.includes(Buffer.from('alice@naver.com')), false); }
  assert.throws(() => restored.vault.runs(bob, job.id), e => e.code === 'JOB_NOT_FOUND');
});
test('permission revoke disables schedules; restoring consent never silently resumes them', async t => {
  const f = fixture(); t.after(() => f.vault.close()); const connection = await f.service.connect(alice, input);
  const job = f.service.addJob(alice, { connectionId: connection.id, capability: 'count_today', schedule: { timeZone: 'Asia/Seoul', hour: 9, minute: 1 } });
  f.service.updatePermissions(alice, connection.id, { permissions: [] });
  f.setClock(Date.parse('2026-12-12T00:02:00Z')); await f.service.tick(); assert.equal(f.calls(), 0);
  await assert.rejects(f.service.execute(alice, connection.id, { capability: 'count_today' }), e => e.code === 'PERMISSION_REQUIRED');
  assert.equal((await f.service.verify(alice, connection.id)).account, 'alice@naver.com');
  f.service.updatePermissions(alice, connection.id, { permissions: ['count_today'] }); assert.equal(f.vault.listJobs(alice)[0].enabled, false);
  f.service.updateJob(alice, job.id, { connectionId: connection.id, capability: 'count_today', schedule: { timeZone: 'Asia/Seoul', hour: 10, minute: 0 }, enabled: true });
  f.vault.removeConnection(alice, connection.id); assert.equal(f.vault.listJobs(alice).length, 0); assert.equal(f.vault.db.prepare('SELECT count(*) AS n FROM job_runs').get().n, 0);
});
test('reconnect keeps one record, increments revision and pauses old-account schedules', async t => {
  const f = fixture(); t.after(() => f.vault.close()); const connection = await f.service.connect(alice, input);
  f.service.addJob(alice, { connectionId: connection.id, capability: 'count_today', schedule: { timeZone: 'Asia/Seoul', hour: 9, minute: 1 } });
  let finish; f.adapter.execute = () => new Promise(resolve => { finish = resolve; });
  const pending = f.service.execute(alice, connection.id, { capability: 'count_today' });
  const changed = await f.service.connect(alice, { ...input, credentials: { account: 'alice-new', appPassword: 'NEW_TEST_SECRET' } }, connection.id);
  finish({ ok: true, count: 99 }); await assert.rejects(pending, e => e.code === 'CONNECTION_CHANGED');
  assert.equal(changed.id, connection.id); assert.equal(changed.revision, 2); assert.equal(f.vault.listConnections(alice).length, 1); assert.equal(f.vault.listJobs(alice)[0].enabled, false);
});
test('revocation while a scheduled read is running releases no result', async t => {
  const f = fixture(); t.after(() => f.vault.close()); const connection = await f.service.connect(alice, input);
  f.service.addJob(alice, { connectionId: connection.id, capability: 'count_today', schedule: { timeZone: 'Asia/Seoul', hour: 9, minute: 1 } });
  let finish; f.adapter.execute = () => new Promise(resolve => { finish = resolve; });
  f.setClock(Date.parse('2026-12-12T00:02:00Z')); const running = f.service.tick();
  f.vault.removeConnection(alice, connection.id); finish({ ok: true, count: 99 }); await running;
  assert.equal(f.vault.db.prepare('SELECT count(*) AS n FROM job_runs').get().n, 0);
});
test('invalid schedules and write effects cannot become automatic jobs', async t => {
  const f = fixture(); t.after(() => f.vault.close()); const connection = await f.service.connect(alice, { ...input, permissions: ['count_today', 'write_mail'] });
  assert.throws(() => f.service.addJob(alice, { connectionId: connection.id, capability: 'write_mail', schedule: { timeZone: 'Asia/Seoul', hour: 9, minute: 0 } }), e => e.code === 'UNSUPPORTED_SCHEDULE');
  assert.throws(() => nextDailyRun({ timeZone: 'UTC', hour: 9, minute: 0 }, Date.now()), e => e.code === 'INVALID_SCHEDULE');
  assert.throws(() => nextDailyRun({ timeZone: 'Asia/Seoul', hour: 24, minute: 0 }, Date.now()), e => e.code === 'INVALID_SCHEDULE');
});

test('revoke and regrant cannot release a request authorized before the revoke', async t => {
  const f = fixture(); t.after(() => f.vault.close()); const connection = await f.service.connect(alice, input);
  let finish; f.adapter.execute = () => new Promise(resolve => { finish = resolve; });
  const running = f.service.execute(alice, connection.id, { capability: 'count_today' });
  f.service.updatePermissions(alice, connection.id, { permissions: [] }); f.service.updatePermissions(alice, connection.id, { permissions: ['count_today'] });
  finish({ ok: true, count: 2 }); await assert.rejects(running, e => e.code === 'CONNECTION_CHANGED');
});
test('revoke while verification is in flight blocks both late creates and reconnects', async t => {
  const f = fixture(); t.after(() => f.vault.close());
  const id = '11111111-1111-4111-8111-111111111111'; let finish;
  f.adapter.verify = () => new Promise(resolve => { finish = resolve; });
  const creating = f.service.connect(alice, { ...input, id });
  f.vault.removeConnection(alice, id); finish({ ok: true });
  await assert.rejects(creating, e => e.code === 'CONNECTION_REVOKED'); assert.equal(f.vault.listConnections(alice).length, 0);
  f.adapter.verify = async c => ({ ok: true, account: c.account }); const existing = await f.service.connect(alice, input);
  f.adapter.verify = () => new Promise(resolve => { finish = resolve; }); const updating = f.service.connect(alice, input, existing.id);
  f.service.updatePermissions(alice, existing.id, { permissions: [] }); finish({ ok: true });
  await assert.rejects(updating, e => e.code === 'CONNECTION_CHANGED'); assert.deepEqual(f.vault.getConnection(alice, existing.id).permissions, []);
});
test('disabled schedules persist disabled on their first creation', async t => {
  const f = fixture(); t.after(() => f.vault.close()); const connection = await f.service.connect(alice, input);
  const job = f.service.addJob(alice, { connectionId: connection.id, capability: 'count_today', schedule: { timeZone: 'Asia/Seoul', hour: 9, minute: 1 }, enabled: false });
  assert.equal(job.enabled, false); f.setClock(Date.parse('2026-12-12T00:02:00Z')); await f.service.tick(); assert.equal(f.calls(), 0);
});
