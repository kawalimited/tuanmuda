const MIN_SESSION_SECRET_LENGTH = 16;

function nonEmpty(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

export function getAuthEnvStatus() {
  const missing = [];
  const warnings = [];

  if (!nonEmpty(process.env.ADMIN_PASSWORD)) {
    missing.push('ADMIN_PASSWORD');
  }

  if (!nonEmpty(process.env.SESSION_SECRET)) {
    missing.push('SESSION_SECRET');
  } else if (process.env.SESSION_SECRET.trim().length < MIN_SESSION_SECRET_LENGTH) {
    warnings.push('SESSION_SECRET sebaiknya minimal 16 karakter acak.');
  }

  return {
    configured: missing.length === 0,
    missing,
    warnings,
  };
}

export function getPterodactylEnvStatus() {
  const missing = [];

  if (!nonEmpty(process.env.PTERODACTYL_URL)) {
    missing.push('PTERODACTYL_URL');
  }
  if (!nonEmpty(process.env.PTERODACTYL_API_KEY)) {
    missing.push('PTERODACTYL_API_KEY');
  }
  if (!nonEmpty(process.env.PTERODACTYL_SERVER_ID)) {
    missing.push('PTERODACTYL_SERVER_ID');
  }

  return {
    configured: missing.length === 0,
    missing,
  };
}

export function getExternalDbEnv() {
  const host = (process.env.AUTHME_DB_HOST || '').trim();
  const portRaw = (process.env.AUTHME_DB_PORT || '3306').trim();
  const database = (process.env.AUTHME_DB_NAME || '').trim();
  const user = (process.env.AUTHME_DB_USER || '').trim();
  const password = process.env.AUTHME_DB_PASSWORD ?? '';

  const missing = [];
  if (!host) missing.push('AUTHME_DB_HOST');
  if (!database) missing.push('AUTHME_DB_NAME');
  if (!user) missing.push('AUTHME_DB_USER');
  if (!nonEmpty(password)) missing.push('AUTHME_DB_PASSWORD');

  const port = Number.parseInt(portRaw, 10);
  if (Number.isNaN(port) || port < 1 || port > 65535) {
    missing.push('AUTHME_DB_PORT (harus angka 1-65535)');
  }

  return {
    configured: missing.length === 0,
    missing,
    config: {
      host,
      port,
      database,
      user,
      password,
    },
  };
}

export function getAdminPassword() {
  const val = process.env.ADMIN_PASSWORD;
  if (!nonEmpty(val)) {
    throw new Error('AUTH_NOT_CONFIGURED');
  }
  return val;
}

export function getSessionSecret() {
  const val = process.env.SESSION_SECRET;
  if (!nonEmpty(val)) {
    throw new Error('AUTH_NOT_CONFIGURED');
  }
  return val.trim();
}

export function getPterodactylConfig() {
  const status = getPterodactylEnvStatus();
  if (!status.configured) {
    const err = new Error('PTERODACTYL_NOT_CONFIGURED');
    err.missing = status.missing;
    throw err;
  }

  let baseUrl = process.env.PTERODACTYL_URL.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(baseUrl)) {
    baseUrl = `https://${baseUrl}`;
  }

  return {
    url: baseUrl,
    apiKey: process.env.PTERODACTYL_API_KEY.trim(),
    serverId: process.env.PTERODACTYL_SERVER_ID.trim(),
    authMeConfigPath: (process.env.AUTHME_CONFIG_PATH || 'plugins/AuthMe/config.yml').trim(),
  };
}

export function isProduction() {
  return process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production';
}
