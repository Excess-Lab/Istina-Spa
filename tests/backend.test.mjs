/*
  Unit-тесты backend API: вход админки (scrypt + TOTP), CSRF, RBAC,
  зашифрованный CRUD клиентов, privacy-операции, аудит-логи и Яндекс ID OAuth.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import {
  createKeyRing,
  generateMasterKey,
  generateTotpCode,
  generateTotpSecret,
  hashPassword,
  isEncryptedEnvelope,
} from '../backend/crypto/index.mjs';
import { createApp } from '../backend/server.mjs';
import { createYandexOAuth, sanitizeReturnTo } from '../backend/auth/yandex-oauth.mjs';
import { createRateLimiter } from '../backend/auth/rate-limit.mjs';

async function invoke(app, { method = 'GET', path = '/', headers = {}, body = null } = {}) {
  const payload = body !== null ? JSON.stringify(body) : '';
  const req = Readable.from(payload ? [Buffer.from(payload, 'utf8')] : []);
  req.method = method;
  req.url = path;
  req.headers = { host: 'istina.nevarliki.ru', ...headers };
  req.socket = { remoteAddress: '127.0.0.1' };

  let statusCode = 0;
  let responseHeaders = {};
  let rawBody = '';

  const res = {
    writeHead(code, hdrs) {
      statusCode = code;
      responseHeaders = hdrs || {};
    },
    end(chunk) {
      rawBody += chunk ? String(chunk) : '';
    },
  };

  await app.handleRequest(req, res);
  return {
    status: statusCode,
    headers: responseHeaders,
    json: rawBody ? JSON.parse(rawBody) : null,
  };
}

function extractCookies(setCookieHeader) {
  const list = Array.isArray(setCookieHeader) ? setCookieHeader : setCookieHeader ? [setCookieHeader] : [];
  const pairs = {};
  for (const line of list) {
    const [pair] = line.split(';');
    const idx = pair.indexOf('=');
    if (idx !== -1) {
      pairs[pair.slice(0, idx).trim()] = decodeURIComponent(pair.slice(idx + 1).trim());
    }
  }
  const header = Object.entries(pairs)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('; ');
  return { pairs, header };
}

function createTestEnv() {
  const adminTotp = generateTotpSecret();
  const viewerTotp = generateTotpSecret();
  return {
    adminTotp,
    viewerTotp,
    env: {
      NODE_ENV: 'production',
      ISTINA_MASTER_KEY: generateMasterKey('v1'),
      ISTINA_ADMIN_MFA_REQUIRED: 'true',
      ISTINA_YANDEX_CLIENT_ID: 'test-yandex-client',
      ISTINA_YANDEX_CLIENT_SECRET: 'test-yandex-secret',
      ISTINA_YANDEX_REDIRECT_URI: 'https://istina.nevarliki.ru/api/auth/yandex/callback',
      ISTINA_ADMIN_USERS: JSON.stringify([
        {
          email: 'admin@istina.nevarliki.ru',
          passwordHash: hashPassword('AdminPass123!'),
          role: 'admin',
          totpSecret: adminTotp,
        },
        {
          email: 'viewer@istina.nevarliki.ru',
          passwordHash: hashPassword('ViewerPass123!'),
          role: 'viewer',
          totpSecret: viewerTotp,
        },
      ]),
    },
  };
}

test('health, AI status и Яндекс ID OAuth URL работают', async () => {
  const { env } = createTestEnv();
  const app = createApp({ env });

  const health = await invoke(app, { path: '/api/health' });
  assert.equal(health.status, 200);
  assert.equal(health.json.ok, true);
  assert.equal(health.json.kid, 'v1');

  const ai = await invoke(app, { path: '/api/ai/status' });
  assert.equal(ai.status, 200);
  assert.equal(ai.json.encryptedStorage, true);

  const yandex = await invoke(app, { path: '/api/auth/yandex/url?returnTo=/home' });
  assert.equal(yandex.status, 200);
  assert.ok(yandex.json.url.includes('oauth.yandex.ru/authorize'));
  assert.ok(yandex.json.url.includes('istina.nevarliki.ru'));
});

test('вход админки требует TOTP, проверяет CSRF и шифрует ПДн клиентов в хранилище', async () => {
  const { env, adminTotp } = createTestEnv();
  const app = createApp({ env });

  // Без TOTP — отказ mfa_required
  const noTotp = await invoke(app, {
    method: 'POST',
    path: '/api/auth/login',
    body: { email: 'admin@istina.nevarliki.ru', password: 'AdminPass123!' },
  });
  assert.equal(noTotp.status, 401);
  assert.equal(noTotp.json.error, 'mfa_required');

  // С валидным TOTP — успешный вход и выдача session + csrf кук
  const login = await invoke(app, {
    method: 'POST',
    path: '/api/auth/login',
    body: {
      email: 'admin@istina.nevarliki.ru',
      password: 'AdminPass123!',
      totpCode: generateTotpCode(adminTotp),
    },
  });
  assert.equal(login.status, 200);
  assert.equal(login.json.authenticated, true);
  const { pairs, header: cookieHeader } = extractCookies(login.headers['set-cookie']);
  assert.ok(pairs.istina_admin_session);
  assert.ok(pairs.istina_admin_csrf);

  // Мутация без CSRF-заголовка — 403
  const noCsrf = await invoke(app, {
    method: 'POST',
    path: '/api/istina/clients/create',
    headers: { cookie: cookieHeader },
    body: { phone: '+7 906 555-44-33', fullName: 'Анна Тестова' },
  });
  assert.equal(noCsrf.status, 403);

  // Создание клиента с CSRF — 201 и проверка шифрования в сыром хранилище
  const created = await invoke(app, {
    method: 'POST',
    path: '/api/istina/clients/create',
    headers: { cookie: cookieHeader, 'x-istina-csrf': pairs.istina_admin_csrf },
    body: { phone: '+7 906 555-44-33', fullName: 'Анна Тестова', email: 'anna@example.com' },
  });
  assert.equal(created.status, 201);
  assert.equal(created.json.client.phone, '79065554433');
  assert.equal(created.json.client.fullName, 'Анна Тестова');

  // В сыром хранилище нет открытого текста телефона и ФИО
  const rawRow = app.store._raw.clients.get(created.json.client.id);
  assert.equal(isEncryptedEnvelope(rawRow.phone_enc), true);
  assert.equal(isEncryptedEnvelope(rawRow.full_name_enc), true);
  assert.ok(!rawRow.phone_enc.includes('9065554433'));
  assert.ok(!rawRow.full_name_enc.includes('Анна'));

  // Поиск по телефону в другом формате находит клиента через слепой индекс
  const found = await invoke(app, {
    method: 'POST',
    path: '/api/istina/clients/search',
    headers: { cookie: cookieHeader, 'x-istina-csrf': pairs.istina_admin_csrf },
    body: { query: '8 (906) 555 44 33' },
  });
  assert.equal(found.status, 200);
  assert.equal(found.json.clients.length, 1);
  assert.equal(found.json.clients[0].fullName, 'Анна Тестова');

  // Privacy export и анонимизация (только для admin)
  const exported = await invoke(app, {
    method: 'POST',
    path: '/api/istina/privacy/export',
    headers: { cookie: cookieHeader, 'x-istina-csrf': pairs.istina_admin_csrf },
    body: { phone: '9065554433' },
  });
  assert.equal(exported.status, 200);
  assert.equal(exported.json.data.client.fullName, 'Анна Тестова');

  const anonymized = await invoke(app, {
    method: 'POST',
    path: '/api/istina/privacy/delete',
    headers: { cookie: cookieHeader, 'x-istina-csrf': pairs.istina_admin_csrf },
    body: { phone: '9065554433' },
  });
  assert.equal(anonymized.status, 200);
  assert.equal(anonymized.json.found, true);

  // После анонимизации по старому телефону субъект больше не находится
  const afterAnon = await invoke(app, {
    method: 'POST',
    path: '/api/istina/privacy/export',
    headers: { cookie: cookieHeader, 'x-istina-csrf': pairs.istina_admin_csrf },
    body: { phone: '9065554433' },
  });
  assert.equal(afterAnon.status, 404);

  // Аудит-логи записаны и не содержат сырого email
  const audit = await invoke(app, {
    path: '/api/istina/audit',
    headers: { cookie: cookieHeader },
  });
  assert.equal(audit.status, 200);
  assert.ok(audit.json.logs.length >= 4);
  assert.ok(!JSON.stringify(audit.json.logs).includes('admin@istina.nevarliki.ru'));
});

test('RBAC не пускает viewer в мутации и privacy-операции', async () => {
  const { env, viewerTotp } = createTestEnv();
  const app = createApp({ env });

  const login = await invoke(app, {
    method: 'POST',
    path: '/api/auth/login',
    body: {
      email: 'viewer@istina.nevarliki.ru',
      password: 'ViewerPass123!',
      totpCode: generateTotpCode(viewerTotp),
    },
  });
  assert.equal(login.status, 200);
  const { pairs, header: cookieHeader } = extractCookies(login.headers['set-cookie']);

  // Поиск клиентов (read-only POST) разрешён viewer
  const search = await invoke(app, {
    method: 'POST',
    path: '/api/istina/clients/search',
    headers: { cookie: cookieHeader, 'x-istina-csrf': pairs.istina_admin_csrf },
    body: { query: '' },
  });
  assert.equal(search.status, 200);

  // Создание клиента запрещено viewer -> 403
  const create = await invoke(app, {
    method: 'POST',
    path: '/api/istina/clients/create',
    headers: { cookie: cookieHeader, 'x-istina-csrf': pairs.istina_admin_csrf },
    body: { phone: '9061112233', fullName: 'Тест' },
  });
  assert.equal(create.status, 403);

  // Privacy запрещено viewer -> 403
  const priv = await invoke(app, {
    method: 'POST',
    path: '/api/istina/privacy/export',
    headers: { cookie: cookieHeader, 'x-istina-csrf': pairs.istina_admin_csrf },
    body: { phone: '9061112233' },
  });
  assert.equal(priv.status, 403);
});

test('полный цикл Яндекс ID callback -> клиентская сессия -> сохранение онбординга в зашифрованном виде', async () => {
  const { env } = createTestEnv();
  const keyRing = createKeyRing({ masterKey: env.ISTINA_MASTER_KEY });
  const mockFetch = async (url) => {
    if (String(url).includes('oauth.yandex.ru/token')) {
      return { ok: true, json: async () => ({ access_token: 'ya-token-123' }) };
    }
    if (String(url).includes('login.yandex.ru/info')) {
      return {
        ok: true,
        json: async () => ({
          id: '99887766',
          first_name: 'Кристина',
          default_email: 'kristina@yandex.ru',
        }),
      };
    }
    return { ok: false };
  };

  const yandexOAuth = createYandexOAuth({ keyRing, env, fetchImpl: mockFetch });
  const app = createApp({ keyRing, env, yandexOAuth });

  // Невалидный state отклоняется
  const badState = await invoke(app, { path: '/api/auth/yandex/callback?code=abc&state=bad' });
  assert.equal(badState.status, 400);

  // Получаем URL с подписанным state и httpOnly-кукой istina_oauth_state
  const start = await invoke(app, { path: '/api/auth/yandex/url?returnTo=/' });
  assert.equal(start.status, 200);
  const state = new URL(start.json.url).searchParams.get('state');
  const { pairs: statePairs, header: stateCookieHeader } = extractCookies(start.headers['set-cookie']);
  assert.ok(statePairs.istina_oauth_state);

  // OAuth Login CSRF: callback без привязанной куки istina_oauth_state отклоняется (400)
  const noCookieCb = await invoke(app, {
    path: `/api/auth/yandex/callback?code=valid-code&state=${encodeURIComponent(state)}`,
  });
  assert.equal(noCookieCb.status, 400);

  // Callback с валидной кукой создаёт клиента, выдаёт httpOnly-сессию и ведёт на онбординг
  const cb = await invoke(app, {
    path: `/api/auth/yandex/callback?code=valid-code&state=${encodeURIComponent(state)}`,
    headers: { cookie: stateCookieHeader },
  });
  assert.equal(cb.status, 302);
  assert.equal(cb.headers.location, '/?stage=intro');
  const { pairs, header: clientCookie } = extractCookies(cb.headers['set-cookie']);
  assert.ok(pairs.istina_client_session);

  // Cross-site Origin на /api/client/onboarding отклоняется (403)
  const crossSite = await invoke(app, {
    method: 'POST',
    path: '/api/client/onboarding',
    headers: { cookie: clientCookie, origin: 'https://evil.example' },
    body: { name: 'Кристина', heightCm: 168, weightKg: 54 },
  });
  assert.equal(crossSite.status, 403);

  // Невалидные границы (имя > 80, рост 999, плохая дата) отклоняются (400)
  const badBounds = await invoke(app, {
    method: 'POST',
    path: '/api/client/onboarding',
    headers: { cookie: clientCookie },
    body: { name: 'А'.repeat(81), heightCm: 999, weightKg: 54, birthDate: '99.99' },
  });
  assert.equal(badBounds.status, 400);

  // Пустое имя на онбординге отклоняется (400)
  const emptyName = await invoke(app, {
    method: 'POST',
    path: '/api/client/onboarding',
    headers: { cookie: clientCookie },
    body: { name: '   ', heightCm: 168, weightKg: 54 },
  });
  assert.equal(emptyName.status, 400);

  // Сохранение роста, веса, даты рождения и имени шифрует их в хранилище
  const saved = await invoke(app, {
    method: 'POST',
    path: '/api/client/onboarding',
    headers: { cookie: clientCookie },
    body: { name: 'Кристина', birthDate: '09.12', heightCm: 168, weightKg: 54 },
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.json.client.fullName, 'Кристина');
  assert.equal(saved.json.client.birthDate, '09.12');
  assert.equal(saved.json.client.metadata.heightCm, 168);
  assert.equal(saved.json.client.metadata.weightKg, 54);

  const rawRow = app.store._raw.clients.get(saved.json.client.id);
  assert.equal(isEncryptedEnvelope(rawRow.yandex_id_enc), true);
  assert.equal(isEncryptedEnvelope(rawRow.birth_date_enc), true);
  assert.equal(isEncryptedEnvelope(rawRow.metadata_enc), true);
  assert.ok(!rawRow.metadata_enc.includes('168'));

  // /api/client/me возвращает расшифрованный профиль
  const me = await invoke(app, { path: '/api/client/me', headers: { cookie: clientCookie } });
  assert.equal(me.status, 200);
  assert.equal(me.json.client.fullName, 'Кристина');
});

test('защита от Open Redirect (//evil.com) и обхода rate-limit через X-Forwarded-For', async () => {
  assert.equal(sanitizeReturnTo('//evil.com'), '/');
  assert.equal(sanitizeReturnTo('/\\evil.com'), '/');
  assert.equal(sanitizeReturnTo('https://evil.com'), '/');
  assert.equal(sanitizeReturnTo('/onboarding'), '/onboarding');

  const { env } = createTestEnv();
  const app = createApp({
    env,
    loginLimiter: createRateLimiter({ maxAttempts: 2, windowMs: 60_000 }),
  });

  // Подменяем X-Forwarded-For разными IP — лимит всё равно срабатывает по реальному remoteAddress
  const r1 = await invoke(app, {
    method: 'POST',
    path: '/api/auth/login',
    headers: { 'x-forwarded-for': '1.1.1.1' },
    body: { email: 'no@such.user', password: 'wrong' },
  });
  assert.equal(r1.status, 401);

  const r2 = await invoke(app, {
    method: 'POST',
    path: '/api/auth/login',
    headers: { 'x-forwarded-for': '2.2.2.2' },
    body: { email: 'no@such.user', password: 'wrong' },
  });
  assert.equal(r2.status, 401);

  const r3 = await invoke(app, {
    method: 'POST',
    path: '/api/auth/login',
    headers: { 'x-forwarded-for': '3.3.3.3' },
    body: { email: 'no@such.user', password: 'wrong' },
  });
  assert.equal(r3.status, 429);
});
