import path from 'node:path';
import { createRequire } from 'node:module';
import initSqlJs from 'sql.js';
import mysql from 'mysql2/promise';
import { downloadBinaryFile, uploadBinaryFile } from './pterodactyl.js';
import { getExternalDbEnv } from './config.js';
import { hashAuthMePassword, isHashAlgorithmSupported } from './authme-hash.js';

const require = createRequire(import.meta.url);
let sqlJsPromise = null;

async function getSqlJs() {
  if (!sqlJsPromise) {
    const wasmPath = require.resolve('sql.js/dist/sql-wasm.wasm');
    const wasmDir = path.dirname(wasmPath);
    sqlJsPromise = initSqlJs({
      locateFile: (file) => path.join(wasmDir, file),
    });
  }
  return sqlJsPromise;
}

function toIsoDateOrNull(raw) {
  if (raw === null || raw === undefined || raw === '' || raw === 0 || raw === '0') {
    return null;
  }
  const num = Number(raw);
  if (Number.isFinite(num) && num > 0) {
    const ms = num < 10_000_000_000 ? num * 1000 : num;
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) {
      return d.toISOString();
    }
  }
  const parsed = new Date(String(raw));
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString();
  }
  return null;
}

function normalizeEmail(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === 'your@email.com' || trimmed.toLowerCase() === 'null') {
    return null;
  }
  return trimmed;
}

function mapPlayerRow(row, columns, authMeCfg) {
  const getCol = (name) => {
    if (!name) return undefined;
    const exact = row[name];
    if (exact !== undefined) return exact;
    const lowerKey = Object.keys(row).find((k) => k.toLowerCase() === name.toLowerCase());
    return lowerKey ? row[lowerKey] : undefined;
  };

  const username = getCol(columns.realName) || getCol(columns.username) || '';
  const lowercaseUsername = getCol(columns.username) || String(username).toLowerCase();
  const email = normalizeEmail(getCol(columns.email));
  const regDate = toIsoDateOrNull(getCol(columns.regDate));
  const lastLogin = toIsoDateOrNull(getCol(columns.lastLogin));
  const lastIp = getCol(columns.ip) || null;
  const regIp = getCol(columns.regIp) || null;
  const uuid = getCol('uuid') || null;
  const world = getCol('world') || null;

  const extra = {};
  if (lastLogin) extra.lastLogin = lastLogin;
  if (lastIp) extra.lastIp = String(lastIp);
  if (regIp && regIp !== lastIp) extra.regIp = String(regIp);
  if (uuid) extra.uuid = String(uuid);
  if (world) extra.world = String(world);

  return {
    username: String(username),
    lowercaseUsername: String(lowercaseUsername).toLowerCase(),
    registered: true,
    regDate,
    email,
    extra,
    meta: {
      storageBackend: authMeCfg.backend,
      hashAlgorithm: authMeCfg.hashAlgorithm,
      hashSupported: isHashAlgorithmSupported(authMeCfg.hashAlgorithm),
    },
  };
}

function findColumnCaseInsensitive(availableCols, preferred) {
  return availableCols.find((c) => c.toLowerCase() === String(preferred).toLowerCase()) || null;
}

async function createMysqlConnection() {
  const dbEnv = getExternalDbEnv();
  if (!dbEnv.configured) {
    const err = new Error('EXTERNAL_DB_NOT_CONFIGURED');
    err.missing = dbEnv.missing;
    throw err;
  }

  return mysql.createConnection({
    host: dbEnv.config.host,
    port: dbEnv.config.port,
    database: dbEnv.config.database,
    user: dbEnv.config.user,
    password: dbEnv.config.password,
    connectTimeout: 10000,
    charset: 'utf8mb4',
  });
}

function rowObjectFromSqlJs(columns, values) {
  const obj = {};
  for (let i = 0; i < columns.length; i += 1) {
    obj[columns[i]] = values[i];
  }
  return obj;
}

