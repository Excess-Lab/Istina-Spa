/*
  Аутентифицированное шифрование ПДн в покое с поддержкой двух наборов:
  - v2gost (по умолчанию): ГОСТ Р 34.12-2015 «Кузнечик» (CTR, 256-бит ключ, 128-бит IV)
    + Encrypt-then-MAC (HMAC-SHA256 с раздельным ключом pii-mac и AAD):
      enc:v2gost:<kid>:<iv16_b64url>:<mac32_b64url>:<ciphertext_b64url>
  - v1 (обратная совместимость / ISTINA_CIPHER_SUITE=aes-256-gcm): AES-256-GCM + AAD:
      enc:v1:<kid>:<iv12_b64url>:<tag16_b64url>:<ciphertext_b64url>

  Оба формата расшифровываются автоматически, ротация ключей и перешифровка
  работают бесшовно.
*/
import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { kuznyechikCtr } from './kuznyechik.mjs';

const SCHEME = 'enc';
const VERSION_AES = 'v1';
const VERSION_GOST = 'v2gost';
const AES_IV_BYTES = 12;
const AES_TAG_BYTES = 16;
const GOST_IV_BYTES = 16;
const GOST_MAC_BYTES = 32;

function getActiveCipherSuite(explicitSuite) {
  const raw = String(explicitSuite || process.env.ISTINA_CIPHER_SUITE || 'kuznyechik').toLowerCase();
  return raw === 'aes' || raw === 'aes-256-gcm' || raw === 'v1' ? 'aes-256-gcm' : 'kuznyechik';
}

function computeGostMac(macKey, { kid, aad, iv, ciphertext }) {
  const hmac = createHmac('sha256', macKey);
  hmac.update(`${SCHEME}:${VERSION_GOST}:${kid}|`);
  hmac.update(String(aad || ''), 'utf8');
  hmac.update('|');
  hmac.update(iv);
  hmac.update(ciphertext);
  return hmac.digest();
}

export function isEncryptedEnvelope(value) {
  return (
    typeof value === 'string' &&
    (value.startsWith(`${SCHEME}:${VERSION_GOST}:`) || value.startsWith(`${SCHEME}:${VERSION_AES}:`))
  );
}

export function encryptField(keyRing, plaintext, { aad = '', cipherSuite } = {}) {
  if (plaintext === null || plaintext === undefined) {
    return null;
  }
  const text = String(plaintext);
  const kid = keyRing.currentKid;
  const key = keyRing.deriveSubkey('pii-encryption', kid);
  const suite = getActiveCipherSuite(cipherSuite);

  if (suite === 'aes-256-gcm') {
    const iv = randomBytes(AES_IV_BYTES);
    const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: AES_TAG_BYTES });
    if (aad) {
      cipher.setAAD(Buffer.from(String(aad), 'utf8'));
    }
    const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return [
      SCHEME,
      VERSION_AES,
      kid,
      iv.toString('base64url'),
      tag.toString('base64url'),
      encrypted.toString('base64url'),
    ].join(':');
  }

  // ГОСТ Р 34.12-2015 «Кузнечик» (CTR) + Encrypt-then-MAC (HMAC-SHA256 с AAD)
  const iv = randomBytes(GOST_IV_BYTES);
  const macKey = keyRing.deriveSubkey('pii-mac', kid);
  const ciphertext = kuznyechikCtr(key, iv, Buffer.from(text, 'utf8'));
  const mac = computeGostMac(macKey, { kid, aad, iv, ciphertext });

  return [
    SCHEME,
    VERSION_GOST,
    kid,
    iv.toString('base64url'),
    mac.toString('base64url'),
    ciphertext.toString('base64url'),
  ].join(':');
}

export function decryptField(keyRing, envelope, { aad = '' } = {}) {
  if (envelope === null || envelope === undefined) {
    return null;
  }
  const parts = String(envelope).split(':');
  if (parts.length !== 6) {
    throw new Error('Invalid encrypted envelope format.');
  }

  const [scheme, version, kid, ivB64, tagB64, ctB64] = parts;
  if (scheme !== SCHEME || (version !== VERSION_AES && version !== VERSION_GOST)) {
    throw new Error(`Unsupported envelope scheme "${scheme}:${version}".`);
  }
  if (!keyRing.hasKid(kid)) {
    throw new Error(`Decryption key "${kid}" is not loaded in KeyRing.`);
  }

  const iv = Buffer.from(ivB64, 'base64url');
  const tag = Buffer.from(tagB64, 'base64url');
  const ciphertext = Buffer.from(ctB64, 'base64url');
  const key = keyRing.deriveSubkey('pii-encryption', kid);

  if (version === VERSION_GOST) {
    if (iv.length !== GOST_IV_BYTES || tag.length !== GOST_MAC_BYTES) {
      throw new Error('Invalid IV or MAC length in GOST encrypted envelope.');
    }
    const macKey = keyRing.deriveSubkey('pii-mac', kid);
    const expectedMac = computeGostMac(macKey, { kid, aad, iv, ciphertext });
    if (!timingSafeEqual(tag, expectedMac)) {
      throw new Error('GOST envelope authentication failed (invalid MAC or AAD).');
    }
    const plainBuf = kuznyechikCtr(key, iv, ciphertext);
    return plainBuf.toString('utf8');
  }

  if (iv.length !== AES_IV_BYTES || tag.length !== AES_TAG_BYTES) {
    throw new Error('Invalid IV or auth tag length in encrypted envelope.');
  }

  const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: AES_TAG_BYTES });
  if (aad) {
    decipher.setAAD(Buffer.from(String(aad), 'utf8'));
  }
  decipher.setAuthTag(tag);

  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

export function needsReencrypt(keyRing, envelope) {
  if (!isEncryptedEnvelope(envelope)) return false;
  const [, , kid] = envelope.split(':');
  return kid !== keyRing.currentKid;
}

export function reencryptField(keyRing, envelope, { aad = '' } = {}) {
  const plaintext = decryptField(keyRing, envelope, { aad });
  return encryptField(keyRing, plaintext, { aad });
}

export function encryptJson(keyRing, value, opts = {}) {
  if (value === null || value === undefined) return null;
  return encryptField(keyRing, JSON.stringify(value), opts);
}

export function decryptJson(keyRing, envelope, opts = {}) {
  if (envelope === null || envelope === undefined) return null;
  return JSON.parse(decryptField(keyRing, envelope, opts));
}
