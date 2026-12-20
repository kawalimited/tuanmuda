import { writeAuditLog } from '../../lib/audit.js';
import {
  getClientIp,
  readJsonBody,
  requireSession,
  sendJson,
  verifyCsrf,
} from '../../lib/security.js';
import { loadAuthMeConfig } from '../../lib/authme-config.js';
import { mapStoreError, resetPlayerPassword } from '../../lib/authme-store.js';
import { mapPterodactylError } from '../../lib/pterodactyl.js';

const MC_USERNAME_PATTERN = /^[a-zA-Z0-9_]{3,16}$/;
const MIN_PLAYER_PASSWORD_LEN = 6;
const MAX_PLAYER_PASSWORD_LEN = 64;

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Metode tidak diizinkan.' });
  }

  const ip = getClientIp(req);
  const auth = requireSession(req);
  if (!auth.ok) {
    return sendJson(res, auth.status, { error: auth.error });
  }

  if (!verifyCsrf(req, auth.csrfCookie)) {
    writeAuditLog('PASSWORD_RESET_CSRF_BLOCKED', { status: 'BLOCKED', ip });
    return sendJson(res, 403, { error: 'Token CSRF tidak valid. Muat ulang halaman lalu coba lagi.' });
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    const status = err?.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400;
    return sendJson(res, status, { error: 'Format permintaan tidak valid.' });
  }

  const username = typeof body?.username === 'string' ? body.username.trim() : '';
  const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';
  const confirmPassword = typeof body?.confirmPassword === 'string' ? body.confirmPassword : '';
  const confirmed = body?.confirmed === true;

  if (!confirmed) {
    return sendJson(res, 400, {
      error: 'Perubahan password memerlukan konfirmasi manual dari admin.',
    });
  }

  if (!MC_USERNAME_PATTERN.test(username)) {
    return sendJson(res, 400, { error: 'Username Minecraft tidak valid.' });
  }

  if (newPassword.length < MIN_PLAYER_PASSWORD_LEN || newPassword.length > MAX_PLAYER_PASSWORD_LEN) {
    return sendJson(res, 400, {
      error: `Password baru harus antara ${MIN_PLAYER_PASSWORD_LEN} hingga ${MAX_PLAYER_PASSWORD_LEN} karakter.`,
    });
  }

  if (newPassword !== confirmPassword) {
    return sendJson(res, 400, { error: 'Konfirmasi password tidak cocok dengan password baru.' });
  }

  writeAuditLog('PASSWORD_RESET_REQUEST', {
    status: 'PENDING',
    username,
    ip,
  });

  try {
    const authMeCfg = await loadAuthMeConfig();
    const result = await resetPlayerPassword(authMeCfg, username, newPassword);

    if (!result.updated) {
      writeAuditLog('PASSWORD_RESET_FAILED', {
        status: 'FAILED',
        username,
        ip,
        meta: { reason: result.reason || 'UNKNOWN' },
      });
      if (result.reason === 'NOT_FOUND') {
        return sendJson(res, 404, {
          error: `Akun "${username}" tidak ditemukan. Tidak ada perubahan yang dilakukan.`,
        });
      }
      return sendJson(res, 500, {
        error: 'Gagal memperbarui password akun pemain.',
      });
    }

    writeAuditLog('PASSWORD_RESET_SUCCESS', {
      status: 'SUCCESS',
      username: result.username,
      ip,
      meta: {
        backend: result.backend,
        algorithm: result.algorithm,
      },
    });

    return sendJson(res, 200, {
      ok: true,
      username: result.username,
      backend: result.backend,
      algorithm: result.algorithm,
      message: `Password akun ${result.username} telah berhasil diperbarui.`,
    });
  } catch (err) {
    const storeMapped = mapStoreError(err);
    if (storeMapped) {
      writeAuditLog('PASSWORD_RESET_FAILED', {
        status: 'ERROR',
        username,
        ip,
        meta: { code: err?.message || 'STORE_ERROR' },
      });
      return sendJson(res, storeMapped.status, { error: storeMapped.message });
    }

    const pteroMapped = mapPterodactylError(err);
    writeAuditLog('PASSWORD_RESET_FAILED', {
      status: 'ERROR',
      username,
      ip,
      meta: { code: err?.message || 'PTERODACTYL_ERROR' },
    });
    return sendJson(res, pteroMapped.status, { error: pteroMapped.message });
  }
}