export async function findPlayerAccount(authMeCfg, queryUsername) {
  const target = String(queryUsername || '').trim().toLowerCase();
  if (!target) {
    throw new Error('INVALID_USERNAME');
  }

  if (authMeCfg.backend === 'SQLITE') {
    const SQL = await getSqlJs();
    const dbBytes = await downloadBinaryFile(authMeCfg.sqlitePath);
    const db = new SQL.Database(dbBytes);
    try {
      const tableCheck = db.exec(
        'SELECT name FROM sqlite_master WHERE type = ? AND LOWER(name) = LOWER(?) LIMIT 1',
        ['table', authMeCfg.tableName],
      );
      if (!tableCheck.length || !tableCheck[0].values.length) {
        throw new Error('AUTHME_TABLE_NOT_FOUND');
      }
      const actualTable = tableCheck[0].values[0][0];

      const pragma = db.exec(`PRAGMA table_info("${actualTable}")`);
      const availableCols = pragma.length ? pragma[0].values.map((r) => String(r[1])) : [];
      const userCol = findColumnCaseInsensitive(availableCols, authMeCfg.columns.username);
      const realCol = findColumnCaseInsensitive(availableCols, authMeCfg.columns.realName);

      if (!userCol) {
        throw new Error('AUTHME_SCHEMA_MISMATCH');
      }

      const stmt = realCol
        ? db.prepare(`SELECT * FROM "${actualTable}" WHERE LOWER("${userCol}") = ? OR LOWER("${realCol}") = ? LIMIT 1`)
        : db.prepare(`SELECT * FROM "${actualTable}" WHERE LOWER("${userCol}") = ? LIMIT 1`);

      if (realCol) {
        stmt.bind([target, target]);
      } else {
        stmt.bind([target]);
      }

      if (!stmt.step()) {
        stmt.free();
        return null;
      }

      const colNames = stmt.getColumnNames();
      const rowValues = stmt.get();
      stmt.free();
      const row = rowObjectFromSqlJs(colNames, rowValues);
      return mapPlayerRow(row, authMeCfg.columns, authMeCfg);
    } finally {
      db.close();
    }
  }

  if (authMeCfg.backend === 'MYSQL' || authMeCfg.backend === 'MARIADB') {
    const conn = await createMysqlConnection();
    try {
      const table = authMeCfg.tableName;
      const userCol = authMeCfg.columns.username;
      const realCol = authMeCfg.columns.realName;
      const [rows] = await conn.execute(
        `SELECT * FROM \`${table}\` WHERE LOWER(\`${userCol}\`) = ? OR LOWER(\`${realCol}\`) = ? LIMIT 1`,
        [target, target],
      );
      if (!rows || rows.length === 0) return null;
      return mapPlayerRow(rows[0], authMeCfg.columns, authMeCfg);
    } finally {
      await conn.end().catch(() => {});
    }
  }

  const err = new Error('UNSUPPORTED_STORAGE_BACKEND');
  err.backend = authMeCfg.backend;
  throw err;
}

