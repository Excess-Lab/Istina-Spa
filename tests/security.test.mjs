import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import http from 'node:http';
import { createMemoryStore } from '../backend/store/memory-store.mjs';
import {
  createKeyRingFromEnv,
  generateMasterKey,
  generateTotpCode,
  generateTotpSecret,
  hashPassword,
} from '../backend/crypto/index.mjs';
import { createApp } from '../backend/server.mjs';
import { createYandexOAuth } from '../backend/auth/yandex-oauth.mjs';

function makeEnv(extra = {}) {
  const totpSecret = generateTotpSecret();
  const password = 'SecurityTestPassword!2026';
  const adminUsers = [
    {
      email: 'admin@istinaspa.ru',
      role: 'admin',
      passwordHash: hashPassword(password),
      totpSecret,
    },
  ];
  return {
    totpSecret,
    password,
    env: {
      ISTINA_MASTER_KEY: generateMasterKey(),
      ISTINA_ADMIN_MFA_REQUIRED: 'true',
      ISTINA_ADMIN_USERS: JSON.stringify(adminUsers),
      ISTINA_PUBLIC_ORIGIN: 'http://127.0.0.1',
      NODE_ENV: 'production',
      ...extra,
    },
  };
}

async function startServer({ env }) {
  const app = createApp({ env });
  const server = http.createServer(app.handleRequest);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  return {
    app,
    baseUrl,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function loginAdmin(baseUrl, { password, totpSecret }) {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: baseUrl },
    body: JSON.stringify({
      email: 'admin@istinaspa.ru',
      password,
      totpCode: generateTotpCode(totpSecret),
    }),
  });
  assert.equal(res.status, 200);
  const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [res.headers.get('set-cookie')];
  const cookie = setCookies.filter(Boolean).map((c) => c.split(';')[0]).join('; ');
  const csrfPair = setCookies
    .filter(Boolean)
    .map((c) => c.split(';')[0])
    .find((p) => p.startsWith('istina_admin_csrf='));
  const csrfToken = csrfPair ? decodeURIComponent(csrfPair.slice('istina_admin_csrf='.length)) : '';
  return { cookie, csrfToken };
}

