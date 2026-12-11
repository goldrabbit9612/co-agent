import nodemailer from 'nodemailer';
import { Socket } from 'node:net';
import { MailBridgeError, normalizeCredentials } from './core.mjs';

/** Registry metadata describes verification, not permission to send messages. */
export const naverSmtpDescriptor = Object.freeze({
  id: 'naver-smtp',
  serviceId: 'naver-mail',
  protocol: 'smtp',
  capabilities: Object.freeze(['verify_smtp']),
  supportsSending: false,
  endpoint: Object.freeze({ host: 'smtp.naver.com', port: 465, secure: true }),
});

/**
 * Verify a NAVER SMTP login without sending a message or exposing the transport.
 * Only application passwords are accepted by the shared credential validator.
 * Host, port, TLS and transport options cannot be supplied in the request body.
 */
export async function verifyNaverSmtp(raw, {
  createTransport = options => nodemailer.createTransport(options),
  timeoutMs = 20000,
} = {}) {
  const { account, appPassword } = normalizeCredentials(raw);
  if (typeof createTransport !== 'function' || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000) {
    throw new MailBridgeError(500, 'SMTP_CONFIGURATION_ERROR');
  }
  let transport, timeout;
  // Keep ownership of the underlying socket: closing a non-pooled Nodemailer
  // transport alone does not necessarily cancel an in-flight verify() call.
  const socket = new Socket();
  socket.on('error', () => {});
  const close = () => {
    try { transport?.close?.(); } catch {}
    try { socket.destroy(); } catch {}
  };
  try {
    transport = createTransport({
      host: 'smtp.naver.com', port: 465, secure: true,
      socket,
      auth: { user: account, pass: appPassword },
      // Verification must authenticate even if a server does not advertise AUTH.
      forceAuth: true,
      tls: { servername: 'smtp.naver.com', rejectUnauthorized: true, minVersion: 'TLSv1.2' },
      ignoreTLS: false, opportunisticTLS: false,
      logger: false, debug: false, transactionLog: false,
      pool: false, disableFileAccess: true, disableUrlAccess: true,
      connectionTimeout: Math.min(10000, timeoutMs),
      greetingTimeout: Math.min(10000, timeoutMs),
      dnsTimeout: Math.min(10000, timeoutMs),
      socketTimeout: Math.min(10000, timeoutMs),
      name: 'jamong.local',
    });
    if (!transport || typeof transport.verify !== 'function') throw new MailBridgeError(500, 'SMTP_CONFIGURATION_ERROR');
    // Both the response and protocol stages have finite deadlines. No sendMail
    // function or arbitrary SMTP command is exported by this adapter.
    const deadline = new Promise((_, reject) => {
      timeout = setTimeout(() => { close(); reject(new MailBridgeError(504, 'SMTP_TIMEOUT')); }, timeoutMs);
    });
    const verified = await Promise.race([Promise.resolve().then(() => transport.verify()), deadline]);
    if (verified !== true) throw new MailBridgeError(502, 'SMTP_UNAVAILABLE');
    return { ok: true, protocol: 'smtp', capabilities: ['verify_smtp'] };
  } catch (error) {
    if (error instanceof MailBridgeError) throw error;
    // Never surface upstream text, which can include the account or password.
    if (error?.code === 'EAUTH' || error?.responseCode === 535) throw new MailBridgeError(400, 'NAVER_AUTH_FAILED');
    if (['ETIMEDOUT', 'ESOCKETTIMEDOUT'].includes(error?.code)) throw new MailBridgeError(504, 'SMTP_TIMEOUT');
    throw new MailBridgeError(502, 'SMTP_UNAVAILABLE');
  } finally {
    clearTimeout(timeout);
    close();
  }
}
