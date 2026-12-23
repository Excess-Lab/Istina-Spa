import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  SCRIBBLE_PATHS,
  buildHintConfirmationCopy,
  buildHintServices,
  detectPwaBrowser,
  detectPwaPlatform,
  formatPointsRu,
  formatRuPhoneInput,
  getCarouselActionConfig,
  getHintDeckOffset,
  getProfileInitial,
  getPwaInstallGuide,
  getPwaStorageKey,
  getScribblePath,
  isLoyaltyCodeWindowOpen,
  isValidRuPhone,
  resolveBookingAction,
  shouldShowPwaInstallPrompt,
  shouldShowReviewBonusPrompt,
  shouldShowRiderBanner,
  validateBookingTarget,
} from '../src/core/home-state.js';

test('кнопки карусели Главной соответствуют правилам посещения, абонемента и сертификата', () => {
  assert.deepEqual(getCarouselActionConfig('visit', { hasAppointment: false }), {
    primaryLabel: 'записаться',
    primaryAction: 'book',
    showDetails: false,
  });

  assert.deepEqual(getCarouselActionConfig('visit', { hasAppointment: true }), {
    primaryLabel: 'записаться',
    primaryAction: 'book',
    showDetails: true,
    detailsLabel: 'детали',
  });

  assert.deepEqual(getCarouselActionConfig('subscription'), {
    primaryLabel: 'записаться',
    primaryAction: 'book',
    showDetails: true,
    detailsLabel: 'детали',
  });

  assert.deepEqual(getCarouselActionConfig('certificate', { certificateKind: 'deposit' }), {
    primaryLabel: 'записаться',
    primaryAction: 'book',
    showDetails: false,
  });

  assert.deepEqual(getCarouselActionConfig('certificate', { certificateKind: 'service' }), {
    primaryLabel: 'записаться на услугу',
    primaryAction: 'book',
    showDetails: false,
  });
});

test('окно генерации кода лояльности открыто за 15 минут до конца визита и после него', () => {
  const now = Date.parse('2026-12-10T15:00:00.000Z');
  assert.equal(isLoyaltyCodeWindowOpen(null, now), false);
  // До конца визита ещё 25 минут — рано
  assert.equal(isLoyaltyCodeWindowOpen('2026-12-10T15:25:00.000Z', now), false);
  // До конца визита 10 минут — открыто
  assert.equal(isLoyaltyCodeWindowOpen('2026-12-10T15:10:00.000Z', now), true);
  // Визит завершился 40 минут назад — открыто
  assert.equal(isLoyaltyCodeWindowOpen('2026-12-10T14:20:00.000Z', now), true);
  // Визит завершился 5 часов назад — уже закрыто
  assert.equal(isLoyaltyCodeWindowOpen('2026-12-10T10:00:00.000Z', now), false);
});

test('штрихи зачёркивания абонемента не повторяются в пределах набора', () => {
  const unique = new Set(SCRIBBLE_PATHS);
  assert.equal(unique.size, SCRIBBLE_PATHS.length);
  assert.ok(unique.size >= 6);
  assert.notEqual(getScribblePath(0), getScribblePath(1));
  assert.notEqual(getScribblePath(1), getScribblePath(2));
});

test('инициал профиля, телефон и текст подтверждения намёка работают корректно', () => {
  assert.equal(getProfileInitial('Кристина'), 'к');
  assert.equal(getProfileInitial(''), 'и');

  assert.equal(formatRuPhoneInput('89991234567'), '+7 (999) 123-45-67');
  assert.equal(isValidRuPhone('+7 (999) 123-45-67'), true);
  assert.equal(isValidRuPhone('+7 (999) 12'), false);

  const named = buildHintConfirmationCopy('Антон', 'Тайга и тёплые камни');
  assert.match(named.body, /антон/i);
  assert.equal(named.body.includes('—'), false);
  assert.equal(named.body.includes('·'), false);
});

