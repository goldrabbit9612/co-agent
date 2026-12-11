import { ImapFlow } from 'imapflow';
import { executeMailOperation, MailBridgeError, normalizeCredentials } from './core.mjs';
// Every adapter is registered in code. Client input never supplies executable code, a host, or a module path.
export function createAdapterRegistry({ createImapClient = options => new ImapFlow(options), verifySmtp } = {}) {
  const capabilities = { count_today: { scheduled: true, effect: 'read' } };
  if (verifySmtp) capabilities.verify_smtp = { scheduled: false, effect: 'verify' };
  const naver = {
    id: 'naver-mail', label: '네이버메일', capabilities,
    normalize: normalizeCredentials,
    verify: credentials => executeMailOperation('verify', credentials, { createClient: createImapClient }),
    execute: (capability, credentials) => {
      if (capability === 'count_today') return executeMailOperation('count', credentials, { createClient: createImapClient });
      if (capability === 'verify_smtp' && verifySmtp) return verifySmtp(credentials);
      throw new MailBridgeError(400, 'UNSUPPORTED_CAPABILITY');
    },
  };
  return new Map([[naver.id, naver]]);
}
