/*
  Клиентский вход через Яндекс ID (OAuth 2.0) и клиентские сессии Istina-Spa.

  Генерирует URL авторизации с подписанным CSRF state-токеном (через KeyRing,
  домен token-signing), обменивает code на профиль Яндекса в /api/auth/yandex/callback
  и выдаёт подписанную httpOnly-куку istina_client_session.
*/
import { signToken, verifyToken } from '../crypto/index.mjs';
import { parseCookies, serializeCookie } from './cookies.mjs';

const YANDEX_AUTHORIZE_URL = 'https://oauth.yandex.ru/authorize';
const YANDEX_TOKEN_URL = 'https://oauth.yandex.ru/token';
const YANDEX_INFO_URL = 'https://login.yandex.ru/info?format=json';

export const CLIENT_SESSION_COOKIE = 'istina_client_session';
const CLIENT_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function createYandexOAuth({ keyRing, env = process.env, fetchImpl = fetch } = {}) {
  if (!keyRing) throw new Error('KeyRing is required for createYandexOAuth.');

  const isProduction = () => String(env.NODE_ENV || '').toLowerCase() === 'production';

  function getConfig() {
    return {
      clientId: String(env.ISTINA_YANDEX_CLIENT_ID || '').trim(),
      clientSecret: String(env.ISTINA_YANDEX_CLIENT_SECRET || '').trim(),
      redirectUri: String(
        env.ISTINA_YANDEX_REDIRECT_URI || 'https://istina.nevarliki.ru/api/auth/yandex/callback',
      ).trim(),
    };
  }

  function buildAuthorizeUrl({ returnTo = '/', nowMs = Date.now() } = {}) {
    const { clientId, redirectUri } = getConfig();
    if (!clientId) {
      throw Object.assign(new Error('ISTINA_YANDEX_CLIENT_ID is not configured.'), { statusCode: 503 });
    }
    const safeReturnTo = String(returnTo || '/').startsWith('/') ? String(returnTo) : '/';
    const state = signToken(
      keyRing,
      { returnTo: safeReturnTo },
      { purpose: 'yandex_oauth_state', domain: 'token-signing', ttlMs: 10 * 60 * 1000, nowMs },
    );

    const params = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: redirectUri,
      state,
    });
    return { url: `${YANDEX_AUTHORIZE_URL}?${params.toString()}`, state };
  }

  function verifyState(stateToken, nowMs = Date.now()) {
    return verifyToken(keyRing, stateToken, {
      expectedPurpose: 'yandex_oauth_state',
      domain: 'token-signing',
      nowMs,
    });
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
    });
    if (!infoRes.ok) {
      throw Object.assign(new Error('Yandex user info request failed.'), { statusCode: 502 });
    }
    const info = await infoRes.json();
    return {
      yandexId: String(info?.id || '').trim(),
      fullName: String(info?.first_name || info?.real_name || info?.display_name || '').trim(),
      email: info?.default_email ? String(info.default_email).trim() : null,
      phone: info?.default_phone?.number ? String(info.default_phone.number).trim() : null,
    };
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
    return { clientId: Number(data.clientId), issuedAt: data.iat, expiresAt: data.exp };
  }

  return Object.freeze({
    getConfig,
    buildAuthorizeUrl,
    verifyState,
    exchangeCodeForProfile,
    createClientSessionCookie,
    readClientSessionFromHeaders,
    endpoints: Object.freeze({
      authorize: YANDEX_AUTHORIZE_URL,
      token: YANDEX_TOKEN_URL,
      info: YANDEX_INFO_URL,
    }),
  });
}
