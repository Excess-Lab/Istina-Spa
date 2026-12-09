/*
  TOTP (RFC 6238, HMAC-SHA1, Base32) с защитой от повторного использования.

  Перенесено из ISTINA без внешних зависимостей. Поддерживает генерацию
  секрета, otpauth-URI для приложений-аутентификаторов, окно ±1 шаг (30 с)
  и одноразовое потребление каждого предъявленного кода.
*/
import { createHmac, randomBytes } from 'node:crypto';
import { safeEqual } from './keys.mjs';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buffer) {
  const bytes = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  let bits = 0;
  let value = 0;
  let output = '';

  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      output += BASE32_ALPHABET[(value >>> bits) & 31];
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(input) {
  const clean = String(input || '').toUpperCase().replace(/=+$/g, '').replace(/\s/g, '');
  let bits = 0;
  let value = 0;
  const output = [];

  for (const char of clean) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index === -1) continue;
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      output.push((value >>> bits) & 0xff);
    }
  }
  return Buffer.from(output);
}

export function generateTotpSecret(byteLength = 20) {
  return base32Encode(randomBytes(byteLength));
}

export function buildOtpAuthUri({ secret, accountName, issuer = 'ISTINA Admin' }) {
  const label = encodeURIComponent(`${issuer}:${accountName}`);
  const params = new URLSearchParams({
    secret: String(secret).replace(/\s+/g, ''),
    issuer,
    algorithm: 'SHA1',
    digits: '6',
    period: '30',
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

export function generateTotpCode(secret, timeMs = Date.now(), step = 30, digits = 6) {
  const counter = Math.floor(timeMs / 1000 / step);
  const buffer = Buffer.alloc(8);
  buffer.writeUInt32BE(Math.floor(counter / 2 ** 32), 0);
  buffer.writeUInt32BE(counter >>> 0, 4);

  const key = base32Decode(secret);
  const hmac = createHmac('sha1', key).update(buffer).digest();
  const offset = hmac[hmac.length - 1] & 0xf;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  return String(binary % 10 ** digits).padStart(digits, '0');
}

export function createTotpVerifier({ window = 1, replayTtlMs = 2 * 60 * 1000 } = {}) {
  const usedCodes = new Map();

  function prune(nowMs = Date.now()) {
    for (const [key, expiresAt] of usedCodes) {
      if (expiresAt <= nowMs) usedCodes.delete(key);
    }
  }

  function verify(secret, token, nowMs = Date.now()) {
    const normalized = String(token || '').replace(/\s/g, '');
    if (!secret || !/^\d{6}$/.test(normalized)) {
      return false;
    }

    const replayKey = createHmac('sha256', String(secret)).update(normalized).digest('base64url');
    const seenUntil = usedCodes.get(replayKey);
    if (seenUntil && seenUntil > nowMs) {
      return false;
    }

    for (let offset = -window; offset <= window; offset += 1) {
      if (safeEqual(generateTotpCode(secret, nowMs + offset * 30 * 1000), normalized)) {
        prune(nowMs);
        usedCodes.set(replayKey, nowMs + replayTtlMs);
        return true;
      }
    }
    return false;
  }

  return Object.freeze({ verify, prune });
}
