import { authorized, json, parseBody } from './http.mjs';
import { ownerId } from './vault.mjs';
import { MailBridgeError } from './core.mjs';
export function createConnectorHandler({ key, service, now = () => Date.now() }) {
  if (typeof key !== 'string' || key.length < 32 || key.length > 512 || /\s/.test(key)) throw new Error('BRIDGE_KEY must contain at least 32 non-space characters.');
  let active = 0, window = 0, used = 0; const users = new Map();
  return async (request, response) => {
    if (request.method === 'GET' && request.url === '/healthz') return json(response, 200, { ok: true });
    if (!authorized(request, key)) return json(response, 401, { ok: false, code: 'UNAUTHORIZED' });
    if (request.headers.origin) return json(response, 403, { ok: false, code: 'SERVER_ONLY' });
    let owner;
    try { owner = ownerId(request.headers['x-jamong-user']); }
    catch { return json(response, 401, { ok: false, code: 'INVALID_SUBJECT' }); }
    const minute = Math.floor(now() / 60000); if (minute !== window) { window = minute; used = 0; users.clear(); }
    if (active >= 8 || used >= 300 || (users.get(owner) || 0) >= 60) return json(response, 429, { ok: false, code: 'RATE_LIMITED' });
    used++; active++; users.set(owner, (users.get(owner) || 0) + 1);
    try {
      const path = request.url, method = request.method;
      if (path === '/v1/connections') {
        if (method === 'GET') return json(response, 200, { ok: true, connections: service.vault.listConnections(owner) });
        if (method === 'POST') { const input = await parseBody(request); if (typeof input?.id !== 'string' || !/^[a-f0-9-]{36}$/.test(input.id)) throw new MailBridgeError(400, 'INVALID_INPUT'); return json(response, 201, { ok: true, connection: await service.connect(owner, input) }); }
      }
      const connection = /^\/v1\/connections\/([a-f0-9-]{36})(?:\/(execute|verify|permissions))?$/.exec(path);
      if (connection) {
        const [, id, action] = connection;
        if (!action && method === 'GET') return json(response, 200, { ok: true, connection: service.vault.getConnection(owner, id) });
        if (!action && method === 'PUT') return json(response, 200, { ok: true, connection: await service.connect(owner, await parseBody(request), id) });
        if (!action && method === 'DELETE') { service.vault.removeConnection(owner, id); return json(response, 200, { ok: true }); }
        if (action === 'verify' && method === 'POST') { const body = await parseBody(request); if (!body || Object.keys(body).length) throw new MailBridgeError(400, 'INVALID_INPUT'); return json(response, 200, await service.verify(owner, id)); }
        if (action === 'execute' && method === 'POST') return json(response, 200, await service.execute(owner, id, await parseBody(request)));
        if (action === 'permissions' && method === 'PATCH') return json(response, 200, { ok: true, connection: service.updatePermissions(owner, id, await parseBody(request)) });
      }
      if (path === '/v1/jobs') {
        if (method === 'GET') return json(response, 200, { ok: true, jobs: service.vault.listJobs(owner) });
        if (method === 'POST') return json(response, 201, { ok: true, job: service.addJob(owner, await parseBody(request)) });
      }
      const job = /^\/v1\/jobs\/([a-f0-9-]{36})(?:\/(runs))?$/.exec(path);
      if (job) {
        const [, id, action] = job;
        if (action === 'runs' && method === 'GET') return json(response, 200, { ok: true, runs: service.vault.runs(owner, id) });
        if (!action && method === 'PATCH') return json(response, 200, { ok: true, job: service.updateJob(owner, id, await parseBody(request)) });
        if (!action && method === 'DELETE') { service.vault.removeJob(owner, id); return json(response, 200, { ok: true }); }
      }
      return json(response, 404, { ok: false, code: 'NOT_FOUND' });
    } catch (error) { return json(response, error instanceof MailBridgeError ? error.status : 500, { ok: false, code: error instanceof MailBridgeError ? error.code : 'CONNECTOR_ERROR' }); }
    finally { active--; }
  };
}
