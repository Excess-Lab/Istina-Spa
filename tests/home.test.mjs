import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SCRIBBLE_PATHS,
  buildHintConfirmationCopy,
  formatRuPhoneInput,
  getCarouselActionConfig,
  getProfileInitial,
  getScribblePath,
  isLoyaltyCodeWindowOpen,
  isValidRuPhone,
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
