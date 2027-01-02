/*
  Расширение хранилища Istina-Spa под MVP админки и клиентского приложения:
  настройки студии (DIKIDI URL, адрес, уровни лояльности, шаблон райдера),
  мастера с видеовизитками, намёки на подарки, быстрое списание абонементов,
  сертификаты двух видов (deposit/service) с claim-ссылками, карта лояльности
  и оценки визитов («как вам визит?»).

  Все ПДн шифруются AES-256-GCM с AAD через KeyRing.
*/
import crypto from 'node:crypto';
import {
  computeBlindIndex,
  decryptField,
  encryptField,
  normalizePhone,
} from '../crypto/index.mjs';

export const DEFAULT_RIDER_TEMPLATE = Object.freeze([
  {
    id: 'intensity',
    type: 'slider',
    title: 'какая сила\nмассажа?',
    leftLabel: 'мягко',
    rightLabel: 'глубоко',
    options: ['очень мягко', 'мягко', 'средняя', 'умеренная', 'глубокая'],
    defaultValue: 2,
    skippable: true,
  },
  {
    id: 'zones',
    type: 'multi',
    title: 'на чём сделать\nакцент?',
    options: ['шея и плечи', 'спина', 'поясница', 'стопы и ноги'],
    skippable: true,
  },
  {
    id: 'silence',
    type: 'cards',
    title: 'как провести\nсеанс?',
    options: [
      { id: 'silence', title: 'в тишине', subtitle: 'минимум разговоров' },
      { id: 'talk', title: 'можно пообщаться', subtitle: 'в спокойном темпе' },
    ],
    skippable: false,
  },
  {
    id: 'free_note',
    type: 'text',
    title: 'есть ли пожелания\nили ограничения?',
    placeholder: 'напишите свободно, что важно знать мастеру',
    skippable: true,
  },
]);

export const DEFAULT_CERTIFICATE_ONBOARDING = Object.freeze({
  greetingTitle: 'вам подарили\nсертификат в истину',
  greetingSubtitle: 'пространство восстановления, тишины и бережной заботы о себе',
  slides: [
    {
      id: 'welcome_text',
      title: 'тёплый повод\nзамедлиться',
      body: 'выберите удобное время для визита, а мы подготовим всё для вашего полного расслабления',
    },
  ],
  ctaLabel: 'забрать сертификат',
});

export const DEFAULT_STUDIO_SETTINGS = Object.freeze({
  siteTitle: 'Истина, студия спа и массажа',
  siteDescription:
    'Истина, студия спа и массажа в Волжском. Пространство восстановления, где забота о себе становится частью образа жизни: индивидуальный подход, высокий уровень сервиса, лёгкость и гармония.',
  siteIconUrl: '',
  bookingMode: 'url',
  bookingUrl: 'https://dikidi.net/',
  bookingInternalRoute: 'programs',
  seasonalEffect: 'none',
  riderFontScale: 100,
  address: 'ул. 40 лет Победы, 1, Волжский',
  addressHint: 'вход со стороны проспекта, домофон 1',
  coords: { lat: 48.7501298, lon: 44.7961445 },
  detailsNote: 'приходите за 10 минут, чтобы спокойно переодеться и выпить чай',
  loyaltyMaxSpendPercent: 10,
  loyaltyPointsTtlDays: 0,
  reviewBonusEnabled: true,
  reviewBonusUrl: 'https://yandex.ru/maps/',
  reviewBonusPoints: 1000,
  reviewBonusTitle: 'оцените визит в истине',
  reviewBonusSubtitle: 'оставьте отзыв на Яндекс Картах и получите бонусы на следующий ритуал',
  reviewBonusModerationHours: 24,
  reviewBonusModerationText: 'в течение 24 часов',
  loyaltyTiers: [
    { key: 'base', name: 'базовый уровень', percent: 3, minVisits: 0 },
    { key: 'mid', name: 'средний уровень', percent: 5, minVisits: 8 },
    { key: 'top', name: 'высокий уровень', percent: 7, minVisits: 16 },
  ],
  riderTemplate: DEFAULT_RIDER_TEMPLATE,
  certificateOnboarding: DEFAULT_CERTIFICATE_ONBOARDING,
});

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

