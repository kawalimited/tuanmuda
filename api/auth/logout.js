import { getAdminPassword, getAuthEnvStatus, getSessionSecret } from '../../lib/config.js';
import { writeAuditLog } from '../../lib/audit.js';
import {
  checkLoginRateLimit,
  clearLoginAttempts,
  createCsrfToken,
  createSessionToken,
  getClientIp,
  readJsonBody,
  recordFailedLogin,
  safeEqual,
  sendJson,
  setAuthCookies,
} from '../../lib/security.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Metode tidak diizinkan.' });
  }

  const ip = getClientIp(req);
  const authEnv = getAuthEnvStatus();

  if (!authEnv.configured) {
    writeAuditLog('LOGIN_BLOCKED_CONFIG', { status: 'ERROR', ip });
    return sendJson(res, 503, {
      error: `Akses ditolak secara aman. Variabel belum tersedia di Vercel: ${authEnv.missing.join(', ')}.`,
      missingEnv: authEnv.missing,
    });
  }

  const rate = checkLoginRateLimit(ip);
  if (!rate.allowed) {
    writeAuditLog('LOGIN_RATE_LIMITED', { status: 'BLOCKED', ip });
    res.setHeader('Retry-After', String(rate.retryAfterSeconds));
    return sendJson(res, 429, {
      error: `Terlalu banyak percobaan login gagal. Coba lagi dalam ${Math.ceil(rate.retryAfterSeconds / 60)} menit.`,
      retryAfterSeconds: rate.retryAfterSeconds,
    });
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    const status = err?.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400;
    return sendJson(res, status, { error: 'Format permintaan tidak valid.' });
  }

  const inputPassword = typeof body?.password === 'string' ? body.password : '';
  if (!inputPassword) {
    return sendJson(res, 400, { error: 'Password admin wajib diisi.' });
  }

  const expectedPassword = getAdminPassword();
  const isValid = safeEqual(inputPassword, expectedPassword);

  if (!isValid) {
    const failState = recordFailedLogin(ip);
    writeAuditLog('LOGIN_FAILED', {
      status: failState.blocked ? 'BLOCKED' : 'FAILED',
      ip,
    });
    if (failState.blocked) {
      res.setHeader('Retry-After', String(failState.retryAfterSeconds));
      return sendJson(res, 429, {
        error: 'Percobaan login dibatasi karena terlalu banyak kegagalan. Silakan coba lagi nanti.',
        retryAfterSeconds: failState.retryAfterSeconds,
      });
    }
    return sendJson(res, 401, { error: 'Password admin tidak valid.' });
  }

  clearLoginAttempts(ip);
  const { token, payload } = createSessionToken(getSessionSecret());
  const csrfToken = createCsrfToken();

  setAuthCookies(req, res, token, csrfToken);
  writeAuditLog('LOGIN_SUCCESS', { status: 'SUCCESS', ip });

  return sendJson(res, 200, {
    ok: true,
    expiresAt: new Date(payload.exp * 1000).toISOString(),
    csrfToken,
  });
}
