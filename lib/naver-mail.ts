/** Server-only HTTPS client for the optional, independently hosted Naver IMAP bridge. */
export type NaverMailEnv = { CONNECTOR_URL?: string; CONNECTOR_KEY?: string; NAVER_MAIL_BRIDGE_URL?: string; NAVER_MAIL_BRIDGE_KEY?: string };
export type NaverMailCredentials = { account: string; appPassword: string };
export class NaverMailError extends Error { constructor(public status: number, message: string) { super(message); } }
const fail = (status: number, message: string): never => { throw new NaverMailError(status, message); };
export function normalizeNaverAccount(value: unknown): string {
  if (typeof value !== 'string') return fail(400, '네이버 아이디나 메일 주소를 입력해 주세요.');
  const input = value.trim().toLowerCase();
  const account = input.includes('@') ? input : `${input}@naver.com`;
  if (!/^[a-z0-9][a-z0-9._-]{1,63}@naver\.com$/.test(account)) return fail(400, '네이버 아이디 또는 @naver.com 메일 주소를 확인해 주세요.');
  return account;
}
function config(env: NaverMailEnv) {
  const raw = env.CONNECTOR_URL ?? env.NAVER_MAIL_BRIDGE_URL;
  const key = env.CONNECTOR_KEY ?? env.NAVER_MAIL_BRIDGE_KEY;
  if (!raw || !key || key.length < 32 || key.length > 512 || /[\s]/.test(key)) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || (url.port && url.port !== '443') || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(url.hostname) || /(?:^|\.)(?:localhost|local|internal|intranet|invalid|test|onion)$/.test(url.hostname)) return null;
    return { base: url.toString().replace(/\/$/, ''), key };
  } catch { return null; }
}
export function naverMailAvailability(env: NaverMailEnv) { return { available: config(env) !== null }; }
function credentials(value: NaverMailCredentials) {
  const account = normalizeNaverAccount(value.account);
  if (typeof value.appPassword !== 'string' || !value.appPassword.trim() || value.appPassword.length > 256 || /[\r\n\0]/.test(value.appPassword)) return fail(400, '네이버에서 발급한 앱 비밀번호를 입력해 주세요.');
  return { account, appPassword: value.appPassword.trim() };
}
async function readJson(response: Response) {
  if (Number(response.headers.get('content-length') || 0) > 32000) return fail(502, '메일 연결 서버의 응답을 확인하지 못했어요.');
  if (!response.headers.get('content-type')?.includes('application/json')) return fail(502, '메일 연결 서버의 응답을 확인하지 못했어요.');
  const reader = response.body?.getReader(); if (!reader) return fail(502, '메일 연결 서버의 응답을 확인하지 못했어요.');
  let size = 0; const chunks: Uint8Array[] = [];
  try { for (;;) { const part = await reader.read(); if (part.done) break; size += part.value.byteLength; if (size > 32000) return fail(502, '메일 연결 서버의 응답을 확인하지 못했어요.'); chunks.push(part.value); } }
  finally { await reader.cancel().catch(() => {}); }
  const bytes = new Uint8Array(size); let offset = 0; for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  try { return JSON.parse(new TextDecoder().decode(bytes)); } catch { return fail(502, '메일 연결 서버의 응답을 확인하지 못했어요.'); }
}
async function request(env: NaverMailEnv, operation: 'verify' | 'count', supplied: NaverMailCredentials) {
  const cfg = config(env);
  if (!cfg) return fail(503, '네이버메일 연결 서버를 아직 준비 중이에요. 준비되면 이 화면에서 바로 연결할 수 있어요!');
  const auth = credentials(supplied);
  const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), 25000);
  try {
    const response = await fetch(`${cfg.base}/${operation}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${cfg.key}` }, body: JSON.stringify(auth), redirect: 'manual', signal: controller.signal });
    if (response.status >= 300 && response.status < 400) return fail(502, '메일 연결 서버 주소를 확인해 주세요.');
    if (response.status === 401 || response.status === 403) return fail(503, '메일 연결 서버 설정을 확인해야 해요. 관리자에게 알려 주세요.');
    const data = await readJson(response);
    if (!response.ok || data?.ok !== true) {
      if (data?.code === 'NAVER_AUTH_FAILED') return fail(400, '네이버 아이디와 앱 비밀번호를 확인해 주세요. 네이버메일의 IMAP 사용 설정도 켜져 있어야 해요!');
      if (response.status === 429 || data?.code === 'RATE_LIMITED') return fail(429, '메일 확인 요청이 잠시 몰렸어요. 조금 뒤 다시 확인해 주세요!');
      if (data?.code === 'MAILBOX_TOO_LARGE') return fail(422, '확인할 메일이 많아 정확히 세지 못했어요. 일부 수치를 전체 개수로 안내하지 않을게요.');
      return fail(502, '네이버메일에서 확인 결과를 받지 못했어요. 잠시 뒤 다시 시도해 주세요!');
    }
    if (data.account && data.account !== auth.account) return fail(502, '요청한 메일 계정과 확인 결과가 달라요. 연결을 다시 확인해 주세요.');
    return { data, account: auth.account };
  } catch (error) { if (error instanceof NaverMailError) throw error; return fail(504, '메일 확인이 조금 오래 걸리고 있어요. 잠시 뒤 다시 시도해 주세요!'); }
  finally { clearTimeout(timeout); }
}
export async function verifyNaverMail(env: NaverMailEnv, supplied: NaverMailCredentials) {
  const { data, account } = await request(env, 'verify', supplied);
  if (!Array.isArray(data.capabilities) || !data.capabilities.includes('count_today')) return fail(502, '메일 연결 서버가 필요한 조회 기능을 제공하지 않아요.');
  return { ok: true as const, account, capabilities: ['count_today'] as const };
}
export async function countNaverMailToday(env: NaverMailEnv, supplied: NaverMailCredentials, now = () => new Date()) {
  const koreanDate = () => new Date(now().getTime() + 9 * 3600000).toISOString().slice(0, 10);
  const startedOn = koreanDate();
  const { data } = await request(env, 'count', supplied);
  if (!Number.isSafeInteger(data.count) || data.count < 0 || data.count > 10000 || !/^\d{4}-\d{2}-\d{2}$/.test(data.date) || data.timeZone !== 'Asia/Seoul' || data.mailbox !== 'INBOX' || typeof data.start !== 'string' || typeof data.end !== 'string' || !Number.isFinite(Date.parse(data.start)) || Date.parse(data.end) - Date.parse(data.start) !== 86400000 || new Date(`${data.date}T00:00:00+09:00`).getTime() !== Date.parse(data.start)) return fail(502, '메일 개수의 기준을 확인하지 못했어요. 다시 확인해 주세요.');
  if (data.date !== startedOn && data.date !== koreanDate()) return fail(502, '오늘 메일의 확인 결과가 아니에요. 다시 확인해 주세요.');
  return { ok: true as const, date: data.date as string, timeZone: 'Asia/Seoul' as const, mailbox: 'INBOX' as const, count: data.count as number, start: data.start as string, end: data.end as string };
}

