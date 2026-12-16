import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createKeyRing } from '../backend/crypto/keys.mjs';
import { createMvpExtension } from '../backend/store/mvp-extension.mjs';

test('MVP extension: настройки студии (DIKIDI URL, адрес, уровни лояльности) и мастера с видео', () => {
  const keyRing = createKeyRing({ currentKid: 'v1', masterKey: crypto.randomBytes(32).toString('base64') });
  const mvp = createMvpExtension({ keyRing });

  const updated = mvp.updateSettings({
    bookingUrl: 'https://dikidi.net/12345',
    address: 'ул. 40 лет Победы, 1, Волжский',
    loyaltyTiers: [
      { key: 'base', name: 'росток', percent: 3, minVisits: 0 },
      { key: 'mid', name: 'покой', percent: 5, minVisits: 8 },
      { key: 'top', name: 'истина', percent: 7, minVisits: 16 },
    ],
  });
  assert.equal(updated.bookingUrl, 'https://dikidi.net/12345');
  assert.equal(updated.loyaltyTiers[2].name, 'истина');

  const master = mvp.upsertMaster(null, {
    name: 'анна',
    experienceYears: 7,
    bio: 'мягкий релакс',
    videoUrl: '/assets/anna.mp4',
  });
  assert.equal(master.name, 'анна');
  assert.equal(master.videoUrl, '/assets/anna.mp4');
});

test('MVP extension: намёки на подарки, абонементы (быстрое списание), сертификаты 2 видов, лояльность и оценка визита', () => {
  const keyRing = createKeyRing({ currentKid: 'v1', masterKey: crypto.randomBytes(32).toString('base64') });
  const mvp = createMvpExtension({ keyRing });

  const hint = mvp.createGiftHint({
    senderName: 'Кристина',
    serviceTitle: 'тайга и тёплые камни',
    recipientName: 'Антон',
    recipientPhone: '+7 (999) 111-22-33',
  });
  assert.equal(hint.status, 'new');
  assert.equal(hint.recipientName, 'Антон');
  assert.equal(mvp.listGiftHints().length, 1);

  const { subscription, claimUrl: subUrl } = mvp.createSubscription({ title: 'абонемент 5', totalVisits: 5 });
  assert.match(subUrl, /claim\?type=subscription&token=/);
  const afterConsume = mvp.consumeSubscriptionVisit(subscription.id);
  assert.equal(afterConsume.usedVisits, 1);

  const { certificate: depCert } = mvp.createCertificate({ kind: 'deposit', amountRub: 5000 });
  const { certificate: svcCert } = mvp.createCertificate({ kind: 'service', serviceTitle: 'аромаритуал' });
  assert.equal(depCert.kind, 'deposit');
  assert.equal(depCert.balanceRub, 5000);
  assert.equal(svcCert.kind, 'service');
  assert.equal(svcCert.serviceTitle, 'аромаритуал');

  mvp.adjustLoyaltyPoints(42, 600, 9);
  const issued = mvp.issueLoyaltyCode(42, 'тайга и тёплые камни');
  const redeemed = mvp.redeemLoyaltyCode(issued.code, 200);
  assert.equal(redeemed.account.points, 400);
  assert.equal(redeemed.serviceTitle, 'тайга и тёплые камни');

  const rating = mvp.createVisitRating({ clientId: 42, score: 92 });
  assert.equal(rating.score, 92);
  assert.equal(mvp.listVisitRatings().length, 1);

  const n1 = mvp.createClientNotification({ clientId: 42, title: 'напоминание о визите', body: 'ждём завтра в 14:00' });
  assert.equal(n1.isRead, false);
  const beforeRead = mvp.listClientNotifications(42);
  assert.equal(beforeRead.unreadCount, 1);
  const afterRead = mvp.markClientNotificationsRead(42);
  assert.equal(afterRead.updated, 1);
  assert.equal(afterRead.unreadCount, 0);
  assert.equal(afterRead.notifications[0].isRead, true);
});
