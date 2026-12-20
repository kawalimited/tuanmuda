import yaml from 'js-yaml';
import path from 'node:path';
import { readTextFile } from './pterodactyl.js';
import { getPterodactylConfig } from './config.js';

const IDENTIFIER_PATTERN = /^[a-zA-Z0-9_]+$/;

function safeIdentifier(value, fallback) {
  if (typeof value === 'string' && IDENTIFIER_PATTERN.test(value.trim())) {
    return value.trim();
  }
  return fallback;
}

function sanitizeDbFilename(raw) {
  const name = String(raw || 'authme').trim();
  const base = path.posix.basename(name);
  if (!base || base.includes('..')) return 'authme.db';
  return base.endsWith('.db') ? base : `${base}.db`;
}

export async function loadAuthMeConfig() {
  const pteroCfg = getPterodactylConfig();
  const rawYaml = await readTextFile(pteroCfg.authMeConfigPath);

  let doc;
  try {
    doc = yaml.load(rawYaml);
  } catch {
    throw new Error('AUTHME_CONFIG_PARSE_FAILED');
  }

  if (!doc || typeof doc !== 'object') {
    throw new Error('AUTHME_CONFIG_PARSE_FAILED');
  }

  const ds = doc.DataSource || {};
  const sec = doc.settings?.security || {};

  const rawBackend = String(ds.backend || '').trim().toUpperCase();
  const backend = rawBackend === 'SQLITE'
    ? 'SQLITE'
    : (rawBackend === 'MYSQL' || rawBackend === 'MARIADB')
      ? rawBackend
      : rawBackend || 'UNKNOWN';

  const configDir = path.posix.dirname(pteroCfg.authMeConfigPath.replace(/\\/g, '/'));
  const sqliteFileName = sanitizeDbFilename(ds.mySQLDatabase || 'authme');
  const sqlitePath = configDir === '.'
    ? sqliteFileName
    : `${configDir}/${sqliteFileName}`;

  const tableName = safeIdentifier(ds.mySQLTablename, 'authme');
  const hashAlgorithm = String(sec.passwordHash || '').trim().toUpperCase() || 'UNKNOWN';

  const columns = {
    username: safeIdentifier(ds.mySQLColumnName, 'username'),
    realName: safeIdentifier(ds.mySQLRealName, 'realname'),
    password: safeIdentifier(ds.mySQLColumnPassword, 'password'),
    ip: safeIdentifier(ds.mySQLColumnIp, 'ip'),
    lastLogin: safeIdentifier(ds.mySQLColumnLastLogin, 'lastlogin'),
    email: safeIdentifier(ds.mySQLColumnEmail, 'email'),
    regDate: safeIdentifier(ds.mySQLColumnRegisterDate, 'regdate'),
    regIp: safeIdentifier(ds.mySQLColumnRegisterIp, 'regip'),
  };

  return {
    backend,
    tableName,
    sqlitePath,
    hashAlgorithm,
    columns,
    configPath: pteroCfg.authMeConfigPath,
  };
}
