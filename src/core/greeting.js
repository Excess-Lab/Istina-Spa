/*
  Чистые правила приветствия по времени суток и параметров онбординга.
  Покрыто unit-тестами (tests/onboarding.test.mjs).
*/

export const DEFAULT_HEIGHT_CM = 150;
export const MIN_HEIGHT_CM = 100;
export const MAX_HEIGHT_CM = 230;

export const DEFAULT_WEIGHT_KG = 50;
export const MIN_WEIGHT_KG = 30;
export const MAX_WEIGHT_KG = 200;

export const IDLE_HINT_DELAY_MS = 6000;

export function getTimeOfDayGreeting(date = new Date()) {
  const hour = date.getHours();
  if (hour >= 5 && hour < 12) {
    return { phase: 'morning', text: 'доброе утро' };
  }
  if (hour >= 12 && hour < 17) {
    return { phase: 'day', text: 'добрый день' };
  }
  if (hour >= 17 && hour < 23) {
    return { phase: 'evening', text: 'добрый вечер' };
  }
  return { phase: 'night', text: 'доброй ночи' };
}

export function clampHeight(value) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return DEFAULT_HEIGHT_CM;
  return Math.min(MAX_HEIGHT_CM, Math.max(MIN_HEIGHT_CM, n));
}

export function clampWeight(value) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return DEFAULT_WEIGHT_KG;
  return Math.min(MAX_WEIGHT_KG, Math.max(MIN_WEIGHT_KG, n));
}

export function formatPersonalGreeting(rawName) {
  const clean = String(rawName || '').trim();
  if (!clean) {
    return ['добро', 'пожаловать!'];
  }
  return ['приветствуем,', `${clean.toLowerCase()}!`];
}

export function getFarewellSizeTier(rawName) {
  const len = String(rawName || '').trim().length;
  if (len <= 9) return 'normal';
  if (len <= 13) return 'medium';
  if (len <= 18) return 'compact';
  return 'tight';
}
