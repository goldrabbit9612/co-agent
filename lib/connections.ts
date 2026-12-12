/** User-authorized, read-only HTTP and Streamable HTTP MCP connections. */
export class ConnectionError extends Error {
  constructor(public status: number, message: string, public protocolFallback = false) { super(message); }
}
export type ConnectionRecord = Record<string, any>;
const reject = (message: string, status = 400): never => { throw new ConnectionError(status, message); };
const string = (value: unknown, max: number, required = false) => {
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) reject('연결 설정의 입력 내용을 확인해 주세요.');
  return (value as string).trim();
};
export function validateEndpoint(value: unknown) {
  let url: URL;
  try { url = new URL(string(value, 1600, true)); } catch { return reject('올바른 HTTPS 연결 주소를 입력해 주세요.'); }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== 'https:' || url.username || url.password || url.hash || (url.port && url.port !== '443')) reject('공개 HTTPS 주소의 기본 포트만 연결할 수 있어요.');
  if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host) || /(?:^|\.)(localhost|local|internal|intranet|test|invalid|example|onion)$/.test(host) || host.endsWith('.arpa')) reject('공개 도메인 주소를 입력해 주세요. 로컬·내부 주소는 지원하지 않아요.');
  for (const key of url.searchParams.keys()) if (/(?:token|key|secret|password|credential|auth|signature)/i.test(key)) reject('인증 정보는 주소 대신 인증 키 입력란에 넣어 주세요.');
  return url.toString();
}
export function normalizeConnection(payload: any) {
  const protocol = payload.protocol || 'http';
  const authType = payload.authType || 'none';
  if (!['http', 'mcp'].includes(protocol) || !['none', 'bearer', 'api-key'].includes(authType)) reject('지원하는 연결 방식을 선택해 주세요.');
  const headerName = authType === 'api-key' ? string(payload.headerName || 'x-api-key', 60).toLowerCase() : '';
  if (authType === 'api-key' && !['x-api-key', 'api-key', 'x-auth-token', 'x-access-token'].includes(headerName)) reject('API 키 헤더는 x-api-key, api-key, x-auth-token, x-access-token 중 선택해 주세요.');
  return { name: string(payload.name, 80, true), serviceId: string(payload.serviceId || 'custom', 80), description: string(payload.description || '', 500), endpoint: validateEndpoint(payload.endpoint), protocol, authType, headerName };
}
export function publicConnection(r: ConnectionRecord) {
  return { id: r.id, name: r.name, serviceId: r.serviceId, description: r.description, endpoint: r.endpoint, protocol: r.protocol, authType: r.authType, ...(r.protocol === 'naver-mail' ? { account: r.account || '' } : {}), headerName: r.headerName, hasSecret: !!r.encryptedSecret || (!!r.connectorId && r.connectorProvisioned !== false), status: r.status, enabled: r.enabled === true, aiEnabled: r.aiEnabled === true, tools: r.tools || [], approvedTools: r.approvedTools || [], checkedAt: r.checkedAt || null, lastError: r.lastError || '', createdAt: r.createdAt, updatedAt: r.updatedAt };
}
export function connectionScope(r: ConnectionRecord) { return JSON.stringify([r.endpoint, r.protocol, r.authType, r.headerName]); }
export function readableTool(tool: any) { return tool?.annotations?.readOnlyHint === true && tool?.annotations?.destructiveHint !== true; }
function publicIp(value: string) {
  if (value.includes(':')) {
    // Only globally routable unicast, excluding mapped/transition and documentation ranges.
    return /^[23][0-9a-f]{0,3}:/i.test(value) && !/^(?:2001:(?:0:|db8:|10:|20:)|2002:)/i.test(value);
  }
  const p = value.split('.').map(Number);
  if (p.length !== 4 || p.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  return !(p[0] === 0 || p[0] === 10 || p[0] === 127 || p[0] >= 224 || p[0] === 169 && p[1] === 254 || p[0] === 172 && p[1] >= 16 && p[1] <= 31 || p[0] === 192 && (p[1] === 168 || p[1] === 0 || p[1] === 2) || p[0] === 100 && p[1] >= 64 && p[1] <= 127 || p[0] === 198 && (p[1] === 18 || p[1] === 19 || p[1] === 51) || p[0] === 203 && p[1] === 0 && p[2] === 113);
}
async function boundedText(response: Response, max = 256000) {
  if (Number(response.headers.get('content-length') || 0) > max) reject('연결 서비스의 응답이 너무 커요.', 413);
  const reader = response.body?.getReader(); if (!reader) return '';
  const decoder = new TextDecoder(); let size = 0, result = '';
  try { while (true) { const part = await reader.read(); if (part.done) break; size += part.value.byteLength; if (size > max) reject('연결 서비스의 응답이 너무 커요.', 413); result += decoder.decode(part.value, { stream: true }); } return result + decoder.decode(); }
  finally { await reader.cancel().catch(() => {}); }
}
async function publicDns(endpoint: string) {
  const host = new URL(validateEndpoint(endpoint)).hostname;
  const answers = await Promise.all(['A', 'AAAA'].map(async type => {
    const response = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`, { headers: { Accept: 'application/dns-json' }, redirect: 'manual', signal: AbortSignal.timeout(5000) });
    // Check status without following redirects on older Workers runtimes.
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      reject('연결 주소의 공개 DNS를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.', 502);
    }
    const data = JSON.parse(await boundedText(response, 20000));
    if (data.Status !== 0) reject('공개 인터넷에서 연결 주소를 찾지 못했어요.', 400);
    return (data.Answer || []).filter((a: any) => a.type === 1 || a.type === 28).map((a: any) => a.data);
  }));
  const ips = answers.flat();
  if (!ips.length || ips.some(ip => typeof ip !== 'string' || !publicIp(ip))) reject('로컬·내부 네트워크로 연결되는 주소는 사용할 수 없어요.');
}
function headers(record: ConnectionRecord, secret: string) {
  const result: Record<string, string> = { Accept: 'application/json' };
  if (record.authType !== 'none' && (!secret || /[\r\n]/.test(secret))) reject('인증 키를 다시 입력해 주세요.');
  if (record.authType === 'bearer') result.Authorization = `Bearer ${secret}`;
  if (record.authType === 'api-key') result[record.headerName] = secret;
  return result;
}
async function remote(record: ConnectionRecord, secret: string, init: RequestInit, parse: (response: Response) => Promise<any>) {
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 12000);
  try {
    // Every outbound request rechecks DNS; redirects never receive credentials.
    await publicDns(record.endpoint);
    const response = await fetch(record.endpoint, { ...init, headers: { ...headers(record, secret), ...(init.headers || {}) }, redirect: 'manual', signal: controller.signal });
    if (response.status >= 300 && response.status < 400) reject('주소가 다른 곳으로 이동해요. 최종 연결 주소를 직접 등록해 주세요.');
    if (response.status === 401 || response.status === 403) reject('인증 정보 또는 서비스 접근 권한을 확인해 주세요.', 400);
    if (response.status === 429) reject('연결 서비스의 요청 한도에 도달했어요. 잠시 후 다시 시도해 주세요.', 429);
    return await parse(response);
  } catch (error) { if (error instanceof ConnectionError) throw error; throw new ConnectionError(502, '연결 서비스에서 응답을 받지 못했어요. 주소와 네트워크 상태를 확인해 주세요.'); }
  finally { clearTimeout(timer); }
}
async function httpRead(record: ConnectionRecord, secret: string) {
  return remote(record, secret, { method: 'GET' }, async response => {
    if (!response.ok) reject(`연결 서비스가 요청을 처리하지 못했어요. (HTTP ${response.status})`, 502);
    if (!/\b(?:application\/json|application\/[^;]+\+json)\b/i.test(response.headers.get('content-type') || '')) reject('JSON 데이터를 반환하는 API 주소를 입력해 주세요. 웹사이트 홈 주소는 사용할 수 없어요.');
    try { return JSON.parse(await boundedText(response)); } catch (error) { if (error instanceof ConnectionError) throw error; return reject('연결 서비스가 올바른 JSON을 반환하지 않았어요.', 502); }
  });
}
type McpSession = { version: string; session?: string };
async function sseResponse(response: Response, id: string) {
  const reader = response.body?.getReader(); if (!reader) return null;
  const decoder = new TextDecoder(); let size = 0, buffer = '';
  const parseEvent = (event: string) => {
    const value = event.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n');
    if (!value) return null;
    try { const parsed = JSON.parse(value); return parsed?.id === id ? parsed : null; } catch { return null; }
  };
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) return parseEvent(buffer);
      size += part.value.byteLength; if (size > 256000) reject('연결 서비스의 응답이 너무 커요.', 413);
      buffer += decoder.decode(part.value, { stream: true });
      buffer = buffer.replace(/\r\n/g, '\n');
      let boundary: number;
      while ((boundary = buffer.indexOf('\n\n')) >= 0) {
        const parsed = parseEvent(buffer.slice(0, boundary)); buffer = buffer.slice(boundary + 2);
        if (parsed) return parsed;
      }
    }
  } finally { await reader.cancel().catch(() => {}); }
}
function headerValue(value: string) {
  if (/^[\x20-\x7e]*$/.test(value) && value.trim() === value) return value;
  const bytes = new TextEncoder().encode(value); let binary = ''; for (const byte of bytes) binary += String.fromCharCode(byte);
  return `=?base64?${btoa(binary)}?=`;
}
async function rpc(record: ConnectionRecord, secret: string, session: McpSession, method: string, params: any = {}, notify = false, extraHeaders: Record<string, string> = {}) {
  const id = crypto.randomUUID();
  const modern = session.version === '2026-07-28';
  const body: any = { jsonrpc: '2.0', ...(notify ? {} : { id }), method, params: modern ? { ...params, _meta: { 'io.modelcontextprotocol/protocolVersion': session.version, 'io.modelcontextprotocol/clientInfo': { name: 'jamong', version: '1.0.0' }, 'io.modelcontextprotocol/clientCapabilities': {} } } : params };
  return remote(record, secret, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': session.version, ...(session.session ? { 'Mcp-Session-Id': session.session } : {}), ...(modern ? { 'Mcp-Method': method, ...(params.name ? { 'Mcp-Name': headerValue(params.name) } : {}) } : {}), ...extraHeaders }, body: JSON.stringify(body) }, async response => {
    if (notify && response.ok) { await response.body?.cancel(); return {}; }
    const contentType = response.headers.get('content-type') || '';
    let parsed: any;
    try {
      if (contentType.includes('text/event-stream')) {
        parsed = await sseResponse(response, id);
      } else parsed = JSON.parse(await boundedText(response));
    } catch { throw new ConnectionError(502, 'MCP 서버가 올바른 응답을 반환하지 않았어요.', response.status === 400); }
    if (!response.ok || parsed?.error) {
      const fallback = [400, 404, 405].includes(response.status) || [-32600, -32601, -32602].includes(parsed?.error?.code);
      throw new ConnectionError(502, 'MCP 프로토콜 또는 서버 설정을 확인해 주세요.', fallback);
    }
    if (parsed?.jsonrpc !== '2.0' || parsed.id !== id || !Object.hasOwn(parsed, 'result')) reject('MCP 응답을 확인하지 못했어요.', 502);
    const sid = response.headers.get('mcp-session-id');
    if (sid && !modern && /^[\x21-\x7e]{1,512}$/.test(sid)) session.session = sid;
    return parsed.result;
  });
}
function scrub(value: any, secret: string): any {
  if (!secret) return value;
  if (typeof value === 'string') return value.split(secret).join('[인증 정보 숨김]');
  if (Array.isArray(value)) return value.map(item => scrub(item, secret));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key.split(secret).join('[인증 정보 숨김]'), scrub(item, secret)]));
  return value;
}
function cleanTools(raw: any[], secret: string) {
  if (!Array.isArray(raw)) reject('MCP 서버에서 도구 목록을 찾지 못했어요.', 502);
  return raw.filter(t => typeof t?.name === 'string' && t.name.length <= 160 && (!secret || !t.name.includes(secret)) && t.inputSchema?.type === 'object' && JSON.stringify(t.inputSchema).length <= 12000).slice(0, 100).map(t => scrub({ name: t.name, description: typeof t.description === 'string' ? t.description.slice(0, 1000) : '', inputSchema: t.inputSchema, annotations: { readOnlyHint: t.annotations?.readOnlyHint === true, destructiveHint: t.annotations?.destructiveHint === true } }, secret));
}
async function discover(record: ConnectionRecord, secret: string) {
  let session: McpSession = { version: '2026-07-28' }; let first: any;
  try { first = await rpc(record, secret, session, 'tools/list'); }
  catch (error) {
    if (!(error instanceof ConnectionError) || !error.protocolFallback) throw error;
    session = { version: '2025-11-25' };
    const initialized = await rpc(record, secret, session, 'initialize', { protocolVersion: session.version, capabilities: {}, clientInfo: { name: 'jamong', version: '1.0.0' } });
    if (!['2025-11-25', '2025-06-18', '2025-03-26'].includes(initialized.protocolVersion)) reject('이 MCP 프로토콜 버전은 아직 지원하지 않아요.');
    session.version = initialized.protocolVersion;
    await rpc(record, secret, session, 'notifications/initialized', {}, true);
    first = await rpc(record, secret, session, 'tools/list');
  }
  let tools = cleanTools(first.tools, secret); let cursor = first.nextCursor;
  for (let page = 1; cursor && page < 3 && tools.length < 100; page++) { const next = await rpc(record, secret, session, 'tools/list', { cursor }); tools.push(...cleanTools(next.tools, secret)); cursor = next.nextCursor; }
  return { session, tools: tools.slice(0, 100) };
}
export async function verifyRemoteConnection(record: ConnectionRecord, secret: string) {
  if (record.protocol === 'http') { await httpRead(record, secret); return { tools: [] }; }
  const { tools } = await discover(record, secret); return { tools };
}
// Unsupported validation keywords fail closed, rather than silently trusting model arguments.
export function validateArguments(schema: any, value: any, depth = 0): void {
  if (depth > 12 || !schema || typeof schema !== 'object') reject('지원하지 않는 도구 입력 형식이에요.');
  if (Object.keys(schema).some(k => ['$ref', 'pattern', 'patternProperties', 'if', 'then', 'else', 'not', 'dependentSchemas', 'unevaluatedProperties', 'contains'].includes(k))) reject('이 도구의 복잡한 입력 규칙은 아직 지원하지 않아요.');
  if (schema.allOf) for (const s of schema.allOf) validateArguments(s, value, depth + 1);
  for (const key of ['anyOf', 'oneOf']) if (schema[key]) { let matches = 0; for (const s of schema[key]) { try { validateArguments(s, value, depth + 1); matches++; } catch {} } if (!matches || key === 'oneOf' && matches !== 1) reject('도구 입력이 허용된 형식과 다릅니다.'); }
  if (schema.enum && !schema.enum.some((item: any) => JSON.stringify(item) === JSON.stringify(value))) reject('허용되지 않은 도구 입력 값이에요.');
  if (Object.hasOwn(schema, 'const') && JSON.stringify(schema.const) !== JSON.stringify(value)) reject('도구 입력 값이 올바르지 않아요.');
  const types = Array.isArray(schema.type) ? schema.type : schema.type ? [schema.type] : [];
  const actual = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
  if (types.length && !types.includes(actual) && !(actual === 'number' && Number.isSafeInteger(value) && types.includes('integer'))) reject('도구 입력의 자료형이 올바르지 않아요.');
  if (actual === 'object') {
    if (!value || Object.keys(value).length > 60) reject('도구 입력 항목이 너무 많아요.');
    for (const required of schema.required || []) if (!Object.hasOwn(value, required)) reject('필수 도구 입력이 빠져 있어요.');
    for (const [key, val] of Object.entries(value)) {
      if (['__proto__', 'constructor', 'prototype'].includes(key)) reject('허용되지 않은 입력 이름이에요.');
      if (schema.properties?.[key]) validateArguments(schema.properties[key], val, depth + 1);
      else if (schema.additionalProperties === false) reject('알 수 없는 도구 입력 항목이에요.');
      else if (typeof schema.additionalProperties === 'object') validateArguments(schema.additionalProperties, val, depth + 1);
    }
  }
  if (actual === 'array') { if (value.length > 100 || value.length < (schema.minItems || 0) || value.length > (schema.maxItems ?? 100)) reject('도구 입력 목록의 길이를 확인해 주세요.'); if (schema.items) value.forEach((v: any) => validateArguments(schema.items, v, depth + 1)); }
  if (actual === 'string' && (value.length > 8000 || value.length < (schema.minLength || 0) || value.length > (schema.maxLength ?? 8000))) reject('도구 입력 문자열의 길이를 확인해 주세요.');
  if (actual === 'number' && (!Number.isFinite(value) || value < (schema.minimum ?? -Infinity) || value > (schema.maximum ?? Infinity) || schema.exclusiveMinimum != null && value <= schema.exclusiveMinimum || schema.exclusiveMaximum != null && value >= schema.exclusiveMaximum)) reject('도구 입력 숫자의 범위를 확인해 주세요.');
}
function mirroredHeaders(schema: any, args: any, output: Record<string, string> = {}) {
  for (const [key, property] of Object.entries(schema.properties || {}) as [string, any][]) {
    const mirror = property['x-mcp-header'];
    if (mirror != null) {
      if (typeof mirror !== 'string' || !/^[!#$%&'*+.^_`|~a-z0-9-]{1,60}$/i.test(mirror) || !['string', 'integer', 'boolean'].includes(property.type)) reject('지원하지 않는 MCP 도구 헤더 형식이에요.');
      if (Object.hasOwn(args || {}, key)) output[`Mcp-Param-${mirror}`] = headerValue(String(args[key]));
    }
    if (property.type === 'object') mirroredHeaders(property, args?.[key], output);
  }
  return output;
}
export async function readRemoteConnection(record: ConnectionRecord, secret: string, toolName: string, argumentsJson: string, beforeCall?: () => Promise<void>) {
  if (record.protocol === 'http') { if (toolName || argumentsJson && argumentsJson !== '{}') reject('HTTP 연결은 등록된 조회 주소만 사용할 수 있어요.'); await beforeCall?.(); return redact(await httpRead(record, secret), secret); }
  if (!record.approvedTools?.includes(toolName)) reject('이 도구의 사용 권한이 없어요.', 403);
  const saved = record.tools?.find((tool: any) => tool.name === toolName); if (!readableTool(saved)) reject('조회 전용으로 승인된 도구만 사용할 수 있어요.', 403);
  let args: any; try { args = JSON.parse(argumentsJson || '{}'); } catch { return reject('도구 입력 JSON을 확인해 주세요.'); }
  if (!args || Array.isArray(args) || typeof args !== 'object' || JSON.stringify(args).length > 12000) reject('도구 입력은 12 KB 이하의 JSON 객체여야 해요.');
  const { session, tools } = await discover(record, secret);
  const current = tools.find(tool => tool.name === toolName);
  if (!readableTool(current) || JSON.stringify(current?.inputSchema) !== JSON.stringify(saved.inputSchema)) reject('도구의 권한 또는 입력 형식이 바뀌었어요. 연결창고에서 다시 확인해 주세요.', 409);
  validateArguments(current!.inputSchema, args);
  await beforeCall?.();
  const result = await rpc(record, secret, session, 'tools/call', { name: toolName, arguments: args }, false, session.version === '2026-07-28' ? mirroredHeaders(current!.inputSchema, args) : {});
  if (result?.isError === true || result?.inputRequests) reject('연결 도구가 조회를 완료하지 못했어요. 서비스에서 추가 인증이나 확인이 필요할 수 있어요.', 502);
  return redact(result, secret);
}
function redact(value: any, secret: string) {
  const output = JSON.stringify(scrub(value, secret));
  if (output.length > 24000) return { truncated: true, text: output.slice(0, 24000), notice: '조회 결과가 길어 일부만 제공됩니다.' };
  return JSON.parse(output);
}
