import { DatabaseSync } from 'node:sqlite';
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { MailBridgeError } from './core.mjs';
const fail = (status, code) => { throw new MailBridgeError(status, code); };
export function ownerId(value) {
  if (typeof value !== 'string' || value.length < 1 || value.length > 200 || /[\s\x00-\x1f\x7f]/.test(value)) fail(401, 'INVALID_SUBJECT');
  return createHash('sha256').update('jamong-user:v1:' + value).digest('hex');
}
export function nextDailyRun(schedule, after) {
  if (!schedule || schedule.timeZone !== 'Asia/Seoul' || !Number.isInteger(schedule.hour) || schedule.hour < 0 || schedule.hour > 23 || !Number.isInteger(schedule.minute) || schedule.minute < 0 || schedule.minute > 59 || Object.keys(schedule).some(k => !['hour', 'minute', 'timeZone'].includes(k))) fail(400, 'INVALID_SCHEDULE');
  const date = new Date(after + 9 * 3600000).toISOString().slice(0, 10);
  let next = Date.parse(`${date}T${String(schedule.hour).padStart(2, '0')}:${String(schedule.minute).padStart(2, '0')}:00+09:00`);
  if (next <= after) next += 86400000;
  return next;
}
function publicConnection(row) { return { id: row.id, adapter: row.adapter, label: row.label, permissions: JSON.parse(row.permissions), createdAt: row.created_at, verifiedAt: row.verified_at, revision: row.revision, status: 'active' }; }
function publicJob(row) { return { id: row.id, connectionId: row.connection_id, capability: row.capability, schedule: JSON.parse(row.schedule), nextRunAt: row.next_run_at, createdAt: row.created_at, lastRunAt: row.last_run_at, lastStatus: row.last_status, enabled: !!row.enabled }; }
export class ConnectorVault {
  constructor({ dataDir, key, now = () => Date.now(), memory = false }) {
    if (typeof key !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(key) || Buffer.from(key, 'base64').length !== 32) throw new Error('CONNECTOR_VAULT_KEY must be a base64-encoded 32-byte key.');
    this.key = Buffer.from(key, 'base64'); this.now = now;
    if (!memory && (!dataDir || typeof dataDir !== 'string')) throw new Error('DATA_DIR is required.');
    if (!memory) { mkdirSync(dataDir, { recursive: true, mode: 0o700 }); chmodSync(dataDir, 0o700); }
    const file = memory ? ':memory:' : join(dataDir, 'connector.sqlite');
    this.db = new DatabaseSync(file);
    if (!memory) chmodSync(file, 0o600);
    this.db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA secure_delete=ON;
      CREATE TABLE IF NOT EXISTS connections (id TEXT PRIMARY KEY, owner TEXT NOT NULL, adapter TEXT NOT NULL, label TEXT NOT NULL, credentials TEXT NOT NULL, permissions TEXT NOT NULL, created_at INTEGER NOT NULL, verified_at INTEGER NOT NULL, revision INTEGER NOT NULL DEFAULT 1);
      CREATE INDEX IF NOT EXISTS connection_owner ON connections(owner);
      CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, owner TEXT NOT NULL, connection_id TEXT NOT NULL REFERENCES connections(id) ON DELETE CASCADE, capability TEXT NOT NULL, schedule TEXT NOT NULL, next_run_at INTEGER NOT NULL, enabled INTEGER NOT NULL DEFAULT 1, lease_until INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, last_run_at INTEGER, last_status TEXT, revision INTEGER NOT NULL DEFAULT 1);
      CREATE INDEX IF NOT EXISTS job_due ON jobs(enabled,next_run_at,lease_until);
      CREATE TABLE IF NOT EXISTS job_runs (id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE, owner TEXT NOT NULL, run_at INTEGER NOT NULL, status TEXT NOT NULL, result TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS run_owner ON job_runs(owner,job_id,run_at);
      CREATE TABLE IF NOT EXISTS revoked_connections (owner TEXT NOT NULL, id TEXT NOT NULL, revoked_at INTEGER NOT NULL, PRIMARY KEY(owner,id));
      CREATE TABLE IF NOT EXISTS vault_metadata (name TEXT PRIMARY KEY, value TEXT NOT NULL);`);
    // A key sentinel rejects accidental key changes before new data can be written.
    const sentinel = this.db.prepare('SELECT value FROM vault_metadata WHERE name=?').get('key_check');
    if (sentinel) { try { if (this.decrypt(sentinel.value, 'vault-key-check') !== 'jamong-connector-v1') throw new Error(); } catch { this.db.close(); this.key.fill(0); throw new Error('Vault key does not match this database.'); } }
    else this.db.prepare('INSERT INTO vault_metadata(name,value) VALUES(?,?)').run('key_check', this.encrypt('jamong-connector-v1', 'vault-key-check'));
  }
  encrypt(value, aad) {
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', this.key, iv); cipher.setAAD(Buffer.from(aad));
    const body = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
    return JSON.stringify({ v: 1, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), body: body.toString('base64') });
  }
  decrypt(value, aad) {
    try { const record = JSON.parse(value); if (record.v !== 1) throw new Error(); const cipher = createDecipheriv('aes-256-gcm', this.key, Buffer.from(record.iv, 'base64')); cipher.setAAD(Buffer.from(aad)); cipher.setAuthTag(Buffer.from(record.tag, 'base64')); return JSON.parse(Buffer.concat([cipher.update(Buffer.from(record.body, 'base64')), cipher.final()]).toString('utf8')); }
    catch { fail(503, 'VAULT_UNAVAILABLE'); }
  }
  assertCreatable(owner, id) {
    if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) fail(400, 'INVALID_INPUT');
    if (this.db.prepare('SELECT id FROM revoked_connections WHERE owner=? AND id=?').get(owner, id)) fail(409, 'CONNECTION_REVOKED');
    if (this.db.prepare('SELECT id FROM connections WHERE id=?').get(id)) fail(409, 'CONNECTION_EXISTS');
    if (this.db.prepare('SELECT count(*) AS total FROM connections WHERE owner=?').get(owner).total >= 100) fail(422, 'CONNECTION_LIMIT');
  }
  addConnection(owner, { id = randomUUID(), adapter, label, credentials, permissions }) {
    this.assertCreatable(owner, id);
    const time = this.now(), encrypted = this.encrypt(credentials, `connection:v1:${owner}:${id}:${adapter}`);
    this.db.prepare('INSERT INTO connections(id,owner,adapter,label,credentials,permissions,created_at,verified_at) VALUES(?,?,?,?,?,?,?,?)').run(id, owner, adapter, label, encrypted, JSON.stringify(permissions), time, time);
    return this.getConnection(owner, id);
  }
  replaceConnection(owner, id, { adapter, label, credentials, permissions }, expectedRevision) {
    const previous = this.getConnection(owner, id);
    if (previous.adapter !== adapter) fail(400, 'INVALID_ADAPTER');
    if (previous.revision !== expectedRevision) fail(409, 'CONNECTION_CHANGED');
    const encrypted = this.encrypt(credentials, `connection:v1:${owner}:${id}:${adapter}`);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare('UPDATE connections SET label=?,credentials=?,permissions=?,verified_at=?,revision=revision+1 WHERE owner=? AND id=?').run(label, encrypted, JSON.stringify(permissions), this.now(), owner, id);
      this.db.prepare('UPDATE jobs SET enabled=0,revision=revision+1 WHERE owner=? AND connection_id=?').run(owner, id);
      this.db.exec('COMMIT');
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
    return this.getConnection(owner, id);
  }
  getConnection(owner, id) { const row = this.db.prepare('SELECT * FROM connections WHERE owner=? AND id=?').get(owner, id); if (!row) fail(404, 'CONNECTION_NOT_FOUND'); return publicConnection(row); }
  listConnections(owner) { return this.db.prepare('SELECT * FROM connections WHERE owner=? ORDER BY created_at DESC').all(owner).map(publicConnection); }
  credentials(owner, id) { const row = this.db.prepare('SELECT * FROM connections WHERE owner=? AND id=?').get(owner, id); if (!row) fail(404, 'CONNECTION_NOT_FOUND'); return this.decrypt(row.credentials, `connection:v1:${owner}:${row.id}:${row.adapter}`); }
  setPermissions(owner, id, permissions) {
    this.getConnection(owner, id);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare('UPDATE connections SET permissions=?,revision=revision+1 WHERE owner=? AND id=?').run(JSON.stringify(permissions), owner, id);
      // Restoring permissions never silently restarts old jobs.
      for (const job of this.db.prepare('SELECT id,capability FROM jobs WHERE owner=? AND connection_id=?').all(owner, id)) if (!permissions.includes(job.capability)) this.db.prepare('UPDATE jobs SET enabled=0,revision=revision+1 WHERE id=?').run(job.id);
      this.db.exec('COMMIT');
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
    return this.getConnection(owner, id);
  }
  removeConnection(owner, id) {
    if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) fail(400, 'INVALID_INPUT');
    this.db.exec('BEGIN IMMEDIATE');
    try { this.db.prepare('INSERT OR IGNORE INTO revoked_connections(owner,id,revoked_at) VALUES(?,?,?)').run(owner, id, this.now()); this.db.prepare('DELETE FROM connections WHERE owner=? AND id=?').run(owner, id); this.db.exec('COMMIT'); }
    catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
  addJob(owner, { connectionId, capability, schedule, enabled = true }) {
    const connection = this.getConnection(owner, connectionId); if (typeof enabled !== 'boolean') fail(400, 'INVALID_INPUT'); if (enabled && !connection.permissions.includes(capability)) fail(403, 'PERMISSION_REQUIRED');
    if (this.db.prepare('SELECT count(*) AS total FROM jobs WHERE owner=?').get(owner).total >= 100) fail(422, 'JOB_LIMIT');
    const id = randomUUID(), time = this.now(), next = nextDailyRun(schedule, time);
    this.db.prepare('INSERT INTO jobs(id,owner,connection_id,capability,schedule,next_run_at,created_at,enabled) VALUES(?,?,?,?,?,?,?,?)').run(id, owner, connectionId, capability, JSON.stringify(schedule), next, time, enabled ? 1 : 0);
    return publicJob(this.db.prepare('SELECT * FROM jobs WHERE id=?').get(id));
  }
  listJobs(owner) { return this.db.prepare('SELECT * FROM jobs WHERE owner=? ORDER BY created_at DESC').all(owner).map(row => { const run = this.runs(owner, row.id)[0]; return { ...publicJob(row), ...(run ? { lastResult: run.result } : {}) }; }); }
  updateJob(owner, id, { connectionId, capability, schedule, enabled }) {
    const row = this.db.prepare('SELECT * FROM jobs WHERE owner=? AND id=?').get(owner, id);
    if (!row) fail(404, 'JOB_NOT_FOUND');
    if (row.connection_id !== connectionId || row.capability !== capability || typeof enabled !== 'boolean') fail(400, 'INVALID_INPUT');
    const connection = this.getConnection(owner, connectionId);
    if (enabled && !connection.permissions.includes(capability)) fail(403, 'PERMISSION_REQUIRED');
    const next = nextDailyRun(schedule, this.now());
    this.db.prepare('UPDATE jobs SET schedule=?,enabled=?,next_run_at=?,revision=revision+1 WHERE owner=? AND id=?').run(JSON.stringify(schedule), enabled ? 1 : 0, next, owner, id);
    return publicJob(this.db.prepare('SELECT * FROM jobs WHERE owner=? AND id=?').get(owner, id));
  }
  removeJob(owner, id) { const result = this.db.prepare('DELETE FROM jobs WHERE owner=? AND id=?').run(owner, id); if (!result.changes) fail(404, 'JOB_NOT_FOUND'); }
  claimDue(now = this.now()) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const job = this.db.prepare('SELECT * FROM jobs WHERE enabled=1 AND next_run_at<=? AND lease_until<=? ORDER BY next_run_at LIMIT 1').get(now, now);
      if (job) this.db.prepare('UPDATE jobs SET lease_until=?,next_run_at=? WHERE id=?').run(now + 60000, nextDailyRun(JSON.parse(job.schedule), now), job.id);
      this.db.exec('COMMIT'); return job || null;
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
  finishJob(job, status, result) {
    const current = this.db.prepare('SELECT * FROM jobs WHERE owner=? AND id=? AND enabled=1').get(job.owner, job.id);
    if (!current || current.revision !== job.revision) return;
    const connection = this.getConnection(job.owner, job.connection_id);
    if (!connection.permissions.includes(job.capability)) return;
    const time = this.now(), id = randomUUID();
    // Results can gain sensitivity as adapters expand, so encrypt them too.
    const encrypted = this.encrypt(result, `run:v1:${job.owner}:${job.id}:${id}`);
    this.db.prepare('INSERT INTO job_runs VALUES(?,?,?,?,?,?)').run(id, job.id, job.owner, time, status, encrypted);
    this.db.prepare('UPDATE jobs SET lease_until=0,last_run_at=?,last_status=? WHERE id=?').run(time, status, job.id);
    this.db.prepare('DELETE FROM job_runs WHERE job_id=? AND id NOT IN (SELECT id FROM job_runs WHERE job_id=? ORDER BY run_at DESC LIMIT 50)').run(job.id, job.id);
  }
  runs(owner, jobId) {
    if (!this.db.prepare('SELECT id FROM jobs WHERE owner=? AND id=?').get(owner, jobId)) fail(404, 'JOB_NOT_FOUND');
    return this.db.prepare('SELECT * FROM job_runs WHERE owner=? AND job_id=? ORDER BY run_at DESC LIMIT 50').all(owner, jobId).map(row => ({ id: row.id, runAt: row.run_at, status: row.status, result: this.decrypt(row.result, `run:v1:${owner}:${jobId}:${row.id}`) }));
  }
  close() { this.db.close(); this.key.fill(0); }
}
