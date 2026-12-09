/*
  Версионированные подписанные токены (HMAC-SHA256).

  Используются для httpOnly-сессий админки, одноразовых challenge-токенов и
  короткоживущих lookup-токенов. Поддерживают ротацию ключей через kid и
  обязательную проверку purpose + срока действия.
*/
import { createHmac } from 'node:crypto';
import { safeEqual } from './keys.mjs';

const PREFIX = 'tok';
const VERSION = 'v1';

export function signToken(
  keyRing,
  payload,
  { purpose, ttlMs, domain = 'token-signing', nowMs = Date.now() } = {},
) {
  if (!purpose) {
    throw new Error('Token purpose is required.');
  }
  if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
    throw new Error('Token ttlMs must be a positive number.');
  }

  const kid = keyRing.currentKid;
  const key = keyRing.deriveSubkey(domain, kid);
  const body = {
    ...payload,
    purpose,
    iat: nowMs,
    exp: nowMs + ttlMs,
  };
  const encodedPayload = Buffer.from(JSON.stringify(body), 'utf8').toString('base64url');
  const signingInput = `${PREFIX}.${VERSION}.${kid}.${encodedPayload}`;
  const signature = createHmac('sha256', key).update(signingInput).digest('base64url');
  return `${signingInput}.${signature}`;
}

export function verifyToken(
  keyRing,
  token,
  { expectedPurpose, domain = 'token-signing', nowMs = Date.now() } = {},
) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 5) return null;

  const [prefix, version, kid, encodedPayload, signature] = parts;
  if (prefix !== PREFIX || version !== VERSION || !keyRing.hasKid(kid)) {
    return null;
  }

  const key = keyRing.deriveSubkey(domain, kid);
  const signingInput = `${prefix}.${version}.${kid}.${encodedPayload}`;
  const expectedSig = createHmac('sha256', key).update(signingInput).digest('base64url');

  if (!safeEqual(signature, expectedSig)) {
    return null;
  }

  try {
    const data = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
    if (expectedPurpose && data.purpose !== expectedPurpose) {
      return null;
    }
    if (!Number.isFinite(data.exp) || nowMs > data.exp) {
      return null;
    }
    return data;
  } catch {
    return null;
  }
}
