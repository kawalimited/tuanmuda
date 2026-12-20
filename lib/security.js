import crypto from 'node:crypto';
import { getSessionSecret, isProduction } from './config.js';

export const SESSION_COOKIE_NAME = 'imperial_session';
export const CSRF_COOKIE_NAME = 'imperial_csrf';
export const SESSION_TTL_SECONDS = 4 * 60 * 60; // 4 jam

const MAX_LOGIN_ATTEMPTS = 5;
const RATE_WINDOW_MS = 15 * 60 * 1000; // 15 menit
const BLOCK_DURATION_MS = 15 * 60 * 1000; // 15 menit

// In-memory store per serverless instance untuk rate limit & session revocation.
const loginAttempts = new Map();
const revokedSessions = new Map();

function cleanupMaps(now) {
  for (const [key, entry] of loginAttempts.entries()) {
    if (entry.blockedUntil && entry.blockedUntil < now && now - entry.windowStart > RATE_WINDOW_MS) {
      loginAttempts.delete(key);
    } else if (!entry.blockedUntil && now - entry.windowStart > RATE_WINDOW_MS) {
      loginAttempts.delete(key);
    }
  }
  for (const [jti, exp] of revokedSessions.entries()) {
    if (exp * 1000 < now) {
      revokedSessions.delete(jti);
    }
  }
}

export function getClientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  const realIp = req.headers['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) {
    return realIp.trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

export function checkLoginRateLimit(ip) {
  const now = Date.now();
  cleanupMaps(now);
  const entry = loginAttempts.get(ip);
  if (!entry) {
    return { allowed: true, retryAfterSeconds: 0, remaining: MAX_LOGIN_ATTEMPTS };
  }
  if (entry.blockedUntil && entry.blockedUntil > now) {
    return {
      allowed: false,
      retryAfterSeconds: Math.ceil((entry.blockedUntil - now) / 1000),
      remaining: 0,
    };
  }
  if (now - entry.windowStart > RATE_WINDOW_MS) {
    loginAttempts.delete(ip);
    return { allowed: true, retryAfterSeconds: 0, remaining: MAX_LOGIN_ATTEMPTS };
  }
  return {
    allowed: entry.count < MAX_LOGIN_ATTEMPTS,
    retryAfterSeconds: 0,
    remaining: Math.max(0, MAX_LOGIN_ATTEMPTS - entry.count),
  };
}

export function recordFailedLogin(ip) {
  const now = Date.now();
  cleanupMaps(now);
  const existing = loginAttempts.get(ip);
  if (!existing || now - existing.windowStart > RATE_WINDOW_MS) {
    loginAttempts.set(ip, { count: 1, windowStart: now, blockedUntil: 0 });
    return { blocked: false, retryAfterSeconds: 0 };
  }
  existing.count += 1;
  if (existing.count >= MAX_LOGIN_ATTEMPTS) {
    existing.blockedUntil = now + BLOCK_DURATION_MS;
    loginAttempts.set(ip, existing);
    return {
      blocked: true,
      retryAfterSeconds: Math.ceil(BLOCK_DURATION_MS / 1000),
    };
  }
  loginAttempts.set(ip, existing);
  return { blocked: false, retryAfterSeconds: 0 };
}

export function clearLoginAttempts(ip) {
  loginAttempts.delete(ip);
}

export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const hashA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function parseCookies(req) {
  const raw = req.headers?.cookie;
  const result = {};
  if (!raw || typeof raw !== 'string') return result;

  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

function shouldUseSecureCookie(req) {
  if (isProduction()) return true;
  const proto = req.headers?.['x-forwarded-proto'];
  return proto === 'https';
}

export function buildCookie(name, value, options = {}) {
  const segments = [`${name}=${encodeURIComponent(value)}`];
  segments.push(`Path=${options.path || '/'}`);
  if (options.maxAge !== undefined) {
    segments.push(`Max-Age=${Math.max(0, Math.floor(options.maxAge))}`);
  }
  if (options.httpOnly !== false) {
    segments.push('HttpOnly');
  }
  if (options.secure) {
    segments.push('Secure');
  }
  segments.push(`SameSite=${options.sameSite || 'Strict'}`);
  return segments.join('; ');
}

export function appendSetCookie(res, cookieStr) {
  const current = res.getHeader('Set-Cookie');
  if (!current) {
    res.setHeader('Set-Cookie', [cookieStr]);
  } else if (Array.isArray(current)) {
    res.setHeader('Set-Cookie', [...current, cookieStr]);
  } else {
    res.setHeader('Set-Cookie', [current, cookieStr]);
  }
}

function signData(data, secret) {
  return crypto.createHmac('sha256', secret).update(data).digest('base64url');
}

export function createSessionToken(secret = getSessionSecret()) {
  const nowSec = Math.floor(Date.now() / 1000);
  const payload = {
    sub: 'admin',
    jti: crypto.randomBytes(16).toString('hex'),
    iat: nowSec,
    exp: nowSec + SESSION_TTL_SECONDS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = signData(encodedPayload, secret);
  return {
    token: `${encodedPayload}.${signature}`,
    payload,
  };
}

export function verifySessionToken(token, secret = getSessionSecret()) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, signature] = parts;
  if (!encodedPayload || !signature) return null;

  const expectedSig = signData(encodedPayload, secret);
  if (!safeEqual(signature, expectedSig)) return null;

  try {
    const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
    if (!payload || payload.sub !== 'admin' || !payload.jti || !payload.exp) {
      return null;
    }
    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.exp <= nowSec) return null;
    if (revokedSessions.has(payload.jti)) return null;
    return payload;
  } catch {
    return null;
  }
}

