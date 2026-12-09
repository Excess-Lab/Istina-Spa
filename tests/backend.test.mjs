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
