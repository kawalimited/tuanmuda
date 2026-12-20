import { getAuthEnvStatus, getPterodactylEnvStatus } from '../../lib/config.js';
import {
  CSRF_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  createCsrfToken,
  parseCookies,
  sendJson,
  verifySessionToken,
} from '../../lib/security.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'Metode tidak diizinkan.' });
  }

  const authEnv = getAuthEnvStatus();
  const pteroEnv = getPterodactylEnvStatus();

  if (!authEnv.configured) {
    return sendJson(res, 503, {
      authenticated: false,
      configured: false,
      missingEnv: authEnv.missing,
      pterodactylConfigured: pteroEnv.configured,
      error: 'Variabel keamanan admin belum dikonfigurasi pada server.',
    });
  }

  const cookies = parseCookies(req);
  const payload = verifySessionToken(cookies[SESSION_COOKIE_NAME]);

  if (!payload) {
    return sendJson(res, 200, {
      authenticated: false,
      configured: true,
      pterodactylConfigured: pteroEnv.configured,
    });
  }

  const csrfToken = cookies[CSRF_COOKIE_NAME] || createCsrfToken();

  return sendJson(res, 200, {
    authenticated: true,
    configured: true,
    pterodactylConfigured: pteroEnv.configured,
    missingPterodactylEnv: pteroEnv.configured ? [] : pteroEnv.missing,
    expiresAt: new Date(payload.exp * 1000).toISOString(),
    csrfToken,
  });
}
