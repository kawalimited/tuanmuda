import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';

const SUPPORTED_ALGORITHMS = new Set([
  'SHA256',
  'BCRYPT',
  'BCRYPT2Y',
  'PBKDF2',
  'SHA512',
  'MD5',
  'DOUBLEMD5',
]);

export function isHashAlgorithmSupported(algorithm) {
  return SUPPORTED_ALGORITHMS.has(String(algorithm || '').trim().toUpperCase());
}

export function getSupportedAlgorithms() {
  return Array.from(SUPPORTED_ALGORITHMS);
}

export function hashAuthMePassword(plainPassword, algorithm) {
  if (typeof plainPassword !== 'string' || plainPassword.length === 0) {
    throw new Error('INVALID_PASSWORD');
  }

  const algo = String(algorithm || '').trim().toUpperCase();
  if (!SUPPORTED_ALGORITHMS.has(algo)) {
    const err = new Error('UNSUPPORTED_HASH_ALGORITHM');
    err.algorithm = algo || 'UNKNOWN';
    throw err;
  }

  switch (algo) {
    case 'SHA256': {
      const salt = crypto.randomBytes(8).toString('hex');
      const inner = crypto.createHash('sha256').update(plainPassword, 'utf8').digest('hex');
      const outer = crypto.createHash('sha256').update(inner + salt, 'utf8').digest('hex');
      return `$SHA$${salt}$${outer}`;
    }

    case 'BCRYPT': {
      return bcrypt.hashSync(plainPassword, 10);
    }

    case 'BCRYPT2Y': {
      const hash = bcrypt.hashSync(plainPassword, 10);
      return hash.replace(/^\$2[ab]\$/, '$2y$');
    }

    case 'PBKDF2': {
      const iterations = 10000;
      const salt = crypto.randomBytes(16).toString('hex');
      const derived = crypto.pbkdf2Sync(plainPassword, salt, iterations, 32, 'sha256').toString('hex');
      return `pbkdf2_sha256$${iterations}$${salt}$${derived}`;
    }

    case 'SHA512': {
      return crypto.createHash('sha512').update(plainPassword, 'utf8').digest('hex');
    }

    case 'MD5': {
      return crypto.createHash('md5').update(plainPassword, 'utf8').digest('hex');
    }

    case 'DOUBLEMD5': {
      const inner = crypto.createHash('md5').update(plainPassword, 'utf8').digest('hex');
      return crypto.createHash('md5').update(inner, 'utf8').digest('hex');
    }

    default: {
      const err = new Error('UNSUPPORTED_HASH_ALGORITHM');
      err.algorithm = algo || 'UNKNOWN';
      throw err;
    }
  }
}
