import path from 'node:path';
import { getPterodactylConfig } from './config.js';

const REQUEST_TIMEOUT_MS = 15000;
const USER_AGENT = 'Imperial-AuthMe-Manager/1.0';

function buildHeaders(apiKey, extra = {}) {
  return {
    Authorization: `Bearer ${apiKey}`,
    Accept: 'application/json',
    'User-Agent': USER_AGENT,
    ...extra,
  };
}

function normalizeServerPath(filePath) {
  const cleaned = String(filePath || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('..')) {
    throw new Error('INVALID_FILE_PATH');
  }
  return cleaned;
}

async function fetchWithTimeout(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function readTextFile(filePath) {
  const cfg = getPterodactylConfig();
  const normalized = normalizeServerPath(filePath);
  const endpoint = `${cfg.url}/api/client/servers/${encodeURIComponent(cfg.serverId)}/files/contents?file=${encodeURIComponent(normalized)}`;

  const res = await fetchWithTimeout(endpoint, {
    method: 'GET',
    headers: buildHeaders(cfg.apiKey),
  });

  if (res.status === 404) {
    const err = new Error('PTERODACTYL_FILE_NOT_FOUND');
    err.status = 404;
    throw err;
  }
  if (!res.ok) {
    const err = new Error('PTERODACTYL_READ_FAILED');
    err.status = res.status;
    throw err;
  }

  return await res.text();
}

export async function downloadBinaryFile(filePath) {
  const cfg = getPterodactylConfig();
  const normalized = normalizeServerPath(filePath);
  const endpoint = `${cfg.url}/api/client/servers/${encodeURIComponent(cfg.serverId)}/files/download?file=${encodeURIComponent(normalized)}`;

  const res = await fetchWithTimeout(endpoint, {
    method: 'GET',
    headers: buildHeaders(cfg.apiKey),
  });

  if (res.status === 404) {
    const err = new Error('PTERODACTYL_FILE_NOT_FOUND');
    err.status = 404;
    throw err;
  }
  if (!res.ok) {
    const err = new Error('PTERODACTYL_DOWNLOAD_URL_FAILED');
    err.status = res.status;
    throw err;
  }

  const payload = await res.json();
  const signedUrl = payload?.attributes?.url;
  if (!signedUrl || typeof signedUrl !== 'string') {
    throw new Error('PTERODACTYL_INVALID_DOWNLOAD_URL');
  }

  const fileRes = await fetchWithTimeout(signedUrl, {
    method: 'GET',
    headers: { 'User-Agent': USER_AGENT },
  });
  if (!fileRes.ok) {
    const err = new Error('PTERODACTYL_FILE_DOWNLOAD_FAILED');
    err.status = fileRes.status;
    throw err;
  }

  const arrayBuffer = await fileRes.arrayBuffer();
  return new Uint8Array(arrayBuffer);
}

export async function uploadBinaryFile(filePath, uint8Array) {
  const cfg = getPterodactylConfig();
  const normalized = normalizeServerPath(filePath);
  const dir = path.posix.dirname(normalized);
  const fileName = path.posix.basename(normalized);
  const targetDirectory = dir === '.' ? '/' : `/${dir}`;

  const endpoint = `${cfg.url}/api/client/servers/${encodeURIComponent(cfg.serverId)}/files/upload`;
  const res = await fetchWithTimeout(endpoint, {
    method: 'GET',
    headers: buildHeaders(cfg.apiKey),
  });

  if (!res.ok) {
    const err = new Error('PTERODACTYL_UPLOAD_URL_FAILED');
    err.status = res.status;
    throw err;
  }

  const payload = await res.json();
  const rawUploadUrl = payload?.attributes?.url;
  if (!rawUploadUrl || typeof rawUploadUrl !== 'string') {
    throw new Error('PTERODACTYL_INVALID_UPLOAD_URL');
  }

  const uploadUrl = new URL(rawUploadUrl);
  uploadUrl.searchParams.set('directory', targetDirectory);

  const form = new FormData();
  const blob = new Blob([uint8Array], { type: 'application/octet-stream' });
  form.append('files', blob, fileName);

  const uploadRes = await fetchWithTimeout(uploadUrl.toString(), {
    method: 'POST',
    headers: { 'User-Agent': USER_AGENT },
    body: form,
  });

  if (!uploadRes.ok) {
    const err = new Error('PTERODACTYL_UPLOAD_FAILED');
    err.status = uploadRes.status;
    throw err;
  }
}

export function mapPterodactylError(err) {
  if (!err) return { status: 502, message: 'Gagal terhubung ke Pterodactyl API.' };
  if (err.code === 'ABORT_ERR' || err.name === 'AbortError') {
    return { status: 504, message: 'Koneksi ke Pterodactyl API melewati batas waktu.' };
  }
  const codeInfo = err.status ? ` (HTTP ${err.status})` : '';
  switch (err.message) {
    case 'PTERODACTYL_NOT_CONFIGURED':
      return {
        status: 503,
        message: `Konfigurasi Pterodactyl belum lengkap: ${(err.missing || []).join(', ')}.`,
      };
    case 'PTERODACTYL_FILE_NOT_FOUND':
      return {
        status: 404,
        message: 'File konfigurasi atau database AuthMe tidak ditemukan pada server Minecraft.',
      };
    case 'PTERODACTYL_READ_FAILED':
      return {
        status: 502,
        message: `Gagal membaca config.yml dari panel Pterodactyl${codeInfo}. Periksa URL, Server ID, dan izin API Key.`,
      };
    case 'PTERODACTYL_DOWNLOAD_URL_FAILED':
      return {
        status: 502,
        message: `Gagal mengambil link unduh database AuthMe dari panel${codeInfo}.`,
      };
    case 'PTERODACTYL_FILE_DOWNLOAD_FAILED':
      return {
        status: 502,
        message: `Gagal mengunduh file database AuthMe dari node server${codeInfo}.`,
      };
    case 'PTERODACTYL_UPLOAD_URL_FAILED':
    case 'PTERODACTYL_UPLOAD_FAILED':
      return {
        status: 502,
        message: `Gagal menyimpan pembaruan database AuthMe melalui Pterodactyl API${codeInfo}.`,
      };
    default:
      return { status: 502, message: `Terjadi gangguan komunikasi dengan panel Pterodactyl${codeInfo}.` };
  }
}
