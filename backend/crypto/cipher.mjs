/*
  Аутентифицированное шифрование ПДн в покое (AES-256-GCM + AAD).

  Каждое значение шифруется со случайным 96-битным IV и опциональным AAD
  (например, "clients:phone:<id>"), чтобы исключить перестановку шифротекста
  между строками или столбцами. Формат конверта:
    enc:v1:<kid>:<iv_b64url>:<tag_b64url>:<ciphertext_b64url>
*/
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const SCHEME = 'enc';
const VERSION = 'v1';
const IV_BYTES = 12;
const TAG_BYTES = 16;

export function isEncryptedEnvelope(value) {
  return typeof value === 'string' && value.startsWith(`${SCHEME}:${VERSION}:`);
}

export function encryptField(keyRing, plaintext, { aad = '' } = {}) {
  if (plaintext === null || plaintext === undefined) {
    return null;
  }
  const text = String(plaintext);
  const kid = keyRing.currentKid;
  const key = keyRing.deriveSubkey('pii-encryption', kid);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_BYTES });

  if (aad) {
    cipher.setAAD(Buffer.from(String(aad), 'utf8'));
  }

  const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return [
    SCHEME,
    VERSION,
    kid,
    iv.toString('base64url'),
    tag.toString('base64url'),
    encrypted.toString('base64url'),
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
  if (scheme !== SCHEME || version !== VERSION) {
    throw new Error(`Unsupported envelope scheme "${scheme}:${version}".`);
  }
  if (!keyRing.hasKid(kid)) {
    throw new Error(`Decryption key "${kid}" is not loaded in KeyRing.`);
  }

  const iv = Buffer.from(ivB64, 'base64url');
  const tag = Buffer.from(tagB64, 'base64url');
  const ciphertext = Buffer.from(ctB64, 'base64url');

  if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) {
    throw new Error('Invalid IV or auth tag length in encrypted envelope.');
  }

  const key = keyRing.deriveSubkey('pii-encryption', kid);
  const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_BYTES });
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
