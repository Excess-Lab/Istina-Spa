/*
  Иерархия ключей и ротация (HKDF-SHA256).

  Единый мастер-ключ разделяется по криптографическим доменам через HKDF-SHA256,
  чтобы ключи шифрования ПДн, слепых индексов, подписи сессий и аудит-хешей
  никогда не пересекались. Поддерживает ротацию по kid (ISTINA_MASTER_KEY и
  ISTINA_MASTER_KEY_PREVIOUS) без простоя и потери доступа к старым записям.
*/
import { hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';

export const CRYPTO_DOMAINS = Object.freeze([
  'pii-encryption',
  'pii-mac',
  'blind-index',
  'session-signing',
  'audit-hash',
  'token-signing',
]);

const HKDF_SALT = Buffer.from('istina-spa:hkdf:v1', 'utf8');
const KID_RE = /^[a-zA-Z0-9_-]{1,32}$/;

export function safeEqual(left, right) {
  const leftBuf = Buffer.isBuffer(left) ? left : Buffer.from(String(left), 'utf8');
  const rightBuf = Buffer.isBuffer(right) ? right : Buffer.from(String(right), 'utf8');
  return leftBuf.length === rightBuf.length && timingSafeEqual(leftBuf, rightBuf);
}

export function generateMasterKey(kid = 'v1') {
  if (!KID_RE.test(kid)) {
    throw new Error(`Invalid key id "${kid}".`);
  }
  return `${kid}:${randomBytes(32).toString('base64url')}`;
}

function decodeKeyMaterial(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    throw new Error('Master key material must not be empty.');
  }
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }
  const buf = Buffer.from(trimmed, 'base64url');
  if (buf.length < 32) {
    throw new Error(`Master key must decode to at least 32 bytes (got ${buf.length}).`);
  }
  return buf;
}

function parseKeyEntry(entry, defaultKid) {
  const trimmed = String(entry || '').trim();
  if (!trimmed) return null;
  const colonIdx = trimmed.indexOf(':');
  if (colonIdx !== -1) {
    const kid = trimmed.slice(0, colonIdx).trim();
    const secret = trimmed.slice(colonIdx + 1).trim();
    if (!KID_RE.test(kid)) {
      throw new Error(`Invalid key id "${kid}".`);
    }
    return { kid, bytes: decodeKeyMaterial(secret) };
  }
  return { kid: defaultKid, bytes: decodeKeyMaterial(trimmed) };
}

export function createKeyRing({ masterKey, previousKeys = [] } = {}) {
  const primary = parseKeyEntry(masterKey, 'v1');
  if (!primary) {
    throw new Error('ISTINA_MASTER_KEY is required to initialize KeyRing.');
  }

  const masters = new Map();
  masters.set(primary.kid, primary.bytes);

  const prevList = Array.isArray(previousKeys)
    ? previousKeys
    : String(previousKeys || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

  for (let i = 0; i < prevList.length; i += 1) {
    const parsed = parseKeyEntry(prevList[i], `prev-${i + 1}`);
    if (!parsed) continue;
    if (masters.has(parsed.kid)) {
      throw new Error(`Duplicate key id "${parsed.kid}" in KeyRing.`);
    }
    masters.set(parsed.kid, parsed.bytes);
  }

  const derivedCache = new Map();

  function deriveSubkey(domain, kid = primary.kid) {
    if (!CRYPTO_DOMAINS.includes(domain)) {
      throw new Error(`Unknown crypto domain "${domain}".`);
    }
    const master = masters.get(kid);
    if (!master) {
      throw new Error(`Unknown key id "${kid}".`);
    }
    const cacheKey = `${kid}:${domain}`;
    const cached = derivedCache.get(cacheKey);
    if (cached) return cached;

    const info = Buffer.from(`istina-spa:${domain}:v1:${kid}`, 'utf8');
    const derived = Buffer.from(hkdfSync('sha256', master, HKDF_SALT, info, 32));
    derivedCache.set(cacheKey, derived);
    return derived;
  }

  return Object.freeze({
    currentKid: primary.kid,
    allKids: Object.freeze([...masters.keys()]),
    hasKid(kid) {
      return masters.has(kid);
    },
    deriveSubkey,
  });
}

export function createKeyRingFromEnv(env = process.env) {
  return createKeyRing({
    masterKey: env.ISTINA_MASTER_KEY,
    previousKeys: env.ISTINA_MASTER_KEY_PREVIOUS || '',
  });
}
