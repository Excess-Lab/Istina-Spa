/*
  Сервис Web Push (VAPID / RFC 8291) для Istina-Spa.
  - Подписки гостей шифруются через keyRing (domain: 'push').
  - Рассылка из конструктора админки с автоматической очисткой протухших подписок (404/410).
  - В dev без ключей в .env генерирует временную VAPID-пару (с флагом ephemeral: true).
*/
import { createHash } from 'node:crypto';
import * as webpushModule from 'web-push';
import { decryptField, encryptField } from '../crypto/index.mjs';

const webpush = webpushModule.default || webpushModule;

function endpointHash(endpoint) {
  return createHash('sha256').update(String(endpoint || '').trim()).digest('hex');
}

export function createPushService({ keyRing, env = process.env, senderFn = null } = {}) {
  let publicKey = String(env.ISTINA_VAPID_PUBLIC_KEY || '').trim();
  let privateKey = String(env.ISTINA_VAPID_PRIVATE_KEY || '').trim();
  const subject = String(env.ISTINA_VAPID_SUBJECT || 'mailto:admin@istina.nevarliki.ru').trim();

  let configured = Boolean(publicKey && privateKey);
  let ephemeral = false;

  if (!configured) {
    const generated = webpush.generateVAPIDKeys();
    publicKey = generated.publicKey;
    privateKey = generated.privateKey;
    ephemeral = true;
  }

  try {
    webpush.setVapidDetails(subject, publicKey, privateKey);
  } catch {
    configured = false;
  }

  // Хранилище подписок (в памяти; endpoint и ключи шифруются)
  const subscriptions = new Map(); // hash -> { id, clientId, endpointHash, subEnc, userAgent, createdAt }
  const campaigns = [];
  let seqSub = 1;
  let seqCamp = 1;

  function encryptSub(sub) {
    const raw = JSON.stringify(sub);
    if (!keyRing) return raw;
    return encryptField(keyRing, raw, { aad: 'push:subscription:v1' });
  }

  function decryptSub(enc) {
    if (!keyRing) return JSON.parse(enc);
    return JSON.parse(decryptField(keyRing, enc, { aad: 'push:subscription:v1' }));
  }

  function getStatus() {
    const all = Array.from(subscriptions.values());
    return {
      configured,
      ephemeral,
      publicKey,
      subject,
      subscribersCount: all.filter((s) => s.audience !== 'admin').length,
      adminSubscribersCount: all.filter((s) => s.audience === 'admin').length,
      campaignsCount: campaigns.length,
    };
  }

  function subscribe({ clientId = null, audience = 'client', subscription, userAgent = '' } = {}) {
    const endpoint = String(subscription?.endpoint || '').trim();
    const p256dh = String(subscription?.keys?.p256dh || '').trim();
    const auth = String(subscription?.keys?.auth || '').trim();
    if (!endpoint || !p256dh || !auth) {
      const err = new Error('Некорректная push-подписка (требуются endpoint, p256dh, auth).');
      err.statusCode = 400;
      throw err;
    }
    if (!/^https:\/\//i.test(endpoint) && !/^http:\/\/(localhost|127\.0\.0\.1)/i.test(endpoint)) {
      const err = new Error('Endpoint push-подписки должен использовать HTTPS.');
      err.statusCode = 400;
      throw err;
    }

    const hash = endpointHash(endpoint);
    const existing = subscriptions.get(hash);
    const normalized = { endpoint, keys: { p256dh, auth } };
    const safeAudience = audience === 'admin' ? 'admin' : 'client';
    const record = {
      id: existing ? existing.id : seqSub++,
      clientId: clientId ? Number(clientId) : existing?.clientId || null,
      audience: safeAudience,
      endpointHash: hash,
      subEnc: encryptSub(normalized),
      userAgent: String(userAgent || '').slice(0, 180),
      createdAt: existing ? existing.createdAt : new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    subscriptions.set(hash, record);
    return {
      id: record.id,
      clientId: record.clientId,
      subscribersCount: subscriptions.size,
      createdAt: record.createdAt,
    };
  }

  function unsubscribe(endpoint) {
    const hash = endpointHash(endpoint);
    const existed = subscriptions.delete(hash);
    return { removed: existed, subscribersCount: subscriptions.size };
  }

  function listSubscribersMeta() {
    return Array.from(subscriptions.values()).map((s) => ({
      id: s.id,
      clientId: s.clientId,
      userAgent: s.userAgent,
      createdAt: s.createdAt,
    }));
  }

  function listCampaigns() {
    return [...campaigns].reverse();
  }

  async function sendCampaign(
    { title, body, url = '/', tag = 'istina-news', clientIds = null, audience = 'client' } = {},
    { dryRun = false } = {},
  ) {
    const cleanTitle = String(title || '').trim().slice(0, 80);
    const cleanBody = String(body || '').trim().slice(0, 220);
    const cleanUrl = String(url || '/').trim();
    if (!cleanTitle || !cleanBody) {
      const err = new Error('Укажите заголовок и текст уведомления.');
      err.statusCode = 400;
      throw err;
    }
    if (!cleanUrl.startsWith('/') || cleanUrl.startsWith('//')) {
      const err = new Error('Ссылка перехода должна быть относительной (например /).');
      err.statusCode = 400;
      throw err;
    }

    const filterIds = Array.isArray(clientIds) && clientIds.length
      ? new Set(clientIds.map(Number))
      : null;

    const targetAudience = audience === 'admin' ? 'admin' : 'client';
    const targets = Array.from(subscriptions.values()).filter(
      (s) =>
        (s.audience || 'client') === targetAudience &&
        (!filterIds || (s.clientId && filterIds.has(s.clientId))),
    );

    const payload = JSON.stringify({
      title: cleanTitle,
      body: cleanBody,
      url: cleanUrl,
      tag: String(tag || 'istina-news').slice(0, 48),
      icon: '/assets/logo-istina.svg',
      timestamp: Date.now(),
    });

    let sent = 0;
    let failed = 0;
    let removed = 0;

    if (!dryRun) {
      const deliver =
        senderFn ||
        ((sub, data) =>
          webpush.sendNotification(sub, data, {
            TTL: 60 * 60 * 12,
            vapidDetails: { subject, publicKey, privateKey },
          }));

      await Promise.all(
        targets.map(async (rec) => {
          try {
            const sub = decryptSub(rec.subEnc);
            await deliver(sub, payload);
            sent += 1;
          } catch (err) {
            failed += 1;
            const status = Number(err?.statusCode || err?.status || 0);
            if (status === 404 || status === 410) {
              subscriptions.delete(rec.endpointHash);
              removed += 1;
            }
          }
        }),
      );
    }

    const campaign = {
      id: seqCamp++,
      title: cleanTitle,
      body: cleanBody,
      url: cleanUrl,
      tag: String(tag || 'istina-news').slice(0, 48),
      targeted: targets.length,
      sent,
      failed,
      removed,
      dryRun: Boolean(dryRun),
      createdAt: new Date().toISOString(),
    };
    campaigns.push(campaign);
    return campaign;
  }

  return Object.freeze({
    getStatus,
    subscribe,
    unsubscribe,
    listSubscribersMeta,
    listCampaigns,
    sendCampaign,
  });
}
