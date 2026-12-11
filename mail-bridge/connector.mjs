import { MailBridgeError } from './core.mjs';
const fail = (status, code) => { throw new MailBridgeError(status, code); };
function object(input, fields) { if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !fields.includes(key))) fail(400, 'INVALID_INPUT'); }
export class ConnectorService {
  constructor({ vault, adapters, maxConcurrent = 4, now = () => Date.now() }) { this.vault = vault; this.adapters = adapters; this.maxConcurrent = maxConcurrent; this.now = now; this.active = 0; this.quotas = new Map(); this.window = 0; }
  adapter(id) { const adapter = this.adapters.get(id); if (!adapter) fail(400, 'UNSUPPORTED_ADAPTER'); return adapter; }
  permissions(adapter, value) { if (!Array.isArray(value) || value.length > 20 || new Set(value).size !== value.length || value.some(p => typeof p !== 'string' || !Object.hasOwn(adapter.capabilities, p))) fail(400, 'INVALID_PERMISSIONS'); return value; }
  async limited(owner, operation) {
    const minute = Math.floor(this.now() / 60000); if (minute !== this.window) { this.window = minute; this.quotas.clear(); }
    const used = this.quotas.get(owner) || 0;
    if (this.active >= this.maxConcurrent || used >= 12 || this.quotas.size >= 10000 && !this.quotas.has(owner)) fail(429, 'RATE_LIMITED');
    this.active++; this.quotas.set(owner, used + 1);
    try { return await operation(); } finally { this.active--; }
  }
  async connect(owner, input, connectionId) {
    object(input, ['id', 'adapter', 'label', 'credentials', 'permissions']);
    const adapter = this.adapter(input.adapter), permissions = this.permissions(adapter, input.permissions);
    if (input.label !== undefined && (typeof input.label !== 'string' || !input.label.trim() || input.label.length > 100 || /[\x00-\x1f\x7f]/.test(input.label))) fail(400, 'INVALID_INPUT');
    const previous = connectionId ? this.vault.getConnection(owner, connectionId) : undefined;
    if (!connectionId && input.id !== undefined) this.vault.assertCreatable(owner, input.id);
    const credentials = adapter.normalize(input.credentials);
    await this.limited(owner, () => adapter.verify(credentials));
    const data = { ...(input.id ? { id: input.id } : {}), adapter: adapter.id, label: input.label?.trim() || adapter.label, permissions, credentials };
    return connectionId ? this.vault.replaceConnection(owner, connectionId, data, previous.revision) : this.vault.addConnection(owner, data);
  }
  updatePermissions(owner, id, input) { object(input, ['permissions']); const connection = this.vault.getConnection(owner, id); const permissions = this.permissions(this.adapter(connection.adapter), input.permissions); return this.vault.setPermissions(owner, id, permissions); }
  async verify(owner, id) {
    const connection = this.vault.getConnection(owner, id), adapter = this.adapter(connection.adapter);
    const result = await this.limited(owner, () => adapter.verify(this.vault.credentials(owner, id)));
    const current = this.vault.getConnection(owner, id);
    if (connection.revision !== current.revision) fail(409, 'CONNECTION_CHANGED');
    return { ok: true, account: result.account, capabilities: current.permissions };
  }
  async execute(owner, id, input) {
    object(input, ['capability']); const connection = this.vault.getConnection(owner, id), adapter = this.adapter(connection.adapter);
    if (!connection.permissions.includes(input.capability) || !Object.hasOwn(adapter.capabilities, input.capability)) fail(403, 'PERMISSION_REQUIRED');
    const result = await this.limited(owner, () => adapter.execute(input.capability, this.vault.credentials(owner, id)));
    // A disconnect/revoke during an in-flight operation must not release its result.
    const current = this.vault.getConnection(owner, id);
    if (!current.permissions.includes(input.capability)) fail(403, 'PERMISSION_REQUIRED');
    if (current.revision !== connection.revision) fail(409, 'CONNECTION_CHANGED');
    return result;
  }
  addJob(owner, input) {
    object(input, ['connectionId', 'capability', 'schedule', 'enabled']);
    const connection = this.vault.getConnection(owner, input.connectionId), adapter = this.adapter(connection.adapter);
    if (!Object.hasOwn(adapter.capabilities, input.capability) || adapter.capabilities[input.capability].scheduled !== true || adapter.capabilities[input.capability].effect !== 'read') fail(400, 'UNSUPPORTED_SCHEDULE');
    return this.vault.addJob(owner, input);
  }
  updateJob(owner, id, input) {
    object(input, ['connectionId', 'capability', 'schedule', 'enabled']);
    const connection = this.vault.getConnection(owner, input.connectionId), adapter = this.adapter(connection.adapter);
    if (!Object.hasOwn(adapter.capabilities, input.capability) || adapter.capabilities[input.capability].scheduled !== true || adapter.capabilities[input.capability].effect !== 'read') fail(400, 'UNSUPPORTED_SCHEDULE');
    return this.vault.updateJob(owner, id, input);
  }
  async tick() {
    // Sequential claims keep scheduler pressure low; HTTP operations share this same budget.
    for (let i = 0; i < 4 && this.active < this.maxConcurrent; i++) {
      const job = this.vault.claimDue(); if (!job) return;
      try { const result = await this.execute(job.owner, job.connection_id, { capability: job.capability }); this.vault.finishJob(job, 'completed', result); }
      catch (error) {
        const safe = error instanceof MailBridgeError ? error.code : 'CONNECTOR_ERROR';
        this.vault.finishJob(job, 'failed', { ok: false, code: safe });
      }
    }
  }
  startScheduler({ intervalMs = 30000 } = {}) {
    let running = false;
    const run = async () => { if (running) return; running = true; try { await this.tick(); } catch { /* No upstream exception or credentials are logged. */ } finally { running = false; } };
    const timer = setInterval(run, intervalMs); timer.unref(); void run();
    return () => clearInterval(timer);
  }
}
