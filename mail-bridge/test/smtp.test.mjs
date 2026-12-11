import test from 'node:test';
import assert from 'node:assert/strict';
import { naverSmtpDescriptor, verifyNaverSmtp } from '../smtp.mjs';
import { MailBridgeError } from '../core.mjs';

const input = { account: 'Demo', appPassword: 'test-only-app-password' };
function fixture() {
  const state = { options: null, verified: 0, closed: 0, sent: 0 };
  const transport = {
    async verify() { state.verified++; return true; },
    close() { state.closed++; },
    sendMail() { state.sent++; throw new Error('Sending must never be called'); },
  };
  return { state, transport, deps: { createTransport(options) { state.options = options; return transport; } } };
}

test('SMTP verification authenticates with fixed NAVER TLS, logging disabled, and sends nothing', async () => {
  const { state, deps } = fixture();
  const result = await verifyNaverSmtp(input, deps);
  assert.deepEqual(result, { ok: true, protocol: 'smtp', capabilities: ['verify_smtp'] });
  assert.equal(state.options.host, 'smtp.naver.com'); assert.equal(state.options.port, 465); assert.equal(state.options.secure, true);
  assert.deepEqual(state.options.auth, { user: 'demo@naver.com', pass: input.appPassword });
  assert.deepEqual(state.options.tls, { servername: 'smtp.naver.com', rejectUnauthorized: true, minVersion: 'TLSv1.2' });
  assert.equal(state.options.forceAuth, true); assert.equal(state.options.opportunisticTLS, false);
  assert.equal(state.options.logger, false); assert.equal(state.options.debug, false); assert.equal(state.options.transactionLog, false);
  assert.equal(state.options.pool, false); assert.equal(state.options.disableFileAccess, true); assert.equal(state.options.disableUrlAccess, true);
  assert.equal(state.sent, 0); assert.equal(state.verified, 1); assert.equal(state.closed, 1);
  assert.equal(state.options.socket.destroyed, true);
  assert.equal(JSON.stringify(result).includes(input.appPassword), false); assert.equal(JSON.stringify(result).includes('demo@naver.com'), false);
});

test('untrusted credential input cannot select another host, port, proxy, URL, sender or recipient', async () => {
  const { state, deps } = fixture();
  for (const extra of [{ host: '127.0.0.1' }, { port: 587 }, { proxy: 'http://localhost' }, { url: 'smtps://localhost' }, { tls: { rejectUnauthorized: false } }, { to: 'someone@example.com' }, { from: 'spoof@example.com' }]) {
    await assert.rejects(verifyNaverSmtp({ ...input, ...extra }, deps), error => error instanceof MailBridgeError && error.code === 'INVALID_INPUT');
  }
  for (const raw of [{ ...input, account: 'demo@example.com' }, { ...input, account: 'demo\r\nRCPT TO:test@naver.com' }, { ...input, appPassword: 'bad\nsecret' }]) {
    await assert.rejects(verifyNaverSmtp(raw, deps), error => error.code === 'INVALID_INPUT');
  }
  assert.equal(state.options, null); assert.equal(state.verified, 0);
});

test('authentication failure returns only a safe code and always closes', async () => {
  const { state, transport, deps } = fixture();
  transport.verify = async () => { throw Object.assign(new Error(`${input.account}: ${input.appPassword}`), { code: 'EAUTH', response: 'provider text' }); };
  await assert.rejects(verifyNaverSmtp(input, deps), error => error.code === 'NAVER_AUTH_FAILED' && error.status === 400 && error.message === 'NAVER_AUTH_FAILED' && !('response' in error));
  assert.equal(state.closed, 1); assert.equal(state.sent, 0);
});

test('TLS/network failure is sanitized instead of being treated as an authenticated account', async () => {
  const { state, transport, deps } = fixture();
  transport.verify = async () => { throw Object.assign(new Error(input.appPassword), { code: 'ESOCKET' }); };
  await assert.rejects(verifyNaverSmtp(input, deps), error => error.code === 'SMTP_UNAVAILABLE' && error.status === 502 && !error.message.includes(input.appPassword));
  assert.equal(state.closed, 1);
});

test('SMTP protocol timeouts return a timeout code', async () => {
  const { transport, deps } = fixture();
  transport.verify = async () => { throw Object.assign(new Error(input.appPassword), { code: 'ETIMEDOUT' }); };
  await assert.rejects(verifyNaverSmtp(input, deps), error => error.code === 'SMTP_TIMEOUT' && error.status === 504);
});

test('a stalled verifier meets its deadline and closes without sending', async () => {
  const { state, transport, deps } = fixture();
  transport.verify = () => new Promise(() => {});
  await assert.rejects(verifyNaverSmtp(input, { ...deps, timeoutMs: 5 }), error => error.code === 'SMTP_TIMEOUT' && error.status === 504);
  assert.ok(state.closed >= 1); assert.equal(state.sent, 0);
  assert.equal(state.options.socket.destroyed, true);
  for (const field of ['connectionTimeout', 'greetingTimeout', 'dnsTimeout', 'socketTimeout']) assert.equal(state.options[field], 5);
});

test('false or ambiguous upstream verification cannot grant the capability', async () => {
  for (const value of [false, undefined, { ok: true }]) {
    const { state, transport, deps } = fixture(); transport.verify = async () => value;
    await assert.rejects(verifyNaverSmtp(input, deps), error => error.code === 'SMTP_UNAVAILABLE'); assert.equal(state.closed, 1);
  }
});

test('transport creation errors and shutdown errors do not leak credentials', async () => {
  await assert.rejects(verifyNaverSmtp(input, { createTransport() { throw new Error(input.appPassword); } }), error => error.message === 'SMTP_UNAVAILABLE');
  const { transport, deps } = fixture(); transport.close = () => { throw new Error(input.appPassword); };
  assert.equal((await verifyNaverSmtp(input, deps)).ok, true);
});

test('verification descriptor never advertises sending and cannot be mutated', () => {
  assert.deepEqual(naverSmtpDescriptor.capabilities, ['verify_smtp']); assert.equal(naverSmtpDescriptor.supportsSending, false);
  assert.equal(Object.hasOwn(naverSmtpDescriptor, 'send'), false); assert.ok(Object.isFrozen(naverSmtpDescriptor)); assert.ok(Object.isFrozen(naverSmtpDescriptor.capabilities));
});

test('invalid time budgets are rejected before opening a transport', async () => {
  const { state, deps } = fixture();
  for (const timeoutMs of [0, -1, NaN, Infinity, 30001, '20000']) await assert.rejects(verifyNaverSmtp(input, { ...deps, timeoutMs }), error => error.code === 'SMTP_CONFIGURATION_ERROR');
  assert.equal(state.options, null);
});
