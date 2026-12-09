/*
  Одноразовые WebAuthn/Passkey challenge и определение Relying Party.

  Перенесено из ISTINA: challenge хранится короткое время (5 минут),
  привязывается к httpOnly-куке и уничтожается при первом чтении, чтобы
  исключить повторное предъявление ответа.
*/
import { randomBytes } from 'node:crypto';
import { parseCookies, serializeCookie } from './cookies.mjs';

export const PASSKEY_CHALLENGE_COOKIE = 'istina_passkey_challenge';

export function createPasskeyChallengeStore({ ttlMs = 5 * 60 * 1000, isProduction = false } = {}) {
  const pending = new Map();

  function prune(nowMs) {
    for (const [id, entry] of pending) {
      if (entry.expiresAt <= nowMs) pending.delete(id);
    }
  }

  function issue({ purpose, email = null, nowMs = Date.now() }) {
    prune(nowMs);
    const id = randomBytes(24).toString('base64url');
    const challenge = randomBytes(32).toString('base64url');
    pending.set(id, {
      challenge,
      purpose,
      email,
      expiresAt: nowMs + ttlMs,
    });
    const cookie = serializeCookie(PASSKEY_CHALLENGE_COOKIE, id, {
      httpOnly: true,
      sameSite: 'Lax',
      secure: isProduction,
      path: '/',
      maxAge: Math.floor(ttlMs / 1000),
    });
    return { challenge, cookie };
  }

  function consume(headers, expectedPurpose, nowMs = Date.now()) {
    const cookies = parseCookies(headers?.cookie || headers?.Cookie || '');
    const id = cookies[PASSKEY_CHALLENGE_COOKIE];
    const clearCookie = serializeCookie(PASSKEY_CHALLENGE_COOKIE, '', {
      httpOnly: true,
      sameSite: 'Lax',
      secure: isProduction,
      path: '/',
      maxAge: 0,
    });

    if (!id) return { entry: null, clearCookie };
    const entry = pending.get(id);
    pending.delete(id);

    if (!entry || entry.purpose !== expectedPurpose || entry.expiresAt <= nowMs) {
      return { entry: null, clearCookie };
    }
    return { entry, clearCookie };
  }

  return Object.freeze({ issue, consume });
}

export function resolveRelyingParty(headers, env = process.env) {
  const rawHost = String(headers?.['x-forwarded-host'] || headers?.host || 'localhost');
  const hostname = rawHost.replace(/:\d+$/, '');
  const isProd = String(env.NODE_ENV || '').toLowerCase() === 'production';
  const proto = String(headers?.['x-forwarded-proto'] || (isProd ? 'https' : 'http'));

  return {
    rpName: 'ISTINA админка',
    rpID: String(env.ISTINA_ADMIN_RP_ID || hostname),
    origin: String(env.ISTINA_ADMIN_ORIGIN || `${proto}://${rawHost}`),
  };
}
