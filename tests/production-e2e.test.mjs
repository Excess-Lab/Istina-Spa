/*
  Сквозные интеграционные тесты продовых функций и аудита безопасности:
  - отсутствие захардкоженных мастеров при старте;
  - реальный /api/client/dashboard (пустой без данных и полный при наличии записей/лояльности);
  - сохранение статуса уведомлений прочитано/не прочитано + блокировка POST в production;
  - изоляция Web Push на намёки строго для audience:'admin' + rate-limit (429);
  - редактирование записи в админке (время, мастер, заметка, статус completed -> +1 визит);
  - защита уровней лояльности от пересечений и конфликтов;
  - проверка magic bytes при загрузке иконок (PNG / XSS SVG) и видео (MP4);
  - защита /api/client/rider и /api/client/visit-rating в production (401 без сессии);
  - ГОСТ Р 34.12-2015 «Кузнечик» CTR на многоблочных UTF-8 текстах + ротация ключей.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { createApp } from '../backend/server.mjs';
import { createYandexOAuth } from '../backend/auth/yandex-oauth.mjs';
import {
  createKeyRing,
  decryptField,
  encryptField,
  generateMasterKey,
  generateTotpCode,
  generateTotpSecret,
  hashPassword,
  reencryptField,
} from '../backend/crypto/index.mjs';

function makeAdminEnv(extra = {}) {
  const totpSecret = generateTotpSecret();
  return {
    totpSecret,
    env: {
      NODE_ENV: 'development',
      ISTINA_MASTER_KEY: generateMasterKey('v1'),
      ISTINA_ADMIN_MFA_REQUIRED: 'true',
      ISTINA_ADMIN_USERS: JSON.stringify([
        {
          email: 'admin@istinaspa.ru',
          passwordHash: hashPassword('StrongPass!2026'),
          role: 'admin',
          totpSecret,
        },
      ]),
      ...extra,
    },
  };
}

async function startTestServer(options = {}) {
  const app = createApp(options);
  const server = createServer(app.handleRequest);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  return {
    app,
    baseUrl,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function loginAdmin(baseUrl, totpSecret) {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: baseUrl },
    body: JSON.stringify({
      email: 'admin@istinaspa.ru',
      password: 'StrongPass!2026',
      totpCode: generateTotpCode(totpSecret),
    }),
  });
  assert.equal(res.status, 200);
  const setCookies = res.headers.getSetCookie();
  const cookies = setCookies.map((c) => c.split(';')[0]).join('; ');
  const csrfPair = setCookies.map((c) => c.split(';')[0]).find((p) => p.startsWith('istina_admin_csrf='));
  const csrfToken = csrfPair ? decodeURIComponent(csrfPair.slice('istina_admin_csrf='.length)) : '';
  return { cookies, csrfToken };
}

test('E2E: нет дефолтных мастеров, честный dashboard, редактирование записей и уровни лояльности без конфликтов', async () => {
  const { env, totpSecret } = makeAdminEnv();
  const srv = await startTestServer({ env });
  try {
    // 1. На чистом старте мастеров 0 (никакого хардкода)
    const cfgRes = await fetch(`${srv.baseUrl}/api/public/config`);
    const cfg = await cfgRes.json();
    assert.equal(cfgRes.status, 200);
    assert.deepEqual(cfg.masters, []);

    // 2. Пустой честный dashboard без авторизации
    const dashEmptyRes = await fetch(`${srv.baseUrl}/api/client/dashboard`);
    const dashEmpty = await dashEmptyRes.json();
    assert.equal(dashEmpty.authenticated, false);
    assert.equal(dashEmpty.upcomingAppointment, null);
    assert.deepEqual(dashEmpty.history, []);
    assert.equal(dashEmpty.loyalty.points, 0);

    // 3. Вход в админку
    const { cookies, csrfToken } = await loginAdmin(srv.baseUrl, totpSecret);
    const adminHeaders = {
      'content-type': 'application/json',
      cookie: cookies,
      'x-istina-csrf': csrfToken,
      origin: srv.baseUrl,
    };

    // 4. Защита уровней лояльности от пересечений (передаём перемешанные/дублирующиеся пороги)
    const tiersRes = await fetch(`${srv.baseUrl}/api/istina/settings`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({
        loyaltyTiers: [
          { key: 'top', name: 'высокий', percent: 7, minVisits: 5 },
          { key: 'base', name: 'базовый', percent: 3, minVisits: 4 },
          { key: 'mid', name: 'средний', percent: 5, minVisits: 5 },
        ],
      }),
    });
    assert.equal(tiersRes.status, 200);
    const { settings } = await tiersRes.json();
    assert.equal(settings.loyaltyTiers[0].minVisits, 0);
    assert.ok(settings.loyaltyTiers[1].minVisits > settings.loyaltyTiers[0].minVisits);
    assert.ok(settings.loyaltyTiers[2].minVisits > settings.loyaltyTiers[1].minVisits);

    // 5. Создаём клиента, мастера, запись и редактируем запись (время + мастер + completed -> +1 визит)
    const clRes = await fetch(`${srv.baseUrl}/api/istina/clients/create`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ fullName: 'Мария Тестова', phone: '+79991112233' }),
    });
    const { client } = await clRes.json();

    const mRes = await fetch(`${srv.baseUrl}/api/istina/masters`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ name: 'Анна', experienceYears: 6, bio: 'релакс' }),
    });
    const { master } = await mRes.json();
    assert.equal(master.videoUrl, '');

    const apRes = await fetch(`${srv.baseUrl}/api/istina/appointments/create`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        clientId: client.id,
        startAt: '2026-12-20T12:00:00',
        endAt: '2026-12-20T13:00:00',
        notes: 'первая заметка',
      }),
    });
    assert.equal(apRes.status, 201);
    const { appointment } = await apRes.json();

    const editRes = await fetch(`${srv.baseUrl}/api/istina/appointments/${appointment.id}`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({
        startAt: '2026-12-20T14:00:00',
        endAt: '2026-12-20T15:30:00',
        masterId: master.id,
        notes: 'обновлённая заметка',
        status: 'completed',
      }),
    });
    assert.equal(editRes.status, 200);
    const edited = await editRes.json();
    assert.equal(edited.appointment.masterId, master.id);
    assert.equal(edited.appointment.status, 'completed');
    assert.equal(edited.appointment.notes, 'обновлённая заметка');

    // Проверяем автоначисление визита в лояльности
    const loyRes = await fetch(`${srv.baseUrl}/api/istina/loyalty`, { headers: adminHeaders });
    const loyData = await loyRes.json();
    const acc = loyData.accounts.find((a) => a.clientId === client.id);
    assert.equal(acc?.visitsCount, 1);
  } finally {
    await srv.close();
  }
});

test('E2E Security: push на намёк идёт только админу, rate-limit намёков (429) и проверка magic bytes загрузок', async () => {
  const sentEndpoints = [];
  const { env, totpSecret } = makeAdminEnv();
  const srv = await startTestServer({
    env,
    pushSenderFn: async (sub) => {
      sentEndpoints.push(sub.endpoint);
      return { statusCode: 201 };
    },
  });
  const createdFiles = [];
  try {
    const { cookies, csrfToken } = await loginAdmin(srv.baseUrl, totpSecret);
    const adminHeaders = {
      'content-type': 'application/json',
      cookie: cookies,
      'x-istina-csrf': csrfToken,
      origin: srv.baseUrl,
    };

    // Подписываем 1 клиента и 1 админа
    await fetch(`${srv.baseUrl}/api/client/push/subscribe`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: srv.baseUrl },
      body: JSON.stringify({
        subscription: {
          endpoint: 'https://push.example/client-device',
          keys: { p256dh: 'client-p256dh', auth: 'client-auth' },
        },
      }),
    });

    const subAdminRes = await fetch(`${srv.baseUrl}/api/istina/push/subscribe-admin`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        subscription: {
          endpoint: 'https://push.example/admin-device',
          keys: { p256dh: 'admin-p256dh', auth: 'admin-auth' },
        },
      }),
    });
    assert.equal(subAdminRes.status, 201);

    // Клиент отправляет намёк — push должен уйти СТРОГО админу, не клиенту!
    const hintRes = await fetch(`${srv.baseUrl}/api/client/hints`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: srv.baseUrl },
      body: JSON.stringify({
        serviceTitle: 'тайга и тёплые камни',
        recipientName: 'Алексей',
        recipientPhone: '+79995554433',
      }),
    });
    assert.equal(hintRes.status, 201);
    await new Promise((r) => setTimeout(r, 30));
    assert.deepEqual(sentEndpoints, ['https://push.example/admin-device']);

    // Проверяем rate-limit на намёки (11-й запрос -> 429)
    let got429 = false;
    for (let i = 0; i < 12; i += 1) {
      const r = await fetch(`${srv.baseUrl}/api/client/hints`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: srv.baseUrl },
        body: JSON.stringify({ serviceTitle: 'спа', recipientPhone: '+79995554433' }),
      });
      if (r.status === 429) {
        got429 = true;
        break;
      }
    }
    assert.equal(got429, true);

    // Проверка magic bytes при загрузке иконки: фейковый PNG и XSS SVG отклоняются
    const fakePng = await fetch(`${srv.baseUrl}/api/istina/settings/upload-icon`, {
      method: 'POST',
      headers: { 'content-type': 'image/png', cookie: cookies, 'x-istina-csrf': csrfToken, origin: srv.baseUrl },
      body: Buffer.from('not-a-png-file'),
    });
    assert.equal(fakePng.status, 400);

    const xssSvg = await fetch(`${srv.baseUrl}/api/istina/settings/upload-icon`, {
      method: 'POST',
      headers: { 'content-type': 'image/svg+xml', cookie: cookies, 'x-istina-csrf': csrfToken, origin: srv.baseUrl },
      body: Buffer.from('<svg onload="alert(1)"><script>evil()</script></svg>'),
    });
    assert.equal(xssSvg.status, 400);

    // Настоящий PNG принимается и раздаётся с nosniff + sandbox CSP
    const validPngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    const okPng = await fetch(`${srv.baseUrl}/api/istina/settings/upload-icon`, {
      method: 'POST',
      headers: { 'content-type': 'image/png', cookie: cookies, 'x-istina-csrf': csrfToken, origin: srv.baseUrl },
      body: validPngBuf,
    });
    assert.equal(okPng.status, 201);
    const { siteIconUrl } = await okPng.json();
    assert.match(siteIconUrl, /^\/api\/uploads\/site\/icon-.*\.png$/);
    createdFiles.push(join(process.cwd(), 'uploads/site', siteIconUrl.split('/').pop()));

    const serveIcon = await fetch(`${srv.baseUrl}${siteIconUrl}`);
    assert.equal(serveIcon.status, 200);
    assert.equal(serveIcon.headers.get('x-content-type-options'), 'nosniff');
    assert.match(serveIcon.headers.get('content-security-policy') || '', /sandbox/);

    // Проверка magic bytes для видео: фейковый MP4 отклоняется
    const fakeMp4 = await fetch(`${srv.baseUrl}/api/istina/masters/upload-video`, {
      method: 'POST',
      headers: { 'content-type': 'video/mp4', cookie: cookies, 'x-istina-csrf': csrfToken, origin: srv.baseUrl },
      body: Buffer.from('<html>not video</html>'),
    });
    assert.equal(fakeMp4.status, 400);
  } finally {
    await srv.close();
    for (const f of createdFiles) {
      try {
        unlinkSync(f);
      } catch {
        // ignore cleanup
      }
    }
  }
});

test('E2E Production Guards: блокировка анонимных уведомлений/райдера/оценок + ГОСТ Кузнечик многоблочный CTR', async () => {
  const { env } = makeAdminEnv({ NODE_ENV: 'production' });
  const srv = await startTestServer({ env });
  try {
    const rNotif = await fetch(`${srv.baseUrl}/api/client/notifications`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: srv.baseUrl },
      body: JSON.stringify({ title: 'подделка' }),
    });
    assert.equal(rNotif.status, 403);

    const rRider = await fetch(`${srv.baseUrl}/api/client/rider`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: srv.baseUrl },
      body: JSON.stringify({ answers: { intensity: 3 } }),
    });
    assert.equal(rRider.status, 401);

    const rRating = await fetch(`${srv.baseUrl}/api/client/visit-rating`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: srv.baseUrl },
      body: JSON.stringify({ score: 95 }),
    });
    assert.equal(rRating.status, 401);
  } finally {
    await srv.close();
  }

  // Многоблочный UTF-8 текст (> 128 байт) + ротация ключей в ГОСТ Р 34.12-2015 «Кузнечик»
  const k1 = generateMasterKey('v1');
  const k2 = generateMasterKey('v2');
  const ring1 = createKeyRing({ masterKey: k1 });
  const longText = 'Истина — студия спа и массажа в Волжском. '.repeat(8);
  const env1 = encryptField(ring1, longText, { aad: 'riders:data:99' });
  assert.ok(env1.startsWith('enc:v2gost:v1:'));

  const ring2 = createKeyRing({ masterKey: k2, previousKeys: [k1] });
  assert.equal(decryptField(ring2, env1, { aad: 'riders:data:99' }), longText);
  const env2 = reencryptField(ring2, env1, { aad: 'riders:data:99' });
  assert.ok(env2.startsWith('enc:v2gost:v2:'));
  assert.equal(decryptField(ring2, env2, { aad: 'riders:data:99' }), longText);
});

test('setup-env: генерирует валидный production .env для сервера и админки', async () => {
  const { buildProductionEnvContent } = await import('../scripts/setup-env.mjs');
  const out = buildProductionEnvContent({
    domain: 'istinaspa.ru',
    adminEmail: 'boss@istinaspa.ru',
    adminPassword: 'SuperStrongPassword!2026',
    yandexClientId: 'ya-client-id',
    yandexClientSecret: 'ya-client-secret',
  });

  const parsedEnv = {};
  for (const line of out.envText.split('\n')) {
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq > 0) {
      let value = line.slice(eq + 1);
      // Как docker compose env_file: значение в одинарных кавычках читается буквально
      if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) value = value.slice(1, -1);
      parsedEnv[line.slice(0, eq)] = value;
    }
  }
  assert.match(out.envText, /^ISTINA_ADMIN_USERS='\[.*\]'$/m);

  assert.equal(parsedEnv.NODE_ENV, 'production');
  assert.equal(parsedEnv.ISTINA_ADMIN_MFA_REQUIRED, 'true');
  assert.equal(parsedEnv.ISTINA_YANDEX_CLIENT_ID, 'ya-client-id');
  assert.ok(parsedEnv.ISTINA_MASTER_KEY.startsWith('v1:'));
  assert.ok(parsedEnv.ISTINA_VAPID_PUBLIC_KEY.length > 20);
  assert.ok(parsedEnv.ISTINA_VAPID_PRIVATE_KEY.length > 20);

  const srv = await startTestServer({ env: parsedEnv });
  try {
    const loginRes = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: srv.baseUrl },
      body: JSON.stringify({
        email: 'boss@istinaspa.ru',
        password: 'SuperStrongPassword!2026',
        totpCode: generateTotpCode(out.totpSecret),
      }),
    });
    assert.equal(loginRes.status, 200);
  } finally {
    await srv.close();
  }
});

test('E2E Client Privacy & Logout: /api/client/logout, /api/client/privacy/export и /api/client/privacy/delete', async () => {
  const { env } = makeAdminEnv();
  const ring = createKeyRing({ masterKey: env.ISTINA_MASTER_KEY });
  const yandexOAuth = createYandexOAuth({ keyRing: ring, env });
  const srv = await startTestServer({ keyRing: ring, yandexOAuth, env });
  try {
    // Без сессии экспорт и удаление возвращают 401
    const unauthExport = await fetch(`${srv.baseUrl}/api/client/privacy/export`);
    assert.equal(unauthExport.status, 401);
    const unauthDel = await fetch(`${srv.baseUrl}/api/client/privacy/delete`, {
      method: 'POST',
      headers: { origin: srv.baseUrl },
    });
    assert.equal(unauthDel.status, 401);

    // Создаём клиента через store и выдаём ему клиентскую сессию
    const { client } = await srv.app.store.upsertClientByYandexId({
      yandexId: 'ya-privacy-test-1',
      fullName: 'Елена Тестова',
      email: 'elena@example.com',
      phone: '+79991112233',
    });
    await srv.app.store.saveClientOnboarding(client.id, {
      name: 'Елена',
      birthDate: '12.05',
      heightCm: 166,
      weightKg: 54,
    });
    const clientCookie = yandexOAuth.createClientSessionCookie(client.id).split(';')[0];

    // Экспорт данных клиента
    const expRes = await fetch(`${srv.baseUrl}/api/client/privacy/export`, {
      headers: { cookie: clientCookie },
    });
    assert.equal(expRes.status, 200);
    assert.match(expRes.headers.get('content-disposition') || '', /istina-my-data\.json/);
    const exported = await expRes.json();
    assert.equal(exported.profile.fullName, 'Елена');
    assert.equal(exported.profile.heightCm, 166);
    assert.equal(exported.profile.weightKg, 54);
    assert.equal(exported.profile.onboardingCompleted, true);

    // Выход из аккаунта сбрасывает и серверно отзывает клиентскую куку
    const logoutRes = await fetch(`${srv.baseUrl}/api/client/logout`, {
      method: 'POST',
      headers: { cookie: clientCookie, origin: srv.baseUrl },
    });
    assert.equal(logoutRes.status, 200);
    const setCookieLogout = logoutRes.headers.get('set-cookie') || '';
    assert.match(setCookieLogout, /istina_client_session=.*Max-Age=0/i);

    // Отозванная кука больше не принимается на чувствительных маршрутах (#80)
    const afterLogoutRes = await fetch(`${srv.baseUrl}/api/client/privacy/delete`, {
      method: 'POST',
      headers: { cookie: clientCookie, origin: srv.baseUrl },
    });
    assert.equal(afterLogoutRes.status, 401);

    // Повторный вход и удаление/анонимизация профиля
    const freshCookie = yandexOAuth.createClientSessionCookie(client.id, Date.now() + 1000).split(';')[0];
    const delRes = await fetch(`${srv.baseUrl}/api/client/privacy/delete`, {
      method: 'POST',
      headers: { cookie: freshCookie, origin: srv.baseUrl },
    });
    assert.equal(delRes.status, 200);
    const delData = await delRes.json();
    assert.equal(delData.ok, true);
    assert.equal(delData.found, true);
    const afterDel = await srv.app.store.getClientById(client.id);
    assert.equal(afterDel.fullName, 'Удалённый профиль');
    assert.equal(afterDel.email, null);
    assert.ok(afterDel.anonymizedAt);

    // /api/public/config возвращает реальный список услуг (пустой по умолчанию, не хардкод)
    const pubEmpty = await (await fetch(`${srv.baseUrl}/api/public/config`)).json();
    assert.deepEqual(pubEmpty.services, []);
    await srv.app.store.createService({ name: 'авторский массаж', durationMinutes: 90, priceRub: 6500 });
    const pubWithSvc = await (await fetch(`${srv.baseUrl}/api/public/config`)).json();
    assert.equal(pubWithSvc.services.length, 1);
    assert.equal(pubWithSvc.services[0].name, 'авторский массаж');
  } finally {
    await srv.close();
  }
});

test('E2E Audit Regression: модерация бонуса за отзыв, слияние райдера и заметок, валидация статуса записи и 152-ФЗ очистка', async () => {
  const { env, totpSecret } = makeAdminEnv();
  const ring = createKeyRing({ masterKey: env.ISTINA_MASTER_KEY });
  const yandexOAuth = createYandexOAuth({ keyRing: ring, env });
  const srv = await startTestServer({ keyRing: ring, yandexOAuth, env });
  try {
    const admin = await loginAdmin(srv.baseUrl, totpSecret);
    const { client } = await srv.app.store.upsertClientByYandexId({
      yandexId: 'ya-audit-reg-1',
      fullName: 'Ольга Аудит',
      phone: '+79994445566',
    });
    const clientCookie = yandexOAuth.createClientSessionCookie(client.id).split(';')[0];

    // 1. Сохранение ответов райдера и отдельной заметки массажисту не затирают друг друга
    const r1 = await fetch(`${srv.baseUrl}/api/client/rider`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: clientCookie, origin: srv.baseUrl },
      body: JSON.stringify({ answers: { intensity: 3, zones: ['спина'] } }),
    });
    assert.equal(r1.status, 200);

    const r2 = await fetch(`${srv.baseUrl}/api/client/rider`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: clientCookie, origin: srv.baseUrl },
      body: JSON.stringify({ masseurNotes: 'аккуратнее с левым плечом' }),
    });
    assert.equal(r2.status, 200);
    const r2Data = await r2.json();
    assert.deepEqual(r2Data.rider.answers, { intensity: 3, zones: ['спина'] });
    assert.equal(r2Data.rider.masseurNotes, 'аккуратнее с левым плечом');

    const r3 = await fetch(`${srv.baseUrl}/api/client/rider`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: clientCookie, origin: srv.baseUrl },
      body: JSON.stringify({ answers: { intensity: 4 } }),
    });
    assert.equal(r3.status, 200);
    const r3Data = await r3.json();
    assert.deepEqual(r3Data.rider.answers, { intensity: 4 });
    assert.equal(r3Data.rider.masseurNotes, 'аккуратнее с левым плечом');

    // 2. Модерация бонуса за отзыв работает (раньше падала с ReferenceError: adminSession)
    const claimRes = await fetch(`${srv.baseUrl}/api/client/review-bonus/claim`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: clientCookie, origin: srv.baseUrl },
      body: JSON.stringify({}),
    });
    assert.equal(claimRes.status, 200);

    const resolveRes = await fetch(`${srv.baseUrl}/api/istina/review-bonus/${client.id}/resolve`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: admin.cookies, 'x-istina-csrf': admin.csrfToken },
      body: JSON.stringify({ decision: 'approve' }),
    });
    assert.equal(resolveRes.status, 200);
    const resolved = await resolveRes.json();
    assert.equal(resolved.claim.status, 'approved');
    assert.equal(resolved.claim.resolvedBy, 'admin@istinaspa.ru');
    assert.equal(resolved.account.points, 1000);

    // При отключённой акции новая заявка отклоняется с 403
    const offRes = await fetch(`${srv.baseUrl}/api/istina/settings`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie: admin.cookies, 'x-istina-csrf': admin.csrfToken },
      body: JSON.stringify({ reviewBonusEnabled: false }),
    });
    assert.equal(offRes.status, 200);
    const { client: client2 } = await srv.app.store.upsertClientByYandexId({
      yandexId: 'ya-audit-reg-2',
      fullName: 'Ирина',
    });
    const c2Cookie = yandexOAuth.createClientSessionCookie(client2.id).split(';')[0];
    const blockedClaim = await fetch(`${srv.baseUrl}/api/client/review-bonus/claim`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: c2Cookie, origin: srv.baseUrl },
      body: JSON.stringify({}),
    });
    assert.equal(blockedClaim.status, 403);

    // 3. Некорректный статус записи возвращает 400
    const appt = await srv.app.store.createAppointment({
      clientId: client.id,
      startAt: '2026-12-26T10:00:00.000Z',
      endAt: '2026-12-26T11:00:00.000Z',
    });
    const badStatusRes = await fetch(`${srv.baseUrl}/api/istina/appointments/${appt.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie: admin.cookies, 'x-istina-csrf': admin.csrfToken },
      body: JSON.stringify({ status: 'hacked_status' }),
    });
    assert.equal(badStatusRes.status, 400);

    // 4. Админское удаление по 152-ФЗ чистит райдер и кэш клиента
    const adminDel = await fetch(`${srv.baseUrl}/api/istina/privacy/delete`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: admin.cookies, 'x-istina-csrf': admin.csrfToken },
      body: JSON.stringify({ phone: '+79994445566' }),
    });
    assert.equal(adminDel.status, 200);
    const dashAfter = await (await fetch(`${srv.baseUrl}/api/client/dashboard`, { headers: { cookie: clientCookie } })).json();
    assert.equal(dashAfter.rider, null);
    assert.equal(dashAfter.reviewBonus, null);
  } finally {
    await srv.close();
  }
});

test('E2E Certificate Issuance, Claim Preview & Certificate Onboarding Constructor', async () => {
  const { env, totpSecret } = makeAdminEnv({ APP_DOMAIN: 'istina.makark.ru' });
  const ring = createKeyRing({ masterKey: env.ISTINA_MASTER_KEY });
  const yandexOAuth = createYandexOAuth({ keyRing: ring, env });
  const srv = await startTestServer({ keyRing: ring, yandexOAuth, env });
  try {
    const admin = await loginAdmin(srv.baseUrl, totpSecret);
    const { client: existingClient } = await srv.app.store.upsertClientByYandexId({
      yandexId: 'ya-cert-existing',
      fullName: 'Мария Клиент',
    });
    const { client: giftClient } = await srv.app.store.upsertClientByYandexId({
      yandexId: 'ya-cert-gift',
      fullName: 'Анна Подарок',
    });
    const existingCookie = yandexOAuth.createClientSessionCookie(existingClient.id).split(';')[0];
    const giftCookie = yandexOAuth.createClientSessionCookie(giftClient.id).split(';')[0];

    // 1. Сохраняем конструктор онбординга сертификата в настройках админки
    const saveRes = await fetch(`${srv.baseUrl}/api/istina/settings`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie: admin.cookies, 'x-istina-csrf': admin.csrfToken },
      body: JSON.stringify({
        certificateOnboarding: {
          greetingTitle: 'с днём рождения!\nвам сертификат',
          greetingSubtitle: 'тёплый подарок от близкого человека',
          slides: [
            { id: 's1', title: 'что вас ждёт', body: 'авторский ритуал и чайная церемония в тишине' },
            { id: 's2', title: 'как записаться', body: 'нажмите кнопку ниже, и сертификат появится в кабинете' },
          ],
          ctaLabel: 'принять подарок',
        },
      }),
    });
    assert.equal(saveRes.status, 200);
    const savedCfg = await saveRes.json();
    assert.equal(savedCfg.settings.certificateOnboarding.slides.length, 2);
    assert.equal(savedCfg.settings.certificateOnboarding.ctaLabel, 'принять подарок');

    // 2. Прямая выдача сертификата существующему клиенту
    const directCertRes = await fetch(`${srv.baseUrl}/api/istina/certificates`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: admin.cookies, 'x-istina-csrf': admin.csrfToken },
      body: JSON.stringify({ clientId: existingClient.id, kind: 'deposit', amountRub: 7500 }),
    });
    assert.equal(directCertRes.status, 201);
    const directCert = await directCertRes.json();
    assert.equal(directCert.certificate.clientId, existingClient.id);
    const existingDash = await (
      await fetch(`${srv.baseUrl}/api/client/dashboard`, { headers: { cookie: existingCookie } })
    ).json();
    assert.equal(existingDash.certificate.amountRub, 7500);

    // 3. Выпуск подарочного сертификата по ссылке -> claimUrl ведёт на клиентский домен
    const giftCertRes = await fetch(`${srv.baseUrl}/api/istina/certificates`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: admin.cookies, 'x-istina-csrf': admin.csrfToken },
      body: JSON.stringify({ kind: 'service', serviceTitle: 'тайга и тёплые камни' }),
    });
    assert.equal(giftCertRes.status, 201);
    const giftCert = await giftCertRes.json();
    assert.ok(giftCert.claimUrl.startsWith('https://istina.makark.ru/claim?type=certificate&token='));
    const token = new URL(giftCert.claimUrl).searchParams.get('token');

    // 4. Публичный claim-preview отдаёт данные подарка и экраны онбординга без ПДн
    const prevRes = await fetch(`${srv.baseUrl}/api/public/claim-preview?type=certificate&token=${encodeURIComponent(token)}`);
    assert.equal(prevRes.status, 200);
    const prev = await prevRes.json();
    assert.equal(prev.claimed, false);
    assert.equal(prev.kind, 'service');
    assert.equal(prev.serviceTitle, 'тайга и тёплые камни');
    assert.equal(prev.onboarding.slides.length, 2);
    assert.equal(prev.onboarding.ctaLabel, 'принять подарок');

    // 5. Активация сертификата получателем
    const claimRes = await fetch(`${srv.baseUrl}/api/client/claim`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: giftCookie, origin: srv.baseUrl },
      body: JSON.stringify({ type: 'certificate', token }),
    });
    assert.equal(claimRes.status, 200);

    const prevAfter = await (
      await fetch(`${srv.baseUrl}/api/public/claim-preview?type=certificate&token=${encodeURIComponent(token)}`)
    ).json();
    assert.equal(prevAfter.claimed, true);

    const giftDash = await (
      await fetch(`${srv.baseUrl}/api/client/dashboard`, { headers: { cookie: giftCookie } })
    ).json();
    assert.equal(giftDash.certificate.serviceTitle, 'тайга и тёплые камни');
    assert.equal(giftDash.certificates.length, 1);

    // 6. Валидация: депозитный сертификат на 0 ₽ отклоняется
    const zeroRes = await fetch(`${srv.baseUrl}/api/istina/certificates`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: admin.cookies, 'x-istina-csrf': admin.csrfToken },
      body: JSON.stringify({ kind: 'deposit', amountRub: 0 }),
    });
    assert.equal(zeroRes.status, 400);

    // 7. Частичное и полное списание депозитного сертификата + скрытие погашенного из кабинета
    const partialRes = await fetch(`${srv.baseUrl}/api/istina/certificates/${directCert.certificate.id}/redeem`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: admin.cookies, 'x-istina-csrf': admin.csrfToken },
      body: JSON.stringify({ amountRub: 2500 }),
    });
    assert.equal(partialRes.status, 200);
    const partialBody = await partialRes.json();
    assert.equal(partialBody.spentRub, 2500);
    assert.equal(partialBody.certificate.balanceRub, 5000);
    assert.equal(partialBody.certificate.status, 'active');

    const fullRes = await fetch(`${srv.baseUrl}/api/istina/certificates/${directCert.certificate.id}/redeem`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: admin.cookies, 'x-istina-csrf': admin.csrfToken },
      body: JSON.stringify({ amountRub: 5000 }),
    });
    assert.equal(fullRes.status, 200);
    const fullBody = await fullRes.json();
    assert.equal(fullBody.certificate.balanceRub, 0);
    assert.equal(fullBody.certificate.status, 'used');

    const doubleRedeemRes = await fetch(`${srv.baseUrl}/api/istina/certificates/${directCert.certificate.id}/redeem`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: admin.cookies, 'x-istina-csrf': admin.csrfToken },
      body: JSON.stringify({ amountRub: 100 }),
    });
    assert.equal(doubleRedeemRes.status, 409);

    const existingDashAfter = await (
      await fetch(`${srv.baseUrl}/api/client/dashboard`, { headers: { cookie: existingCookie } })
    ).json();
    assert.equal(existingDashAfter.certificate, null);
    assert.equal(existingDashAfter.certificates.length, 0);

    // 8. Погашение сертификата на услугу и удаление
    const svcRedeemRes = await fetch(`${srv.baseUrl}/api/istina/certificates/${giftCert.certificate.id}/redeem`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: admin.cookies, 'x-istina-csrf': admin.csrfToken },
      body: JSON.stringify({}),
    });
    assert.equal(svcRedeemRes.status, 200);
    const giftDashAfter = await (
      await fetch(`${srv.baseUrl}/api/client/dashboard`, { headers: { cookie: giftCookie } })
    ).json();
    assert.equal(giftDashAfter.certificate, null);

    const delRes = await fetch(`${srv.baseUrl}/api/istina/certificates/${giftCert.certificate.id}`, {
      method: 'DELETE',
      headers: { cookie: admin.cookies, 'x-istina-csrf': admin.csrfToken },
    });
    assert.equal(delRes.status, 200);
  } finally {
    await srv.close();
  }
});

test('E2E Admin Riders: GET /api/istina/riders отдаёт настоящее fullName, phoneLast4 и скрывает удалённых', async () => {
  const { env, totpSecret } = makeAdminEnv();
  const ring = createKeyRing({ masterKey: env.ISTINA_MASTER_KEY });
  const yandexOAuth = createYandexOAuth({ keyRing: ring, env });
  const srv = await startTestServer({ keyRing: ring, yandexOAuth, env });
  try {
    const admin = await loginAdmin(srv.baseUrl, totpSecret);
    const c1 = await srv.app.store.createClient({ fullName: 'Алина Смирнова', phone: '+7 (999) 123-48-21' });
    const c2 = await srv.app.store.createClient({ fullName: 'Удаляемый Гость', phone: '+7 (999) 555-77-99' });

    const c1Cookie = yandexOAuth.createClientSessionCookie(c1.id).split(';')[0];
    const c2Cookie = yandexOAuth.createClientSessionCookie(c2.id).split(';')[0];

    const r1 = await fetch(`${srv.baseUrl}/api/client/rider`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: c1Cookie, origin: srv.baseUrl },
      body: JSON.stringify({
        answers: { pressure: 'умеренная', zones: ['шея и плечи', 'спина'], silence: 'silence' },
        masseurNotes: 'бережно в шее',
      }),
    });
    assert.equal(r1.status, 200);

    const r2 = await fetch(`${srv.baseUrl}/api/client/rider`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: c2Cookie, origin: srv.baseUrl },
      body: JSON.stringify({ answers: { pressure: 'глубокая' } }),
    });
    assert.equal(r2.status, 200);

    await srv.app.store.anonymizeClientById(c2.id);

    const res = await fetch(`${srv.baseUrl}/api/istina/riders`, {
      headers: { cookie: admin.cookies },
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.riders.length, 1);
    assert.equal(data.riders[0].clientId, c1.id);
    assert.equal(data.riders[0].clientName, 'Алина Смирнова');
    assert.equal(data.riders[0].phoneLast4, '4821');
    assert.equal(data.riders[0].masseurNotes, 'бережно в шее');
  } finally {
    await srv.close();
  }
});