export function createMvpExtension({ keyRing, pool = null }) {
  let nextId = 100;
  const genId = () => nextId++;
  const bumpId = (id) => {
    const n = Number(id);
    if (Number.isFinite(n) && n >= nextId) nextId = n + 1;
  };

  let pgErrorCount = 0;
  let lastPgError = null;

  function pgExec(sql, params = []) {
    if (!pool) return Promise.resolve();
    return pool.query(sql, params).catch((err) => {
      pgErrorCount += 1;
      lastPgError = { message: err?.message || String(err), at: new Date().toISOString() };
      console.error('[mvp-pg] query error:', err.message);
      return null;
    });
  }

  function getPgDiagnostics() {
    return { pgErrorCount, lastPgError };
  }

  let settings = structuredClone(DEFAULT_STUDIO_SETTINGS);

  // Никаких захардкоженных мастеров — всё настраивается в админке и хранится в PostgreSQL
  const masters = new Map();

  const rawHints = new Map();
  const subscriptions = new Map();
  const certificates = new Map();
  const loyaltyAccounts = new Map();
  const loyaltyCodes = new Map();
  const ratings = new Map();
  const clientRiders = new Map();
  const notifications = new Map();
  const broadcastReadBy = new Map();
  const reviewBonusClaims = new Map();
  const inventoryItems = new Map();
  const inventoryLogs = [];

  function persistInventoryItems() {
    pgExec(
      `INSERT INTO studio_settings (key, value_json, updated_at)
       VALUES ('inventory_items', $1::jsonb, NOW())
       ON CONFLICT (key) DO UPDATE SET value_json = EXCLUDED.value_json, updated_at = NOW()`,
      [JSON.stringify([...inventoryItems.values()])],
    );
  }

  function persistInventoryLogs() {
    pgExec(
      `INSERT INTO studio_settings (key, value_json, updated_at)
       VALUES ('inventory_logs', $1::jsonb, NOW())
       ON CONFLICT (key) DO UPDATE SET value_json = EXCLUDED.value_json, updated_at = NOW()`,
      [JSON.stringify(inventoryLogs.slice(0, 200))],
    );
  }

  function persistReviewBonusClaims() {
    // ПДн (имя, логин, email) не храним открытым текстом в JSONB: они подтягиваются из шифрованной таблицы clients при чтении
    const sanitized = [...reviewBonusClaims.values()].map((c) => ({
      clientId: c.clientId,
      status: c.status,
      points: c.points,
      createdAt: c.createdAt,
      moderationEndsAt: c.moderationEndsAt,
      resolvedAt: c.resolvedAt,
      resolvedBy: c.resolvedBy,
    }));
    pgExec(
      `INSERT INTO studio_settings (key, value_json, updated_at)
       VALUES ('review_bonus_claims', $1::jsonb, NOW())
       ON CONFLICT (key) DO UPDATE SET value_json = EXCLUDED.value_json, updated_at = NOW()`,
      [JSON.stringify(sanitized)],
    );
  }

  function persistBroadcastReadBy() {
    const serialized = {};
    for (const [notifId, readers] of broadcastReadBy.entries()) {
      if (readers && readers.size > 0) {
        serialized[String(notifId)] = [...readers];
      }
    }
    pgExec(
      `INSERT INTO studio_settings (key, value_json, updated_at)
       VALUES ('broadcast_read_by', $1::jsonb, NOW())
       ON CONFLICT (key) DO UPDATE SET value_json = EXCLUDED.value_json, updated_at = NOW()`,
      [JSON.stringify(serialized)],
    );
  }

  function getSettings() {
    return structuredClone(settings);
  }

  function updateSettings(patch = {}) {
    if (typeof patch.siteTitle === 'string' && patch.siteTitle.trim()) {
      settings.siteTitle = patch.siteTitle.trim().slice(0, 120);
    }
    if (typeof patch.siteDescription === 'string' && patch.siteDescription.trim()) {
      settings.siteDescription = patch.siteDescription.trim().slice(0, 320);
    }
    if (typeof patch.siteIconUrl === 'string') {
      const iconUrl = patch.siteIconUrl.trim().slice(0, 300);
      if (!iconUrl || /^(\/api\/uploads\/site\/|https?:\/\/)/i.test(iconUrl)) {
        settings.siteIconUrl = iconUrl;
      }
    }
    const allowedInternalRoutes = new Set(['programs', 'rider', 'hint', 'loyalty', 'profile']);
    if (patch.bookingMode !== undefined) {
      const mode = String(patch.bookingMode || '').trim();
      if (mode !== 'url' && mode !== 'internal') {
        throw Object.assign(new Error('Некорректный режим кнопки «Записаться».'), { statusCode: 400 });
      }
      settings.bookingMode = mode;
    }
    if (patch.bookingInternalRoute !== undefined) {
      const route = String(patch.bookingInternalRoute || '').trim();
      if (!allowedInternalRoutes.has(route)) {
        throw Object.assign(new Error('Некорректный внутренний раздел для кнопки «Записаться».'), { statusCode: 400 });
      }
      settings.bookingInternalRoute = route;
    }
    if (typeof patch.bookingUrl === 'string') {
      const url = patch.bookingUrl.trim();
      if (!url) {
        settings.bookingUrl = DEFAULT_STUDIO_SETTINGS.bookingUrl;
      } else if (/^(javascript|data|vbscript):/i.test(url)) {
        throw Object.assign(new Error('Недопустимый протокол ссылки «Записаться».'), { statusCode: 400 });
      } else if (/^(tel:|mailto:|tg:\/\/)/i.test(url)) {
        settings.bookingUrl = url.slice(0, 300);
      } else {
        let parsed = null;
        try {
          parsed = new URL(url);
        } catch {
          parsed = null;
        }
        if (!parsed || (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || !parsed.hostname) {
          throw Object.assign(
            new Error('Ссылка «Записаться» должна быть корректным URL (https://, http://, tel: или tg://).'),
            { statusCode: 400 },
          );
        }
        settings.bookingUrl = parsed.toString().slice(0, 500);
      }
    }
    if (patch.seasonalEffect !== undefined) {
      const fx = String(patch.seasonalEffect || '').trim();
      if (fx !== 'none' && fx !== 'snow' && fx !== 'petals') {
        throw Object.assign(new Error('Некорректный сезонный эффект.'), { statusCode: 400 });
      }
      settings.seasonalEffect = fx;
    }
    if (patch.riderFontScale !== undefined) {
      const scale = Math.round(Number(patch.riderFontScale));
      if (Number.isFinite(scale)) {
        settings.riderFontScale = Math.max(75, Math.min(125, scale));
      }
    }
    if (typeof patch.address === 'string' && patch.address.trim()) {
      settings.address = patch.address.trim().slice(0, 180);
    }
    if (typeof patch.addressHint === 'string') {
      settings.addressHint = patch.addressHint.trim().slice(0, 200);
    }
    if (typeof patch.detailsNote === 'string') {
      settings.detailsNote = patch.detailsNote.trim().slice(0, 260);
    }
    if (patch.coords && Number.isFinite(Number(patch.coords.lat)) && Number.isFinite(Number(patch.coords.lon))) {
      settings.coords = { lat: Number(patch.coords.lat), lon: Number(patch.coords.lon) };
    }
    if (patch.loyaltyMaxSpendPercent !== undefined) {
      const pct = Math.round(Number(patch.loyaltyMaxSpendPercent));
      if (!Number.isFinite(pct) || pct < 1 || pct > 100) {
        throw Object.assign(new Error('Процент списания баллов должен быть от 1 до 100.'), { statusCode: 400 });
      }
      settings.loyaltyMaxSpendPercent = pct;
    }
    if (patch.loyaltyPointsTtlDays !== undefined) {
      const days = Math.round(Number(patch.loyaltyPointsTtlDays));
      if (!Number.isFinite(days) || days < 0 || days > 1825) {
        throw Object.assign(new Error('Срок жизни баллов должен быть от 0 (бессрочно) до 1825 дней.'), { statusCode: 400 });
      }
      settings.loyaltyPointsTtlDays = days;
    }
    if (patch.reviewBonusEnabled !== undefined) {
      settings.reviewBonusEnabled = Boolean(patch.reviewBonusEnabled);
    }
    if (typeof patch.reviewBonusUrl === 'string') {
      const u = patch.reviewBonusUrl.trim();
      if (!u) {
        settings.reviewBonusUrl = DEFAULT_STUDIO_SETTINGS.reviewBonusUrl;
      } else {
        let parsed = null;
        try {
          parsed = new URL(u);
        } catch {
          parsed = null;
        }
        if (!parsed || (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || !parsed.hostname) {
          throw Object.assign(new Error('Ссылка на Яндекс Карты должна быть корректным https:// URL.'), { statusCode: 400 });
        }
        settings.reviewBonusUrl = parsed.toString().slice(0, 500);
      }
    }
    if (patch.reviewBonusPoints !== undefined) {
      const pts = Math.round(Number(patch.reviewBonusPoints));
      if (!Number.isFinite(pts) || pts < 0 || pts > 50000) {
        throw Object.assign(new Error('Количество бонусов за отзыв должно быть от 0 до 50000.'), { statusCode: 400 });
      }
      settings.reviewBonusPoints = pts;
    }
    if (typeof patch.reviewBonusTitle === 'string') {
      const t = patch.reviewBonusTitle.trim().slice(0, 120);
      if (t) settings.reviewBonusTitle = t;
    }
    if (typeof patch.reviewBonusSubtitle === 'string') {
      settings.reviewBonusSubtitle = patch.reviewBonusSubtitle.trim().slice(0, 260);
    }
    if (patch.reviewBonusModerationHours !== undefined) {
      const hrs = Math.round(Number(patch.reviewBonusModerationHours));
      if (!Number.isFinite(hrs) || hrs < 1 || hrs > 720) {
        throw Object.assign(new Error('Срок модерации должен быть от 1 до 720 часов.'), { statusCode: 400 });
      }
      settings.reviewBonusModerationHours = hrs;
    }
    if (typeof patch.reviewBonusModerationText === 'string') {
      const mt = patch.reviewBonusModerationText.trim().slice(0, 100);
      if (mt) settings.reviewBonusModerationText = mt;
    }
    if (Array.isArray(patch.loyaltyTiers) && patch.loyaltyTiers.length > 0) {
      // Нормализуем и сортируем уровни, чтобы пороги визитов никогда не пересекались и не конфликтовали
      const normalized = patch.loyaltyTiers
        .slice(0, 5)
        .map((t, idx) => ({
          key: String(t.key || `tier_${idx}`),
          name: String(t.name || '').trim().slice(0, 60) || `уровень ${idx + 1}`,
          percent: Math.max(0, Math.min(50, Math.round(Number(t.percent) || 0))),
          minVisits: Math.max(0, Math.round(Number(t.minVisits) || 0)),
        }))
        .sort((a, b) => a.minVisits - b.minVisits);

      let prevMin = -1;
      settings.loyaltyTiers = normalized.map((t, idx) => {
        const minVisits = idx === 0 ? 0 : Math.max(prevMin + 1, t.minVisits);
        prevMin = minVisits;
        return { ...t, minVisits };
      });
    }
    if (Array.isArray(patch.riderTemplate) && patch.riderTemplate.length > 0) {
      settings.riderTemplate = patch.riderTemplate.slice(0, 12);
    }
    if (patch.certificateOnboarding && typeof patch.certificateOnboarding === 'object') {
      const co = patch.certificateOnboarding;
      const cur = settings.certificateOnboarding || DEFAULT_CERTIFICATE_ONBOARDING;
      const nextGreetingTitle =
        typeof co.greetingTitle === 'string' && co.greetingTitle.trim()
          ? co.greetingTitle.trim().slice(0, 160)
          : cur.greetingTitle;
      const nextGreetingSubtitle =
        typeof co.greetingSubtitle === 'string'
          ? co.greetingSubtitle.trim().slice(0, 300)
          : cur.greetingSubtitle;
      const nextCtaLabel =
        typeof co.ctaLabel === 'string' && co.ctaLabel.trim()
          ? co.ctaLabel.trim().slice(0, 60)
          : cur.ctaLabel;
      const nextSlides = Array.isArray(co.slides)
        ? co.slides
            .slice(0, 8)
            .map((s, idx) => ({
              id: String(s?.id || `slide_${idx + 1}`).trim().slice(0, 40) || `slide_${idx + 1}`,
              title: String(s?.title || '').trim().slice(0, 160),
              body: String(s?.body || '').trim().slice(0, 500),
            }))
            .filter((s) => s.title || s.body)
        : cur.slides;
      settings.certificateOnboarding = {
        greetingTitle: nextGreetingTitle,
        greetingSubtitle: nextGreetingSubtitle,
        slides: nextSlides,
        ctaLabel: nextCtaLabel,
      };
    }
    pgExec(
      `INSERT INTO studio_settings (key, value_json, updated_at)
       VALUES ('studio', $1::jsonb, NOW())
       ON CONFLICT (key) DO UPDATE SET value_json = EXCLUDED.value_json, updated_at = NOW()`,
      [JSON.stringify(settings)],
    );
    return getSettings();
  }

  // --- Masters with Video Business Cards ---
  function listMasters() {
    return [...masters.values()];
  }

  function upsertMaster(id, payload = {}) {
    const cleanName = String(payload.name || '').trim();
    if (!cleanName) {
      throw Object.assign(new Error('Master name is required.'), { statusCode: 400 });
    }
    const years = Math.max(0, Math.min(60, Number(payload.experienceYears) || 0));
    const existing = id ? masters.get(Number(id)) : null;
    const masterId = existing ? existing.id : genId();
    const rawVideoUrl =
      payload.videoUrl !== undefined ? String(payload.videoUrl || '').trim() : String(existing?.videoUrl || '').trim();
    if (rawVideoUrl && !/^(\/api\/uploads\/|\/assets\/|https?:\/\/)/i.test(rawVideoUrl)) {
      throw Object.assign(new Error('Invalid videoUrl.'), { statusCode: 400 });
    }
    const record = {
      id: masterId,
      name: cleanName.slice(0, 80),
      experienceYears: years,
      experienceLabel: String(payload.experienceLabel || '').trim() || `${years} лет опыта`,
      bio: String(payload.bio || '').trim().slice(0, 300),
      videoUrl: rawVideoUrl,
      isActive: payload.isActive !== false,
      updatedAt: new Date().toISOString(),
    };
    masters.set(masterId, record);
    pgExec(
      `INSERT INTO masters (id, name, specialization, experience_years, bio, video_url, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (id) DO UPDATE
       SET name = EXCLUDED.name, specialization = EXCLUDED.specialization, experience_years = EXCLUDED.experience_years,
           bio = EXCLUDED.bio, video_url = EXCLUDED.video_url, is_active = EXCLUDED.is_active`,
      [record.id, record.name, record.experienceLabel, record.experienceYears, record.bio, record.videoUrl, record.isActive],
    );
    return record;
  }

  function deleteMaster(id) {
    pgExec('DELETE FROM masters WHERE id = $1', [Number(id)]);
    return masters.delete(Number(id));
  }

  // --- Gift Hints («Намекнуть») ---
  function createGiftHint({ senderClientId = null, senderName = '', serviceTitle, recipientName = '', recipientPhone }) {
    const normalizedPhone = normalizePhone(recipientPhone);
    if (!normalizedPhone) {
      throw Object.assign(new Error('Valid recipient phone is required.'), { statusCode: 400 });
    }
    const id = genId();
    const row = {
      id,
      senderClientId: senderClientId ? Number(senderClientId) : null,
      senderNameEnc: senderName ? encryptField(keyRing, String(senderName).trim(), { aad: `gift_hints:sender:${id}` }) : null,
      serviceTitle: String(serviceTitle || 'ритуал истины').trim().slice(0, 120),
      recipientNameEnc: recipientName
        ? encryptField(keyRing, String(recipientName).trim(), { aad: `gift_hints:recipient_name:${id}` })
        : null,
      recipientPhoneEnc: encryptField(keyRing, normalizedPhone, { aad: `gift_hints:recipient_phone:${id}` }),
      recipientPhoneBidx: computeBlindIndex(keyRing, normalizedPhone, { context: 'gift_hints:phone' }),
      status: 'new',
      createdAt: new Date().toISOString(),
    };
    rawHints.set(id, row);
    pgExec(
      `INSERT INTO gift_hints (id, sender_client_id, sender_name_enc, service_title, recipient_name_enc, recipient_phone_enc, recipient_phone_bidx, status, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [row.id, row.senderClientId, row.senderNameEnc, row.serviceTitle, row.recipientNameEnc, row.recipientPhoneEnc, row.recipientPhoneBidx, row.status, row.createdAt],
    );
    return decryptHintRow(row);
  }

  function decryptHintRow(row) {
    return {
      id: row.id,
      senderClientId: row.senderClientId,
      senderName: row.senderNameEnc ? decryptField(keyRing, row.senderNameEnc, { aad: `gift_hints:sender:${row.id}` }) : '',
      serviceTitle: row.serviceTitle,
      recipientName: row.recipientNameEnc
        ? decryptField(keyRing, row.recipientNameEnc, { aad: `gift_hints:recipient_name:${row.id}` })
        : '',
      recipientPhone: decryptField(keyRing, row.recipientPhoneEnc, { aad: `gift_hints:recipient_phone:${row.id}` }),
      status: row.status,
      createdAt: row.createdAt,
    };
  }

  function listGiftHints() {
    return [...rawHints.values()].map(decryptHintRow).reverse();
  }

  function updateGiftHintStatus(id, status) {
    const row = rawHints.get(Number(id));
    if (!row) return null;
    if (!['new', 'contacted', 'completed', 'archived'].includes(status)) {
      throw Object.assign(new Error('Invalid hint status.'), { statusCode: 400 });
    }
    row.status = status;
    pgExec('UPDATE gift_hints SET status = $2 WHERE id = $1', [row.id, status]);
    return decryptHintRow(row);
  }

  // --- Subscriptions (with 1-click visit write-off) ---
  function listSubscriptions(clientId = null) {
    const all = [...subscriptions.values()];
    return clientId ? all.filter((s) => s.clientId === Number(clientId)) : all.reverse();
  }

  function createSubscription({ clientId = null, title = 'абонемент', totalVisits = 5 }) {
    const total = Math.max(1, Math.min(30, Number(totalVisits) || 5));
    const id = genId();
    const claimToken = crypto.randomBytes(16).toString('base64url');
    const sub = {
      id,
      clientId: clientId ? Number(clientId) : null,
      title: String(title || 'абонемент').trim().slice(0, 100),
      totalVisits: total,
      usedVisits: 0,
      claimTokenHash: hashToken(claimToken),
      claimedAt: clientId ? new Date().toISOString() : null,
      createdAt: new Date().toISOString(),
    };
    subscriptions.set(id, sub);
    pgExec(
      `INSERT INTO subscriptions (id, client_id, title, total_visits, used_visits, claim_token_hash, claimed_at, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [sub.id, sub.clientId, sub.title, sub.totalVisits, sub.usedVisits, sub.claimTokenHash, sub.claimedAt, sub.createdAt],
    );
    return { subscription: sub, claimUrl: `/claim?type=subscription&token=${claimToken}` };
  }

  function consumeSubscriptionVisit(id) {
    const sub = subscriptions.get(Number(id));
    if (!sub) return null;
    if (sub.usedVisits >= sub.totalVisits) {
      throw Object.assign(new Error('No visits left on this subscription.'), { statusCode: 409 });
    }
    sub.usedVisits += 1;
    sub.updatedAt = new Date().toISOString();
    pgExec('UPDATE subscriptions SET used_visits = $2 WHERE id = $1', [sub.id, sub.usedVisits]);
    return sub;
  }

  // --- Certificates (2 kinds: deposit / service + claim link) ---
  function listCertificates(clientId = null) {
    const all = [...certificates.values()];
    return clientId ? all.filter((c) => c.clientId === Number(clientId)) : all.reverse();
  }

  function createCertificate({ clientId = null, kind = 'deposit', amountRub = 5000, serviceTitle = '' }) {
    const safeKind = kind === 'service' ? 'service' : 'deposit';
    const id = genId();
    const claimToken = crypto.randomBytes(16).toString('base64url');
    const amount = Math.max(0, Math.round(Number(amountRub) || 0));
    if (safeKind === 'deposit' && amount <= 0) {
      throw Object.assign(new Error('Номинал депозитного сертификата должен быть больше 0 ₽.'), { statusCode: 400 });
    }
    const cleanService = safeKind === 'service' ? String(serviceTitle || 'ритуал истины').trim().slice(0, 120) : '';
    const cert = {
      id,
      clientId: clientId ? Number(clientId) : null,
      kind: safeKind,
      amountRub: safeKind === 'deposit' ? amount : 0,
      balanceRub: safeKind === 'deposit' ? amount : 0,
      serviceTitle: cleanService,
      status: 'active',
      claimTokenHash: hashToken(claimToken),
      claimedAt: clientId ? new Date().toISOString() : null,
      usedAt: null,
      createdAt: new Date().toISOString(),
    };
    certificates.set(id, cert);
    pgExec(
      `INSERT INTO certificates (id, client_id, kind, amount_rub, balance_rub, service_title, claim_token_hash, claimed_at, used_at, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [cert.id, cert.clientId, cert.kind, cert.amountRub, cert.balanceRub, cert.serviceTitle, cert.claimTokenHash, cert.claimedAt, cert.usedAt, cert.createdAt],
    );
    return { certificate: cert, claimUrl: `/claim?type=certificate&token=${claimToken}` };
  }

  function redeemCertificate(id, { amountRub } = {}) {
    const cert = certificates.get(Number(id));
    if (!cert) return null;
    if (cert.status === 'used' || cert.usedAt) {
      throw Object.assign(new Error('Сертификат уже полностью использован.'), { statusCode: 409 });
    }
    const nowIso = new Date().toISOString();
    let spentRub = 0;
    if (cert.kind === 'deposit') {
      const currentBalance = Math.max(0, Number(cert.balanceRub ?? cert.amountRub) || 0);
      if (currentBalance <= 0) {
        cert.status = 'used';
        cert.usedAt = nowIso;
        throw Object.assign(new Error('Баланс сертификата уже равен 0 ₽.'), { statusCode: 409 });
      }
      const requested = amountRub === undefined || amountRub === null || amountRub === ''
        ? currentBalance
        : Math.round(Number(amountRub));
      if (!Number.isFinite(requested) || requested <= 0) {
        throw Object.assign(new Error('Сумма списания должна быть больше 0 ₽.'), { statusCode: 400 });
      }
      spentRub = Math.min(currentBalance, requested);
      cert.balanceRub = currentBalance - spentRub;
      if (cert.balanceRub <= 0) {
        cert.balanceRub = 0;
        cert.status = 'used';
        cert.usedAt = nowIso;
      }
    } else {
      cert.status = 'used';
      cert.usedAt = nowIso;
    }
    pgExec('UPDATE certificates SET balance_rub = $2, used_at = $3 WHERE id = $1', [
      cert.id,
      cert.balanceRub,
      cert.usedAt,
    ]);
    return { certificate: { ...cert }, spentRub };
  }

  function deleteCertificate(id) {
    const numId = Number(id);
    if (!certificates.has(numId)) return false;
    certificates.delete(numId);
    pgExec('DELETE FROM certificates WHERE id = $1', [numId]);
    return true;
  }

  function getClaimPreview({ type, token }) {
    const cleanToken = String(token || '').trim();
    if (!cleanToken) {
      throw Object.assign(new Error('Некорректная ссылка активации.'), { statusCode: 400 });
    }
    const tokenHash = hashToken(cleanToken);
    const onboarding = structuredClone(settings.certificateOnboarding || DEFAULT_CERTIFICATE_ONBOARDING);

    if (type === 'certificate') {
      const cert = [...certificates.values()].find((c) => c.claimTokenHash === tokenHash);
      if (!cert) {
        throw Object.assign(new Error('Сертификат по этой ссылке не найден.'), { statusCode: 404 });
      }
      return {
        type: 'certificate',
        claimed: Boolean(cert.claimedAt || cert.clientId || cert.usedAt || cert.status === 'used'),
        kind: cert.kind,
        amountRub: cert.amountRub,
        balanceRub: cert.balanceRub,
        serviceTitle: cert.serviceTitle,
        onboarding,
      };
    }

    if (type === 'subscription') {
      const sub = [...subscriptions.values()].find((s) => s.claimTokenHash === tokenHash);
      if (!sub) {
        throw Object.assign(new Error('Абонемент по этой ссылке не найден.'), { statusCode: 404 });
      }
      return {
        type: 'subscription',
        claimed: Boolean(sub.claimedAt || sub.clientId),
        title: sub.title,
        totalVisits: sub.totalVisits,
        usedVisits: sub.usedVisits,
        onboarding,
      };
    }

    throw Object.assign(new Error('Неизвестный тип ссылки.'), { statusCode: 400 });
  }

  function claimByToken({ type, token, clientId }) {
    const cleanToken = String(token || '').trim();
    const cid = Number(clientId);
    if (!cleanToken || !Number.isFinite(cid) || cid <= 0) {
      throw Object.assign(new Error('Некорректный токен активации.'), { statusCode: 400 });
    }
    const tokenHash = hashToken(cleanToken);
    const nowIso = new Date().toISOString();

    if (type === 'subscription') {
      const sub = [...subscriptions.values()].find((s) => s.claimTokenHash === tokenHash);
      if (!sub) {
        throw Object.assign(new Error('Абонемент по этой ссылке не найден.'), { statusCode: 404 });
      }
      if (sub.claimedAt || (sub.clientId && sub.clientId !== cid)) {
        throw Object.assign(new Error('Этот абонемент уже активирован.'), { statusCode: 409 });
      }
      sub.clientId = cid;
      sub.claimedAt = nowIso;
      pgExec('UPDATE subscriptions SET client_id = $2, claimed_at = $3 WHERE id = $1', [sub.id, cid, nowIso]);
      return { type: 'subscription', subscription: { ...sub } };
    }

    if (type === 'certificate') {
      const cert = [...certificates.values()].find((c) => c.claimTokenHash === tokenHash);
      if (!cert) {
        throw Object.assign(new Error('Сертификат по этой ссылке не найден.'), { statusCode: 404 });
      }
      if (cert.usedAt || cert.status === 'used') {
        throw Object.assign(new Error('Этот сертификат уже использован.'), { statusCode: 409 });
      }
      if (cert.claimedAt || (cert.clientId && cert.clientId !== cid)) {
        throw Object.assign(new Error('Этот сертификат уже активирован.'), { statusCode: 409 });
      }
      cert.clientId = cid;
      cert.claimedAt = nowIso;
      pgExec('UPDATE certificates SET client_id = $2, claimed_at = $3 WHERE id = $1', [cert.id, cid, nowIso]);
      return { type: 'certificate', certificate: { ...cert } };
    }

    throw Object.assign(new Error('Неизвестный тип активации.'), { statusCode: 400 });
  }

  // --- Loyalty Accounts & 6-digit Redemption Codes ---
  function getOrCreateLoyaltyAccount(clientId) {
    const cid = Number(clientId);
    if (!loyaltyAccounts.has(cid)) {
      const fresh = {
        clientId: cid,
        points: 0,
        visitsCount: 0,
        cardNumber: `ISTINA ${String(1000 + cid).slice(-4)} ${String(4800 + cid * 7).slice(-4)}`,
        updatedAt: new Date().toISOString(),
      };
      loyaltyAccounts.set(cid, fresh);
      pgExec(
        `INSERT INTO loyalty_accounts (client_id, points, visits_count, card_number, updated_at)
         VALUES ($1, $2, $3, $4, NOW()) ON CONFLICT (client_id) DO NOTHING`,
        [fresh.clientId, fresh.points, fresh.visitsCount, fresh.cardNumber],
      );
    }
    const acc = loyaltyAccounts.get(cid);
    const ttlDays = Number(settings.loyaltyPointsTtlDays) || 0;
    let pointsExpiresAt = null;
    if (ttlDays > 0 && acc.points > 0 && acc.updatedAt) {
      const updatedMs = Date.parse(acc.updatedAt);
      if (Number.isFinite(updatedMs)) {
        const expiresMs = updatedMs + ttlDays * 86400 * 1000;
        if (Date.now() > expiresMs) {
          acc.points = 0;
          acc.updatedAt = new Date().toISOString();
          pgExec('UPDATE loyalty_accounts SET points = 0, updated_at = NOW() WHERE client_id = $1', [acc.clientId]);
        } else {
          pointsExpiresAt = new Date(expiresMs).toISOString();
        }
      }
    }
    const tier = [...settings.loyaltyTiers]
      .sort((a, b) => b.minVisits - a.minVisits)
      .find((t) => acc.visitsCount >= t.minVisits) || settings.loyaltyTiers[0];
    return {
      ...acc,
      tierName: tier.name,
      tierPercent: tier.percent,
      maxSpendPercent: Number(settings.loyaltyMaxSpendPercent) || 10,
      pointsTtlDays: ttlDays,
      pointsExpiresAt,
    };
  }

  function listLoyaltyAccounts() {
    return [...loyaltyAccounts.keys()].map((cid) => getOrCreateLoyaltyAccount(cid));
  }

  function adjustLoyaltyPoints(clientId, deltaPoints, deltaVisits = 0) {
    const acc = getOrCreateLoyaltyAccount(clientId);
    const raw = loyaltyAccounts.get(Number(clientId));
    raw.points = Math.max(0, raw.points + (Number(deltaPoints) || 0));
    raw.visitsCount = Math.max(0, raw.visitsCount + (Number(deltaVisits) || 0));
    raw.updatedAt = new Date().toISOString();
    pgExec(
      `INSERT INTO loyalty_accounts (client_id, points, visits_count, card_number, updated_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (client_id) DO UPDATE
       SET points = EXCLUDED.points, visits_count = EXCLUDED.visits_count, updated_at = NOW()`,
      [raw.clientId, raw.points, raw.visitsCount, raw.cardNumber],
    );
    return getOrCreateLoyaltyAccount(clientId);
  }

  function issueLoyaltyCode(clientId, serviceTitle = 'визит истины') {
    const nowMs = Date.now();
    for (const [k, rec] of loyaltyCodes.entries()) {
      if (rec.usedAt || nowMs > Date.parse(rec.expiresAt)) {
        loyaltyCodes.delete(k);
      }
    }
    const rawCode = String(crypto.randomInt(100000, 999999));
    const expiresAt = new Date(nowMs + 10 * 60 * 1000).toISOString();
    loyaltyCodes.set(rawCode, {
      clientId: Number(clientId),
      serviceTitle: String(serviceTitle || 'визит истины'),
      expiresAt,
      usedAt: null,
    });
    return { code: `${rawCode.slice(0, 3)} ${rawCode.slice(3)}`, rawCode, expiresAt };
  }

  function redeemLoyaltyCode(codeInput, pointsToSpend = 0, servicePriceRub = 0, servicesList = null) {
    const clean = String(codeInput || '').replace(/\D/g, '');
    const rec = loyaltyCodes.get(clean);
    if (!rec) {
      throw Object.assign(new Error('Loyalty code not found.'), { statusCode: 404 });
    }
    if (rec.usedAt) {
      throw Object.assign(new Error('Loyalty code already used.'), { statusCode: 409 });
    }
    if (Date.now() > Date.parse(rec.expiresAt)) {
      throw Object.assign(new Error('Loyalty code expired.'), { statusCode: 410 });
    }
    const spend = Math.max(0, Math.round(Number(pointsToSpend) || 0));
    const currentAcc = getOrCreateLoyaltyAccount(rec.clientId);
    if (spend > currentAcc.points) {
      throw Object.assign(new Error(`Недостаточно баллов на карте (доступно ${currentAcc.points}).`), { statusCode: 400 });
    }
    const maxPct = Number(settings.loyaltyMaxSpendPercent) || 10;
    let price = Math.max(0, Number(servicePriceRub) || 0);
    if (!price && Array.isArray(servicesList) && rec.serviceTitle) {
      const targetTitle = String(rec.serviceTitle).trim().toLowerCase();
      const matched = servicesList.find(
        (s) => String(s?.name || s?.title || '').trim().toLowerCase() === targetTitle,
      );
      if (matched && Number(matched.priceRub) > 0) {
        price = Number(matched.priceRub);
      }
    }
    if (price > 0) {
      const maxAllowed = Math.floor((price * maxPct) / 100);
      if (spend > maxAllowed) {
        throw Object.assign(
          new Error(`Максимум к списанию: ${maxAllowed} баллов (${maxPct}% от услуги).`),
          { statusCode: 400 },
        );
      }
    }
    const acc = adjustLoyaltyPoints(rec.clientId, -spend, 0);
    rec.usedAt = new Date().toISOString();
    return {
      redeemed: true,
      clientId: rec.clientId,
      serviceTitle: rec.serviceTitle,
      spentPoints: spend,
      account: acc,
    };
  }

  // --- Visit Ratings («как вам визит?») ---
  function createVisitRating({ clientId = null, appointmentId = null, score, comment = '' }) {
    const numScore = Math.max(0, Math.min(100, Math.round(Number(score))));
    if (!Number.isFinite(numScore)) {
      throw Object.assign(new Error('Score 0..100 is required.'), { statusCode: 400 });
    }
    const id = genId();
    const item = {
      id,
      clientId: clientId ? Number(clientId) : null,
      appointmentId: appointmentId ? Number(appointmentId) : null,
      score: numScore,
      commentEnc: comment ? encryptField(keyRing, String(comment).trim().slice(0, 500), { aad: `ratings:comment:${id}` }) : null,
      createdAt: new Date().toISOString(),
    };
    ratings.set(id, item);
    pgExec(
      `INSERT INTO visit_ratings (id, client_id, appointment_id, score, comment_enc, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [item.id, item.clientId, item.appointmentId, item.score, item.commentEnc, item.createdAt],
    );
    return {
      id: item.id,
      clientId: item.clientId,
      appointmentId: item.appointmentId,
      score: item.score,
      comment: comment ? String(comment).trim().slice(0, 500) : '',
      createdAt: item.createdAt,
    };
  }

  function listVisitRatings() {
    return [...ratings.values()]
      .map((item) => ({
        id: item.id,
        clientId: item.clientId,
        appointmentId: item.appointmentId,
        score: item.score,
        comment: item.commentEnc ? decryptField(keyRing, item.commentEnc, { aad: `ratings:comment:${item.id}` }) : '',
        createdAt: item.createdAt,
      }))
      .reverse();
  }

  // --- Client Rider Answers & Masseur Notes ---
  function saveClientRider(clientId, { answers, masseurNotes } = {}) {
    const cid = Number(clientId);
    const existing = getClientRider(cid);
    const payload = {
      answers: answers !== undefined ? answers || {} : existing?.answers || {},
      masseurNotes:
        masseurNotes !== undefined
          ? String(masseurNotes || '').trim().slice(0, 500)
          : String(existing?.masseurNotes || '').trim().slice(0, 500),
      updatedAt: new Date().toISOString(),
    };
    const enc = encryptField(keyRing, JSON.stringify(payload), { aad: `riders:data:${cid}` });
    clientRiders.set(cid, enc);
    pgExec(
      `INSERT INTO client_riders (client_id, data_enc, updated_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (client_id) DO UPDATE SET data_enc = EXCLUDED.data_enc, updated_at = NOW()`,
      [cid, enc],
    );
    return payload;
  }

  function getClientRider(clientId) {
    const cid = Number(clientId);
    const enc = clientRiders.get(cid);
    if (!enc) return null;
    return JSON.parse(decryptField(keyRing, enc, { aad: `riders:data:${cid}` }));
  }

  function listClientRiders(limit = 100) {
    const out = [];
    for (const [cid, enc] of clientRiders.entries()) {
      try {
        const data = JSON.parse(decryptField(keyRing, enc, { aad: `riders:data:${cid}` }));
        const answers = data?.answers && typeof data.answers === 'object' ? data.answers : {};
        const hasAnswers = Object.values(answers).some((v) =>
          Array.isArray(v) ? v.length > 0 : String(v ?? '').trim().length > 0,
        );
        const masseurNotes = String(data?.masseurNotes || '').trim();
        if (!hasAnswers && !masseurNotes) continue;
        out.push({
          clientId: Number(cid),
          answers,
          masseurNotes,
          updatedAt: data?.updatedAt || null,
        });
      } catch {
        // Пропускаем повреждённые записи, не ломая весь список
      }
    }
    out.sort((a, b) => {
      const ta = a.updatedAt ? Date.parse(a.updatedAt) : 0;
      const tb = b.updatedAt ? Date.parse(b.updatedAt) : 0;
      if (tb !== ta) return tb - ta;
      return b.clientId - a.clientId;
    });
    const maxItems = Math.max(1, Math.min(200, Number(limit) || 100));
    return out.slice(0, maxItems);
  }

  // --- Client Notifications (read / unread persistence) ---
  function createClientNotification({ clientId = 0, title, body = '' }) {
    const cleanTitle = String(title || '').trim().slice(0, 160);
    if (!cleanTitle) {
      throw new Error('Notification title is required.');
    }
    const id = genId();
    const cid = clientId == null ? 0 : Number(clientId);
    const now = new Date();
    const item = {
      id,
      clientId: cid,
      title: cleanTitle,
      body: String(body || '').trim().slice(0, 500),
      isRead: false,
      readAt: null,
      createdAt: now.toISOString(),
      time: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
    };
    notifications.set(id, item);
    pgExec(
      `INSERT INTO client_notifications (id, client_id, title, body, is_read, created_at)
       VALUES ($1, $2, $3, $4, FALSE, $5)`,
      [item.id, item.clientId || null, item.title, item.body, item.createdAt],
    );
    return { ...item };
  }

  function listClientNotifications(clientId = 0) {
    const cid = clientId == null ? 0 : Number(clientId);
    const list = [...notifications.values()]
      .filter((n) => n.clientId === cid || n.clientId === 0)
      .sort((a, b) => b.id - a.id)
      .slice(0, 40)
      .map((n) => {
        if (n.clientId === 0) {
          const readers = broadcastReadBy.get(n.id);
          const isRead = cid > 0 ? Boolean(readers?.has(cid)) : Boolean(n.isRead);
          return { ...n, isRead };
        }
        return { ...n };
      });
    const unreadCount = list.filter((n) => !n.isRead).length;
    return { notifications: list, unreadCount };
  }

  function markClientNotificationsRead(clientId = 0, ids = null) {
    const cid = clientId == null ? 0 : Number(clientId);
    if (!Number.isFinite(cid) || cid <= 0) {
      return { updated: 0, ...listClientNotifications(0) };
    }
    const idSet = Array.isArray(ids) && ids.length > 0 ? new Set(ids.map((x) => Number(x))) : null;
    const nowIso = new Date().toISOString();
    let updated = 0;
    for (const item of notifications.values()) {
      if (item.clientId !== cid && item.clientId !== 0) continue;
      if (idSet && !idSet.has(item.id)) continue;
      if (item.clientId === 0 && cid > 0) {
        let readers = broadcastReadBy.get(item.id);
        if (!readers) {
          readers = new Set();
          broadcastReadBy.set(item.id, readers);
        }
        if (!readers.has(cid)) {
          readers.add(cid);
          updated += 1;
          persistBroadcastReadBy();
        }
        continue;
      }
      if (!item.isRead) {
        item.isRead = true;
        item.readAt = nowIso;
        updated += 1;
        pgExec('UPDATE client_notifications SET is_read = TRUE, read_at = $2 WHERE id = $1', [item.id, nowIso]);
      }
    }
    return { updated, ...listClientNotifications(cid) };
  }

  function getClientReviewBonusState(clientId) {
    const cid = Number(clientId);
    const claim = reviewBonusClaims.get(cid);
    return claim ? { ...claim } : null;
  }

  function listReviewBonusClaims() {
    const now = Date.now();
    return [...reviewBonusClaims.values()]
      .map((c) => ({
        ...c,
        overdue: c.status === 'pending' && Number.isFinite(Date.parse(c.moderationEndsAt)) && now > Date.parse(c.moderationEndsAt),
      }))
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }

  function submitReviewBonusClaim({
    clientId,
    clientName = '',
    yandexLogin = '',
    yandexFirstName = '',
    yandexLastName = '',
    yandexEmail = '',
  }) {
    const cid = Number(clientId);
    if (!Number.isFinite(cid) || cid <= 0) {
      throw Object.assign(new Error('Invalid clientId.'), { statusCode: 400 });
    }
    if (!settings.reviewBonusEnabled) {
      throw Object.assign(new Error('Акция бонусов за отзыв сейчас отключена.'), { statusCode: 403 });
    }
    const existing = reviewBonusClaims.get(cid);
    if (existing && (existing.status === 'pending' || existing.status === 'approved')) {
      return { ...existing, alreadySubmitted: true };
    }
    const now = Date.now();
    const hours = Math.max(1, Number(settings.reviewBonusModerationHours) || 24);
    const points = Math.max(0, Number(settings.reviewBonusPoints) || 0);
    const claim = {
      clientId: cid,
      clientName: String(clientName || '').trim().slice(0, 120) || `клиент #${cid}`,
      yandexLogin: String(yandexLogin || '').trim().slice(0, 120),
      yandexFirstName: String(yandexFirstName || '').trim().slice(0, 80),
      yandexLastName: String(yandexLastName || '').trim().slice(0, 80),
      yandexEmail: String(yandexEmail || '').trim().slice(0, 160),
      status: 'pending',
      points,
      createdAt: new Date(now).toISOString(),
      moderationEndsAt: new Date(now + hours * 3600 * 1000).toISOString(),
      resolvedAt: null,
      resolvedBy: '',
    };
    reviewBonusClaims.set(cid, claim);
    persistReviewBonusClaims();
    return { ...claim, alreadySubmitted: false };
  }

  function resolveReviewBonusClaim(clientId, decision, actorEmail = 'admin') {
    const cid = Number(clientId);
    const claim = reviewBonusClaims.get(cid);
    if (!claim) {
      throw Object.assign(new Error('Заявка на бонус за отзыв не найдена.'), { statusCode: 404 });
    }
    if (claim.status !== 'pending') {
      throw Object.assign(new Error('Эта заявка уже обработана.'), { statusCode: 409 });
    }
    if (decision !== 'approve' && decision !== 'reject') {
      throw Object.assign(new Error('Некорректное решение (approve / reject).'), { statusCode: 400 });
    }
    claim.status = decision === 'approve' ? 'approved' : 'rejected';
    claim.resolvedAt = new Date().toISOString();
    claim.resolvedBy = String(actorEmail || 'admin').slice(0, 120);
    let account = null;
    if (decision === 'approve' && claim.points > 0) {
      account = adjustLoyaltyPoints(cid, claim.points, 0);
      createClientNotification({
        clientId: cid,
        title: `начислено +${claim.points} бонусов`,
        body: 'спасибо за отзыв на Яндекс Картах, бонусы уже на вашей карте лояльности',
      });
    }
    persistReviewBonusClaims();
    return { claim: { ...claim }, account };
  }

  function purgeClientCache(clientId) {
    const cid = Number(clientId);
    if (!Number.isFinite(cid) || cid <= 0) return;
    clientRiders.delete(cid);
    reviewBonusClaims.delete(cid);
    persistReviewBonusClaims();
    for (const [id, n] of notifications.entries()) {
      if (n.clientId === cid) notifications.delete(id);
    }
    for (const sub of subscriptions.values()) {
      if (sub.clientId === cid) sub.clientId = null;
    }
    for (const cert of certificates.values()) {
      if (cert.clientId === cid) cert.clientId = null;
    }
    for (const [id, r] of ratings.entries()) {
      if (r.clientId === cid) ratings.delete(id);
    }
    for (const h of rawHints.values()) {
      if (h.senderClientId === cid) {
        h.senderClientId = null;
        h.senderNameEnc = null;
      }
    }
    loyaltyAccounts.delete(cid);
    let broadcastChanged = false;
    for (const readers of broadcastReadBy.values()) {
      if (readers.delete(cid)) broadcastChanged = true;
    }
    if (broadcastChanged) persistBroadcastReadBy();
  }

  async function hydrateFromPostgres() {
    if (!pool) return;
    try {
      await pool.query("ALTER TABLE services ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT ''").catch(() => {});
      await pool.query('ALTER TABLE masters ADD COLUMN IF NOT EXISTS experience_years INTEGER NOT NULL DEFAULT 0').catch(() => {});
      await pool.query("ALTER TABLE masters ADD COLUMN IF NOT EXISTS bio TEXT NOT NULL DEFAULT ''").catch(() => {});
      await pool.query("ALTER TABLE masters ADD COLUMN IF NOT EXISTS video_url TEXT NOT NULL DEFAULT ''").catch(() => {});
      await pool.query('ALTER TABLE gift_hints ADD COLUMN IF NOT EXISTS sender_name_enc TEXT').catch(() => {});
      await pool.query('ALTER TABLE certificates ADD COLUMN IF NOT EXISTS used_at TIMESTAMPTZ').catch(() => {});
      await pool.query('ALTER TABLE loyalty_accounts ADD COLUMN IF NOT EXISTS visits_count INTEGER NOT NULL DEFAULT 0').catch(() => {});
      const sRes = await pool.query("SELECT value_json FROM studio_settings WHERE key = 'studio'");
      if (sRes.rows[0]?.value_json) {
        settings = { ...structuredClone(DEFAULT_STUDIO_SETTINGS), ...sRes.rows[0].value_json };
      }

      const rbRes = await pool.query("SELECT value_json FROM studio_settings WHERE key = 'review_bonus_claims'");
      if (Array.isArray(rbRes.rows[0]?.value_json)) {
        reviewBonusClaims.clear();
        for (const c of rbRes.rows[0].value_json) {
          if (c && Number.isFinite(Number(c.clientId))) {
            reviewBonusClaims.set(Number(c.clientId), c);
          }
        }
      }

      const brRes = await pool.query("SELECT value_json FROM studio_settings WHERE key = 'broadcast_read_by'");
      if (brRes.rows[0]?.value_json && typeof brRes.rows[0].value_json === 'object') {
        broadcastReadBy.clear();
        for (const [k, arr] of Object.entries(brRes.rows[0].value_json)) {
          const nid = Number(k);
          if (Number.isFinite(nid) && Array.isArray(arr)) {
            broadcastReadBy.set(
              nid,
              new Set(arr.map((x) => Number(x)).filter((x) => Number.isFinite(x) && x > 0)),
            );
          }
        }
      }

      const invItemsRes = await pool.query("SELECT value_json FROM studio_settings WHERE key = 'inventory_items'");
      if (Array.isArray(invItemsRes.rows[0]?.value_json)) {
        inventoryItems.clear();
        for (const item of invItemsRes.rows[0].value_json) {
          const id = Number(item?.id);
          if (Number.isFinite(id) && id > 0 && item?.name) {
            bumpId(id);
            inventoryItems.set(id, {
              id,
              name: String(item.name).trim(),
              category: String(item.category || 'расходники').trim() || 'расходники',
              unit: String(item.unit || 'шт').trim() || 'шт',
              quantity: Math.max(0, Number(item.quantity) || 0),
              minQuantity: Math.max(0, Number(item.minQuantity) || 0),
              defaultStep: Math.max(0.1, Number(item.defaultStep) || 1),
              costPerUnitRub: Math.max(0, Number(item.costPerUnitRub) || 0),
              supplier: String(item.supplier || '').trim(),
              notes: String(item.notes || '').trim(),
              serviceLinks: Array.isArray(item.serviceLinks)
                ? item.serviceLinks
                    .map((l) => ({
                      serviceId: Number(l?.serviceId),
                      amount: Math.max(0.1, Number(l?.amount) || 1),
                    }))
                    .filter((l) => Number.isFinite(l.serviceId) && l.serviceId > 0)
                : [],
              updatedAt: item.updatedAt || new Date().toISOString(),
            });
          }
        }
      }

      const invLogsRes = await pool.query("SELECT value_json FROM studio_settings WHERE key = 'inventory_logs'");
      if (Array.isArray(invLogsRes.rows[0]?.value_json)) {
        inventoryLogs.length = 0;
        for (const log of invLogsRes.rows[0].value_json.slice(0, 200)) {
          if (log && log.itemName) {
            bumpId(log.id);
            inventoryLogs.push(log);
          }
        }
      }

      const mRes = await pool.query('SELECT * FROM masters ORDER BY id ASC');
      masters.clear();
      for (const r of mRes.rows) {
        bumpId(r.id);
        masters.set(Number(r.id), {
          id: Number(r.id),
          name: r.name,
          experienceYears: Number(r.experience_years || 0),
          experienceLabel: r.specialization || r.specialty || `${Number(r.experience_years || 0)} лет опыта`,
          bio: r.bio || '',
          videoUrl: r.video_url || '',
          isActive: r.is_active !== false,
          updatedAt: new Date(r.created_at || Date.now()).toISOString(),
        });
      }

      const hRes = await pool.query('SELECT * FROM gift_hints ORDER BY id ASC');
      for (const r of hRes.rows) {
        bumpId(r.id);
        rawHints.set(Number(r.id), {
          id: Number(r.id),
          senderClientId: r.sender_client_id ? Number(r.sender_client_id) : null,
          senderNameEnc: r.sender_name_enc || null,
          serviceTitle: r.service_title,
          recipientNameEnc: r.recipient_name_enc,
          recipientPhoneEnc: r.recipient_phone_enc,
          recipientPhoneBidx: r.recipient_phone_bidx,
          status: r.status,
          createdAt: new Date(r.created_at).toISOString(),
        });
      }

      const subRes = await pool.query('SELECT * FROM subscriptions ORDER BY id ASC');
      for (const r of subRes.rows) {
        bumpId(r.id);
        subscriptions.set(Number(r.id), {
          id: Number(r.id),
          clientId: r.client_id ? Number(r.client_id) : null,
          title: r.title,
          totalVisits: Number(r.total_visits),
          usedVisits: Number(r.used_visits),
          claimTokenHash: r.claim_token_hash,
          claimedAt: r.claimed_at ? new Date(r.claimed_at).toISOString() : null,
          createdAt: new Date(r.created_at).toISOString(),
        });
      }

      const certRes = await pool.query('SELECT * FROM certificates ORDER BY id ASC');
      for (const r of certRes.rows) {
        bumpId(r.id);
        const balanceRub = Number(r.balance_rub);
        const usedAt = r.used_at ? new Date(r.used_at).toISOString() : null;
        const isUsed = Boolean(usedAt) || (r.kind === 'deposit' && balanceRub <= 0);
        certificates.set(Number(r.id), {
          id: Number(r.id),
          clientId: r.client_id ? Number(r.client_id) : null,
          kind: r.kind,
          amountRub: Number(r.amount_rub),
          balanceRub,
          serviceTitle: r.service_title || '',
          status: isUsed ? 'used' : 'active',
          claimTokenHash: r.claim_token_hash,
          claimedAt: r.claimed_at ? new Date(r.claimed_at).toISOString() : null,
          usedAt,
          createdAt: new Date(r.created_at).toISOString(),
        });
      }

      const loyRes = await pool.query('SELECT * FROM loyalty_accounts');
      for (const r of loyRes.rows) {
        loyaltyAccounts.set(Number(r.client_id), {
          clientId: Number(r.client_id),
          points: Number(r.points || 0),
          visitsCount: Number(r.visits_count || 0),
          cardNumber: r.card_number,
          updatedAt: new Date(r.updated_at).toISOString(),
        });
      }

      const rRes = await pool.query('SELECT * FROM visit_ratings ORDER BY id ASC');
      for (const r of rRes.rows) {
        bumpId(r.id);
        ratings.set(Number(r.id), {
          id: Number(r.id),
          clientId: r.client_id ? Number(r.client_id) : null,
          appointmentId: r.appointment_id ? Number(r.appointment_id) : null,
          score: Number(r.score),
          commentEnc: r.comment_enc,
          createdAt: new Date(r.created_at).toISOString(),
        });
      }

      const ridRes = await pool.query('SELECT * FROM client_riders');
      for (const r of ridRes.rows) {
        clientRiders.set(Number(r.client_id), r.data_enc);
      }

      const nRes = await pool.query('SELECT * FROM client_notifications ORDER BY id DESC LIMIT 200');
      for (const r of nRes.rows) {
        bumpId(r.id);
        const dt = new Date(r.created_at);
        notifications.set(Number(r.id), {
          id: Number(r.id),
          clientId: r.client_id ? Number(r.client_id) : 0,
          title: r.title,
          body: r.body || '',
          isRead: Boolean(r.is_read),
          readAt: r.read_at ? new Date(r.read_at).toISOString() : null,
          createdAt: dt.toISOString(),
          time: `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`,
        });
      }
    } catch (err) {
      console.error('[mvp-pg] hydrate failed:', err.message);
    }
  }

  function roundQty(val) {
    return Math.round((Number(val) || 0) * 100) / 100;
  }

  function listInventory() {
    const items = [...inventoryItems.values()].sort((a, b) => {
      const aLow = a.quantity <= a.minQuantity ? 0 : 1;
      const bLow = b.quantity <= b.minQuantity ? 0 : 1;
      if (aLow !== bLow) return aLow - bLow;
      return a.name.localeCompare(b.name, 'ru');
    });
    const categories = [...new Set(items.map((i) => i.category).filter(Boolean))].sort((a, b) =>
      a.localeCompare(b, 'ru'),
    );
    let lowStockCount = 0;
    let outOfStockCount = 0;
    let totalValueRub = 0;
    for (const item of items) {
      if (item.quantity <= 0) outOfStockCount += 1;
      if (item.quantity <= item.minQuantity) lowStockCount += 1;
      totalValueRub += item.quantity * (item.costPerUnitRub || 0);
    }
    return {
      items,
      logs: inventoryLogs.slice(0, 120),
      summary: {
        totalItems: items.length,
        lowStockCount,
        outOfStockCount,
        totalValueRub: Math.round(totalValueRub),
        categories,
      },
    };
  }

  function upsertInventoryItem(payload = {}, { actorEmail = 'admin' } = {}) {
    const name = String(payload.name || '').trim().slice(0, 140);
    if (!name) {
      throw Object.assign(new Error('Укажите название расходника.'), { statusCode: 400 });
    }
    const existingId = Number(payload.id);
    const existing = Number.isFinite(existingId) && existingId > 0 ? inventoryItems.get(existingId) : null;
    const id = existing ? existing.id : genId();
    const category = String(payload.category || existing?.category || 'расходники').trim().slice(0, 60) || 'расходники';
    const unit = String(payload.unit || existing?.unit || 'шт').trim().slice(0, 24) || 'шт';
    const quantity = payload.quantity !== undefined ? Math.max(0, roundQty(payload.quantity)) : existing?.quantity ?? 0;
    const minQuantity =
      payload.minQuantity !== undefined ? Math.max(0, roundQty(payload.minQuantity)) : existing?.minQuantity ?? 0;
    const defaultStep =
      payload.defaultStep !== undefined ? Math.max(0.1, roundQty(payload.defaultStep)) : existing?.defaultStep ?? 1;
    const costPerUnitRub =
      payload.costPerUnitRub !== undefined
        ? Math.max(0, roundQty(payload.costPerUnitRub))
        : existing?.costPerUnitRub ?? 0;
    const supplier =
      payload.supplier !== undefined ? String(payload.supplier || '').trim().slice(0, 160) : existing?.supplier || '';
    const notes =
      payload.notes !== undefined ? String(payload.notes || '').trim().slice(0, 300) : existing?.notes || '';
    const serviceLinks = Array.isArray(payload.serviceLinks)
      ? payload.serviceLinks
          .map((l) => ({
            serviceId: Number(l?.serviceId),
            amount: Math.max(0.1, roundQty(l?.amount || 1)),
          }))
          .filter((l) => Number.isFinite(l.serviceId) && l.serviceId > 0)
      : existing?.serviceLinks || [];

    const prevQty = existing ? existing.quantity : 0;
    const item = {
      id,
      name,
      category,
      unit,
      quantity,
      minQuantity,
      defaultStep,
      costPerUnitRub,
      supplier,
      notes,
      serviceLinks,
      updatedAt: new Date().toISOString(),
    };
    inventoryItems.set(id, item);
    persistInventoryItems();

    if (!existing && quantity > 0) {
      inventoryLogs.unshift({
        id: genId(),
        itemId: id,
        itemName: name,
        unit,
        delta: quantity,
        quantityAfter: quantity,
        reason: 'начальный остаток',
        actorEmail,
        createdAt: item.updatedAt,
      });
      if (inventoryLogs.length > 200) inventoryLogs.length = 200;
      persistInventoryLogs();
    } else if (existing && quantity !== prevQty) {
      inventoryLogs.unshift({
        id: genId(),
        itemId: id,
        itemName: name,
        unit,
        delta: roundQty(quantity - prevQty),
        quantityAfter: quantity,
        reason: 'корректировка остатка',
        actorEmail,
        createdAt: item.updatedAt,
      });
      if (inventoryLogs.length > 200) inventoryLogs.length = 200;
      persistInventoryLogs();
    }
    return item;
  }

  function adjustInventoryItem({ id, delta, reason = '', actorEmail = 'admin' }) {
    const item = inventoryItems.get(Number(id));
    if (!item) {
      throw Object.assign(new Error('Расходник не найден.'), { statusCode: 404 });
    }
    const numDelta = roundQty(delta);
    if (!Number.isFinite(numDelta) || numDelta === 0) {
      throw Object.assign(new Error('Укажите ненулевое изменение количества.'), { statusCode: 400 });
    }
    const nextQty = Math.max(0, roundQty(item.quantity + numDelta));
    const appliedDelta = roundQty(nextQty - item.quantity);
    item.quantity = nextQty;
    item.updatedAt = new Date().toISOString();
    persistInventoryItems();

    const log = {
      id: genId(),
      itemId: item.id,
      itemName: item.name,
      unit: item.unit,
      delta: appliedDelta,
      quantityAfter: nextQty,
      reason: String(reason || (appliedDelta > 0 ? 'приход' : 'списание')).trim().slice(0, 140),
      actorEmail,
      createdAt: item.updatedAt,
    };
    inventoryLogs.unshift(log);
    if (inventoryLogs.length > 200) inventoryLogs.length = 200;
    persistInventoryLogs();
    return { item, log };
  }

  function setServiceInventoryRecipe(serviceId, recipeEntries = []) {
    const sid = Number(serviceId);
    if (!Number.isFinite(sid) || sid <= 0) return listInventory();
    const byItem = new Map();
    if (Array.isArray(recipeEntries)) {
      for (const entry of recipeEntries) {
        const iid = Number(entry?.itemId);
        const amt = roundQty(entry?.amount);
        if (Number.isFinite(iid) && iid > 0 && amt > 0) {
          byItem.set(iid, amt);
        }
      }
    }
    let changed = false;
    for (const item of inventoryItems.values()) {
      const prev = Array.isArray(item.serviceLinks) ? item.serviceLinks : [];
      const without = prev.filter((l) => Number(l.serviceId) !== sid);
      const nextAmt = byItem.get(item.id);
      const next = nextAmt ? [...without, { serviceId: sid, amount: nextAmt }] : without;
      if (JSON.stringify(prev) !== JSON.stringify(next)) {
        item.serviceLinks = next;
        item.updatedAt = new Date().toISOString();
        changed = true;
      }
    }
    if (changed) persistInventoryItems();
    return listInventory();
  }

  function deductInventoryForService({
    serviceId,
    serviceName = '',
    actorEmail = 'admin',
    silentIfEmpty = false,
    reasonPrefix = 'списание на услугу',
  }) {
    const sid = Number(serviceId);
    if (!Number.isFinite(sid) || sid <= 0) {
      if (silentIfEmpty) return { deducted: [], inventory: listInventory() };
      throw Object.assign(new Error('Выберите услугу для списания по техкарте.'), { statusCode: 400 });
    }
    const deducted = [];
    const reason = serviceName ? `${reasonPrefix}: ${String(serviceName).trim()}` : reasonPrefix;
    for (const item of inventoryItems.values()) {
      const link = (item.serviceLinks || []).find((l) => Number(l.serviceId) === sid);
      if (!link || !(link.amount > 0)) continue;
      const { item: updated, log } = adjustInventoryItem({
        id: item.id,
        delta: -Math.abs(link.amount),
        reason,
        actorEmail,
      });
      deducted.push({ item: updated, log });
    }
    if (!deducted.length && !silentIfEmpty) {
      throw Object.assign(new Error('К этой услуге пока не привязано ни одного расходника.'), { statusCode: 400 });
    }
    return { deducted, inventory: listInventory() };
  }

  function deleteInventoryItem(id) {
    const numId = Number(id);
    if (!inventoryItems.has(numId)) return false;
    inventoryItems.delete(numId);
    persistInventoryItems();
    return true;
  }

  return {
    hydrateFromPostgres,
    getPgDiagnostics,
    getSettings,
    updateSettings,
    listMasters,
    upsertMaster,
    deleteMaster,
    createGiftHint,
    listGiftHints,
    updateGiftHintStatus,
    listSubscriptions,
    createSubscription,
    consumeSubscriptionVisit,
    listCertificates,
    createCertificate,
    redeemCertificate,
    deleteCertificate,
    getClaimPreview,
    claimByToken,
    getOrCreateLoyaltyAccount,
    listLoyaltyAccounts,
    adjustLoyaltyPoints,
    issueLoyaltyCode,
    redeemLoyaltyCode,
    createVisitRating,
    listVisitRatings,
    saveClientRider,
    getClientRider,
    listClientRiders,
    createClientNotification,
    listClientNotifications,
    markClientNotificationsRead,
    getClientReviewBonusState,
    listReviewBonusClaims,
    submitReviewBonusClaim,
    resolveReviewBonusClaim,
    purgeClientCache,
    listInventory,
    upsertInventoryItem,
    adjustInventoryItem,
    setServiceInventoryRecipe,
    deductInventoryForService,
    deleteInventoryItem,
  };
}
