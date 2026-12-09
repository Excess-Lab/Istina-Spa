/*
  Unit-тесты чистых правил приветствия и онбординга (src/core/greeting.js).
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_HEIGHT_CM,
  DEFAULT_WEIGHT_KG,
  clampHeight,
  clampWeight,
  formatPersonalGreeting,
  getFarewellSizeTier,
  getTimeOfDayGreeting,
  parseBirthDayMonth,
} from '../src/core/greeting.js';

test('приветствие определяется по времени суток (утро, день, вечер, ночь)', () => {
  assert.deepEqual(getTimeOfDayGreeting(new Date(2026, 11, 9, 8, 0)), { phase: 'morning', text: 'доброе утро' });
  assert.deepEqual(getTimeOfDayGreeting(new Date(2026, 11, 9, 14, 0)), { phase: 'day', text: 'добрый день' });
  assert.deepEqual(getTimeOfDayGreeting(new Date(2026, 11, 9, 19, 30)), { phase: 'evening', text: 'добрый вечер' });
  assert.deepEqual(getTimeOfDayGreeting(new Date(2026, 11, 9, 23, 15)), { phase: 'night', text: 'доброй ночи' });
  assert.deepEqual(getTimeOfDayGreeting(new Date(2026, 11, 9, 2, 0)), { phase: 'night', text: 'доброй ночи' });
});

test('рост и вес имеют правильные стартовые значения и границы', () => {
  assert.equal(DEFAULT_HEIGHT_CM, 150);
  assert.equal(DEFAULT_WEIGHT_KG, 50);

  assert.equal(clampHeight(165), 165);
  assert.equal(clampHeight(50), 100);
  assert.equal(clampHeight(300), 230);
  assert.equal(clampHeight('bad'), 150);

  assert.equal(clampWeight(62), 62);
  assert.equal(clampWeight(10), 30);
  assert.equal(clampWeight(280), 200);
  assert.equal(clampWeight(NaN), 50);
});

test('персональное приветствие форматирует имя и обрабатывает пустой ввод', () => {
  assert.deepEqual(formatPersonalGreeting('Кристина'), ['приветствуем,', 'кристина!']);
  assert.deepEqual(formatPersonalGreeting('  Макар  '), ['приветствуем,', 'макар!']);
  assert.deepEqual(formatPersonalGreeting('   '), ['добро', 'пожаловать!']);
});

test('размер шрифта финального приветствия адаптируется под длину имени', () => {
  assert.equal(getFarewellSizeTier('Кристина'), 'normal');
  assert.equal(getFarewellSizeTier('Александра'), 'medium');
  assert.equal(getFarewellSizeTier('Анна-Виктория'), 'medium');
  assert.equal(getFarewellSizeTier('Константинополь'), 'compact');
  assert.equal(getFarewellSizeTier('ОченьДлинноеДвойноеИмя'), 'tight');
});

test('валидация дня и месяца рождения', () => {
  assert.deepEqual(parseBirthDayMonth('9', '12'), { valid: true, empty: false, value: '09.12' });
  assert.deepEqual(parseBirthDayMonth('29', '02'), { valid: true, empty: false, value: '29.02' });
  assert.deepEqual(parseBirthDayMonth('', ''), { valid: true, empty: true, value: null });
  assert.equal(parseBirthDayMonth('31', '02').valid, false);
  assert.equal(parseBirthDayMonth('15', '13').valid, false);
  assert.equal(parseBirthDayMonth('15', '').valid, false);
});
