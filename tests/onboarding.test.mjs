/*
  Unit-тесты чистых правил приветствия и онбординга (src/core/greeting.js).
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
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
import { parseMp4VideoTrack } from '../src/core/mp4-demux.js';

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

test('MP4-демультиплексор корректно разбирает hero-flower.mp4 для WebCodecs VideoDecoder', () => {
  const bytes = fs.readFileSync(new URL('../public/assets/hero-flower.mp4', import.meta.url));
  const track = parseMp4VideoTrack(bytes);
  assert.equal(track.codec, 'avc1.64001e');
  assert.equal(track.width, 360);
  assert.equal(track.height, 640);
  assert.equal(track.samples.length, 479);
  assert.equal(track.samples[0].isKey, true);
  assert.ok(track.description instanceof Uint8Array && track.description.length > 10);
  assert.ok(track.durationUs > 19_000_000 && track.durationUs < 21_000_000);
  for (const s of track.samples) {
    assert.ok(s.offset >= 6617 && s.offset + s.size <= bytes.length);
    assert.ok(s.size > 0);
  }
});