export async function resetPlayerPassword(authMeCfg, targetUsername, newPlainPassword) {
  const target = String(targetUsername || '').trim().toLowerCase();
  if (!target) {
    throw new Error('INVALID_USERNAME');
  }

  if (!isHashAlgorithmSupported(authMeCfg.hashAlgorithm)) {
    const err = new Error('UNSUPPORTED_HASH_ALGORITHM');
    err.algorithm = authMeCfg.hashAlgorithm;
    throw err;
  }

  const newHash = hashAuthMePassword(newPlainPassword, authMeCfg.hashAlgorithm);

  if (authMeCfg.backend === 'SQLITE') {
    const SQL = await getSqlJs();
    const dbBytes = await downloadBinaryFile(authMeCfg.sqlitePath);
    const db = new SQL.Database(dbBytes);
    try {
      const tableCheck = db.exec(
        'SELECT name FROM sqlite_master WHERE type = ? AND LOWER(name) = LOWER(?) LIMIT 1',
        ['table', authMeCfg.tableName],
      );
      if (!tableCheck.length || !tableCheck[0].values.length) {
        throw new Error('AUTHME_TABLE_NOT_FOUND');
      }
      const actualTable = tableCheck[0].values[0][0];

      const pragma = db.exec(`PRAGMA table_info("${actualTable}")`);
      const availableCols = pragma.length ? pragma[0].values.map((r) => String(r[1])) : [];
      const userCol = findColumnCaseInsensitive(availableCols, authMeCfg.columns.username);
      const realCol = findColumnCaseInsensitive(availableCols, authMeCfg.columns.realName);
      const passCol = findColumnCaseInsensitive(availableCols, authMeCfg.columns.password);

      if (!userCol || !passCol) {
        throw new Error('AUTHME_SCHEMA_MISMATCH');
      }

      const checkStmt = realCol
        ? db.prepare(`SELECT "${userCol}" AS uname, "${realCol}" AS rname FROM "${actualTable}" WHERE LOWER("${userCol}") = ? OR LOWER("${realCol}") = ? LIMIT 1`)
        : db.prepare(`SELECT "${userCol}" AS uname FROM "${actualTable}" WHERE LOWER("${userCol}") = ? LIMIT 1`);

      if (realCol) {
        checkStmt.bind([target, target]);
      } else {
        checkStmt.bind([target]);
      }

      if (!checkStmt.step()) {
        checkStmt.free();
        return { updated: false, reason: 'NOT_FOUND' };
      }

      const found = checkStmt.getAsObject();
      checkStmt.free();

      db.run(
        `UPDATE "${actualTable}" SET "${passCol}" = ? WHERE LOWER("${userCol}") = LOWER(?)`,
        [newHash, found.uname],
      );

      const exported = db.export();
      await uploadBinaryFile(authMeCfg.sqlitePath, exported);

      return {
        updated: true,
        username: String(found.rname || found.uname),
        backend: authMeCfg.backend,
        algorithm: authMeCfg.hashAlgorithm,
      };
    } finally {
      db.close();
    }
  }

  if (authMeCfg.backend === 'MYSQL' || authMeCfg.backend === 'MARIADB') {
    const conn = await createMysqlConnection();
    try {
      const table = authMeCfg.tableName;
      const userCol = authMeCfg.columns.username;
      const realCol = authMeCfg.columns.realName;
      const passCol = authMeCfg.columns.password;

      const [rows] = await conn.execute(
        `SELECT \`${userCol}\` AS uname, \`${realCol}\` AS rname FROM \`${table}\` WHERE LOWER(\`${userCol}\`) = ? OR LOWER(\`${realCol}\`) = ? LIMIT 1`,
        [target, target],
      );

      if (!rows || rows.length === 0) {
        return { updated: false, reason: 'NOT_FOUND' };
      }

      const found = rows[0];
      const [result] = await conn.execute(
        `UPDATE \`${table}\` SET \`${passCol}\` = ? WHERE LOWER(\`${userCol}\`) = LOWER(?)`,
        [newHash, found.uname],
      );

      if (!result || result.affectedRows < 1) {
        return { updated: false, reason: 'UPDATE_FAILED' };
      }

      return {
        updated: true,
        username: String(found.rname || found.uname),
        backend: authMeCfg.backend,
        algorithm: authMeCfg.hashAlgorithm,
      };
    } finally {
      await conn.end().catch(() => {});
    }
  }

  const err = new Error('UNSUPPORTED_STORAGE_BACKEND');
  err.backend = authMeCfg.backend;
  throw err;
}

export function mapStoreError(err) {
  if (!err) return { status: 500, message: 'Terjadi kesalahan saat mengakses database AuthMe.' };
  switch (err.message) {
    case 'AUTHME_CONFIG_PARSE_FAILED':
      return {
        status: 500,
        message: 'File konfigurasi AuthMe (config.yml) tidak dapat dibaca. Periksa format YAML pada server.',
      };
    case 'AUTHME_TABLE_NOT_FOUND':
      return {
        status: 500,
        message: 'Tabel akun AuthMe tidak ditemukan pada database.',
      };
    case 'AUTHME_SCHEMA_MISMATCH':
      return {
        status: 500,
        message: 'Struktur kolom database AuthMe tidak sesuai konfigurasi. Perubahan otomatis dibatalkan.',
      };
    case 'UNSUPPORTED_STORAGE_BACKEND':
      return {
        status: 400,
        message: `Jenis penyimpanan AuthMe "${err.backend || 'UNKNOWN'}" belum didukung untuk operasi otomatis.`,
      };
    case 'UNSUPPORTED_HASH_ALGORITHM':
      return {
        status: 400,
        message: `Metode hashing AuthMe "${err.algorithm || 'UNKNOWN'}" belum didukung atau tidak diketahui. Reset password dibatalkan demi keamanan.`,
      };
    case 'EXTERNAL_DB_NOT_CONFIGURED':
      return {
        status: 503,
        message: `AuthMe menggunakan database eksternal, tetapi variabel berikut belum lengkap di Vercel: ${(err.missing || []).join(', ')}.`,
      };
    default:
      return null;
  }
}
