/*
  Клиентский вход через Яндекс ID (OAuth 2.0) и клиентские сессии Istina-Spa.

  Генерирует URL авторизации с подписанным CSRF state-токеном (через KeyRing,
  домен token-signing), обменивает code на профиль Яндекса в /api/auth/yandex/callback
  и выдаёт подписанную httpOnly-куку istina_client_session.
*/
import { randomBytes } from 'node:crypto';
import { safeEqual, signToken, verifyToken } from '../crypto/index.mjs';
import { parseCookies, serializeCookie } from './cookies.mjs';

const YANDEX_AUTHORIZE_URL = 'https://oauth.yandex.ru/authorize';
const YANDEX_TOKEN_URL = 'https://oauth.yandex.ru/token';
const YANDEX_INFO_URL = 'https://login.yandex.ru/info?format=json';

export const CLIENT_SESSION_COOKIE = 'istina_client_session';
export const OAUTH_STATE_COOKIE = 'istina_oauth_state';
const CLIENT_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

export function sanitizeReturnTo(raw) {
  const value = String(raw || '').trim();
  if (!value || !/^\/(?![/\\])/.test(value)) {
    return '/';
  }
  return value;
}

export function createYandexOAuth({ keyRing, env = process.env, fetchImpl = fetch } = {}) {
  if (!keyRing) throw new Error('KeyRing is required for createYandexOAuth.');

  const isProduction = () => String(env.NODE_ENV || '').toLowerCase() === 'production';

  function getConfig() {
    return {
      clientId: String(env.ISTINA_YANDEX_CLIENT_ID || '').trim(),
      clientSecret: String(env.ISTINA_YANDEX_CLIENT_SECRET || '').trim(),
      redirectUri: String(
        env.ISTINA_YANDEX_REDIRECT_URI || 'https://istina.makark.ru/api/auth/yandex/callback',
      ).trim(),
    };
  }

  function buildAuthorizeUrl({ returnTo = '/', nowMs = Date.now() } = {}) {
    const { clientId, redirectUri } = getConfig();
    if (!clientId) {
      throw Object.assign(new Error('ISTINA_YANDEX_CLIENT_ID is not configured.'), { statusCode: 503 });
    }
    const safeReturnTo = sanitizeReturnTo(returnTo);
    const nonce = randomBytes(24).toString('base64url');
    const state = signToken(
      keyRing,
      { returnTo: safeReturnTo, nonce },
      { purpose: 'yandex_oauth_state', domain: 'token-signing', ttlMs: OAUTH_STATE_TTL_MS, nowMs },
    );

    const stateCookie = serializeCookie(OAUTH_STATE_COOKIE, nonce, {
      httpOnly: true,
      sameSite: 'Lax',
      secure: isProduction(),
      path: '/api/auth/yandex/callback',
      maxAge: Math.floor(OAUTH_STATE_TTL_MS / 1000),
    });

    const params = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: redirectUri,
      state,
    });
    return { url: `${YANDEX_AUTHORIZE_URL}?${params.toString()}`, state, stateCookie };
  }

  function clearOAuthStateCookie() {
    return serializeCookie(OAUTH_STATE_COOKIE, '', {
      httpOnly: true,
      sameSite: 'Lax',
      secure: isProduction(),
      path: '/api/auth/yandex/callback',
      maxAge: 0,
    });
  }

  function verifyState(stateToken, headers = null, nowMs = Date.now()) {
    const data = verifyToken(keyRing, stateToken, {
      expectedPurpose: 'yandex_oauth_state',
      domain: 'token-signing',
      nowMs,
    });
    if (!data || !data.nonce) return null;

    if (headers) {
      const cookies = parseCookies(headers?.cookie || headers?.Cookie || '');
      const cookieNonce = cookies[OAUTH_STATE_COOKIE];
      if (!cookieNonce || !safeEqual(String(cookieNonce), String(data.nonce))) {
        return null;
      }
    }
    return { ...data, returnTo: sanitizeReturnTo(data.returnTo) };
  }

  async function exchangeCodeForProfile(code) {
    const { clientId, clientSecret } = getConfig();
    if (!clientId || !clientSecret) {
      throw Object.assign(new Error('Yandex OAuth credentials are not configured.'), { statusCode: 503 });
    }
    const cleanCode = String(code || '').trim();
    if (!cleanCode) {
      throw Object.assign(new Error('Authorization code is required.'), { statusCode: 400 });
    }

    const tokenRes = await fetchImpl(YANDEX_TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      signal: AbortSignal.timeout(10_000),
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: cleanCode,
        client_id: clientId,
        client_secret: clientSecret,
      }),
    });

    if (!tokenRes.ok) {
      throw Object.assign(new Error('Yandex token exchange failed.'), { statusCode: 502 });
    }
    const tokenData = await tokenRes.json();
    const accessToken = String(tokenData?.access_token || '').trim();
    if (!accessToken) {
      throw Object.assign(new Error('Yandex access token missing.'), { statusCode: 502 });
    }

    const infoRes = await fetchImpl(YANDEX_INFO_URL, {
      headers: { authorization: `OAuth ${accessToken}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!infoRes.ok) {
      throw Object.assign(new Error('Yandex user info request failed.'), { statusCode: 502 });
    }
    const info = await infoRes.json();
    const yandexId = String(info?.id || '').trim();
    if (!yandexId) {
      throw Object.assign(new Error('Yandex profile id is missing.'), { statusCode: 502 });
    }
    const yandexFirstName = String(info?.first_name || '').trim();
    const yandexLastName = String(info?.last_name || '').trim();
    const yandexFullName = [yandexFirstName, yandexLastName].filter(Boolean).join(' ').trim();
    return {
      yandexId,
      fullName: String(yandexFullName || info?.real_name || info?.display_name || info?.login || '').trim(),
      yandexLogin: String(info?.login || '').trim() || null,
      yandexFirstName: yandexFirstName || null,
      yandexLastName: yandexLastName || null,
      yandexDisplayName: String(info?.display_name || info?.real_name || '').trim() || null,
      email: info?.default_email ? String(info.default_email).trim() : null,
      phone: info?.default_phone?.number ? String(info.default_phone.number).trim() : null,
    };
  }

  const revokedClientSessions = new Map();

  function revokeClientSession(clientId, nowMs = Date.now()) {
    const cid = Number(clientId);
    if (!Number.isFinite(cid) || cid <= 0) return;
    revokedClientSessions.set(cid, nowMs);
  }

  function createClientSessionCookie(clientId, nowMs = Date.now()) {
    const token = signToken(
      keyRing,
      { clientId: Number(clientId) },
      { purpose: 'client_session', domain: 'session-signing', ttlMs: CLIENT_SESSION_TTL_MS, nowMs },
    );
    return serializeCookie(CLIENT_SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: 'Lax',
      secure: isProduction(),
      path: '/',
      maxAge: Math.floor(CLIENT_SESSION_TTL_MS / 1000),
    });
  }

  function clearClientSessionCookie() {
    return serializeCookie(CLIENT_SESSION_COOKIE, '', {
      httpOnly: true,
      sameSite: 'Lax',
      secure: isProduction(),
      path: '/',
      maxAge: 0,
    });
  }

  function readClientSessionFromHeaders(headers, nowMs = Date.now()) {
    const cookies = parseCookies(headers?.cookie || headers?.Cookie || '');
    const token = cookies[CLIENT_SESSION_COOKIE];
    if (!token) return null;
    const data = verifyToken(keyRing, token, {
      expectedPurpose: 'client_session',
      domain: 'session-signing',
      nowMs,
    });
    if (!data || !Number.isFinite(Number(data.clientId))) return null;
    const cid = Number(data.clientId);
    const revokedAt = revokedClientSessions.get(cid);
    if (revokedAt && Number(data.iat || 0) <= revokedAt) return null;
    return { clientId: cid, issuedAt: data.iat, expiresAt: data.exp };
  }

  return Object.freeze({
    getConfig,
    buildAuthorizeUrl,
    clearOAuthStateCookie,
    verifyState,
    exchangeCodeForProfile,
    createClientSessionCookie,
    clearClientSessionCookie,
    revokeClientSession,
    readClientSessionFromHeaders,
    endpoints: Object.freeze({
      authorize: YANDEX_AUTHORIZE_URL,
      token: YANDEX_TOKEN_URL,
      info: YANDEX_INFO_URL,
    }),
  });
}
