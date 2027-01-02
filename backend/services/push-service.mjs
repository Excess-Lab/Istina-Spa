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

export function createPushService({ keyRing, env = process.env, senderFn = null, pool = null } = {}) {
  let publicKey = String(env.ISTINA_VAPID_PUBLIC_KEY || '').trim();
  let privateKey = String(env.ISTINA_VAPID_PRIVATE_KEY || '').trim();
  const subject = String(env.ISTINA_VAPID_SUBJECT || 'mailto:admin@istina.makark.ru').trim();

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

  // Хранилище подписок (кеш в памяти + write-through в PostgreSQL при наличии pool)
  const subscriptions = new Map(); // hash -> { id, clientId, audience, endpointHash, subEnc, userAgent, createdAt }
  const campaigns = [];
  let seqSub = 1;
  let seqCamp = 1;

  function pgExec(sql, params = []) {
    if (!pool) return;
    pool.query(sql, params).catch((err) => {
      console.error('[push-service] PostgreSQL write failed:', err?.message || err);
    });
  }

  async function hydrateFromPostgres() {
    if (!pool) return;
    try {
      await pool.query("ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS audience TEXT NOT NULL DEFAULT 'client'").catch(() => {});
      const subsRes = await pool.query('SELECT * FROM push_subscriptions ORDER BY id ASC');
      subscriptions.clear();
      for (const r of subsRes.rows) {
        const id = Number(r.id);
        if (id >= seqSub) seqSub = id + 1;
        subscriptions.set(r.endpoint_hash, {
          id,
          clientId: r.client_id ? Number(r.client_id) : null,
          audience: r.audience === 'admin' ? 'admin' : 'client',
          endpointHash: r.endpoint_hash,
          subEnc: r.subscription_enc,
          userAgent: r.user_agent || '',
          createdAt: new Date(r.created_at).toISOString(),
          updatedAt: new Date(r.updated_at).toISOString(),
        });
      }
      const campRes = await pool.query('SELECT * FROM push_campaigns ORDER BY id DESC LIMIT 200');
      campaigns.length = 0;
      for (const r of campRes.rows.reverse()) {
        const id = Number(r.id);
        if (id >= seqCamp) seqCamp = id + 1;
        campaigns.push({
          id,
          title: r.title,
          body: r.body,
          url: r.target_url || '/',
          tag: r.tag || 'istina-news',
          targeted: Number(r.targeted_count || 0),
          sent: Number(r.sent_count || 0),
          failed: Number(r.failed_count || 0),
          removed: Number(r.removed_count || 0),
          dryRun: false,
          createdAt: new Date(r.created_at).toISOString(),
        });
      }
    } catch (err) {
      console.error('[push-service] PostgreSQL hydrate failed:', err?.message || err);
    }
  }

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

  const TRUSTED_PUSH_HOSTS = [
    'fcm.googleapis.com',
    'android.googleapis.com',
    'web.push.apple.com',
    'updates.push.services.mozilla.com',
    'push.services.mozilla.com',
    'notify.windows.com',
    'wns.windows.com',
    'push.api.opera.com',
    'push.yandex.ru',
  ];
  const MAX_SUBSCRIPTIONS = 5000;

  function isAllowedPushEndpoint(rawEndpoint) {
    let parsed;
    try {
      parsed = new URL(rawEndpoint);
    } catch {
      return false;
    }
    const isProd = (env.NODE_ENV || process.env.NODE_ENV) === 'production';
    const host = parsed.hostname.toLowerCase();
    const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '::1';
    if (isProd) {
      if (parsed.protocol !== 'https:' || isLocal) return false;
      return TRUSTED_PUSH_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
    }
    if (parsed.protocol === 'https:') return true;
    return parsed.protocol === 'http:' && isLocal;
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
    if (!isAllowedPushEndpoint(endpoint)) {
      const err = new Error('Недопустимый endpoint push-подписки.');
      err.statusCode = 400;
      throw err;
    }

    const hash = endpointHash(endpoint);
    const existing = subscriptions.get(hash);
    if (!existing && subscriptions.size >= MAX_SUBSCRIPTIONS) {
      const oldestKey = subscriptions.keys().next().value;
      if (oldestKey) subscriptions.delete(oldestKey);
    }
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
    pgExec(
      `INSERT INTO push_subscriptions (client_id, audience, endpoint_hash, subscription_enc, user_agent, updated_at)
       VALUES ($1, $2, $3, $4, $5, NOW())
       ON CONFLICT (endpoint_hash) DO UPDATE
       SET client_id = COALESCE(EXCLUDED.client_id, push_subscriptions.client_id),
           audience = EXCLUDED.audience,
           subscription_enc = EXCLUDED.subscription_enc,
           user_agent = EXCLUDED.user_agent,
           updated_at = NOW()`,
      [record.clientId, record.audience, record.endpointHash, record.subEnc, record.userAgent],
    );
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
    pgExec('DELETE FROM push_subscriptions WHERE endpoint_hash = $1', [hash]);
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
    if (!/^\/(?![/\\])/.test(cleanUrl)) {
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
              pgExec('DELETE FROM push_subscriptions WHERE endpoint_hash = $1', [rec.endpointHash]);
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
    if (!dryRun) {
      pgExec(
        `INSERT INTO push_campaigns (title, body, target_url, tag, targeted_count, sent_count, failed_count, removed_count)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [campaign.title, campaign.body, campaign.url, campaign.tag, campaign.targeted, campaign.sent, campaign.failed, campaign.removed],
      );
    }
    return campaign;
  }

  function removeByClientId(clientId) {
    const cid = Number(clientId);
    if (!Number.isFinite(cid) || cid <= 0) return 0;
    let removed = 0;
    for (const [hash, rec] of subscriptions.entries()) {
      if (rec.clientId === cid) {
        subscriptions.delete(hash);
        removed += 1;
      }
    }
    pgExec('DELETE FROM push_subscriptions WHERE client_id = $1', [cid]);
    return removed;
  }

  return Object.freeze({
    hydrateFromPostgres,
    getStatus,
    subscribe,
    unsubscribe,
    removeByClientId,
    listSubscribersMeta,
    listCampaigns,
    sendCampaign,
  });
}