test('колода услуг в «Намекнуть» строится только из реальных услуг без хардкода', () => {
  assert.deepEqual(buildHintServices([]), []);
  assert.deepEqual(buildHintServices(null), []);

  const cards = buildHintServices([
    { id: 10, name: 'массаж спины', durationMinutes: 60, priceRub: 4500 },
    { id: 11, name: 'уход лица', durationMinutes: 45, priceRub: 0 },
  ]);
  assert.equal(cards.length, 2);
  assert.equal(cards[0].title, 'массаж спины');
  assert.match(cards[0].meta, /60 мин/);
  assert.match(cards[0].meta, /4\s?500 ₽/);
  assert.equal(cards[0].meta.includes('—'), false);
  assert.equal(cards[0].meta.includes('·'), false);
  assert.equal(cards[1].meta, '45 мин');

  assert.equal(getHintDeckOffset(0, 0, 1), 0);
  assert.equal(getHintDeckOffset(0, 0, 2), 0);
  assert.equal(getHintDeckOffset(1, 0, 2), 1);
  assert.equal(getHintDeckOffset(4, 0, 5), -1);

  const homeSrc = readFileSync(new URL('../src/home-screen.js', import.meta.url), 'utf8');
  assert.equal(homeSrc.includes('вечер в истине'), false);
  assert.equal(homeSrc.includes('тайга и тёплые камни'), false);
  assert.equal(homeSrc.includes('HINT_SERVICES'), false);
  assert.match(homeSrc, /this\.passcodeEnabled = false;\s*this\.pushEnabled = false;/);
  assert.equal(homeSrc.includes("'/api/client/loyalty/code'"), true);
  assert.equal(homeSrc.includes('добавьте услуги в админ-панели студии'), false);
  assert.equal(formatPointsRu(0), '0 баллов');
  assert.equal(formatPointsRu(1), '1 балл');
  assert.equal(formatPointsRu(2), '2 балла');
  assert.equal(formatPointsRu(5), '5 баллов');
  assert.equal(formatPointsRu(11), '11 баллов');
  assert.equal(formatPointsRu(21), '21 балл');
});

