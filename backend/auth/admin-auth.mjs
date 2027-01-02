/*
  Аутентификация, сессии, CSRF и RBAC админки (перенесено из ISTINA).

  Поддерживает:
  - scrypt-хеши с выравниванием времени ответа на неизвестный email;
  - TOTP MFA (RFC 6238) с защитой от replay;
  - подписанные httpOnly-сессии через KeyRing (домен session-signing);
  - double-submit CSRF (cookie istina_admin_csrf + заголовок x-istina-csrf);
  - RBAC по ролям admin, operator, viewer.
*/
import { randomBytes } from 'node:crypto';
import {
  consumeDummyPasswordVerification,
  createTotpVerifier,
  hashPassword,
  isScryptHash,
  normalizeEmail,
  safeEqual,
  signToken,
  verifyPassword,
  verifyToken,
} from '../crypto/index.mjs';
import { parseCookies, serializeCookie } from './cookies.mjs';

export const SESSION_COOKIE_NAME = 'istina_admin_session';
export const CSRF_COOKIE_NAME = 'istina_admin_csrf';
export const CSRF_HEADER_NAME = 'x-istina-csrf';
export const ADMIN_ROLES = Object.freeze(['admin', 'operator', 'viewer']);

const READ_ONLY_POST_PATHS = Object.freeze(['/api/istina/clients/search']);

function normalizeRole(role, fallback = 'viewer') {
  return ADMIN_ROLES.includes(role) ? role : fallback;
}

