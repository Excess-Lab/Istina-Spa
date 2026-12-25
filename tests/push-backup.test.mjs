/*
  Unit-тесты для Web Push (VAPID) и зашифрованных VK-бэкапов Istina-Spa.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { createApp } from '../backend/server.mjs';
import { decryptField, generateMasterKey, generateTotpCode, generateTotpSecret, hashPassword } from '../backend/crypto/index.mjs';

async function startServer(app) {
  const server = app.createHttpServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

function extractCookies(setCookieHeaders) {
  const arr = Array.isArray(setCookieHeaders) ? setCookieHeaders : [setCookieHeaders].filter(Boolean);
  const jar = {};
  for (const raw of arr) {
    const [pair] = String(raw).split(';');
    const idx = pair.indexOf('=');
    if (idx > 0) jar[pair.slice(0, idx).trim()] = pair.slice(idx + 1).trim();
  }
  return jar;
}

function formatCookieHeader(jar) {
  return Object.entries(jar)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

async function loginAdmin(baseUrl, email, password, totpSecret) {
  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password, totpCode: generateTotpCode(totpSecret) }),
  });
  assert.equal(loginRes.status, 200);
  const jar = extractCookies(loginRes.headers.getSetCookie());
  return { cookie: formatCookieHeader(jar), csrf: jar.istina_admin_csrf || jar.istina_csrf };
}

test('Web Push: публичный ключ, подписка, рассылка и автоудаление 410-подписки', async () => {
  const totpSecret = generateTotpSecret();
  const passwordHash = hashPassword('PushPass123!');
  const delivered = [];

  const app = createApp({
    env: {
      NODE_ENV: 'test',
      ISTINA_MASTER_KEY: `v1:${generateMasterKey()}`,
      ISTINA_ADMIN_MFA_REQUIRED: 'true',
      ISTINA_ADMIN_USERS: JSON.stringify([
        { email: 'owner@istina.local', role: 'admin', passwordHash, totpSecret },
      ]),
    },
    pushSenderFn: async (sub, payload) => {
      if (sub.endpoint.includes('expired')) {
        const err = new Error('Gone');
        err.statusCode = 410;
        throw err;
      }
      delivered.push({ endpoint: sub.endpoint, payload: JSON.parse(payload) });
    },
  });

  const { server, baseUrl } = await startServer(app);
  try {
    // 1. Публичный VAPID-ключ
    const keyRes = await fetch(`${baseUrl}/api/public/push-key`);
    assert.equal(keyRes.status, 200);
    const keyJson = await keyRes.json();
    assert.ok(keyJson.publicKey.length > 20);

    // 2. Подписка двух клиентов (один живой, один протухший)
    const sub1 = await fetch(`${baseUrl}/api/client/push/subscribe`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        subscription: {
          endpoint: 'https://push.example.test/ok-1',
          keys: { p256dh: 'key_p256dh_1', auth: 'key_auth_1' },
        },
      }),
    });
    assert.equal(sub1.status, 201);

    const sub2 = await fetch(`${baseUrl}/api/client/push/subscribe`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        subscription: {
          endpoint: 'https://push.example.test/expired-2',
          keys: { p256dh: 'key_p256dh_2', auth: 'key_auth_2' },
        },
      }),
    });
    assert.equal(sub2.status, 201);

    // 3. Вход в админку и рассылка
    const { cookie, csrf } = await loginAdmin(baseUrl, 'owner@istina.local', 'PushPass123!', totpSecret);

    // Проверка защиты от внешней ссылки
    const badUrlRes = await fetch(`${baseUrl}/api/istina/push/send`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie, 'x-istina-csrf': csrf },
      body: JSON.stringify({ title: 'тест', body: 'текст', url: '//evil.com' }),
    });
    assert.equal(badUrlRes.status, 400);

    const sendRes = await fetch(`${baseUrl}/api/istina/push/send`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie, 'x-istina-csrf': csrf },
      body: JSON.stringify({ title: 'окно на массаж', body: 'сегодня в 18:00', url: '/' }),
    });
    assert.equal(sendRes.status, 201);
    const { campaign } = await sendRes.json();
    assert.equal(campaign.targeted, 2);
    assert.equal(campaign.sent, 1);
    assert.equal(campaign.failed, 1);
    assert.equal(campaign.removed, 1);
    assert.equal(delivered.length, 1);
    assert.equal(delivered[0].payload.title, 'окно на массаж');

    // 4. Протухшая подписка удалена, осталась 1
    const statusRes = await fetch(`${baseUrl}/api/istina/push`, { headers: { cookie } });
    const statusJson = await statusRes.json();
    assert.equal(statusJson.status.subscribersCount, 1);
    assert.equal(statusJson.campaigns.length, 1);
  } finally {
    server.close();
  }
});

test('VK-бэкапы: шифрованный архив (gzip + AES-256-GCM) и 4-шаговая отправка в VK API', async () => {
  const totpSecret = generateTotpSecret();
  const passwordHash = hashPassword('BackupPass123!');
  const vkCalls = [];

  const mockVkFetch = async (url, opts) => {
    const strUrl = String(url);
    vkCalls.push(strUrl);
    if (strUrl.includes('docs.getMessagesUploadServer')) {
      return new Response(JSON.stringify({ response: { upload_url: 'https://pu.vk.test/upload' } }), {
        status: 200,
      });
    }
    if (strUrl === 'https://pu.vk.test/upload') {
      assert.equal(opts.method, 'POST');
      return new Response(JSON.stringify({ file: 'vk_uploaded_file_token' }), { status: 200 });
    }
    if (strUrl.includes('docs.save')) {
      return new Response(JSON.stringify({ response: { doc: { owner_id: -12345, id: 98765 } } }), {
        status: 200,
      });
    }
    if (strUrl.includes('messages.send')) {
      const bodyStr = String(opts.body);
      assert.ok(bodyStr.includes('doc-12345_98765'));
      return new Response(JSON.stringify({ response: 555 }), { status: 200 });
    }
    throw new Error(`Unexpected URL: ${strUrl}`);
  };

  const app = createApp({
    env: {
      NODE_ENV: 'test',
      ISTINA_MASTER_KEY: `v1:${generateMasterKey()}`,
      ISTINA_ADMIN_MFA_REQUIRED: 'true',
      ISTINA_VK_BACKUP_TOKEN: 'vk_test_token',
      ISTINA_VK_BACKUP_PEER_ID: '2000000001',
      ISTINA_ADMIN_USERS: JSON.stringify([
        { email: 'owner@istina.local', role: 'admin', passwordHash, totpSecret },
      ]),
    },
    vkFetchFn: mockVkFetch,
  });

  const { server, baseUrl } = await startServer(app);
  try {
    const { cookie, csrf } = await loginAdmin(baseUrl, 'owner@istina.local', 'BackupPass123!', totpSecret);

    // 1. Локальное скачивание зашифрованного архива и проверка расшифровки
    const dlRes = await fetch(`${baseUrl}/api/istina/backups/download`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie, 'x-istina-csrf': csrf },
      body: JSON.stringify({}),
    });
    assert.equal(dlRes.status, 201);
    const dlJson = await dlRes.json();
    assert.match(dlJson.filename, /^istina-backup-.*\.enc\.json$/);
    const envelope = JSON.parse(dlJson.content);
    assert.equal(envelope.algorithm, 'aes-256-gcm+gzip');
    const decryptedB64 = decryptField(app.keyRing, envelope.payload, {
      aad: 'istina:backup:v1',
    });
    const parsedSnapshot = JSON.parse(gunzipSync(Buffer.from(decryptedB64, 'base64')).toString('utf8'));
    assert.equal(parsedSnapshot.schema, 'istina-spa-backup-v1');
    assert.ok(parsedSnapshot.data.settings);

    // 2. Отправка бэкапа в VK
    const vkRes = await fetch(`${baseUrl}/api/istina/backups/vk`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie, 'x-istina-csrf': csrf },
      body: JSON.stringify({}),
    });
    assert.equal(vkRes.status, 201);
    const vkJson = await vkRes.json();
    assert.equal(vkJson.record.status, 'ok');
    assert.equal(vkJson.record.vkAttachment, 'doc-12345_98765');
    assert.equal(vkCalls.length, 4);

    // 3. Журнал бэкапов содержит оба запуска + статус автопланировщика
    const listRes = await fetch(`${baseUrl}/api/istina/backups`, { headers: { cookie } });
    const listJson = await listRes.json();
    assert.equal(listJson.status.vkConfigured, true);
    assert.equal(listJson.status.autoEnabled, true);
    assert.equal(listJson.status.intervalHours, 24);
    assert.ok(listJson.status.nextRunAt);
    assert.equal(listJson.runs.length, 2);

    // 4. Автопланировщик не дублирует свежий бэкап, но сам отправляет через 24 часа
    const skipRes = await app.vkBackupService.runScheduledCheckIfDue(Date.now() + 60 * 1000);
    assert.equal(skipRes.triggered, false);
    assert.equal(skipRes.reason, 'not_due');

    const dueRes = await app.vkBackupService.runScheduledCheckIfDue(Date.now() + 25 * 3600 * 1000);
    assert.equal(dueRes.triggered, true);
    assert.equal(dueRes.record.actorEmail, 'scheduler@auto');
    assert.equal(dueRes.record.status, 'ok');
    assert.equal(vkCalls.length, 8);
  } finally {
    server.close();
  }
});
