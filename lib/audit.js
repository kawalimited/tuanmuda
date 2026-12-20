const FORBIDDEN_KEY_PATTERN = /(pass(word)?|secret|token|api[-_]?key|authorization|cookie|credential)/i;

function sanitizeMeta(meta) {
  if (!meta || typeof meta !== 'object') return undefined;
  const clean = {};
  for (const [key, value] of Object.entries(meta)) {
    if (FORBIDDEN_KEY_PATTERN.test(key)) continue;
    if (value === undefined || value === null) continue;
    if (typeof value === 'string') {
      clean[key] = value.slice(0, 120);
    } else if (typeof value === 'number' || typeof value === 'boolean') {
      clean[key] = value;
    }
  }
  return Object.keys(clean).length > 0 ? clean : undefined;
}

export function writeAuditLog(event, details = {}) {
  const entry = {
    type: 'AUDIT',
    app: 'IMPERIAL_AUTHME_MANAGER',
    event,
    status: details.status || 'INFO',
    timestamp: new Date().toISOString(),
  };

  if (typeof details.username === 'string' && details.username.trim()) {
    entry.username = details.username.trim().slice(0, 32);
  }
  if (typeof details.ip === 'string' && details.ip.trim()) {
    entry.ip = details.ip.trim().slice(0, 64);
  }
  const meta = sanitizeMeta(details.meta);
  if (meta) {
    entry.meta = meta;
  }

  console.log(JSON.stringify(entry));
}
