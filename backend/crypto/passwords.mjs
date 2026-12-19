/*
  Хеширование паролей администраторов (scrypt, memory-hard).

  Перенесено из ISTINA с сохранением параметров N=32768, r=8, p=1, keylen=64,
  чтобы хеши оставались совместимы и устойчивы к перебору, плюс dummy-проверка
  для выравнивания времени ответа при несуществующем email.
*/
import { randomBytes, scryptSync } from 'node:crypto';
import { safeEqual } from './keys.mjs';

const SCHEME = 'scrypt';
const VERSION = 'v1';
const KEY_LENGTH = 64;
const SCRYPT_PARAMS = Object.freeze({
  N: 32_768,
  r: 8,
  p: 1,
  maxmem: 64 * 1024 * 1024,
});

export function hashPassword(password) {
  const candidate = String(password ?? '');
  if (!candidate) {
    throw new Error('Password must not be empty.');
  }
  const salt = randomBytes(16);
  const derived = scryptSync(candidate, salt, KEY_LENGTH, SCRYPT_PARAMS);

  return [
    SCHEME,
    VERSION,
    SCRYPT_PARAMS.N,
    SCRYPT_PARAMS.r,
    SCRYPT_PARAMS.p,
    salt.toString('base64url'),
    derived.toString('base64url'),
  ].join('$');
}

function parseScryptParts(value) {
  if (typeof value !== 'string') return null;
  const sep = value.startsWith(`${SCHEME}$`) ? '$' : value.startsWith(`${SCHEME}:`) ? ':' : null;
  if (!sep) return null;
  const parts = value.split(sep);
  return parts.length === 7 ? parts : null;
}

export function isScryptHash(value) {
  const parts = parseScryptParts(value);
  if (!parts) return false;
  const [scheme, version, n, r, p, saltEncoded, hashEncoded] = parts;
  if (
    scheme !== SCHEME ||
    version !== VERSION ||
    Number(n) !== SCRYPT_PARAMS.N ||
    Number(r) !== SCRYPT_PARAMS.r ||
    Number(p) !== SCRYPT_PARAMS.p ||
    !saltEncoded ||
    !hashEncoded
  ) {
    return false;
  }

  try {
    return (
      Buffer.from(saltEncoded, 'base64url').length >= 16 &&
      Buffer.from(hashEncoded, 'base64url').length === KEY_LENGTH
    );
  } catch {
    return false;
  }
}

export function verifyPassword(password, encoded) {
  if (!isScryptHash(encoded)) return false;
  const [, , , , , saltEncoded, hashEncoded] = parseScryptParts(encoded);
  try {
    const salt = Buffer.from(saltEncoded, 'base64url');
    const expected = Buffer.from(hashEncoded, 'base64url');
    const derived = scryptSync(String(password ?? ''), salt, KEY_LENGTH, SCRYPT_PARAMS);
    return safeEqual(derived, expected);
  } catch {
    return false;
  }
}

let cachedDummyHash = null;

export function consumeDummyPasswordVerification(password) {
  if (!cachedDummyHash) {
    cachedDummyHash = hashPassword(randomBytes(32).toString('base64url'));
  }
  verifyPassword(String(password ?? ''), cachedDummyHash);
}