export function createAdminAuth({ keyRing, env = process.env, totpVerifier = createTotpVerifier(), pool = null } = {}) {
  if (!keyRing) {
    throw new Error('KeyRing is required for createAdminAuth.');
  }

  const isProduction = () => String(env.NODE_ENV || '').toLowerCase() === 'production';
  const mfaRequiredGlobally = () => String(env.ISTINA_ADMIN_MFA_REQUIRED || '').toLowerCase() === 'true';

  const getSessionTtlMs = () => {
    const hours = Number(env.ISTINA_ADMIN_SESSION_TTL_HOURS || 12);
    const safeHours = Number.isFinite(hours) && hours > 0 ? Math.min(hours, 24) : 12;
    return safeHours * 60 * 60 * 1000;
  };

  let legacyCache = null;
  function getLegacyHash(password) {
    if (!legacyCache || legacyCache.password !== password) {
      legacyCache = { password, hash: hashPassword(password) };
    }
    return legacyCache.hash;
  }

  function loadConfiguredUsers() {
    const raw = String(env.ISTINA_ADMIN_USERS || '').trim();
    if (raw) {
      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch {
        throw new Error('ISTINA_ADMIN_USERS must be valid JSON.');
      }
      const list = Array.isArray(parsed) ? parsed : [parsed];
      const users = list
        .map((entry) => {
          const email = normalizeEmail(entry?.email);
          const totpSecret = String(entry?.totpSecret || '').trim();
          const hasPlaintext = Boolean(entry?.password);
          const passwordHash = String(entry?.passwordHash || '').trim() || (hasPlaintext ? hashPassword(String(entry.password)) : '');

          if (!email || !passwordHash) {
            if (isProduction()) {
              throw new Error('Every production admin account requires email and passwordHash.');
            }
            return null;
          }
          if (isProduction() && hasPlaintext) {
            throw new Error('Production admin accounts must use scrypt passwordHash, not plaintext password.');
          }
          if (isProduction() && (!isScryptHash(passwordHash) || !totpSecret)) {
            throw new Error(
              'Every production admin account requires scrypt passwordHash and totpSecret. ' +
                'If .env is read by docker compose, wrap the whole ISTINA_ADMIN_USERS value in single quotes: the scrypt hash contains "$" and compose would otherwise mangle it.',
            );
          }

          return {
            email,
            passwordHash,
            role: normalizeRole(entry?.role, 'viewer'),
            totpSecret,
          };
        })
        .filter(Boolean);

      if (isProduction() && !mfaRequiredGlobally()) {
        throw new Error('ISTINA_ADMIN_MFA_REQUIRED=true is required in production.');
      }
      if (isProduction() && !users.length) {
        throw new Error('ISTINA_ADMIN_USERS must contain at least one valid production account.');
      }
      return users;
    }

    const email = normalizeEmail(env.ISTINA_ADMIN_EMAIL);
    const password = String(env.ISTINA_ADMIN_PASSWORD || '');
    const totpSecret = String(env.ISTINA_ADMIN_TOTP_SECRET || '').trim();

    if (!email || !password) {
      throw new Error('Configure ISTINA_ADMIN_USERS or ISTINA_ADMIN_EMAIL + ISTINA_ADMIN_PASSWORD.');
    }
    if (isProduction() && !totpSecret) {
      throw new Error('ISTINA_ADMIN_TOTP_SECRET is required for the legacy production admin account.');
    }

    return [
      {
        email,
        passwordHash: getLegacyHash(password),
        role: 'admin',
        totpSecret,
      },
    ];
  }

  function findUser(email) {
    const target = normalizeEmail(email);
    if (!target) return null;
    for (const user of loadConfiguredUsers()) {
      if (safeEqual(user.email, target)) return user;
    }
    return null;
  }

  function authenticate({ email, password, totpCode, nowMs = Date.now() }) {
    const safeEmail = typeof email === 'string' ? email : '';
    const safePassword = typeof password === 'string' ? password : '';
    const safeTotpCode = totpCode !== undefined && totpCode !== null ? String(totpCode) : '';

    let user = null;
    try {
      user = findUser(safeEmail);
    } catch (err) {
      console.error('[istina-spa] admin auth configuration error:', err?.message || err);
      throw err;
    }

    if (!user) {
      consumeDummyPasswordVerification(safePassword);
      return { ok: false, reason: 'invalid_credentials' };
    }

    if (!verifyPassword(safePassword, user.passwordHash)) {
      return { ok: false, reason: 'invalid_credentials' };
    }

    const requiresMfa = Boolean(user.totpSecret) || mfaRequiredGlobally();
    if (requiresMfa) {
      if (!safeTotpCode) {
        return { ok: false, reason: 'mfa_required' };
      }
      if (!totpVerifier.verify(user.totpSecret, safeTotpCode, nowMs)) {
        return { ok: false, reason: 'invalid_totp' };
      }
    }

    return {
      ok: true,
      user: {
        email: user.email,
        role: user.role,
      },
    };
  }

  const revokedSessions = new Map();

  async function hydrateRevokedSessions() {
    if (!pool) return;
    try {
      await pool.query(
        `CREATE TABLE IF NOT EXISTS admin_revoked_sessions (
          session_id TEXT PRIMARY KEY,
          expires_at TIMESTAMPTZ NOT NULL
        )`,
      );
      await pool.query('DELETE FROM admin_revoked_sessions WHERE expires_at <= NOW()');
      const res = await pool.query('SELECT session_id, expires_at FROM admin_revoked_sessions');
      for (const row of res.rows) {
        revokedSessions.set(String(row.session_id), new Date(row.expires_at).getTime());
      }
    } catch (err) {
      console.error('[admin-auth] hydrateRevokedSessions error:', err?.message || err);
    }
  }

  function pruneRevokedSessions(nowMs = Date.now()) {
    for (const [sid, exp] of revokedSessions.entries()) {
      if (exp <= nowMs) revokedSessions.delete(sid);
    }
  }

  function revokeSession(session, nowMs = Date.now()) {
    if (!session || !session.sessionId) return;
    pruneRevokedSessions(nowMs);
    const sid = String(session.sessionId);
    const expMs = Number(session.expiresAt) || nowMs + getSessionTtlMs();
    revokedSessions.set(sid, expMs);
    if (pool) {
      pool
        .query(
          `INSERT INTO admin_revoked_sessions (session_id, expires_at)
           VALUES ($1, to_timestamp($2 / 1000.0))
           ON CONFLICT (session_id) DO UPDATE SET expires_at = EXCLUDED.expires_at`,
          [sid, expMs],
        )
        .catch(() => {});
    }
  }

  function createSession(user, nowMs = Date.now()) {
    const sessionId = randomBytes(24).toString('base64url');
    const ttlMs = getSessionTtlMs();
    const token = signToken(
      keyRing,
      {
        email: user.email,
        role: normalizeRole(user.role, 'viewer'),
        sessionId,
      },
      {
        purpose: 'admin_session',
        domain: 'session-signing',
        ttlMs,
        nowMs,
      },
    );
    const csrfToken = randomBytes(32).toString('base64url');
    const maxAge = Math.floor(ttlMs / 1000);
    const secure = isProduction();

    return {
      sessionId,
      token,
      csrfToken,
      cookies: [
        serializeCookie(SESSION_COOKIE_NAME, token, {
          httpOnly: true,
          sameSite: 'Strict',
          secure,
          path: '/',
          maxAge,
        }),
        serializeCookie(CSRF_COOKIE_NAME, csrfToken, {
          httpOnly: false,
          sameSite: 'Strict',
          secure,
          path: '/',
          maxAge,
        }),
      ],
    };
  }

  function clearSessionCookies() {
    const secure = isProduction();
    return [
      serializeCookie(SESSION_COOKIE_NAME, '', { httpOnly: true, sameSite: 'Strict', secure, path: '/', maxAge: 0 }),
      serializeCookie(CSRF_COOKIE_NAME, '', { httpOnly: false, sameSite: 'Strict', secure, path: '/', maxAge: 0 }),
    ];
  }

  function readSessionFromHeaders(headers, nowMs = Date.now()) {
    const cookies = parseCookies(headers?.cookie || headers?.Cookie || '');
    const token = cookies[SESSION_COOKIE_NAME];
    if (!token) return null;
    const data = verifyToken(keyRing, token, {
      expectedPurpose: 'admin_session',
      domain: 'session-signing',
      nowMs,
    });
    if (!data || !data.email || !data.sessionId) return null;
    pruneRevokedSessions(nowMs);
    if (revokedSessions.has(String(data.sessionId))) return null;
    return {
      email: String(data.email),
      role: normalizeRole(data.role, 'viewer'),
      sessionId: String(data.sessionId),
      issuedAt: data.iat,
      expiresAt: data.exp,
    };
  }

  function verifyCsrfFromHeaders(headers) {
    const cookies = parseCookies(headers?.cookie || headers?.Cookie || '');
    const cookieToken = cookies[CSRF_COOKIE_NAME];
    const headerToken = headers?.[CSRF_HEADER_NAME] || headers?.['X-Istina-Csrf'] || '';
    if (!cookieToken || !headerToken) return false;
    return safeEqual(String(cookieToken), String(headerToken));
  }

  function checkRbac({ method, path, role }) {
    const upper = String(method || 'GET').toUpperCase();
    const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(upper);

    if (
      path.startsWith('/api/istina/privacy/') ||
      path.startsWith('/api/istina/backups') ||
      path.startsWith('/api/istina/audit') ||
      (isMutation && path.startsWith('/api/istina/push/send')) ||
      (isMutation && path.startsWith('/api/istina/settings'))
    ) {
      return role === 'admin';
    }
    const isReadOnlyPost = READ_ONLY_POST_PATHS.some((p) => path.startsWith(p));
    if (isMutation && !isReadOnlyPost) {
      return role === 'admin' || role === 'operator';
    }
    return ADMIN_ROLES.includes(role);
  }

  return Object.freeze({
    authenticate,
    createSession,
    revokeSession,
    hydrateRevokedSessions,
    clearSessionCookies,
    readSessionFromHeaders,
    verifyCsrfFromHeaders,
    checkRbac,
    findUser,
    loadConfiguredUsers,
  });
}