export function revokeSession(payload) {
  if (payload && payload.jti && payload.exp) {
    revokedSessions.set(payload.jti, payload.exp);
  }
}

export function createCsrfToken() {
  return crypto.randomBytes(24).toString('base64url');
}

export function setAuthCookies(req, res, sessionToken, csrfToken) {
  const secure = shouldUseSecureCookie(req);
  appendSetCookie(
    res,
    buildCookie(SESSION_COOKIE_NAME, sessionToken, {
      httpOnly: true,
      secure,
      sameSite: 'Strict',
      maxAge: SESSION_TTL_SECONDS,
      path: '/',
    }),
  );
  appendSetCookie(
    res,
    buildCookie(CSRF_COOKIE_NAME, csrfToken, {
      httpOnly: false,
      secure,
      sameSite: 'Strict',
      maxAge: SESSION_TTL_SECONDS,
      path: '/',
    }),
  );
}

export function clearAuthCookies(req, res) {
  const secure = shouldUseSecureCookie(req);
  appendSetCookie(
    res,
    buildCookie(SESSION_COOKIE_NAME, '', {
      httpOnly: true,
      secure,
      sameSite: 'Strict',
      maxAge: 0,
      path: '/',
    }),
  );
  appendSetCookie(
    res,
    buildCookie(CSRF_COOKIE_NAME, '', {
      httpOnly: false,
      secure,
      sameSite: 'Strict',
      maxAge: 0,
      path: '/',
    }),
  );
}

export function requireSession(req) {
  let secret;
  try {
    secret = getSessionSecret();
  } catch {
    return { ok: false, status: 503, error: 'Konfigurasi keamanan server belum lengkap (SESSION_SECRET).' };
  }

  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE_NAME];
  const payload = verifySessionToken(token, secret);
  if (!payload) {
    return { ok: false, status: 401, error: 'Sesi tidak valid atau telah berakhir. Silakan login kembali.' };
  }

  return { ok: true, session: payload, csrfCookie: cookies[CSRF_COOKIE_NAME] || '' };
}

export function verifyCsrf(req, csrfCookie) {
  const headerToken = req.headers?.['x-csrf-token'];
  if (!csrfCookie || typeof headerToken !== 'string' || !headerToken.trim()) {
    return false;
  }
  return safeEqual(csrfCookie, headerToken.trim());
}

export function sendJson(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.end(JSON.stringify(data));
}

export async function readJsonBody(req, maxBytes = 16 * 1024) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body;
  }
  if (typeof req.body === 'string') {
    return JSON.parse(req.body);
  }

  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      throw new Error('PAYLOAD_TOO_LARGE');
    }
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  const text = Buffer.concat(chunks).toString('utf8');
  return JSON.parse(text);
}
