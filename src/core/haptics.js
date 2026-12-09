/*
  Тактильная отдача (haptics) для регулировки роста и веса.
  Никогда не вызывается для визуальной подсказки кнопки «далее».
*/

export function triggerStepHaptic() {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(8);
    }
  } catch {
    // На устройствах без поддержки Vibration API (например, iOS Safari) тихо пропускаем.
  }
}
