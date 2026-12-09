/*
  Клиентский вход через Яндекс ID (OAuth 2.0) для Istina-Spa.

  Генерирует URL авторизации с подписанным CSRF state-токеном (через KeyRing,
  домен token-signing) и проверяет state при возврате на
  /api/auth/yandex/callback.
*/
import { signToken, verifyToken } from '../crypto/index.mjs';

const YANDEX_AUTHORIZE_URL = 'https://oauth.yandex.ru/authorize';
const YANDEX_TOKEN_URL = 'https://oauth.yandex.ru/token';
const YANDEX_INFO_URL = 'https://login.yandex.ru/info';

export function createYandexOAuth({ keyRing, env = process.env } = {}) {
  if (!keyRing) throw new Error('KeyRing is required for createYandexOAuth.');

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

  return Object.freeze({
    getConfig,
    buildAuthorizeUrl,
    verifyState,
    endpoints: Object.freeze({
      authorize: YANDEX_AUTHORIZE_URL,
      token: YANDEX_TOKEN_URL,
      info: YANDEX_INFO_URL,
    }),
  });
}