/** Calls are authenticated by the Site server; subject MUST come from its authenticated session. */
async function connectorRequest(env: NaverMailEnv, subject: string, path: string, method: string, body?: unknown) {
  const cfg = config(env); if (!cfg) return fail(503, '업무 연결 서버를 아직 준비 중이에요. 준비되면 바로 연결할 수 있어요!');
  if (typeof subject !== 'string' || !subject || subject.length > 200 || /[\s\x00-\x1f\x7f]/.test(subject)) return fail(401, '로그인 상태를 다시 확인해 주세요.');
  const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), 25000);
  try {
    const response = await fetch(`${cfg.base}${path}`, { method, redirect: 'manual', signal: controller.signal, headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${cfg.key}`, 'X-Jamong-User': subject }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    if (response.status >= 300 && response.status < 400) return fail(502, '업무 연결 서버 주소를 확인해 주세요.');
    const data = await readJson(response);
    if (!response.ok || data?.ok !== true) {
      if (data?.code === 'NAVER_AUTH_FAILED') return fail(400, '네이버 아이디와 앱 비밀번호를 확인해 주세요. IMAP 사용 설정도 켜져 있어야 해요!');
      if (data?.code === 'PERMISSION_REQUIRED') return fail(403, '연결창고에서 조회 권한을 켜주시면 이어서 확인할게요!');
      if (response.status === 404) return fail(404, '저장된 연결을 찾지 못했어요. 다시 연결해 주세요.');
      if (response.status === 429) return fail(429, '요청이 잠시 몰렸어요. 조금 뒤 다시 확인해 주세요!');
      if (data?.code === 'CONNECTION_CHANGED') return fail(409, '계정 연결이 바뀌었어요. 새 연결로 다시 확인해 주세요!');
      if (data?.code === 'MAILBOX_TOO_LARGE') return fail(422, '확인할 메일이 많아 정확히 세지 못했어요. 일부 개수를 전체로 안내하지 않을게요.');
      if (response.status === 401 || response.status === 403) return fail(503, '업무 연결 서버 설정을 확인해야 해요. 관리자에게 알려 주세요.');
      return fail(502, '업무 연결 서버에서 확인 결과를 받지 못했어요. 잠시 뒤 다시 시도해 주세요!');
    }
    return data;
  } catch (error) { if (error instanceof NaverMailError) throw error; return fail(504, '연결 확인이 조금 오래 걸리고 있어요. 잠시 뒤 다시 시도해 주세요!'); }
  finally { clearTimeout(timeout); }
}
function connectorId(value: unknown): string { if (typeof value !== 'string' || !/^[a-f0-9-]{36}$/.test(value)) return fail(400, '연결 정보를 다시 확인해 주세요.'); return value; }
export async function connectNaverMailAccount(env: NaverMailEnv, input: { subject: string; account: string; appPassword: string; connectionId?: string; create?: boolean }) {
  const auth = credentials(input), id = input.connectionId ? connectorId(input.connectionId) : undefined;
  if (!id) return fail(400, '새 연결의 저장 정보를 먼저 준비해 주세요.');
  const updating = id && input.create !== true;
  const data = await connectorRequest(env, input.subject, updating ? `/v1/connections/${id}` : '/v1/connections', updating ? 'PUT' : 'POST', { ...(input.create ? { id } : {}), adapter: 'naver-mail', credentials: auth, permissions: ['count_today'] });
  if (!data.connection || data.connection.adapter !== 'naver-mail' || !data.connection.permissions?.includes('count_today')) return fail(502, '연결 권한의 확인 결과가 올바르지 않아요.');
  return { id: connectorId(data.connection.id), account: auth.account, capabilities: ['count_today'] as const };
}
export async function verifyNaverMailAccount(env: NaverMailEnv, input: { subject: string; connectionId: string }) {
  const data = await connectorRequest(env, input.subject, `/v1/connections/${connectorId(input.connectionId)}/verify`, 'POST', {});
  return { account: normalizeNaverAccount(data.account), capabilities: Array.isArray(data.capabilities) ? data.capabilities.filter((c: unknown) => c === 'count_today' || c === 'verify_smtp') as string[] : [] };
}
function countResult(data: any) {
  if (!data || !Number.isSafeInteger(data.count) || data.count < 0 || data.count > 10000 || !/^\d{4}-\d{2}-\d{2}$/.test(data.date) || data.timeZone !== 'Asia/Seoul' || data.mailbox !== 'INBOX' || typeof data.start !== 'string' || typeof data.end !== 'string' || !Number.isFinite(Date.parse(data.start)) || Date.parse(data.end) - Date.parse(data.start) !== 86400000 || new Date(`${data.date}T00:00:00+09:00`).getTime() !== Date.parse(data.start)) return fail(502, '메일 개수의 기준을 확인하지 못했어요. 다시 확인해 주세요.');
  return { ok: true as const, date: data.date as string, timeZone: 'Asia/Seoul' as const, mailbox: 'INBOX' as const, count: data.count as number, start: data.start as string, end: data.end as string };
}
export async function executeNaverMailAccount(env: NaverMailEnv, input: { subject: string; connectionId: string; operation: 'count_today'; account: string }, now = () => new Date()) {
  if (input.operation !== 'count_today') return fail(400, '아직 지원하지 않는 메일 작업이에요.');
  const day = () => new Date(now().getTime() + 9 * 3600000).toISOString().slice(0, 10), started = day();
  const expectedAccount = normalizeNaverAccount(input.account);
  const data = await connectorRequest(env, input.subject, `/v1/connections/${connectorId(input.connectionId)}/execute`, 'POST', { capability: 'count_today' });
  if (data.account !== expectedAccount) return fail(409, '연결된 계정이 바뀌었어요. 연결창고를 새로고침한 뒤 다시 확인해 주세요.');
  const result = countResult(data);
  if (result.date !== started && result.date !== day()) return fail(502, '오늘 메일의 확인 결과가 아니에요. 다시 확인해 주세요.');
  return result;
}
export async function revokeNaverMailAccount(env: NaverMailEnv, input: { subject: string; connectionId: string }) {
  try { await connectorRequest(env, input.subject, `/v1/connections/${connectorId(input.connectionId)}`, 'DELETE'); }
  catch (error) { if (!(error instanceof NaverMailError && error.status === 404)) throw error; }
}
export async function setConnectorConnectionEnabled(env: NaverMailEnv, subject: string, id: string, enabled: boolean) {
  if (typeof enabled !== 'boolean') return fail(400, '조회 권한을 확인해 주세요.');
  await connectorRequest(env, subject, `/v1/connections/${connectorId(id)}/permissions`, 'PATCH', { permissions: enabled ? ['count_today'] : [] });
}
export type ConnectorJob = { id: string; connectionId: string; operation: 'count_today'; time: string; timeZone: 'Asia/Seoul'; enabled: boolean; lastRunAt?: number; nextRunAt: number; lastResult?: ReturnType<typeof countResult>; lastError?: string };
function jobResult(row: any): ConnectorJob {
  if (!row || row.capability !== 'count_today' || row.schedule?.timeZone !== 'Asia/Seoul' || !Number.isInteger(row.schedule.hour) || row.schedule.hour < 0 || row.schedule.hour > 23 || !Number.isInteger(row.schedule.minute) || row.schedule.minute < 0 || row.schedule.minute > 59 || typeof row.enabled !== 'boolean' || !Number.isSafeInteger(row.nextRunAt)) return fail(502, '예약 작업 정보를 확인하지 못했어요.');
  return { id: connectorId(row.id), connectionId: connectorId(row.connectionId), operation: 'count_today', time: `${String(row.schedule.hour).padStart(2, '0')}:${String(row.schedule.minute).padStart(2, '0')}`, timeZone: 'Asia/Seoul', enabled: row.enabled, nextRunAt: row.nextRunAt, ...(Number.isSafeInteger(row.lastRunAt) ? { lastRunAt: row.lastRunAt } : {}), ...(row.lastResult?.ok === true ? { lastResult: countResult(row.lastResult) } : {}), ...(row.lastStatus === 'failed' ? { lastError: '메일 확인을 마치지 못했어요. 연결과 조회 권한을 확인해 주세요.' } : {}) };
}
export async function listConnectorJobs(env: NaverMailEnv, subject: string) {
  const data = await connectorRequest(env, subject, '/v1/jobs', 'GET');
  if (!Array.isArray(data.jobs) || data.jobs.length > 100) return fail(502, '예약 작업 목록을 확인하지 못했어요.');
  return { jobs: data.jobs.filter((row: any) => row?.capability === 'count_today').map(jobResult) as ConnectorJob[] };
}
export async function saveConnectorJob(env: NaverMailEnv, subject: string, input: { id?: string; connectionId: string; time: string; enabled: boolean }) {
  if (typeof input.time !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(input.time) || typeof input.enabled !== 'boolean') return fail(400, '예약 시간을 시:분 형식으로 입력해 주세요.');
  const [hour, minute] = input.time.split(':').map(Number);
  const body = { connectionId: connectorId(input.connectionId), capability: 'count_today', schedule: { timeZone: 'Asia/Seoul', hour, minute }, enabled: input.enabled };
  const data = await connectorRequest(env, subject, input.id ? `/v1/jobs/${connectorId(input.id)}` : '/v1/jobs', input.id ? 'PATCH' : 'POST', body);
  return jobResult(data.job);
}
export async function deleteConnectorJob(env: NaverMailEnv, subject: string, id: string) { await connectorRequest(env, subject, `/v1/jobs/${connectorId(id)}`, 'DELETE'); }