test('Security: cross-origin (CSRF) блокируется на всех клиентских мутациях', async () => {
  const { env } = makeEnv();
  const srv = await startServer({ env });
  try {
    const endpoints = [
      ['/api/client/logout', {}],
      ['/api/client/privacy/delete', {}],
      ['/api/client/onboarding', { fullName: 'Тест', heightCm: 170, weightKg: 60 }],
      ['/api/client/hints', { serviceTitle: 'массаж', recipientPhone: '+79991112233' }],
      ['/api/client/push/subscribe', { subscription: { endpoint: 'https://push.example/1', keys: { p256dh: 'a', auth: 'b' } } }],
      ['/api/client/push/unsubscribe', { endpoint: 'https://push.example/1' }],
      ['/api/client/loyalty/code', { serviceTitle: 'массаж' }],
    ];
    for (const [path, payload] of endpoints) {
      const res = await fetch(`${srv.baseUrl}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
        body: JSON.stringify(payload),
      });
      assert.equal(res.status, 403, `Expected 403 for cross-origin POST ${path}, got ${res.status}`);
    }
  } finally {
    await srv.close();
  }
});

test('Security: IDOR-изоляция клиентов, поддельная кука и push-подписка не доверяет body.clientId', async () => {
  const { env } = makeEnv();
  const srv = await startServer({ env });
  try {
    const alice = await srv.app.store.createClient({ phone: '+79991110001', fullName: 'Алиса' });
    const bob = await srv.app.store.createClient({ phone: '+79991110002', fullName: 'Боб' });
    const oauth = createYandexOAuth({ keyRing: srv.app.keyRing, env });
    const aliceCookie = oauth.createClientSessionCookie(alice.id).split(';')[0];

    // Поддельная кука не даёт доступа
    const fakeDash = await (
      await fetch(`${srv.baseUrl}/api/client/dashboard`, {
        headers: { cookie: 'istina_client_session=fake.tampered.token' },
      })
    ).json();
    assert.equal(fakeDash.authenticated, false);
    assert.equal(fakeDash.profile, null);

    const fakeExport = await fetch(`${srv.baseUrl}/api/client/privacy/export`, {
      headers: { cookie: 'istina_client_session=fake.tampered.token' },
    });
    assert.equal(fakeExport.status, 401);

    // Алиса видит только себя, не Боба
    const aliceExport = await (
      await fetch(`${srv.baseUrl}/api/client/privacy/export`, {
        headers: { cookie: aliceCookie },
      })
    ).json();
    assert.equal(aliceExport.profile.id, alice.id);
    assert.equal(aliceExport.profile.fullName, 'Алиса');
    assert.notEqual(aliceExport.profile.id, bob.id);

    // Blind SSRF на localhost/недоверенный домен в production блокируется (#76)
    const ssrfRes = await fetch(`${srv.baseUrl}/api/client/push/subscribe`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: srv.baseUrl },
      body: JSON.stringify({
        subscription: { endpoint: 'http://127.0.0.1:8787/internal', keys: { p256dh: 'p', auth: 'a' } },
      }),
    });
    assert.equal(ssrfRes.status, 400);

    // Попытка подставить чужой clientId в push/subscribe игнорируется
    const subRes = await fetch(`${srv.baseUrl}/api/client/push/subscribe`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: srv.baseUrl },
      body: JSON.stringify({
        clientId: bob.id,
        subscription: { endpoint: 'https://fcm.googleapis.com/fcm/send/anon', keys: { p256dh: 'p', auth: 'a' } },
      }),
    });
    assert.equal(subRes.status, 201);
    const subData = await subRes.json();
    assert.equal(subData.subscription.clientId, null);
  } finally {
    await srv.close();
  }
});

test('Security: path traversal на /api/uploads/*, защита от javascript: URL и CRUD описания услуг', async () => {
  const { env, password, totpSecret } = makeEnv();
  const srv = await startServer({ env });
  try {
    // Path traversal на загрузках
    for (const badPath of [
      '/api/uploads/site/..%2f..%2fpackage.json',
      '/api/uploads/site/..',
      '/api/uploads/masters/..%2f..%2f.env',
    ]) {
      const r = await fetch(`${srv.baseUrl}${badPath}`);
      assert.ok(r.status === 400 || r.status === 404, `Path traversal ${badPath} returned ${r.status}`);
    }

    const { cookie, csrfToken } = await loginAdmin(srv.baseUrl, { password, totpSecret });
    const adminHeaders = {
      'content-type': 'application/json',
      cookie,
      'x-istina-csrf': csrfToken,
      origin: srv.baseUrl,
    };

    // bookingUrl с javascript: отклоняется с 400 и не сохраняется (#45)
    const badSettings = await fetch(`${srv.baseUrl}/api/istina/settings`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ bookingUrl: 'javascript:alert(1)' }),
    });
    assert.equal(badSettings.status, 400);
    const cfg = await (await fetch(`${srv.baseUrl}/api/public/config`)).json();
    assert.notEqual(cfg.bookingUrl, 'javascript:alert(1)');

    // videoUrl с javascript: отклоняется с 400
    const badMaster = await fetch(`${srv.baseUrl}/api/istina/masters`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ name: 'Анна', experienceYears: 5, videoUrl: 'javascript:alert(1)' }),
    });
    assert.equal(badMaster.status, 400);

    // Полный CRUD услуг с описанием (POST -> PUT -> GET public -> DELETE)
    const createRes = await fetch(`${srv.baseUrl}/api/istina/services`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        name: 'глубокий релакс',
        durationMinutes: 90,
        priceRub: 6800,
        description: 'тёплые камни и аромамасло кедра',
      }),
    });
    assert.equal(createRes.status, 201);
    const { service } = await createRes.json();
    assert.equal(service.description, 'тёплые камни и аромамасло кедра');

    const updateRes = await fetch(`${srv.baseUrl}/api/istina/services/${service.id}`, {
      method: 'PUT',
      headers: adminHeaders,
      body: JSON.stringify({
        name: 'глубокий релакс плюс',
        durationMinutes: 120,
        priceRub: 8200,
        description: 'обновлённое описание программы',
      }),
    });
    assert.equal(updateRes.status, 200);
    const updated = (await updateRes.json()).service;
    assert.equal(updated.name, 'глубокий релакс плюс');
    assert.equal(updated.description, 'обновлённое описание программы');

    const pubCfg = await (await fetch(`${srv.baseUrl}/api/public/config`)).json();
    assert.equal(pubCfg.services.length, 1);
    assert.equal(pubCfg.services[0].description, 'обновлённое описание программы');

    const delRes = await fetch(`${srv.baseUrl}/api/istina/services/${service.id}`, {
      method: 'DELETE',
      headers: adminHeaders,
    });
    assert.equal(delRes.status, 200);

    // Сквозной цикл кода лояльности: клиент без сессии -> 401; с сессией -> 201 -> админ гасит код -> 200
    const anonCodeRes = await fetch(`${srv.baseUrl}/api/client/loyalty/code`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: srv.baseUrl },
      body: JSON.stringify({ serviceTitle: 'массаж' }),
    });
    assert.equal(anonCodeRes.status, 401);

    const guest = await srv.app.store.createClient({ phone: '+79991119988', fullName: 'Мария' });
    const oauth = createYandexOAuth({ keyRing: srv.app.keyRing, env });
    const guestCookie = oauth.createClientSessionCookie(guest.id).split(';')[0];

    const issueRes = await fetch(`${srv.baseUrl}/api/client/loyalty/code`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: srv.baseUrl, cookie: guestCookie },
      body: JSON.stringify({ serviceTitle: 'глубокий релакс' }),
    });
    assert.equal(issueRes.status, 201);
    const issued = await issueRes.json();
    assert.match(String(issued.code), /^\d{3} \d{3}$/);

    const redeemRes = await fetch(`${srv.baseUrl}/api/istina/loyalty/redeem`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ code: issued.code, pointsToSpend: 0 }),
    });
    assert.equal(redeemRes.status, 200);

    // Повторный PATCH завершённой записи не накручивает лишний визит лояльности (#23)
    const apptCreate = await fetch(`${srv.baseUrl}/api/istina/appointments/create`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        clientId: guest.id,
        startAt: '2026-12-22T12:00:00.000Z',
        endAt: '2026-12-22T13:00:00.000Z',
      }),
    });
    assert.equal(apptCreate.status, 201);
    const { appointment } = await apptCreate.json();

    const complete1 = await fetch(`${srv.baseUrl}/api/istina/appointments/${appointment.id}`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ status: 'completed', notes: 'первое завершение' }),
    });
    assert.equal(complete1.status, 200);

    const complete2 = await fetch(`${srv.baseUrl}/api/istina/appointments/${appointment.id}`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ status: 'completed', notes: 'исправили заметку' }),
    });
    assert.equal(complete2.status, 200);

    const loyList = await (await fetch(`${srv.baseUrl}/api/istina/loyalty`, { headers: adminHeaders })).json();
    const guestAcc = (loyList.accounts || []).find((a) => a.clientId === guest.id);
    assert.equal(guestAcc?.visitsCount, 1);
  } finally {
    await srv.close();
  }
});

test('admin login rejects malformed payloads cleanly without 500 and survives audit write failure', async () => {
  const { env, password, totpSecret } = makeEnv();
  const keyRing = createKeyRingFromEnv(env);
  const baseStore = createMemoryStore({ keyRing });
  const failingAuditStore = {
    ...baseStore,
    async writeAuditLog() {
      throw new Error('Simulated audit DB failure');
    },
  };
  const srv = await startServer({ env, store: failingAuditStore });

  try {
    const nullBodyRes = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: 'null',
    });
    assert.equal(nullBodyRes.status, 400);

    const badTypesRes = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: { bad: true }, password: ['x'], totpCode: 123 }),
    });
    assert.equal(badTypesRes.status, 401);

    const okRes = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'admin@istinaspa.ru',
        password,
        totpCode: generateTotpCode(totpSecret),
      }),
    });
    assert.equal(okRes.status, 200);
    const data = await okRes.json();
    assert.equal(data.authenticated, true);
  } finally {
    await srv.close();
  }
});

test('admin frontend uses valid auth session, CSRF cookie name and client create route', () => {
  const src = readFileSync(join(process.cwd(), 'src', 'admin-panel.js'), 'utf8');
  assert.equal(src.includes("'/api/auth/me'"), false);
  assert.equal(src.includes("'/api/auth/session'"), true);
  assert.equal(src.includes("readCookie('istina_admin_csrf')"), true);
  assert.equal(src.includes("'/api/istina/clients'"), false);
  assert.equal(src.includes("'/api/istina/clients/create'"), true);
});
