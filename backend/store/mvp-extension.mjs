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
    options: ['очень мягко', 'мягко', 'средняя', 'уверенная', 'глубокая'],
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

export const DEFAULT_STUDIO_SETTINGS = Object.freeze({
  siteTitle: 'Истина — студия спа и массажа',
  siteDescription:
    'Истина — студия спа и массажа в Волжском. Пространство восстановления, где забота о себе становится частью образа жизни: индивидуальный подход, высокий уровень сервиса, лёгкость и гармония.',
  bookingUrl: 'https://dikidi.net/',
  address: 'ул. 40 лет Победы, 1, Волжский',
  addressHint: 'вход со стороны проспекта, домофон 1',
  coords: { lat: 48.7501298, lon: 44.7961445 },
  detailsNote: 'приходите за 10 минут, чтобы спокойно переодеться и выпить чай',
  loyaltyTiers: [
    { key: 'base', name: 'базовый уровень', percent: 3, minVisits: 0 },
    { key: 'mid', name: 'средний уровень', percent: 5, minVisits: 8 },
    { key: 'top', name: 'высокий уровень', percent: 7, minVisits: 16 },
  ],
  riderTemplate: DEFAULT_RIDER_TEMPLATE,
});

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

export function createMvpExtension({ keyRing }) {
  let nextId = 100;
  const genId = () => nextId++;

  let settings = structuredClone(DEFAULT_STUDIO_SETTINGS);

  const masters = new Map([
    [
      1,
      {
        id: 1,
        name: 'валерия',
        experienceYears: 10,
        experienceLabel: '10 лет опыта',
        bio: 'глубокий расслабляющий массаж и работа с тёплыми камнями',
        videoUrl: '/assets/hero-flower.mp4',
        isActive: true,
        updatedAt: new Date().toISOString(),
      },
    ],
  ]);

  const rawHints = new Map();
  const subscriptions = new Map();
  const certificates = new Map();
  const loyaltyAccounts = new Map();
  const loyaltyCodes = new Map();
  const ratings = new Map();
  const clientRiders = new Map();
  const notifications = new Map();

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
    if (typeof patch.bookingUrl === 'string' && patch.bookingUrl.trim()) {
      const url = patch.bookingUrl.trim();
      if (/^https?:\/\//i.test(url)) settings.bookingUrl = url;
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
    const record = {
      id: masterId,
      name: cleanName.slice(0, 80),
      experienceYears: years,
      experienceLabel: String(payload.experienceLabel || '').trim() || `${years} лет опыта`,
      bio: String(payload.bio || '').trim().slice(0, 300),
      videoUrl: String(payload.videoUrl || existing?.videoUrl || '/assets/hero-flower.mp4').trim(),
      isActive: payload.isActive !== false,
      updatedAt: new Date().toISOString(),
    };
    masters.set(masterId, record);
    return record;
  }

  function deleteMaster(id) {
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
    const amount = Math.max(0, Number(amountRub) || 0);
    const cert = {
      id,
      clientId: clientId ? Number(clientId) : null,
      kind: safeKind,
      amountRub: safeKind === 'deposit' ? amount : 0,
      balanceRub: safeKind === 'deposit' ? amount : 0,
      serviceTitle: safeKind === 'service' ? String(serviceTitle || 'ритуал истины').trim().slice(0, 120) : '',
      status: 'active',
      claimTokenHash: hashToken(claimToken),
      claimedAt: clientId ? new Date().toISOString() : null,
      createdAt: new Date().toISOString(),
    };
    certificates.set(id, cert);
    return { certificate: cert, claimUrl: `/claim?type=certificate&token=${claimToken}` };
  }

  // --- Loyalty Accounts & 6-digit Redemption Codes ---
  function getOrCreateLoyaltyAccount(clientId) {
    const cid = Number(clientId);
    if (!loyaltyAccounts.has(cid)) {
      loyaltyAccounts.set(cid, {
        clientId: cid,
        points: 0,
        visitsCount: 0,
        cardNumber: `ISTINA ${String(1000 + cid).slice(-4)} ${String(4800 + cid * 7).slice(-4)}`,
        updatedAt: new Date().toISOString(),
      });
    }
    const acc = loyaltyAccounts.get(cid);
    const tier = [...settings.loyaltyTiers]
      .sort((a, b) => b.minVisits - a.minVisits)
      .find((t) => acc.visitsCount >= t.minVisits) || settings.loyaltyTiers[0];
    return { ...acc, tierName: tier.name, tierPercent: tier.percent };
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
    return getOrCreateLoyaltyAccount(clientId);
  }

  function issueLoyaltyCode(clientId, serviceTitle = 'визит истины') {
    const rawCode = String(crypto.randomInt(100000, 999999));
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    loyaltyCodes.set(rawCode, {
      clientId: Number(clientId),
      serviceTitle: String(serviceTitle || 'визит истины'),
      expiresAt,
      usedAt: null,
    });
    return { code: `${rawCode.slice(0, 3)} ${rawCode.slice(3)}`, rawCode, expiresAt };
  }

  function redeemLoyaltyCode(codeInput, pointsToSpend = 0) {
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
    const spend = Math.max(0, Number(pointsToSpend) || 0);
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
  function saveClientRider(clientId, { answers = {}, masseurNotes = '' }) {
    const cid = Number(clientId);
    const payload = {
      answers,
      masseurNotes: String(masseurNotes || '').trim().slice(0, 500),
      updatedAt: new Date().toISOString(),
    };
    clientRiders.set(cid, encryptField(keyRing, JSON.stringify(payload), { aad: `riders:data:${cid}` }));
    return payload;
  }

  function getClientRider(clientId) {
    const cid = Number(clientId);
    const enc = clientRiders.get(cid);
    if (!enc) return null;
    return JSON.parse(decryptField(keyRing, enc, { aad: `riders:data:${cid}` }));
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
    return { ...item };
  }

  function listClientNotifications(clientId = 0) {
    const cid = clientId == null ? 0 : Number(clientId);
    const list = [...notifications.values()]
      .filter((n) => n.clientId === cid || n.clientId === 0)
      .sort((a, b) => b.id - a.id)
      .slice(0, 40)
      .map((n) => ({ ...n }));
    const unreadCount = list.filter((n) => !n.isRead).length;
    return { notifications: list, unreadCount };
  }

  function markClientNotificationsRead(clientId = 0, ids = null) {
    const cid = clientId == null ? 0 : Number(clientId);
    const idSet = Array.isArray(ids) && ids.length > 0 ? new Set(ids.map((x) => Number(x))) : null;
    const nowIso = new Date().toISOString();
    let updated = 0;
    for (const item of notifications.values()) {
      if (item.clientId !== cid && item.clientId !== 0) continue;
      if (idSet && !idSet.has(item.id)) continue;
      if (!item.isRead) {
        item.isRead = true;
        item.readAt = nowIso;
        updated += 1;
      }
    }
    return { updated, ...listClientNotifications(cid) };
  }

  return {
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
    getOrCreateLoyaltyAccount,
    listLoyaltyAccounts,
    adjustLoyaltyPoints,
    issueLoyaltyCode,
    redeemLoyaltyCode,
    createVisitRating,
    listVisitRatings,
    saveClientRider,
    getClientRider,
    createClientNotification,
    listClientNotifications,
    markClientNotificationsRead,
  };
}
