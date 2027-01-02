/*
  HTTP-сервер backend Istina-Spa (Node.js ESM, без внешних фреймворков).

  Объединяет:
  - перенесённый контур входа админки (/api/auth/*) с scrypt, TOTP, Passkeys,
    подписанной httpOnly-сессией и rate-limit;
  - защищённые маршруты админки (/api/istina/*) с CSRF, RBAC и аудит-логом;
  - проверку здоровья (/api/health).
*/
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { createReadStream, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeBlindIndex, createKeyRingFromEnv } from './crypto/index.mjs';
import { createAdminAuth } from './auth/admin-auth.mjs';
import { createPasskeyChallengeStore, resolveRelyingParty } from './auth/passkeys.mjs';
import {
  SUPPORTED_PUBKEY_PARAMS,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from './auth/webauthn.mjs';
import { createRateLimiter } from './auth/rate-limit.mjs';
import { createYandexOAuth } from './auth/yandex-oauth.mjs';
import { createMemoryStore } from './store/memory-store.mjs';
import { createPostgresStore } from './store/postgres-store.mjs';
import { createMvpExtension } from './store/mvp-extension.mjs';
import { createPushService } from './services/push-service.mjs';
import { createVkBackupService } from './services/vk-backup-service.mjs';

const MAX_BODY_BYTES = 256 * 1024;
const MAX_VIDEO_BYTES = 25 * 1024 * 1024;
const MASTER_UPLOADS_DIR = join(process.cwd(), 'uploads', 'masters');
const SAFE_UPLOAD_FILE_RE = /^[a-zA-Z0-9._-]+$/;
const VIDEO_MIME_TO_EXT = {
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
};

async function readBinaryBody(req, maxBytes = MAX_VIDEO_BYTES) {
  let total = 0;
  const chunks = [];
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      throw Object.assign(new Error('Видео превышает лимит 25 МБ.'), { statusCode: 413 });
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    'x-content-type-options': 'nosniff',
    'cache-control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

async function readJsonBody(req) {
  let total = 0;
  const chunks = [];
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) {
      throw Object.assign(new Error('Request body is too large.'), { statusCode: 413 });
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw Object.assign(new Error('Invalid JSON body.'), { statusCode: 400 });
  }
}

function isTrustedProxyAddress(remoteAddr) {
  const addr = String(remoteAddr || '').trim();
  return (
    addr === '127.0.0.1' ||
    addr === '::1' ||
    addr === '::ffff:127.0.0.1' ||
    addr.startsWith('172.') ||
    addr.startsWith('::ffff:172.') ||
    addr.startsWith('10.') ||
    addr.startsWith('::ffff:10.')
  );
}

function getClientIp(req) {
  const remote = String(req.socket?.remoteAddress || 'unknown').trim();
  // Доверяем x-real-ip только от локального/Docker Nginx-прокси; X-Forwarded-For[0] не берём (спуфинг).
  if (isTrustedProxyAddress(remote)) {
    const realIp = String(req.headers['x-real-ip'] || '').trim();
    if (realIp) return realIp;
  }
  return remote;
}

function isSameOriginRequest(req, { requireHeaders = false } = {}) {
  const secFetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  if (secFetchSite && !['same-origin', 'none'].includes(secFetchSite)) {
    return false;
  }
  const trustedProxy = isTrustedProxyAddress(req.socket?.remoteAddress);
  const rawHost = trustedProxy
    ? req.headers['x-forwarded-host'] || req.headers.host || ''
    : req.headers.host || '';
  const host = String(rawHost).trim().toLowerCase();
  const origin = String(req.headers.origin || '').trim();
  if (origin) {
    if (!host) return false;
    try {
      return new URL(origin).host.toLowerCase() === host;
    } catch {
      return false;
    }
  }
  const referer = String(req.headers.referer || '').trim();
  if (referer) {
    if (!host) return false;
    try {
      return new URL(referer).host.toLowerCase() === host;
    } catch {
      return false;
    }
  }
  if (secFetchSite === 'same-origin') return true;
  return !requireHeaders;
}

const BIRTH_DATE_RE = /^(0[1-9]|[12]\d|3[01])\.(0[1-9]|1[0-2])$/;

export function createApp({
  keyRing,
  store,
  adminAuth,
  passkeyChallenges,
  loginLimiter,
  yandexOAuth: providedYandexOAuth,
  pushSenderFn = null,
  vkFetchFn = null,
  env = process.env,
} = {}) {
  const ring = keyRing || createKeyRingFromEnv(env);
  const dataStore =
    store ||
    (env.DATABASE_URL
      ? createPostgresStore({ keyRing: ring, connectionString: env.DATABASE_URL })
      : createMemoryStore({ keyRing: ring }));
  const pgPool = typeof dataStore.getPool === 'function' ? dataStore.getPool() : null;
  const auth = adminAuth || createAdminAuth({ keyRing: ring, env, pool: pgPool });
  try {
    auth.loadConfiguredUsers();
  } catch (err) {
    console.error('[admin-auth] Конфигурация админов неверна, вход вернёт 500:', err.message);
  }
  if (typeof auth.hydrateRevokedSessions === 'function') {
    auth.hydrateRevokedSessions().catch(() => {});
  }
  const isProd = String(env.NODE_ENV || '').toLowerCase() === 'production';
  const challenges = passkeyChallenges || createPasskeyChallengeStore({ isProduction: isProd });
  const limiter = loginLimiter || createRateLimiter({ maxAttempts: 10, windowMs: 15 * 60 * 1000 });
  const oauthLimiter = createRateLimiter({ maxAttempts: 30, windowMs: 15 * 60 * 1000 });
  const hintLimiter = createRateLimiter({ maxAttempts: 10, windowMs: 15 * 60 * 1000 });
  const claimLimiter = createRateLimiter({ maxAttempts: 20, windowMs: 15 * 60 * 1000 });
  const clientMutationLimiter = createRateLimiter({ maxAttempts: 60, windowMs: 15 * 60 * 1000 });
  const yandexOAuth = providedYandexOAuth || createYandexOAuth({ keyRing: ring, env });
  const mvp = createMvpExtension({ keyRing: ring, pool: pgPool });
  const mvpHydratePromise = pgPool
    ? mvp.hydrateFromPostgres().catch((err) => {
        console.error('[istina-spa] mvp hydrate failed:', err?.message || err);
      })
    : Promise.resolve();
  const SITE_UPLOADS_DIR = join(process.cwd(), 'uploads/site');
  const ICON_MIME_TO_EXT = Object.freeze({
    'image/png': 'png',
    'image/webp': 'webp',
    'image/x-icon': 'ico',
    'image/vnd.microsoft.icon': 'ico',
  });
  const MAX_ICON_BYTES = 2 * 1024 * 1024;
  function isValidVideoMagic(buf, ext) {
    if (!buf || buf.length < 12) return false;
    if (ext === 'webm') return buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
    return buf.subarray(4, 8).toString('ascii') === 'ftyp';
  }
  function isValidIconMagic(buf, ext) {
    if (!buf || buf.length < 4) return false;
    if (ext === 'png') return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    if (ext === 'webp') return buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP';
    if (ext === 'ico') return buf[0] === 0x00 && buf[1] === 0x00 && buf[2] === 0x01 && buf[3] === 0x00;
    return false;
  }
  function resolveClientOrigin() {
    const appDomain = String(env.APP_DOMAIN || '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    if (appDomain) return `https://${appDomain}`;
    const yandexRedirect = String(env.ISTINA_YANDEX_REDIRECT_URI || '').trim();
    if (yandexRedirect) {
      try {
        return new URL(yandexRedirect).origin;
      } catch {
        // ignore invalid redirect uri
      }
    }
    return isProd ? 'https://istina.makark.ru' : '';
  }

  const pushService = createPushService({ keyRing: ring, env, senderFn: pushSenderFn, pool: pgPool });
  const pushHydratePromise = pgPool
    ? pushService.hydrateFromPostgres().catch((err) => {
        console.error('[istina-spa] push hydrate failed:', err?.message || err);
      })
    : Promise.resolve();
  const vkBackupService = createVkBackupService({
    keyRing: ring,
    env,
    fetchFn: vkFetchFn,
    pool: pgPool,
    collectSnapshot: async () => ({
      clients: await dataStore.searchClients({ query: '' }),
      services: await dataStore.listServices(),
      appointments: await dataStore.listAppointments(),
      settings: mvp.getSettings(),
      masters: mvp.listMasters(),
      hints: mvp.listGiftHints(),
      subscriptions: mvp.listSubscriptions(),
      certificates: mvp.listCertificates(),
      loyalty: mvp.listLoyaltyAccounts(),
      ratings: mvp.listVisitRatings(),
      inventory: mvp.listInventory(),
      pushCampaigns: pushService.listCampaigns(),
    }),
  });
  const vkHydratePromise = pgPool
    ? vkBackupService.hydrateFromPostgres().catch((err) => {
        console.error('[istina-spa] vk-backup hydrate failed:', err?.message || err);
      })
    : Promise.resolve();
  const readyPromise = Promise.all([mvpHydratePromise, pushHydratePromise, vkHydratePromise]);

  async function handleRequest(req, res) {
    const requestId = randomUUID();
    const url = new URL(req.url || '/', 'http://localhost');
    const path = url.pathname;
    const method = String(req.method || 'GET').toUpperCase();
    const ip = getClientIp(req);
    const userAgent = String(req.headers['user-agent'] || '');

    async function safeWriteAuditLog(entry) {
      try {
        await dataStore.writeAuditLog(entry);
      } catch (err) {
        console.error('[istina-spa] audit log failed:', requestId, err);
      }
    }

    try {
      if (method === 'GET' && path === '/api/health') {
        return sendJson(res, 200, { ok: true, service: 'istina-spa-backend', kid: ring.currentKid });
      }

      if (method === 'GET' && path === '/api/public/config') {
        const settings = mvp.getSettings();
        const services = await dataStore.listServices();
        return sendJson(res, 200, {
          ...settings,
          masters: mvp.listMasters().filter((m) => m.isActive),
          services,
        });
      }

      if (method === 'GET' && path === '/api/public/claim-preview') {
        const rate = claimLimiter.consume(`claim-preview:${ip}`);
        if (!rate.allowed) {
          return sendJson(res, 429, { error: 'Слишком много проверок. Попробуйте чуть позже.' });
        }
        const type = url.searchParams.get('type') || '';
        const token = url.searchParams.get('token') || '';
        const preview = mvp.getClaimPreview({ type, token });
        return sendJson(res, 200, preview);
      }

      // Раздача загруженных видеовизиток мастеров (с поддержкой Range для Safari/iOS)
      const siteIconMatch = /^\/api\/uploads\/site\/([a-zA-Z0-9._-]+)$/.exec(path);
      if (method === 'GET' && siteIconMatch) {
        const fileName = siteIconMatch[1];
        if (!SAFE_UPLOAD_FILE_RE.test(fileName) || fileName.includes('..')) {
          return sendJson(res, 400, { error: 'Invalid filename.' });
        }
        const filePath = join(SITE_UPLOADS_DIR, fileName);
        try {
          const buf = readFileSync(filePath);
          const mime = fileName.endsWith('.svg')
            ? 'image/svg+xml'
            : fileName.endsWith('.webp')
              ? 'image/webp'
              : fileName.endsWith('.ico')
                ? 'image/x-icon'
                : 'image/png';
          res.writeHead(200, {
            'content-type': mime,
            'content-length': buf.length,
            'cache-control': 'public, max-age=86400',
            'x-content-type-options': 'nosniff',
            'content-security-policy': "default-src 'none'; sandbox",
          });
          return res.end(buf);
        } catch {
          return sendJson(res, 404, { error: 'Icon not found.' });
        }
      }

      const uploadMatch = /^\/api\/uploads\/masters\/([a-zA-Z0-9._-]+)$/.exec(path);
      if (method === 'GET' && uploadMatch) {
        const fileName = uploadMatch[1];
        if (!SAFE_UPLOAD_FILE_RE.test(fileName) || fileName.includes('..')) {
          return sendJson(res, 400, { error: 'Invalid filename.' });
        }
        const fullPath = join(MASTER_UPLOADS_DIR, fileName);
        try {
          const st = statSync(fullPath);
          const ext = fileName.split('.').pop()?.toLowerCase();
          const mime =
            ext === 'webm' ? 'video/webm' : ext === 'mov' ? 'video/quicktime' : 'video/mp4';
          const range = req.headers.range;
          if (range) {
            const match = /^bytes=(\d*)-(\d*)$/.exec(String(range).trim());
            if (!match || (match[1] === '' && match[2] === '')) {
              res.writeHead(416, { 'content-range': `bytes */${st.size}` });
              return res.end();
            }
            let start;
            let end;
            if (match[1] === '') {
              const suffixLen = Number(match[2]);
              start = Math.max(0, st.size - suffixLen);
              end = st.size - 1;
            } else {
              start = Number(match[1]);
              end = match[2] ? Math.min(Number(match[2]), st.size - 1) : st.size - 1;
            }
            if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= st.size || start > end) {
              res.writeHead(416, { 'content-range': `bytes */${st.size}` });
              return res.end();
            }
            res.writeHead(206, {
              'content-type': mime,
              'content-range': `bytes ${start}-${end}/${st.size}`,
              'accept-ranges': 'bytes',
              'content-length': end - start + 1,
              'cache-control': 'public, max-age=86400',
              'x-content-type-options': 'nosniff',
              'content-security-policy': "default-src 'none'; sandbox",
            });
            const stream = createReadStream(fullPath, { start, end });
            stream.on('error', () => {
              if (!res.headersSent) res.writeHead(500);
              res.end();
            });
            stream.pipe(res);
            return;
          }
          res.writeHead(200, {
            'content-type': mime,
            'accept-ranges': 'bytes',
            'content-length': st.size,
            'cache-control': 'public, max-age=86400',
            'x-content-type-options': 'nosniff',
            'content-security-policy': "default-src 'none'; sandbox",
          });
          const stream = createReadStream(fullPath);
          stream.on('error', () => {
            if (!res.headersSent) res.writeHead(500);
            res.end();
          });
          stream.pipe(res);
          return;
        } catch {
          return sendJson(res, 404, { error: 'Video not found.' });
        }
      }

      if (method === 'POST' && path === '/api/client/hints') {
        if (!isSameOriginRequest(req)) {
          return sendJson(res, 403, { error: 'Cross-site request rejected.' });
        }
        const rate = hintLimiter.consume(`hint:${ip}`);
        if (!rate.allowed) {
          return sendJson(res, 429, { error: 'Слишком много намёков за короткое время. Попробуйте позже.' });
        }
        const clientSession = yandexOAuth.readClientSessionFromHeaders(req.headers);
        const body = await readJsonBody(req);
        const hint = mvp.createGiftHint({
          senderClientId: clientSession?.clientId || null,
          senderName: body.senderName || '',
          serviceTitle: body.serviceTitle,
          recipientName: body.recipientName || '',
          recipientPhone: body.recipientPhone,
        });
        // Намёк пушит СТРОГО подписанные устройства администраторов (audience: 'admin')
        pushService
          .sendCampaign({
            title: 'новый намёк на подарок',
            body: `${hint.serviceTitle}${hint.recipientName ? ` для ${hint.recipientName}` : ''}`,
            url: '/admin.html',
            tag: `istina-hint-${hint.id}`,
            audience: 'admin',
          })
          .catch(() => {});
        return sendJson(res, 201, { ok: true, id: hint.id });
      }

      if (method === 'POST' && path === '/api/client/visit-rating') {
        if (!isSameOriginRequest(req, { requireHeaders: isProd })) {
          return sendJson(res, 403, { error: 'Cross-site request rejected.' });
        }
        const rate = clientMutationLimiter.consume(`rating:${ip}`);
        if (!rate.allowed) {
          return sendJson(res, 429, { error: 'Too many requests. Please retry later.' });
        }
        const clientSession = yandexOAuth.readClientSessionFromHeaders(req.headers);
        if (isProd && !clientSession) {
          return sendJson(res, 401, { error: 'Authentication required.' });
        }
        const activeClient = clientSession ? await dataStore.getClientById(clientSession.clientId) : null;
        if (clientSession && (!activeClient || activeClient.anonymizedAt)) {
          return sendJson(res, 401, { error: 'Client session is no longer active.' }, { 'set-cookie': yandexOAuth.clearClientSessionCookie() });
        }
        const body = await readJsonBody(req);
        let safeAppointmentId = null;
        if (body.appointmentId != null && body.appointmentId !== '') {
          const aid = Number(body.appointmentId);
          if (clientSession && Number.isFinite(aid)) {
            const allAppts = await dataStore.listAppointments();
            const match = allAppts.find((a) => Number(a.id) === aid && Number(a.clientId) === Number(clientSession.clientId));
            if (!match) {
              return sendJson(res, 403, { error: 'Appointment does not belong to current client.' });
            }
            safeAppointmentId = aid;
          } else if (Number.isFinite(aid)) {
            safeAppointmentId = aid;
          }
        }
        const rating = mvp.createVisitRating({
          clientId: clientSession?.clientId || null,
          appointmentId: safeAppointmentId,
          score: body.score,
          comment: body.comment || '',
        });
        return sendJson(res, 201, { ok: true, rating });
      }

      if (method === 'POST' && path === '/api/client/rider') {
        if (!isSameOriginRequest(req, { requireHeaders: isProd })) {
          return sendJson(res, 403, { error: 'Cross-site request rejected.' });
        }
        const rate = clientMutationLimiter.consume(`rider:${ip}`);
        if (!rate.allowed) {
          return sendJson(res, 429, { error: 'Too many requests. Please retry later.' });
        }
        const clientSession = yandexOAuth.readClientSessionFromHeaders(req.headers);
        if (isProd && !clientSession) {
          return sendJson(res, 401, { error: 'Authentication required.' });
        }
        const activeClient = clientSession ? await dataStore.getClientById(clientSession.clientId) : null;
        if (clientSession && (!activeClient || activeClient.anonymizedAt)) {
          return sendJson(res, 401, { error: 'Client session is no longer active.' }, { 'set-cookie': yandexOAuth.clearClientSessionCookie() });
        }
        const body = await readJsonBody(req);
        const saved = mvp.saveClientRider(clientSession?.clientId || 0, {
          ...(body.answers !== undefined ? { answers: body.answers } : {}),
          ...(body.masseurNotes !== undefined ? { masseurNotes: body.masseurNotes } : {}),
        });
        return sendJson(res, 200, { ok: true, rider: saved });
      }

      if (method === 'GET' && path === '/api/client/dashboard') {
        const clientSession = yandexOAuth.readClientSessionFromHeaders(req.headers);
        const rawClient = clientSession ? await dataStore.getClientById(clientSession.clientId) : null;
        const client = rawClient && !rawClient.anonymizedAt ? rawClient : null;
        const cid = client ? client.id : null;
        const settings = mvp.getSettings();
        const masters = mvp.listMasters().filter((m) => m.isActive);
        const services = await dataStore.listServices();
        const allAppointments = cid ? (await dataStore.listAppointments()).filter((a) => a.clientId === cid) : [];
        const nowMs = Date.now();
        const upcoming =
          allAppointments
            .filter((a) => a.status !== 'cancelled' && a.status !== 'completed' && Date.parse(a.endAt || a.startAt) >= nowMs - 15 * 60000)
            .sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt))[0] || null;
        const history = allAppointments
          .filter(
            (a) =>
              a.status !== 'cancelled' &&
              a.status !== 'no_show' &&
              (a.status === 'completed' || Date.parse(a.endAt || a.startAt) < nowMs),
          )
          .sort((a, b) => Date.parse(b.startAt) - Date.parse(a.startAt));
        const subscription = cid ? mvp.listSubscriptions().find((s) => s.clientId === cid) || null : null;
        const activeCertificates = cid
          ? mvp
              .listCertificates()
              .filter(
                (c) =>
                  c.clientId === cid &&
                  c.status !== 'used' &&
                  !c.usedAt &&
                  (c.kind === 'service' || Number(c.balanceRub ?? c.amountRub) > 0),
              )
          : [];
        const certificate = activeCertificates[0] || null;
        const loyaltyAcc = cid ? mvp.getOrCreateLoyaltyAccount(cid) : null;
        const rider = cid ? mvp.getClientRider(cid) : null;

        return sendJson(res, 200, {
          authenticated: Boolean(client),
          profile: client
            ? {
                id: client.id,
                fullName: client.fullName || '',
                birthDate: client.birthDate || '',
                heightCm: client.heightCm ?? client.metadata?.heightCm ?? null,
                weightKg: client.weightKg ?? client.metadata?.weightKg ?? null,
                onboardingCompleted: Boolean(client.onboardingCompleted || client.metadata?.onboardingCompletedAt),
              }
            : null,
          upcomingAppointment: upcoming,
          history,
          subscription,
          certificate,
          certificates: activeCertificates,
          loyalty: {
            points: loyaltyAcc?.points ?? 0,
            visitsCount: loyaltyAcc?.visitsCount ?? history.length,
            cardNumber: loyaltyAcc?.cardNumber ?? '',
            tiers: settings.loyaltyTiers || [],
          },
          reviewBonus: cid ? mvp.getClientReviewBonusState(cid) : null,
          masters,
          services,
          rider,
          settings,
        });
      }

      if (method === 'GET' && path === '/api/client/notifications') {
        const clientSession = yandexOAuth.readClientSessionFromHeaders(req.headers);
        const result = mvp.listClientNotifications(clientSession?.clientId || 0);
        return sendJson(res, 200, result);
      }

      if (method === 'POST' && path === '/api/client/notifications') {
        if (isProd) {
          return sendJson(res, 403, { error: 'Direct notification creation is disabled in production.' });
        }
        if (!isSameOriginRequest(req)) {
          return sendJson(res, 403, { error: 'Cross-site request rejected.' });
        }
        const clientSession = yandexOAuth.readClientSessionFromHeaders(req.headers);
        const body = await readJsonBody(req);
        const item = mvp.createClientNotification({
          clientId: clientSession?.clientId || 0,
          title: body.title || 'уведомление',
          body: body.body || '',
        });
        const list = mvp.listClientNotifications(clientSession?.clientId || 0);
        return sendJson(res, 201, { ok: true, notification: item, ...list });
      }

      if (method === 'POST' && path === '/api/client/notifications/read') {
        if (!isSameOriginRequest(req)) {
          return sendJson(res, 403, { error: 'Cross-site request rejected.' });
        }
        const clientSession = yandexOAuth.readClientSessionFromHeaders(req.headers);
        const body = await readJsonBody(req);
        const result = mvp.markClientNotificationsRead(
          clientSession?.clientId || 0,
          Array.isArray(body?.ids) ? body.ids : null,
        );
        return sendJson(res, 200, { ok: true, ...result });
      }

      if (method === 'POST' && path === '/api/client/loyalty/code') {
        if (!isSameOriginRequest(req)) {
          return sendJson(res, 403, { error: 'Cross-site request rejected.' });
        }
        const rate = hintLimiter.consume(`loyalty-code:${ip}`);
        if (!rate.allowed) {
          return sendJson(res, 429, { error: 'Слишком много запросов. Попробуйте позже.' });
        }
        const clientSession = yandexOAuth.readClientSessionFromHeaders(req.headers);
        if (!clientSession?.clientId) {
          return sendJson(res, 401, { error: 'Client login is required.' });
        }
        const body = await readJsonBody(req);
        const issued = mvp.issueLoyaltyCode(
          clientSession.clientId,
          String(body?.serviceTitle || 'визит истины').trim().slice(0, 120),
        );
        return sendJson(res, 201, {
          ok: true,
          code: issued.code,
          expiresAt: issued.expiresAt,
        });
      }

      if (method === 'GET' && path === '/api/auth/yandex/url') {
        const returnTo = url.searchParams.get('returnTo') || '/';
        const { url: authorizeUrl, stateCookie } = yandexOAuth.buildAuthorizeUrl({ returnTo });
        return sendJson(res, 200, { url: authorizeUrl }, { 'set-cookie': stateCookie });
      }

      if (method === 'GET' && path === '/api/auth/yandex/callback') {
        const rate = oauthLimiter.consume(`oauth:${ip}`);
        if (!rate.allowed) {
          return sendJson(res, 429, { error: 'Too many OAuth attempts. Try again later.' });
        }

        const oauthError = url.searchParams.get('error') || '';
        const clearStateCookie = yandexOAuth.clearOAuthStateCookie();
        if (oauthError) {
          res.writeHead(302, {
            location: `/?stage=login&authError=${encodeURIComponent(oauthError === 'access_denied' ? 'вход отменён' : 'ошибка входа через Яндекс ID')}`,
            'set-cookie': clearStateCookie,
            'cache-control': 'no-store',
          });
          res.end();
          return;
        }
        const stateToken = url.searchParams.get('state') || '';
        const code = url.searchParams.get('code') || '';
        const stateData = yandexOAuth.verifyState(stateToken, req.headers);
        if (!stateData) {
          return sendJson(
            res,
            400,
            { error: 'Invalid or expired OAuth state.' },
            { 'set-cookie': clearStateCookie },
          );
        }

        const profile = await yandexOAuth.exchangeCodeForProfile(code);
        const { client, isNew } = await dataStore.upsertClientByYandexId(profile);
        const sessionCookie = yandexOAuth.createClientSessionCookie(client.id);
        const safeReturn = stateData.returnTo || '/';
        const needsOnboarding = isNew || !client.metadata?.onboardingCompletedAt;
        const target = needsOnboarding
          ? safeReturn.startsWith('/claim')
            ? `/?stage=intro&next=${encodeURIComponent(safeReturn)}`
            : '/?stage=intro'
          : safeReturn;

        res.writeHead(302, {
          location: target,
          'set-cookie': [clearStateCookie, sessionCookie],
          'cache-control': 'no-store',
        });
        res.end();
        return;
      }

      if (method === 'GET' && path === '/api/client/me') {
        const clientSession = yandexOAuth.readClientSessionFromHeaders(req.headers);
        if (!clientSession) {
          return sendJson(res, 200, { authenticated: false, client: null });
        }
        const client = await dataStore.getClientById(clientSession.clientId);
        if (!client || client.anonymizedAt) {
          return sendJson(
            res,
            200,
            { authenticated: false, client: null },
            { 'set-cookie': yandexOAuth.clearClientSessionCookie() },
          );
        }
        return sendJson(res, 200, { authenticated: true, client });
      }

      if (method === 'POST' && path === '/api/client/logout') {
        if (!isSameOriginRequest(req, { requireHeaders: isProd })) {
          return sendJson(res, 403, { error: 'Cross-site request rejected.' });
        }
        const clientSession = yandexOAuth.readClientSessionFromHeaders(req.headers);
        if (clientSession && typeof yandexOAuth.revokeClientSession === 'function') {
          yandexOAuth.revokeClientSession(clientSession.clientId);
        }
        return sendJson(
          res,
          200,
          { ok: true },
          { 'set-cookie': yandexOAuth.clearClientSessionCookie() },
        );
      }

      if (method === 'GET' && path === '/api/client/privacy/export') {
        const clientSession = yandexOAuth.readClientSessionFromHeaders(req.headers);
        if (!clientSession) return sendJson(res, 401, { error: 'Client login is required.' });
        const client = await dataStore.getClientById(clientSession.clientId);
        if (!client) return sendJson(res, 404, { error: 'Client not found.' });
        const appointments = (await dataStore.listAppointments()).filter((a) => a.clientId === client.id);
        const submissions = await dataStore.listSubmissionsByClient(client.id);
        const rider = mvp.getClientRider(client.id);
        const loyalty = mvp.getOrCreateLoyaltyAccount(client.id);
        const notifications = mvp.listClientNotifications(client.id).notifications;
        return sendJson(
          res,
          200,
          {
            exportedAt: new Date().toISOString(),
            profile: client,
            appointments,
            submissions,
            rider,
            loyalty,
            notifications,
          },
          { 'content-disposition': 'attachment; filename="istina-my-data.json"' },
        );
      }

      if (method === 'POST' && path === '/api/client/privacy/delete') {
        if (!isSameOriginRequest(req, { requireHeaders: isProd })) {
          return sendJson(res, 403, { error: 'Cross-site request rejected.' });
        }
        const clientSession = yandexOAuth.readClientSessionFromHeaders(req.headers);
        if (!clientSession) return sendJson(res, 401, { error: 'Client login is required.' });
        const result = await dataStore.anonymizeClientById(clientSession.clientId);
        if (typeof yandexOAuth.revokeClientSession === 'function') {
          yandexOAuth.revokeClientSession(clientSession.clientId);
        }
        mvp.purgeClientCache(clientSession.clientId);
        pushService.removeByClientId(clientSession.clientId);
        await safeWriteAuditLog({
          actorEmail: `client:${clientSession.clientId}`,
          ip,
          userAgent,
          requestId,
          action: 'client.privacy.delete',
          entityType: 'client',
          entityId: clientSession.clientId,
          status: result.found ? 'ok' : 'not_found',
        });
        return sendJson(
          res,
          200,
          { ok: true, ...result },
          { 'set-cookie': yandexOAuth.clearClientSessionCookie() },
        );
      }

      if (method === 'POST' && path === '/api/client/review-bonus/claim') {
        if (!isSameOriginRequest(req, { requireHeaders: isProd })) {
          return sendJson(res, 403, { error: 'Cross-site request rejected.' });
        }
        const rate = clientMutationLimiter.consume(`review-bonus:${ip}`);
        if (!rate.allowed) {
          return sendJson(res, 429, { error: 'Too many requests. Please retry later.' });
        }
        const clientSession = yandexOAuth.readClientSessionFromHeaders(req.headers);
        if (!clientSession) return sendJson(res, 401, { error: 'Client login is required.' });
        const client = await dataStore.getClientById(clientSession.clientId);
        if (!client || client.anonymizedAt) {
          return sendJson(res, 401, { error: 'Client session is no longer active.' }, { 'set-cookie': yandexOAuth.clearClientSessionCookie() });
        }
        const yp = client?.metadata?.yandexProfile || {};
        const claim = mvp.submitReviewBonusClaim({
          clientId: clientSession.clientId,
          clientName: client?.fullName || '',
          yandexLogin: yp.login || '',
          yandexFirstName: yp.firstName || '',
          yandexLastName: yp.lastName || '',
          yandexEmail: client?.email || '',
        });
        return sendJson(res, 200, { ok: true, claim });
      }

      if (method === 'POST' && path === '/api/client/claim') {
        if (!isSameOriginRequest(req)) {
          return sendJson(res, 403, { error: 'Cross-site request rejected.' });
        }
        const rate = claimLimiter.consume(`claim:${ip}`);
        if (!rate.allowed) {
          return sendJson(res, 429, { error: 'Слишком много попыток активации. Попробуйте позже.' });
        }
        const clientSession = yandexOAuth.readClientSessionFromHeaders(req.headers);
        if (!clientSession) return sendJson(res, 401, { error: 'Client login is required.' });
        const body = await readJsonBody(req);
        const claimed = mvp.claimByToken({
          type: body.type,
          token: body.token,
          clientId: clientSession.clientId,
        });
        return sendJson(res, 200, { ok: true, ...claimed });
      }

      if (method === 'POST' && path === '/api/client/onboarding') {
        if (!isSameOriginRequest(req)) {
          return sendJson(res, 403, { error: 'Cross-site request rejected.' });
        }
        const clientSession = yandexOAuth.readClientSessionFromHeaders(req.headers);
        if (!clientSession) return sendJson(res, 401, { error: 'Client login is required.' });
        const body = await readJsonBody(req);
        const existingClient = await dataStore.getClientById(clientSession.clientId);
        if (!existingClient) return sendJson(res, 404, { error: 'Client not found.' });
        const nameProvided = body.name !== undefined || body.fullName !== undefined;
        const name = nameProvided
          ? String(body.name ?? body.fullName ?? '').trim()
          : existingClient.fullName || '';
        if (!name || name.length > 80) {
          return sendJson(res, 400, { error: 'Name must be between 1 and 80 characters.' });
        }

        let birthDate = null;
        if (body.birthDate !== null && body.birthDate !== undefined && String(body.birthDate).trim() !== '') {
          const cleanBirth = String(body.birthDate).trim();
          if (!BIRTH_DATE_RE.test(cleanBirth)) {
            return sendJson(res, 400, { error: 'birthDate must match DD.MM format.' });
          }
          birthDate = cleanBirth;
        }

        let heightCm = null;
        if (body.heightCm !== null && body.heightCm !== undefined) {
          const h = Math.round(Number(body.heightCm));
          if (!Number.isFinite(h) || h < 100 || h > 230) {
            return sendJson(res, 400, { error: 'heightCm must be between 100 and 230.' });
          }
          heightCm = h;
        }

        let weightKg = null;
        if (body.weightKg !== null && body.weightKg !== undefined) {
          const w = Math.round(Number(body.weightKg));
          if (!Number.isFinite(w) || w < 30 || w > 200) {
            return sendJson(res, 400, { error: 'weightKg must be between 30 and 200.' });
          }
          weightKg = w;
        }

        const client = await dataStore.saveClientOnboarding(clientSession.clientId, {
          name,
          birthDate,
          heightCm,
          weightKg,
        });
        if (!client) return sendJson(res, 404, { error: 'Client not found.' });
        return sendJson(res, 200, { client });
      }

      if (method === 'GET' && path === '/api/public/push-key') {
        const status = pushService.getStatus();
        return sendJson(res, 200, {
          publicKey: status.publicKey,
          configured: status.configured,
          ephemeral: status.ephemeral,
        });
      }

      if (method === 'POST' && path === '/api/client/push/subscribe') {
        if (!isSameOriginRequest(req, { requireHeaders: isProd })) {
          return sendJson(res, 403, { error: 'Cross-site request rejected.' });
        }
        const rate = clientMutationLimiter.consume(`push-sub:${ip}`);
        if (!rate.allowed) {
          return sendJson(res, 429, { error: 'Too many requests. Please retry later.' });
        }
        const clientSession = yandexOAuth.readClientSessionFromHeaders(req.headers);
        const body = await readJsonBody(req);
        const saved = pushService.subscribe({
          clientId: clientSession?.clientId || null,
          subscription: body.subscription || body,
          userAgent,
        });
        return sendJson(res, 201, { ok: true, subscription: saved });
      }

      if (method === 'POST' && path === '/api/client/push/unsubscribe') {
        if (!isSameOriginRequest(req)) {
          return sendJson(res, 403, { error: 'Cross-site request rejected.' });
        }
        const body = await readJsonBody(req);
        const result = pushService.unsubscribe(body.endpoint);
        return sendJson(res, 200, { ok: true, ...result });
      }

      if (method === 'GET' && path === '/api/ai/status') {
        return sendJson(res, 200, {
          ok: true,
          sections: ['assistant', 'wellness', 'spa'],
          encryptedStorage: true,
        });
      }

      // --- Admin Auth ---
      if (method === 'GET' && path === '/api/auth/session') {
        const session = auth.readSessionFromHeaders(req.headers);
        if (!session) return sendJson(res, 200, { authenticated: false });
        return sendJson(res, 200, {
          authenticated: true,
          user: { email: session.email, role: session.role },
          expiresAt: session.expiresAt,
        });
      }

      if (method === 'POST' && path === '/api/auth/login') {
        const rate = limiter.consume(`login:${ip}`);
        if (!rate.allowed) {
          await safeWriteAuditLog({
            actorEmail: 'rate_limited',
            ip,
            userAgent,
            requestId,
            action: 'auth.login',
            entityType: 'admin_session',
            status: 'rate_limited',
          });
          return sendJson(res, 429, { error: 'Too many login attempts. Try again later.' });
        }

        const body = await readJsonBody(req);
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
          return sendJson(res, 400, { error: 'JSON object body is required.' });
        }
        const result = auth.authenticate({
          email: body.email,
          password: body.password,
          totpCode: body.totpCode,
        });

        if (!result.ok) {
          await safeWriteAuditLog({
            actorEmail: typeof body.email === 'string' && body.email.trim() ? body.email : 'unknown',
            ip,
            userAgent,
            requestId,
            action: 'auth.login',
            entityType: 'admin_session',
            status: result.reason,
          });
          return sendJson(res, 401, { error: result.reason });
        }

        const session = auth.createSession(result.user);
        await safeWriteAuditLog({
          actorEmail: result.user.email,
          sessionId: session.sessionId,
          ip,
          userAgent,
          requestId,
          action: 'auth.login',
          entityType: 'admin_session',
          status: 'ok',
        });

        return sendJson(
          res,
          200,
          { authenticated: true, user: result.user },
          { 'set-cookie': session.cookies },
        );
      }

      if (method === 'POST' && path === '/api/auth/logout') {
        if (!isSameOriginRequest(req)) {
          return sendJson(res, 403, { error: 'Cross-site request rejected.' });
        }
        const session = auth.readSessionFromHeaders(req.headers);
        if (session) {
          auth.revokeSession(session);
          await safeWriteAuditLog({
            actorEmail: session.email,
            sessionId: session.sessionId,
            ip,
            userAgent,
            requestId,
            action: 'auth.logout',
            entityType: 'admin_session',
            status: 'ok',
          });
        }
        return sendJson(res, 200, { ok: true }, { 'set-cookie': auth.clearSessionCookies() });
      }

      // --- Passkey Options, Registration, Login & Management ---
      if (method === 'POST' && path === '/api/auth/passkey/login-options') {
        const rate = oauthLimiter.consume(`passkey:${ip}`);
        if (!rate.allowed) {
          return sendJson(res, 429, { error: 'Too many passkey requests. Try again later.' });
        }
        const rp = resolveRelyingParty(req.headers, env);
        const { challenge, cookie } = challenges.issue({ purpose: 'login' });
        return sendJson(
          res,
          200,
          { challenge, rpId: rp.rpID, rpName: rp.rpName, userVerification: 'required' },
          { 'set-cookie': cookie },
        );
      }

      if (method === 'POST' && path === '/api/auth/passkey/login') {
        const rate = oauthLimiter.consume(`passkey:${ip}`);
        if (!rate.allowed) {
          return sendJson(res, 429, { error: 'Too many passkey requests. Try again later.' });
        }
        const { entry, clearCookie } = challenges.consume(req.headers, 'login');
        if (!entry) {
          return sendJson(res, 400, { error: 'Passkey challenge is missing or expired.' }, { 'set-cookie': clearCookie });
        }

        const body = await readJsonBody(req);
        const credential = body?.credential || body;
        const credId = String(credential?.id || '').trim();
        if (!credId) {
          return sendJson(res, 400, { error: 'Passkey credential id is required.' }, { 'set-cookie': clearCookie });
        }

        const stored = await dataStore.findPasskeyByCredentialId(credId);
        if (!stored) {
          return sendJson(res, 401, { error: 'Passkey is not recognized.' }, { 'set-cookie': clearCookie });
        }

        const user = auth.findUser(stored.email);
        if (!user) {
          return sendJson(res, 401, { error: 'Admin account is disabled or missing.' }, { 'set-cookie': clearCookie });
        }

        const rp = resolveRelyingParty(req.headers, env);
        let verification;
        try {
          verification = verifyAuthenticationResponse({
            credential,
            expectedChallenge: entry.challenge,
            expectedOrigin: rp.origin,
            expectedRpId: rp.rpID,
            storedPublicKeyJwk: stored.publicKeyJwk,
            storedCounter: stored.counter,
          });
        } catch (err) {
          await safeWriteAuditLog({
            actorEmail: user.email,
            ip,
            userAgent: req.headers['user-agent'],
            requestId,
            action: 'passkey_login',
            entityType: 'admin_passkey',
            entityId: String(stored.id),
            status: 'denied',
          });
          return sendJson(res, 401, { error: err.message || 'Passkey verification failed.' }, { 'set-cookie': clearCookie });
        }

        await dataStore.updatePasskeyCounter(stored.id, verification.newCounter);
        const session = auth.createSession({ email: user.email, role: user.role });
        await safeWriteAuditLog({
          actorEmail: user.email,
          sessionId: session.sessionId,
          ip,
          userAgent: req.headers['user-agent'],
          requestId,
          action: 'passkey_login',
          entityType: 'admin_passkey',
          entityId: String(stored.id),
          status: 'ok',
        });

        return sendJson(
          res,
          200,
          { ok: true, user: { email: user.email, role: user.role }, csrfToken: session.csrfToken },
          { 'set-cookie': [...session.cookies, clearCookie] },
        );
      }

      if (path.startsWith('/api/auth/passkey/')) {
        const session = auth.readSessionFromHeaders(req.headers);
        if (!session) return sendJson(res, 401, { error: 'Admin login is required.' });

        if (method === 'GET' && path === '/api/auth/passkey/list') {
          const items = await dataStore.listPasskeys(session.email);
          return sendJson(res, 200, { passkeys: items });
        }
        if (method === 'POST' && path === '/api/auth/passkey/register-options') {
          if (!auth.verifyCsrfFromHeaders(req.headers)) {
            return sendJson(res, 403, { error: 'CSRF token is required.' });
          }
          const rp = resolveRelyingParty(req.headers, env);
          const existing = await dataStore.listPasskeys(session.email);
          const { challenge, cookie } = challenges.issue({ purpose: 'register', email: session.email });
          const userId = computeBlindIndex(ring, session.email, { context: 'admin_passkeys:user_id' }).slice(0, 32);
          return sendJson(
            res,
            200,
            {
              challenge,
              rp: { id: rp.rpID, name: rp.rpName },
              user: {
                id: Buffer.from(userId, 'utf8').toString('base64url'),
                name: session.email,
                displayName: session.email,
              },
              pubKeyCredParams: SUPPORTED_PUBKEY_PARAMS,
              authenticatorSelection: {
                residentKey: 'required',
                requireResidentKey: true,
                userVerification: 'required',
              },
              attestation: 'none',
              excludeCredentials: existing.map((pk) => ({
                type: 'public-key',
                id: pk.credential_id,
                transports: pk.transports || [],
              })),
            },
            { 'set-cookie': cookie },
          );
        }
        if (method === 'POST' && path === '/api/auth/passkey/register') {
          if (!auth.verifyCsrfFromHeaders(req.headers)) {
            return sendJson(res, 403, { error: 'CSRF token is required.' });
          }
          const { entry, clearCookie } = challenges.consume(req.headers, 'register');
          if (!entry || entry.email !== session.email) {
            return sendJson(res, 400, { error: 'Passkey registration challenge is missing or expired.' }, { 'set-cookie': clearCookie });
          }

          const body = await readJsonBody(req);
          const credential = body?.credential || body;
          const label = String(body?.label || '').trim().slice(0, 80);
          const rp = resolveRelyingParty(req.headers, env);

          let verified;
          try {
            verified = verifyRegistrationResponse({
              credential,
              expectedChallenge: entry.challenge,
              expectedOrigin: rp.origin,
              expectedRpId: rp.rpID,
            });
          } catch (err) {
            return sendJson(res, 400, { error: err.message || 'Passkey registration verification failed.' }, { 'set-cookie': clearCookie });
          }

          const saved = await dataStore.createPasskey({
            email: session.email,
            role: session.role,
            credentialId: verified.credentialId,
            publicKeyJwk: verified.publicKeyJwk,
            counter: verified.counter,
            transports: verified.transports,
            label,
          });

          await safeWriteAuditLog({
            actorEmail: session.email,
            sessionId: session.sessionId,
            ip,
            userAgent: req.headers['user-agent'],
            requestId,
            action: 'passkey_register',
            entityType: 'admin_passkey',
            entityId: String(saved.id),
            status: 'ok',
          });

          return sendJson(res, 201, { ok: true, passkey: saved }, { 'set-cookie': clearCookie });
        }
        const delMatch = /^\/api\/auth\/passkey\/(\d+)$/.exec(path);
        if (method === 'DELETE' && delMatch) {
          if (!auth.verifyCsrfFromHeaders(req.headers)) {
            return sendJson(res, 403, { error: 'CSRF token is required.' });
          }
          const deleted = await dataStore.deletePasskey(Number(delMatch[1]), session.email);
          if (deleted) {
            await safeWriteAuditLog({
              actorEmail: session.email,
              sessionId: session.sessionId,
              ip,
              userAgent: req.headers['user-agent'],
              requestId,
              action: 'passkey_delete',
              entityType: 'admin_passkey',
              entityId: delMatch[1],
              status: 'ok',
            });
          }
          return sendJson(res, deleted ? 200 : 404, { deleted });
        }
      }

      // --- Protected Admin API (/api/istina/*) ---
      if (path.startsWith('/api/istina/')) {
        const session = auth.readSessionFromHeaders(req.headers);
        if (!session) {
          return sendJson(res, 401, { error: 'Admin login is required.' });
        }

        const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);
        if (isMutation && (!isSameOriginRequest(req) || !auth.verifyCsrfFromHeaders(req.headers))) {
          return sendJson(res, 403, { error: 'CSRF token is required.' });
        }

        if (!auth.checkRbac({ method, path, role: session.role })) {
          await safeWriteAuditLog({
            actorEmail: session.email,
            sessionId: session.sessionId,
            ip,
            userAgent,
            requestId,
            action: `${method} ${path}`,
            entityType: 'rbac',
            status: 'forbidden',
          });
          return sendJson(res, 403, { error: 'Insufficient role for this operation.' });
        }

        const audit = (action, entityType, entityId = null, fieldNames = [], status = 'ok') =>
          safeWriteAuditLog({
            actorEmail: session.email,
            sessionId: session.sessionId,
            ip,
            userAgent,
            requestId,
            action,
            entityType,
            entityId,
            fieldNames,
            status,
          });

        // Clients
        if (method === 'POST' && path === '/api/istina/clients/search') {
          const body = await readJsonBody(req);
          const clients = await dataStore.searchClients({ query: body.query });
          await audit('clients.search', 'client');
          return sendJson(res, 200, { clients });
        }

        if (method === 'POST' && path === '/api/istina/clients/create') {
          const body = await readJsonBody(req);
          try {
            const client = await dataStore.createClient(body);
            await audit('clients.create', 'client', client.id, Object.keys(body));
            return sendJson(res, 201, { client });
          } catch (err) {
            if (err?.statusCode === 409 && body.reuseIfExists && body.phone) {
              const existing = await dataStore.findClientByPhone(body.phone);
              if (existing) {
                return sendJson(res, 200, { client: existing, reused: true });
              }
            }
            throw err;
          }
        }

        const clientMatch = /^\/api\/istina\/clients\/(\d+)$/.exec(path);
        if (clientMatch) {
          const id = Number(clientMatch[1]);
          if (method === 'GET') {
            const client = await dataStore.getClientById(id);
            if (!client) return sendJson(res, 404, { error: 'Client not found.' });
            const submissions = await dataStore.listSubmissionsByClient(id);
            await audit('clients.read', 'client', id);
            return sendJson(res, 200, { client, submissions });
          }
          if (method === 'PATCH') {
            const body = await readJsonBody(req);
            const client = await dataStore.updateClient(id, body);
            if (!client) return sendJson(res, 404, { error: 'Client not found.' });
            await audit('clients.update', 'client', id, Object.keys(body));
            return sendJson(res, 200, { client });
          }
        }

        // Calendar & Appointments
        if (method === 'GET' && path === '/api/istina/calendar') {
          const appointments = await dataStore.listAppointments();
          return sendJson(res, 200, { appointments });
        }

        if (method === 'POST' && path === '/api/istina/appointments/create') {
          const body = await readJsonBody(req);
          const appointment = await dataStore.createAppointment(body);
          await audit('appointments.create', 'appointment', appointment.id, Object.keys(body));
          return sendJson(res, 201, { appointment });
        }

        const apptMatch = /^\/api\/istina\/appointments\/(\d+)$/.exec(path);
        if (method === 'PATCH' && apptMatch) {
          const apptId = Number(apptMatch[1]);
          const body = await readJsonBody(req);
          const prevAppt = (await dataStore.listAppointments()).find((a) => a.id === apptId) || null;
          const appointment = await dataStore.updateAppointment(apptId, body);
          if (!appointment) return sendJson(res, 404, { error: 'Appointment not found.' });
          let autoDeducted = [];
          if (body.status === 'completed' && prevAppt?.status !== 'completed') {
            if (appointment.clientId) {
              mvp.adjustLoyaltyPoints(appointment.clientId, 0, 1);
            }
            const servicesList = await dataStore.listServices();
            const apptNotesLower = String(appointment.notes || '').trim().toLowerCase();
            const matchedService =
              servicesList.find((s) => Number(s.id) === Number(appointment.serviceId)) ||
              servicesList.find(
                (s) =>
                  appointment.serviceName &&
                  String(s.name || '').trim().toLowerCase() === String(appointment.serviceName).trim().toLowerCase(),
              ) ||
              servicesList.find(
                (s) =>
                  apptNotesLower &&
                  String(s.name || '').trim().length > 2 &&
                  apptNotesLower.startsWith(String(s.name || '').trim().toLowerCase()),
              ) ||
              null;
            if (matchedService) {
              const ded = mvp.deductInventoryForService({
                serviceId: matchedService.id,
                serviceName: matchedService.name,
                actorEmail: session.email,
                silentIfEmpty: true,
                reasonPrefix: 'автосписание после процедуры',
              });
              autoDeducted = ded.deducted || [];
            }
          }
          await audit('appointments.update', 'appointment', appointment.id, Object.keys(body));
          return sendJson(res, 200, { appointment, autoDeducted });
        }

        // Masters (расширенные: имя, стаж, описание, видеовизитка)
        if (method === 'POST' && path === '/api/istina/masters/upload-video') {
          const rawType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
          const ext = VIDEO_MIME_TO_EXT[rawType];
          if (!ext) {
            return sendJson(res, 400, { error: 'Поддерживаются только mp4, webm или mov.' });
          }
          const buf = await readBinaryBody(req, MAX_VIDEO_BYTES);
          if (!buf.length) {
            return sendJson(res, 400, { error: 'Пустой файл видео.' });
          }
          if (!isValidVideoMagic(buf, ext)) {
            return sendJson(res, 400, { error: 'Содержимое файла не соответствует mp4/webm/mov.' });
          }
          mkdirSync(MASTER_UPLOADS_DIR, { recursive: true });
          const fileName = `master-${randomUUID()}.${ext}`;
          writeFileSync(join(MASTER_UPLOADS_DIR, fileName), buf);
          const videoUrl = `/api/uploads/masters/${fileName}`;
          await audit('masters.upload_video', 'master', null, ['videoUrl']);
          return sendJson(res, 201, { videoUrl, bytes: buf.length });
        }
        if (method === 'GET' && path === '/api/istina/masters') {
          return sendJson(res, 200, { masters: mvp.listMasters() });
        }
        if (method === 'POST' && path === '/api/istina/masters') {
          const body = await readJsonBody(req);
          const master = mvp.upsertMaster(null, body);
          await audit('masters.create', 'master', master.id, Object.keys(body));
          return sendJson(res, 201, { master });
        }
        const masterMatch = /^\/api\/istina\/masters\/(\d+)$/.exec(path);
        if (method === 'PATCH' && masterMatch) {
          const body = await readJsonBody(req);
          const master = mvp.upsertMaster(Number(masterMatch[1]), body);
          await audit('masters.update', 'master', master.id, Object.keys(body));
          return sendJson(res, 200, { master });
        }
        if (method === 'DELETE' && masterMatch) {
          const deleted = mvp.deleteMaster(Number(masterMatch[1]));
          await audit('masters.delete', 'master', masterMatch[1]);
          return sendJson(res, deleted ? 200 : 404, { deleted });
        }

        // Studio settings (DIKIDI URL, адрес, детали, названия уровней лояльности, шаблон райдера)
        if (method === 'GET' && path === '/api/istina/settings') {
          return sendJson(res, 200, { settings: mvp.getSettings() });
        }
        if (method === 'PATCH' && path === '/api/istina/settings') {
          const body = await readJsonBody(req);
          const settings = mvp.updateSettings(body);
          await audit('settings.update', 'settings', 'studio', Object.keys(body));
          return sendJson(res, 200, { settings });
        }
        if (method === 'POST' && path === '/api/istina/settings/upload-icon') {
          const rawType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
          const ext = ICON_MIME_TO_EXT[rawType];
          if (!ext) {
            return sendJson(res, 400, { error: 'Поддерживаются только PNG, WebP, SVG или ICO.' });
          }
          const buf = await readBinaryBody(req, MAX_ICON_BYTES);
          if (!buf.length || !isValidIconMagic(buf, ext)) {
            return sendJson(res, 400, { error: 'Файл не прошёл проверку формата иконки.' });
          }
          mkdirSync(SITE_UPLOADS_DIR, { recursive: true });
          const fileName = `icon-${randomUUID()}.${ext}`;
          writeFileSync(join(SITE_UPLOADS_DIR, fileName), buf);
          const siteIconUrl = `/api/uploads/site/${fileName}`;
          const settings = mvp.updateSettings({ siteIconUrl });
          await audit('settings.upload_icon', 'settings', 'studio', ['siteIconUrl']);
          return sendJson(res, 201, { siteIconUrl, settings });
        }
        if (method === 'POST' && path === '/api/istina/push/subscribe-admin') {
          const body = await readJsonBody(req);
          const result = pushService.subscribe({
            clientId: null,
            audience: 'admin',
            subscription: body.subscription || body,
            userAgent,
          });
          await audit('push.subscribe_admin', 'push_subscription', result.id);
          return sendJson(res, 201, { ok: true, ...result });
        }

        // Gift Hints («Намекнуть»)
        if (method === 'GET' && path === '/api/istina/hints') {
          await audit('hints.list', 'gift_hint', null, ['senderName', 'recipientPhone']);
          return sendJson(res, 200, { hints: mvp.listGiftHints() });
        }
        const hintMatch = /^\/api\/istina\/hints\/(\d+)$/.exec(path);
        if (method === 'PATCH' && hintMatch) {
          const body = await readJsonBody(req);
          const hint = mvp.updateGiftHintStatus(Number(hintMatch[1]), body.status);
          if (!hint) return sendJson(res, 404, { error: 'Hint not found.' });
          await audit('hints.update', 'gift_hint', hint.id, ['status']);
          return sendJson(res, 200, { hint });
        }

        // Subscriptions (выпуск + быстрое списание 1 визита)
        if (method === 'GET' && path === '/api/istina/subscriptions') {
          return sendJson(res, 200, { subscriptions: mvp.listSubscriptions() });
        }
        if (method === 'POST' && path === '/api/istina/subscriptions') {
          const body = await readJsonBody(req);
          const created = mvp.createSubscription(body);
          const clientOrigin = resolveClientOrigin();
          const fullClaimUrl = clientOrigin ? `${clientOrigin}${created.claimUrl}` : created.claimUrl;
          if (created.subscription.clientId) {
            mvp.createClientNotification({
              clientId: created.subscription.clientId,
              title: 'вам выдан абонемент',
              body: `${created.subscription.title} на ${created.subscription.totalVisits} визитов уже в вашем кабинете`,
            });
          }
          await audit('subscriptions.create', 'subscription', created.subscription.id, Object.keys(body));
          return sendJson(res, 201, { ...created, claimUrl: fullClaimUrl });
        }
        const subConsumeMatch = /^\/api\/istina\/subscriptions\/(\d+)\/consume$/.exec(path);
        if (method === 'POST' && subConsumeMatch) {
          const sub = mvp.consumeSubscriptionVisit(Number(subConsumeMatch[1]));
          if (!sub) return sendJson(res, 404, { error: 'Subscription not found.' });
          await audit('subscriptions.consume', 'subscription', sub.id, ['usedVisits']);
          return sendJson(res, 200, { subscription: sub });
        }

        // Certificates (deposit / service + claim-ссылка)
        if (method === 'GET' && path === '/api/istina/certificates') {
          return sendJson(res, 200, { certificates: mvp.listCertificates() });
        }
        if (method === 'POST' && path === '/api/istina/certificates') {
          const body = await readJsonBody(req);
          const created = mvp.createCertificate(body);
          const clientOrigin = resolveClientOrigin();
          const fullClaimUrl = clientOrigin ? `${clientOrigin}${created.claimUrl}` : created.claimUrl;
          if (created.certificate.clientId) {
            const desc =
              created.certificate.kind === 'service'
                ? `на услугу «${created.certificate.serviceTitle}»`
                : `номиналом ${Number(created.certificate.amountRub || 0).toLocaleString('ru-RU')} ₽`;
            mvp.createClientNotification({
              clientId: created.certificate.clientId,
              title: 'вам выдан сертификат',
              body: `сертификат ${desc} уже добавлен в ваш кабинет`,
            });
          }
          await audit('certificates.create', 'certificate', created.certificate.id, Object.keys(body));
          return sendJson(res, 201, { ...created, claimUrl: fullClaimUrl });
        }
        const certRedeemMatch = /^\/api\/istina\/certificates\/(\d+)\/redeem$/.exec(path);
        if (method === 'POST' && certRedeemMatch) {
          const body = await readJsonBody(req);
          const result = mvp.redeemCertificate(Number(certRedeemMatch[1]), body);
          if (!result) return sendJson(res, 404, { error: 'Сертификат не найден.' });
          const c = result.certificate;
          if (c.clientId) {
            const msg =
              c.kind === 'service'
                ? `сертификат на услугу «${c.serviceTitle || 'ритуал истины'}» погашен`
                : c.balanceRub > 0
                  ? `с сертификата списано ${result.spentRub.toLocaleString('ru-RU')} ₽, остаток ${c.balanceRub.toLocaleString('ru-RU')} ₽`
                  : `сертификат полностью использован (списано ${result.spentRub.toLocaleString('ru-RU')} ₽)`;
            mvp.createClientNotification({
              clientId: c.clientId,
              title: 'списание по сертификату',
              body: msg,
            });
          }
          await audit('certificates.redeem', 'certificate', c.id, ['balanceRub', 'usedAt']);
          return sendJson(res, 200, { ok: true, ...result });
        }
        const certDeleteMatch = /^\/api\/istina\/certificates\/(\d+)$/.exec(path);
        if (method === 'DELETE' && certDeleteMatch) {
          const ok = mvp.deleteCertificate(Number(certDeleteMatch[1]));
          if (!ok) return sendJson(res, 404, { error: 'Сертификат не найден.' });
          await audit('certificates.delete', 'certificate', certDeleteMatch[1], []);
          return sendJson(res, 200, { ok: true });
        }

        if (method === 'GET' && path === '/api/istina/review-bonus') {
          const rawClaims = mvp.listReviewBonusClaims();
          const enriched = await Promise.all(
            rawClaims.map(async (c) => {
              const client = await dataStore.getClientById(c.clientId).catch(() => null);
              const yp = client?.metadata?.yandexProfile || {};
              return {
                ...c,
                yandexLogin: c.yandexLogin || yp.login || '',
                yandexFirstName: c.yandexFirstName || yp.firstName || '',
                yandexLastName: c.yandexLastName || yp.lastName || '',
                yandexEmail: c.yandexEmail || client?.email || '',
              };
            }),
          );
          await audit('review_bonus.list', 'review_bonus', null, ['clientName', 'yandexEmail']);
          return sendJson(res, 200, { claims: enriched });
        }
        const reviewResolveMatch = /^\/api\/istina\/review-bonus\/(\d+)\/resolve$/.exec(path);
        if (method === 'POST' && reviewResolveMatch) {
          const body = await readJsonBody(req);
          const result = mvp.resolveReviewBonusClaim(
            Number(reviewResolveMatch[1]),
            body.decision,
            session.email,
          );
          await audit('review_bonus.resolve', 'review_bonus', reviewResolveMatch[1], [body.decision]);
          return sendJson(res, 200, { ok: true, ...result });
        }

        // Loyalty (карта, баллы, списание по 6-значному коду)
        if (method === 'GET' && path === '/api/istina/loyalty') {
          return sendJson(res, 200, {
            accounts: mvp.listLoyaltyAccounts(),
            tiers: mvp.getSettings().loyaltyTiers,
          });
        }
        if (method === 'POST' && path === '/api/istina/loyalty/adjust') {
          const body = await readJsonBody(req);
          const account = mvp.adjustLoyaltyPoints(body.clientId, body.deltaPoints, body.deltaVisits);
          await audit('loyalty.adjust', 'loyalty', body.clientId, ['points', 'visitsCount']);
          return sendJson(res, 200, { account });
        }
        if (method === 'POST' && path === '/api/istina/loyalty/issue-code') {
          const body = await readJsonBody(req);
          const issued = mvp.issueLoyaltyCode(body.clientId, body.serviceTitle);
          return sendJson(res, 201, issued);
        }
        if (method === 'POST' && path === '/api/istina/loyalty/redeem') {
          const body = await readJsonBody(req);
          const services = await dataStore.listServices();
          const result = mvp.redeemLoyaltyCode(body.code, body.pointsToSpend, body.servicePriceRub, services);
          await audit('loyalty.redeem', 'loyalty', result.clientId, ['points']);
          return sendJson(res, 200, result);
        }

        // Visit ratings («как вам визит?»)
        if (method === 'GET' && path === '/api/istina/ratings') {
          await audit('ratings.list', 'visit_rating', null, ['score', 'comment']);
          return sendJson(res, 200, { ratings: mvp.listVisitRatings() });
        }

        // Последние заполненные райдеры гостей (имя + последние 4 цифры телефона)
        if (method === 'GET' && path === '/api/istina/riders') {
          const limit = Number(url.searchParams.get('limit') || 100);
          const rawRiders = mvp.listClientRiders(limit);
          const resolved = await Promise.all(
            rawRiders.map(async (item) => {
              const client = item.clientId > 0 ? await dataStore.getClientById(item.clientId) : null;
              if (client?.anonymizedAt) return null;
              const digits = String(client?.phone || '').replace(/\D+/g, '');
              const phoneLast4 = digits.length >= 4 ? digits.slice(-4) : digits;
              const name = String(client?.fullName || client?.name || '').trim() || 'гость';
              return {
                clientId: item.clientId,
                clientName: name,
                phoneLast4,
                answers: item.answers || {},
                masseurNotes: item.masseurNotes || '',
                updatedAt: item.updatedAt || null,
              };
            }),
          );
          await audit('riders.list', 'client_rider', null, ['clientName', 'phoneLast4', 'answers']);
          return sendJson(res, 200, { riders: resolved.filter(Boolean) });
        }

        // Push-конструктор и рассылки
        if (method === 'GET' && path === '/api/istina/push') {
          return sendJson(res, 200, {
            status: pushService.getStatus(),
            subscribers: pushService.listSubscribersMeta(),
            campaigns: pushService.listCampaigns(),
          });
        }
        if (method === 'POST' && path === '/api/istina/push/send') {
          const body = await readJsonBody(req);
          const campaign = await pushService.sendCampaign(
            {
              title: body.title,
              body: body.body,
              url: body.url || '/',
              tag: body.tag || 'istina-news',
              clientIds: body.clientIds || null,
            },
            { dryRun: Boolean(body.dryRun) },
          );
          if (!body.dryRun && body.title) {
            const targets = Array.isArray(body.clientIds) && body.clientIds.length > 0
              ? body.clientIds
              : [0];
            for (const cid of targets) {
              mvp.createClientNotification({
                clientId: cid,
                title: body.title,
                body: body.body || '',
              });
            }
          }
          await audit('push.send', 'push_campaign', campaign.id, ['title', 'body', 'url']);
          return sendJson(res, 201, { campaign });
        }

        // Зашифрованные VK-бэкапы и локальное скачивание архива
        if (method === 'GET' && path === '/api/istina/backups') {
          return sendJson(res, 200, {
            status: vkBackupService.getStatus(),
            runs: vkBackupService.listRuns(),
          });
        }
        if (method === 'POST' && path === '/api/istina/backups/vk') {
          const result = await vkBackupService.runVkUpload({ actorEmail: session.email });
          await audit('backups.vk_upload', 'backup', result.record.id, ['filename', 'sha256']);
          return sendJson(res, 201, result);
        }
        if (method === 'POST' && path === '/api/istina/backups/download') {
          const { record, archive } = await vkBackupService.runLocalDownload({ actorEmail: session.email });
          await audit('backups.download', 'backup', record.id, ['filename', 'sha256']);
          return sendJson(res, 201, {
            record,
            filename: archive.filename,
            content: archive.fileBuffer.toString('utf8'),
          });
        }

        // Inventory / Consumables CRM
        if (method === 'GET' && path === '/api/istina/inventory') {
          return sendJson(res, 200, mvp.listInventory());
        }
        if (method === 'POST' && path === '/api/istina/inventory') {
          const body = await readJsonBody(req);
          const item = mvp.upsertInventoryItem(body, { actorEmail: session.email });
          await audit('inventory.create', 'inventory_item', item.id, ['name', 'category', 'quantity', 'unit']);
          return sendJson(res, 201, { item, inventory: mvp.listInventory() });
        }
        if (method === 'POST' && path === '/api/istina/inventory/deduct-service') {
          const body = await readJsonBody(req);
          const servicesList = await dataStore.listServices();
          const svc = servicesList.find((s) => Number(s.id) === Number(body.serviceId));
          const result = mvp.deductInventoryForService({
            serviceId: body.serviceId,
            serviceName: body.serviceName || svc?.name || '',
            actorEmail: session.email,
          });
          await audit('inventory.deduct_service', 'service', body.serviceId, ['serviceId']);
          return sendJson(res, 200, result);
        }
        const invAdjustMatch = /^\/api\/istina\/inventory\/(\d+)\/adjust$/.exec(path);
        if (method === 'POST' && invAdjustMatch) {
          const body = await readJsonBody(req);
          const result = mvp.adjustInventoryItem({
            id: Number(invAdjustMatch[1]),
            delta: body.delta,
            reason: body.reason || '',
            actorEmail: session.email,
          });
          await audit('inventory.adjust', 'inventory_item', invAdjustMatch[1], ['delta', 'reason']);
          return sendJson(res, 200, { ...result, inventory: mvp.listInventory() });
        }
        const invItemMatch = /^\/api\/istina\/inventory\/(\d+)$/.exec(path);
        if (method === 'PATCH' && invItemMatch) {
          const body = await readJsonBody(req);
          const item = mvp.upsertInventoryItem({ ...body, id: Number(invItemMatch[1]) }, { actorEmail: session.email });
          await audit('inventory.update', 'inventory_item', item.id, Object.keys(body));
          return sendJson(res, 200, { item, inventory: mvp.listInventory() });
        }
        if (method === 'DELETE' && invItemMatch) {
          const deleted = mvp.deleteInventoryItem(Number(invItemMatch[1]));
          await audit('inventory.delete', 'inventory_item', invItemMatch[1]);
          return sendJson(res, deleted ? 200 : 404, { deleted, inventory: mvp.listInventory() });
        }

        // Services
        if (method === 'GET' && path === '/api/istina/services') {
          return sendJson(res, 200, { services: await dataStore.listServices() });
        }
        if (method === 'POST' && path === '/api/istina/services') {
          const body = await readJsonBody(req);
          const service = await dataStore.createService(body);
          if (Array.isArray(body.consumables)) {
            mvp.setServiceInventoryRecipe(service.id, body.consumables);
          }
          await audit('services.create', 'service', service.id, Object.keys(body));
          return sendJson(res, 201, { service, inventory: mvp.listInventory() });
        }
        const serviceMatch = /^\/api\/istina\/services\/(\d+)$/.exec(path);
        if (method === 'PUT' && serviceMatch) {
          const body = await readJsonBody(req);
          const service = await dataStore.updateService(Number(serviceMatch[1]), body);
          if (!service) return sendJson(res, 404, { error: 'Service not found.' });
          if (Array.isArray(body.consumables)) {
            mvp.setServiceInventoryRecipe(service.id, body.consumables);
          }
          await audit('services.update', 'service', service.id, Object.keys(body));
          return sendJson(res, 200, { service, inventory: mvp.listInventory() });
        }
        if (method === 'DELETE' && serviceMatch) {
          const deleted = await dataStore.deleteService(Number(serviceMatch[1]));
          await audit('services.delete', 'service', serviceMatch[1]);
          return sendJson(res, deleted ? 200 : 404, { deleted });
        }

        // Privacy (admin-only, enforced by RBAC above)
        if (method === 'POST' && path === '/api/istina/privacy/export') {
          const body = await readJsonBody(req);
          const exported = await dataStore.exportSubjectByPhone(body.phone);
          await audit('privacy.export', 'client', exported?.client?.id || null);
          if (!exported) return sendJson(res, 404, { error: 'Subject not found.' });
          return sendJson(res, 200, { data: exported });
        }

        if (method === 'POST' && path === '/api/istina/privacy/revoke-consent') {
          const body = await readJsonBody(req);
          const result = await dataStore.revokeConsentByPhone(body.phone);
          await audit('privacy.revoke_consent', 'submission', result.clientId || null);
          return sendJson(res, result.found ? 200 : 404, result);
        }

        if (method === 'POST' && path === '/api/istina/privacy/delete') {
          const body = await readJsonBody(req);
          const result = await dataStore.anonymizeSubjectByPhone(body.phone);
          if (result.found && result.clientId) {
            mvp.purgeClientCache(result.clientId);
            pushService.removeByClientId(result.clientId);
          }
          await audit('privacy.delete', 'client', result.clientId || null);
          return sendJson(res, result.found ? 200 : 404, result);
        }

        // Audit & Stats
        if (method === 'GET' && path === '/api/istina/audit') {
          const limit = Number(url.searchParams.get('limit') || 100);
          return sendJson(res, 200, { logs: await dataStore.listAuditLogs({ limit }) });
        }

        if (method === 'GET' && path === '/api/istina/stats') {
          return sendJson(res, 200, { stats: await dataStore.getStats() });
        }
      }

      return sendJson(res, 404, { error: 'Not found.' });
    } catch (err) {
      const status = Number(err?.statusCode) || 500;
      if (status >= 500) {
        console.error(`[${requestId}] ${method} ${path} -> ${status}:`, err?.stack || err);
      }
      const message = status >= 500 ? 'Internal server error.' : String(err?.message || 'Request failed.');
      return sendJson(res, status, { error: message });
    }
  }

  return Object.freeze({
    handleRequest,
    keyRing: ring,
    store: dataStore,
    auth,
    vkBackupService,
    vkHydratePromise,
    readyPromise,
    createHttpServer() {
      const server = createServer(handleRequest);
      server.headersTimeout = 15_000;
      server.requestTimeout = 180_000;
      server.on('close', () => {
        vkBackupService.stopScheduler();
      });
      return server;
    },
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const port = Number(process.env.PORT || 8787);
  const host = String(process.env.HOST || '127.0.0.1');
  const app = createApp();
  const server = app.createHttpServer();
  app.readyPromise.finally(() => {
    server.listen(port, host, () => {
      console.log(`Istina-Spa backend listening on http://${host}:${port}`);
      app.vkBackupService.startScheduler();
    });
  });
}
