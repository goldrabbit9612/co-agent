import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { MailBridgeError, normalizeCredentials } from './core.mjs';
export const json = (res, status, data) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(JSON.stringify(data)); };
const digest = value => createHash('sha256').update(value).digest();
export function authorized(request, key) { const supplied = request.headers.authorization || ''; return typeof supplied === 'string' && supplied.length <= 1024 && timingSafeEqual(digest(supplied), digest(`Bearer ${key}`)); }
export async function parseBody(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] || '') || Number(request.headers['content-length'] || 0) > 4096) throw new MailBridgeError(400, 'INVALID_INPUT');
  let size = 0; const chunks = [];
  for await (const chunk of request) { size += chunk.length; if (size > 4096) throw new MailBridgeError(413, 'INPUT_TOO_LARGE'); chunks.push(chunk); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new MailBridgeError(400, 'INVALID_INPUT'); }
}
export function createBridgeHandler({ key, execute, now = () => Date.now(), maxConcurrent = 4, perMinute = 60, accountPerMinute = 6 }) {
  if (typeof key !== 'string' || key.length < 32 || key.length > 512 || /\s/.test(key) || typeof execute !== 'function') throw new Error('BRIDGE_KEY must contain at least 32 non-space characters.');
  let active = 0, window = 0, used = 0; const accounts = new Map();
  return async (request, response) => {
    // No credentials, email addresses, request bodies, or upstream errors are logged.
    if (request.method !== 'POST' || !['/verify', '/count'].includes(request.url)) return json(response, 404, { ok: false, code: 'NOT_FOUND' });
    if (!authorized(request, key)) return json(response, 401, { ok: false, code: 'UNAUTHORIZED' });
    if (request.headers.origin) return json(response, 403, { ok: false, code: 'SERVER_ONLY' });
    const minute = Math.floor(now() / 60000);
    if (minute !== window) { window = minute; used = 0; accounts.clear(); }
    if (active >= maxConcurrent || used >= perMinute) return json(response, 429, { ok: false, code: 'RATE_LIMITED' });
    active++; used++;
    try {
      const credentials = normalizeCredentials(await parseBody(request));
      const accountKey = createHmac('sha256', key).update(credentials.account).digest('hex');
      const count = accounts.get(accountKey) || 0;
      if (count >= accountPerMinute) throw new MailBridgeError(429, 'RATE_LIMITED');
      accounts.set(accountKey, count + 1);
      return json(response, 200, await execute(request.url.slice(1), credentials));
    } catch (error) {
      const status = error instanceof MailBridgeError ? error.status : 500;
      const code = error instanceof MailBridgeError ? error.code : 'BRIDGE_ERROR';
      if (!response.writableEnded) return json(response, status, { ok: false, code });
    } finally { active--; }
  };
}
