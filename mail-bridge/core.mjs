export class MailBridgeError extends Error {
  constructor(status, code) { super(code); this.status = status; this.code = code; }
}
const fail = (status, code) => { throw new MailBridgeError(status, code); };
export function normalizeCredentials(input) {
  if (!input || Array.isArray(input) || typeof input !== 'object' || Object.keys(input).some(key => !['account', 'appPassword'].includes(key))) fail(400, 'INVALID_INPUT');
  if (typeof input.account !== 'string' || typeof input.appPassword !== 'string') fail(400, 'INVALID_INPUT');
  const original = input.account.trim().toLowerCase();
  const account = original.includes('@') ? original : `${original}@naver.com`;
  const appPassword = input.appPassword.trim();
  if (!/^[a-z0-9][a-z0-9._-]{1,63}@naver\.com$/.test(account) || !appPassword || appPassword.length > 256 || /[\r\n\0]/.test(appPassword)) fail(400, 'INVALID_INPUT');
  return { account, appPassword };
}
export function kstTodayRange(now = new Date()) {
  const ms = new Date(now).getTime(); if (!Number.isFinite(ms)) fail(500, 'INVALID_CLOCK');
  const date = new Date(ms + 9 * 3600000).toISOString().slice(0, 10);
  const start = new Date(`${date}T00:00:00+09:00`), end = new Date(start.getTime() + 86400000);
  // SEARCH may compare only calendar dates. Fetch INTERNALDATE in a widened
  // window, then filter exact instants so Korean midnight is not off by nine hours.
  return { date, start, end, since: new Date(start.getTime() - 86400000), before: new Date(end.getTime() + 86400000) };
}
export async function executeMailOperation(operation, raw, { createClient, now = () => new Date(), maxMessages = 10000, timeoutMs = 20000 } = {}) {
  if (!['verify', 'count'].includes(operation) || typeof createClient !== 'function') fail(400, 'INVALID_OPERATION');
  const { account, appPassword } = normalizeCredentials(raw);
  const client = createClient({
    host: 'imap.naver.com', port: 993, secure: true, servername: 'imap.naver.com',
    auth: { user: account, pass: appPassword }, tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2' },
    logger: false, logRaw: false, disableAutoIdle: true,
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
    clientInfo: { name: 'Jamong read-only mail', version: '1.0.0' },
  });
  client.on?.('error', () => {});
  let lock, timeout;
  const job = async () => {
    await client.connect();
    lock = await client.getMailboxLock('INBOX', { readOnly: true, acquireTimeout: 10000 });
    if (operation === 'verify') return { ok: true, account, capabilities: ['count_today'] };
    const range = kstTodayRange(now());
    const ids = await client.search({ since: range.since, before: range.before }, { uid: true });
    if (!Array.isArray(ids) || ids.some(id => !Number.isSafeInteger(id) || id < 1)) fail(502, 'MAILBOX_QUERY_FAILED');
    if (ids.length > maxMessages) fail(422, 'MAILBOX_TOO_LARGE');
    const expected = new Set(ids); if (expected.size !== ids.length) fail(502, 'MAILBOX_QUERY_FAILED');
    let count = 0; const seen = new Set();
    if (ids.length) for await (const message of client.fetch(ids, { uid: true, internalDate: true }, { uid: true })) {
      if (!expected.has(message.uid) || seen.has(message.uid)) fail(502, 'MAILBOX_CHANGED');
      seen.add(message.uid);
      const date = new Date(message.internalDate).getTime();
      if (!message.internalDate || !Number.isFinite(date)) fail(502, 'MAILBOX_QUERY_FAILED');
      if (date >= range.start.getTime() && date < range.end.getTime()) count++;
    }
    if (seen.size !== expected.size) fail(409, 'MAILBOX_CHANGED');
    return { ok: true, account, date: range.date, timeZone: 'Asia/Seoul', mailbox: 'INBOX', count, start: range.start.toISOString(), end: range.end.toISOString() };
  };
  try {
    const expired = new Promise((_, reject) => { timeout = setTimeout(() => { try { client.close?.(); } catch {} reject(new MailBridgeError(504, 'MAIL_TIMEOUT')); }, timeoutMs); });
    return await Promise.race([job(), expired]);
  } catch (error) {
    if (error instanceof MailBridgeError) throw error;
    const authFailed = error?.authenticationFailed === true || ['AUTHENTICATIONFAILED', 'AuthenticationFailure', 'AUTHENTICATION_FAILED'].includes(error?.code) || error?.responseStatus === 'NO' && /auth|login|credential|password/i.test(error?.executedCommand || '');
    fail(authFailed ? 400 : 502, authFailed ? 'NAVER_AUTH_FAILED' : 'MAIL_UNAVAILABLE');
  } finally {
    clearTimeout(timeout);
    try { lock?.release(); } catch {}
    // Read-only sessions can simply close; a failed/hung LOGOUT must not hold requests.
    try { client.close?.(); } catch {}
  }
}
