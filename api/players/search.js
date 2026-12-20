import { writeAuditLog } from '../../lib/audit.js';
import { getClientIp, requireSession, sendJson } from '../../lib/security.js';
import { loadAuthMeConfig } from '../../lib/authme-config.js';
import { findPlayerAccount, mapStoreError } from '../../lib/authme-store.js';
import { mapPterodactylError } from '../../lib/pterodactyl.js';

const MC_USERNAME_PATTERN = /^[a-zA-Z0-9_]{3,16}$/;

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'Metode tidak diizinkan.' });
  }

  const ip = getClientIp(req);
  const auth = requireSession(req);
  if (!auth.ok) {
    return sendJson(res, auth.status, { error: auth.error });
  }

  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const rawUsername = (url.searchParams.get('username') || '').trim();

  if (!rawUsername) {
    return sendJson(res, 400, { error: 'Masukkan username Minecraft terlebih dahulu.' });
  }

  if (!MC_USERNAME_PATTERN.test(rawUsername)) {
    return sendJson(res, 400, {
      error: 'Format username Minecraft tidak valid (3–16 karakter, hanya huruf, angka, dan underscore).',
    });
  }

  writeAuditLog('PLAYER_SEARCH', {
    status: 'INFO',
    username: rawUsername,
    ip,
  });

  try {
    const authMeCfg = await loadAuthMeConfig();
    const player = await findPlayerAccount(authMeCfg, rawUsername);

    if (!player) {
      writeAuditLog('PLAYER_VIEW', {
        status: 'NOT_FOUND',
        username: rawUsername,
        ip,
        meta: { backend: authMeCfg.backend },
      });
      return sendJson(res, 404, {
        found: false,
        error: `Akun "${rawUsername}" belum terdaftar atau tidak ditemukan di database AuthMe.`,
      });
    }

    writeAuditLog('PLAYER_VIEW', {
      status: 'FOUND',
      username: player.username,
      ip,
      meta: { backend: authMeCfg.backend, readOnly: true },
    });

    return sendJson(res, 200, {
      found: true,
      player,
    });
  } catch (err) {
    const storeMapped = mapStoreError(err);
    if (storeMapped) {
      writeAuditLog('PLAYER_SEARCH_ERROR', {
        status: 'ERROR',
        username: rawUsername,
        ip,
        meta: { code: err?.message || 'STORE_ERROR' },
      });
      return sendJson(res, storeMapped.status, { error: storeMapped.message });
    }

    const pteroMapped = mapPterodactylError(err);
    writeAuditLog('PLAYER_SEARCH_ERROR', {
      status: 'ERROR',
      username: rawUsername,
      ip,
      meta: {
        code: err?.message || 'PTERODACTYL_ERROR',
        httpStatus: Number.isInteger(err?.status) ? err.status : null,
        endpoint: err?.endpoint || null,
        apiMessage: typeof err?.apiMessage === 'string' ? err.apiMessage : null,
      },
    });
    return sendJson(res, pteroMapped.status, { error: pteroMapped.message });
  }
}