test('баннер райдера показывается только при наличии записи и незаполненном райдере, а PWA-инструкция чиста от запрещённых символов', () => {
  assert.equal(shouldShowRiderBanner({ appointment: null, riderFilled: false }), false);
  assert.equal(shouldShowRiderBanner({ appointment: { title: 'массаж' }, riderFilled: true }), false);
  assert.equal(shouldShowRiderBanner({ appointment: { title: 'массаж' }, riderFilled: false }), true);

  assert.equal(detectPwaPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)'), 'ios');
  assert.equal(detectPwaPlatform('Mozilla/5.0 (Linux; Android 14; Pixel 8)'), 'android');
  assert.equal(detectPwaPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'), 'desktop');

  assert.equal(detectPwaBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1'), 'safari');
  assert.equal(detectPwaBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) CriOS/120.0.0.0 Mobile/15E148 Safari/604.1'), 'chrome');
  assert.equal(detectPwaBrowser('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 YaBrowser/24.1.0 Mobile Safari/537.36'), 'yandex');
  assert.equal(detectPwaBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Telegram/10.0'), 'inapp');
  assert.equal(detectPwaBrowser('Mozilla/5.0 (Linux; Android 14) SamsungBrowser/23.0'), 'samsung');
  assert.equal(detectPwaBrowser('Mozilla/5.0 (Linux; Android 14) EdgA/120.0'), 'edge');
  assert.equal(detectPwaBrowser('Mozilla/5.0 (Linux; Android 14) OPR/80.0'), 'opera');

  assert.equal(getPwaInstallGuide('ios', 'safari').pointerPosition, 'bottom-center');
  assert.equal(getPwaInstallGuide('ios', 'chrome').pointerPosition, 'top-right');
  assert.equal(getPwaInstallGuide('android', 'yandex').pointerPosition, 'bottom-right');
  assert.equal(getPwaInstallGuide('android', 'chrome').pointerPosition, 'top-right');

  for (const [platform, browser] of [
    ['ios', 'safari'],
    ['ios', 'chrome'],
    ['ios', 'yandex'],
    ['ios', 'firefox'],
    ['ios', 'edge'],
    ['ios', 'inapp'],
    ['android', 'chrome'],
    ['android', 'yandex'],
    ['android', 'samsung'],
    ['android', 'firefox'],
    ['android', 'edge'],
    ['android', 'opera'],
    ['desktop', 'safari'],
    ['desktop', 'chrome'],
  ]) {
    const guide = getPwaInstallGuide(platform, browser);
    assert.ok(guide.title.length > 0);
    assert.ok(['bottom-center', 'bottom-right', 'top-right'].includes(guide.pointerPosition));
    assert.equal(guide.steps.length, 3);
    const fullText = [
      guide.title,
      guide.subtitle,
      ...guide.steps.flatMap((s) => [s.title, s.subtitle]),
    ].join(' ');
    assert.equal(fullText.includes('—'), false);
    assert.equal(fullText.includes('·'), false);
    assert.equal(fullText.includes('...'), false);
  }
});

test('состояние установки PWA изолировано по платформе и не предлагает повторно в standalone (#36)', () => {
  assert.equal(getPwaStorageKey('ios', 'installed'), 'istina_pwa_installed_ios');
  assert.equal(getPwaStorageKey('desktop', 'installed'), 'istina_pwa_installed_desktop');
  assert.notEqual(getPwaStorageKey('ios', 'seen'), getPwaStorageKey('android', 'seen'));

  assert.equal(shouldShowPwaInstallPrompt({ platform: 'ios', isStandalone: true }), false);
  assert.equal(shouldShowPwaInstallPrompt({ platform: 'ios', installedOnPlatform: true }), false);
  assert.equal(shouldShowPwaInstallPrompt({ platform: 'ios', seenOnPlatform: true }), false);
  assert.equal(shouldShowPwaInstallPrompt({ platform: 'ios', isStandalone: false }), true);
  assert.equal(shouldShowPwaInstallPrompt({ platform: 'desktop', hasNativePrompt: false }), false);
  assert.equal(shouldShowPwaInstallPrompt({ platform: 'desktop', hasNativePrompt: true }), true);
});

test('валидация и разрешение назначения кнопки «Записаться» (#45)', () => {
  assert.equal(validateBookingTarget({ mode: 'url', url: 'https://dikidi.net/123' }).ok, true);
  assert.equal(validateBookingTarget({ mode: 'url', url: 'tel:+79991112233' }).ok, true);
  assert.equal(validateBookingTarget({ mode: 'url', url: 'tg://resolve?domain=istinaspa' }).ok, true);
  assert.equal(validateBookingTarget({ mode: 'url', url: 'javascript:alert(1)' }).ok, false);
  assert.equal(validateBookingTarget({ mode: 'url', url: 'not-a-valid-url' }).ok, false);
  assert.equal(validateBookingTarget({ mode: 'internal', internalRoute: 'programs' }).ok, true);
  assert.equal(validateBookingTarget({ mode: 'internal', internalRoute: 'unknown' }).ok, false);

  assert.deepEqual(resolveBookingAction({}), { mode: 'url', url: 'https://dikidi.net/' });
  assert.deepEqual(resolveBookingAction({ bookingMode: 'internal', bookingInternalRoute: 'rider' }), {
    mode: 'internal',
    internalRoute: 'rider',
  });
  assert.deepEqual(resolveBookingAction({ bookingMode: 'url', bookingUrl: 'https://istina.makark.ru/book' }), {
    mode: 'url',
    url: 'https://istina.makark.ru/book',
  });
});

test('предложение отзыва на Яндекс Картах: 1 раз после визита, откладывается до следующего при «не сейчас»', () => {
  const cfg = { reviewBonusEnabled: true, reviewBonusUrl: 'https://yandex.ru/maps/org/123' };
  assert.equal(shouldShowReviewBonusPrompt({ studioConfig: cfg, dashboardData: { history: [] } }), false);
  assert.equal(shouldShowReviewBonusPrompt({ studioConfig: cfg, dashboardData: { history: [{ id: 1 }] } }), true);
  assert.equal(
    shouldShowReviewBonusPrompt({ studioConfig: cfg, dashboardData: { history: [{ id: 1 }] }, dismissedAfterVisits: 1 }),
    false,
  );
  assert.equal(
    shouldShowReviewBonusPrompt({
      studioConfig: cfg,
      dashboardData: { history: [{ id: 1 }, { id: 2 }] },
      dismissedAfterVisits: 1,
    }),
    true,
  );
  assert.equal(
    shouldShowReviewBonusPrompt({
      studioConfig: cfg,
      dashboardData: { history: [{ id: 1 }, { id: 2 }], reviewBonus: { status: 'pending' } },
      dismissedAfterVisits: 0,
    }),
    false,
  );
});
