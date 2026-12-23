/*
  Чистая логика Главной страницы Istina-Spa:
  правила кнопок карусели, окно генерации кода лояльности,
  уникальные штрихи зачёркивания абонемента, телефон и тексты намёка.
*/

export const CAROUSEL_INTERVAL_MS = 5000;
export const STUDIO_ADDRESS = 'ул. 40 лет Победы, 1, Волжский';
export const STUDIO_COORDS = Object.freeze({ lat: 48.7501298, lon: 44.7961445 });

// 8 разных живых рукописных штрихов для зачёркивания использованных визитов абонемента (Figma 42:1269)
export const SCRIBBLE_PATHS = Object.freeze([
  'M4 17.5C11.2 12.1 21.8 6.4 29.4 5.8C22.4 10.6 10.6 18.2 7.2 22.8C13.8 18.8 25.1 13.4 31.6 12.8C25.3 17.4 16.4 23.1 13.5 26.2C18.6 24.4 26.4 21.6 30.8 21.4',
  'M6.5 23.8C9.8 16.4 15.2 6.8 19.4 4.5C16.8 11.8 11.4 22.1 10.2 27.6C15.1 20.4 21.8 10.9 26.4 8.2C22.9 15.6 18.2 24.2 17.6 28.4C21.8 23.9 27.1 18.2 31.2 15.6',
  'M3.8 21.6C8.1 14.2 13.4 7.8 16.2 7.4C15.8 13.2 13.9 20.6 14.8 23.4C18.1 18.6 22.8 10.4 25.6 9.8C25.2 14.8 22.4 22.4 23.8 25.1C26.4 22.2 29.8 16.8 32.1 14.2',
  'M7.4 16.2C11.2 9.4 17.6 4.8 20.4 5.6C21.2 8.2 16.8 15.8 14.6 19.6C18.8 15.4 25.2 10.8 27.8 12.1C28.4 14.4 23.6 21.2 20.8 24.8C24.2 22.6 28.4 19.8 30.2 20.4',
  'M5.2 11.4C12.6 9.2 23.4 8.6 30.1 9.8C23.8 13.8 11.4 17.2 6.4 19.6C13.6 18.4 24.2 17.2 31.4 18.1C24.8 21.4 15.2 24.8 10.8 26.8C17.4 25.6 24.6 24.8 29.4 25.2',
  'M8.6 6.2C12.4 12.8 16.8 21.4 18.2 26.8C15.4 19.8 14.6 10.4 16.4 5.4C20.2 11.6 24.6 19.8 26.8 25.4C24.8 18.6 23.4 11.2 24.6 7.8C27.2 12.4 29.8 17.6 31.6 21.2',
  'M4.6 25.4C10.8 20.2 19.6 11.8 26.8 6.4C21.6 13.6 14.2 22.4 11.4 26.6C17.4 22.4 24.8 15.6 30.4 11.4C26.2 17.8 20.6 24.2 18.8 27.4C23.2 24.8 28.1 21.4 31.8 19.2',
  'M6.2 13.8C10.4 8.2 16.8 5.2 21.2 6.8C18.6 11.4 10.8 18.8 8.2 22.6C14.2 17.8 23.4 11.6 28.6 11.2C24.6 16.4 16.8 22.8 14.4 26.4C19.8 23.2 26.4 18.8 31.2 17.4',
]);

export function getScribblePath(index) {
  const safe = Math.abs(Number(index) || 0);
  return SCRIBBLE_PATHS[safe % SCRIBBLE_PATHS.length];
}

export function getProfileInitial(name) {
  const clean = String(name || '').trim();
  if (!clean) return 'и';
  return clean[0].toLowerCase();
}

export function formatPointsRu(rawPoints) {
  const n = Math.abs(Math.trunc(Number(rawPoints) || 0));
  const mod100 = n % 100;
  const mod10 = n % 10;
  let word = 'баллов';
  if (mod100 < 11 || mod100 > 14) {
    if (mod10 === 1) word = 'балл';
    else if (mod10 >= 2 && mod10 <= 4) word = 'балла';
  }
  return `${n} ${word}`;
}

export function getCarouselActionConfig(slideType, options = {}) {
  const { hasAppointment = false, certificateKind = 'deposit' } = options;

  if (slideType === 'visit') {
    if (!hasAppointment) {
      return {
        primaryLabel: 'записаться',
        primaryAction: 'book',
        showDetails: false,
      };
    }
    return {
      primaryLabel: 'записаться',
      primaryAction: 'book',
      showDetails: true,
      detailsLabel: 'детали',
    };
  }

  if (slideType === 'subscription') {
    return {
      primaryLabel: 'записаться',
      primaryAction: 'book',
      showDetails: true,
      detailsLabel: 'детали',
    };
  }

  if (slideType === 'certificate') {
    return {
      primaryLabel: certificateKind === 'service' ? 'записаться на услугу' : 'записаться',
      primaryAction: 'book',
      showDetails: false,
    };
  }

  return {
    primaryLabel: 'записаться',
    primaryAction: 'book',
    showDetails: false,
  };
}

/**
 * Кнопка «сформировать код» в карте лояльности показывается только в окне
 * от 15 минут до конца визита и до 3 часов после завершения визита.
 */
export function isLoyaltyCodeWindowOpen(visitEndIso, nowMs = Date.now()) {
  if (!visitEndIso) return false;
  const endMs = new Date(visitEndIso).getTime();
  if (!Number.isFinite(endMs)) return false;
  const fifteenMinBefore = endMs - 15 * 60 * 1000;
  const threeHoursAfter = endMs + 3 * 60 * 60 * 1000;
  return nowMs >= fifteenMinBefore && nowMs <= threeHoursAfter;
}

export function normalizeRuPhoneDigits(raw) {
  let digits = String(raw || '').replace(/\D/g, '');
  if (digits.startsWith('8') && digits.length === 11) {
    digits = '7' + digits.slice(1);
  } else if (digits.length === 10 && digits.startsWith('9')) {
    digits = '7' + digits;
  }
  return digits.slice(0, 11);
}

export function formatRuPhoneInput(raw) {
  const digits = normalizeRuPhoneDigits(raw);
  if (!digits) return '';
  let d = digits;
  if (!d.startsWith('7')) {
    d = '7' + d.slice(0, 10);
  }
  const p1 = d.slice(1, 4);
  const p2 = d.slice(4, 7);
  const p3 = d.slice(7, 9);
  const p4 = d.slice(9, 11);
  let out = '+7';
  if (p1) out += ` (${p1}`;
  if (p1.length === 3) out += ')';
  if (p2) out += ` ${p2}`;
  if (p3) out += `-${p3}`;
  if (p4) out += `-${p4}`;
  return out;
}

export function isValidRuPhone(raw) {
  const digits = normalizeRuPhoneDigits(raw);
  return digits.length === 11 && digits.startsWith('7');
}

export function generateOneTimeLoyaltyCode() {
  const num = Math.floor(100000 + Math.random() * 900000);
  const str = String(num);
  return `${str.slice(0, 3)} ${str.slice(3)}`;
}

export function buildHintConfirmationCopy(recipientName, serviceTitle) {
  const cleanName = String(recipientName || '').trim();
  const cleanService = String(serviceTitle || 'ритуал истины').trim().toLowerCase();
  if (cleanName) {
    return {
      title: 'намёк бережно передан',
      body: `мы деликатно шепнём ${cleanName.toLowerCase()} о «${cleanService}». вам остаётся только ждать тёплого повода`,
    };
  }
  return {
    title: 'намёк бережно передан',
    body: `мы деликатно подскажем вашему близкому о «${cleanService}». без лишних слов, только правильный повод`,
  };
}

const HINT_DECK_TONES = Object.freeze(['warm', 'cream', 'sand', 'clay', 'mist']);

/**
 * Превращает реальный список услуг из API в карточки колоды «Намекнуть».
 * При пустом списке возвращает [], без выдуманных заглушек.
 */
export function buildHintServices(rawServices) {
  if (!Array.isArray(rawServices) || rawServices.length === 0) return [];
  const out = [];
  for (let i = 0; i < rawServices.length; i += 1) {
    const svc = rawServices[i];
    if (!svc) continue;
    const title = String(svc.name || svc.title || '').trim();
    if (!title) continue;
    const parts = [];
    const duration = Number(svc.durationMinutes);
    if (Number.isFinite(duration) && duration > 0) {
      parts.push(`${duration} мин`);
    }
    const price = Number(svc.priceRub);
    if (Number.isFinite(price) && price > 0) {
      parts.push(`${price.toLocaleString('ru-RU')} ₽`);
    }
    out.push({
      id: String(svc.id ?? i),
      title,
      meta: parts.join(', '),
      tone: HINT_DECK_TONES[out.length % HINT_DECK_TONES.length],
    });
  }
  return out;
}

/**
 * Позиция карточки в колоде «Намекнуть» относительно активного индекса.
 * Корректно работает для 1, 2, 3 и большего числа услуг.
 */
export function getHintDeckOffset(index, activeIndex, total) {
  if (total <= 1) return 0;
  if (total === 2) return index === activeIndex ? 0 : 1;
  let offset = index - activeIndex;
  const half = Math.floor(total / 2);
  if (offset > half) offset -= total;
  if (offset < -half) offset += total;
  return offset;
}

/**
 * Решает, показывать ли гостю одноразовое предложение оставить отзыв на Яндекс Картах за бонусы.
 * Показывается только после хотя бы одного завершённого визита, не повторяется если заявка уже
 * отправлена/подтверждена, и при нажатии «не сейчас» откладывается ровно до следующего визита.
 */
export function shouldShowReviewBonusPrompt({
  studioConfig = {},
  dashboardData = null,
  dismissedAfterVisits = 0,
} = {}) {
  if (!studioConfig?.reviewBonusEnabled || !studioConfig?.reviewBonusUrl) return false;
  const historyVisits = Array.isArray(dashboardData?.history) ? dashboardData.history.length : 0;
  const loyaltyVisits = Number(dashboardData?.loyalty?.visitsCount || 0);
  const completedVisits = Math.max(historyVisits, loyaltyVisits);
  if (completedVisits <= 0) return false;
  const status = dashboardData?.reviewBonus?.status;
  if (status === 'pending' || status === 'approved') return false;
  if (Number(dismissedAfterVisits) >= completedVisits) return false;
  return true;
}

/**
 * Баннер про заполнение райдера показывается на Главной только
 * когда у гостя есть предстоящая запись и райдер ещё не заполнен.
 */
export function shouldShowRiderBanner(data) {
  return Boolean(data?.appointment) && !Boolean(data?.riderFilled);
}

/**
 * Возвращает ключ localStorage для состояния PWA, изолированный по платформе.
 */
export function getPwaStorageKey(platform = 'desktop', kind = 'seen') {
  const safePlatform = ['ios', 'android', 'desktop'].includes(platform) ? platform : 'desktop';
  const safeKind = kind === 'installed' ? 'installed' : 'seen';
  return `istina_pwa_${safeKind}_${safePlatform}`;
}

/**
 * Решает, показывать ли автоматическое предложение установить PWA на текущей платформе.
 */
export function shouldShowPwaInstallPrompt({
  platform = 'desktop',
  isStandalone = false,
  seenOnPlatform = false,
  installedOnPlatform = false,
  hasNativePrompt = false,
} = {}) {
  if (isStandalone || installedOnPlatform || seenOnPlatform) return false;
  if (platform === 'desktop' && !hasNativePrompt) return false;
  return true;
}

export const INTERNAL_BOOKING_ROUTES = Object.freeze([
  { id: 'programs', label: 'вкладка «программы»' },
  { id: 'rider', label: 'анкета райдера' },
  { id: 'hint', label: 'шторка «намекнуть»' },
  { id: 'loyalty', label: 'карта лояльности' },
  { id: 'profile', label: 'профиль гостя' },
]);

export const DEFAULT_BOOKING_URL = 'https://dikidi.net/';

/**
 * Проверяет корректность настройки назначения кнопки «Записаться».
 * Возвращает { ok: true, value } или { ok: false, error }.
 */
export function validateBookingTarget({ mode = 'url', url = '', internalRoute = 'programs' } = {}) {
  if (mode === 'internal') {
    const allowed = INTERNAL_BOOKING_ROUTES.some((r) => r.id === internalRoute);
    if (!allowed) {
      return { ok: false, error: 'выберите корректный раздел сайта' };
    }
    return { ok: true, value: { mode: 'internal', internalRoute, url: '' } };
  }
  const clean = String(url || '').trim();
  if (!clean) {
    return { ok: true, value: { mode: 'url', url: DEFAULT_BOOKING_URL, internalRoute: 'programs' } };
  }
  if (/^(javascript|data|vbscript):/i.test(clean)) {
    return { ok: false, error: 'недопустимый протокол ссылки' };
  }
  if (/^(tel:|mailto:|tg:\/\/)/i.test(clean)) {
    return { ok: true, value: { mode: 'url', url: clean, internalRoute: 'programs' } };
  }
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { ok: false, error: 'ссылка должна начинаться с https://, http://, tel: или tg://' };
    }
    if (!parsed.hostname) {
      return { ok: false, error: 'укажите корректный адрес сайта' };
    }
    return { ok: true, value: { mode: 'url', url: parsed.toString(), internalRoute: 'programs' } };
  } catch {
    return { ok: false, error: 'введите корректный URL, например https://dikidi.net/...' };
  }
}

/**
 * Разрешает итоговое действие кнопки «Записаться» из настроек студии.
 */
export function resolveBookingAction(studioConfig = {}) {
  const mode = studioConfig?.bookingMode === 'internal' ? 'internal' : 'url';
  if (mode === 'internal') {
    const route = studioConfig?.bookingInternalRoute;
    const valid = INTERNAL_BOOKING_ROUTES.some((r) => r.id === route);
    if (valid) return { mode: 'internal', internalRoute: route };
  }
  const check = validateBookingTarget({ mode: 'url', url: studioConfig?.bookingUrl || DEFAULT_BOOKING_URL });
  return { mode: 'url', url: check.ok ? check.value.url : DEFAULT_BOOKING_URL };
}

/**
 * Определяет платформу для пошаговой инструкции «На экран Домой».
 */
export function detectPwaPlatform(userAgent = '') {
  const ua = String(userAgent || '').toLowerCase();
  if (/iphone|ipad|ipod/.test(ua)) return 'ios';
  if (/android/.test(ua)) return 'android';
  return 'desktop';
}

/**
 * Определяет браузер пользователя (Safari, Chrome, Яндекс, Samsung, Firefox, Edge, Opera и встроенные in-app).
 */
export function detectPwaBrowser(userAgent = '') {
  const ua = String(userAgent || '').toLowerCase();
  if (/telegram|instagram|vkclient|fban|fbav|whatsapp|tiktok/.test(ua)) return 'inapp';
  if (/yabrowser|yandex/.test(ua)) return 'yandex';
  if (/samsungbrowser/.test(ua)) return 'samsung';
  if (/edg|edgios|edga/.test(ua)) return 'edge';
  if (/opr|opera|opt/.test(ua)) return 'opera';
  if (/fxios|firefox/.test(ua)) return 'firefox';
  if (/crios|chrome/.test(ua)) return 'chrome';
  if (/safari/.test(ua) && !/android/.test(ua)) return 'safari';
  return 'other';
}

/**
 * Возвращает пошаговую инструкцию под конкретную платформу и браузер,
 * включая физическое расположение кнопки браузера (pointerPosition).
 */
export function getPwaInstallGuide(platform = 'ios', browser = 'safari') {
  const base = {
    title: 'добавим на главный экран?',
    subtitle: 'в одно нажатие на весь экран и напоминания о визитах',
  };

  if (platform === 'ios') {
    if (browser === 'inapp') {
      return {
        ...base,
        browserLabel: 'встроенный браузер',
        pointerPosition: 'bottom-right',
        steps: [
          {
            key: 'open_browser',
            title: 'откройте в Safari',
            subtitle: 'нажмите иконку браузера в правом нижнем углу экрана',
          },
          {
            key: 'add_home',
            title: 'выберите «На экран «Домой»»',
            subtitle: 'в Safari нажмите «Поделиться» внизу и пролистайте меню',
          },
          {
            key: 'confirm',
            title: 'нажмите «Добавить»',
            subtitle: 'иконка истины появится на главном экране',
          },
        ],
      };
    }
    if (browser === 'chrome') {
      return {
        ...base,
        browserLabel: 'Chrome',
        pointerPosition: 'top-right',
        steps: [
          {
            key: 'share',
            title: 'нажмите «Поделиться»',
            subtitle: 'кнопка со стрелкой вверх в правом верхнем углу Chrome',
          },
          {
            key: 'add_home',
            title: 'выберите «На экран «Домой»»',
            subtitle: 'пролистайте открывшееся меню чуть ниже',
          },
          {
            key: 'confirm',
            title: 'нажмите «Добавить»',
            subtitle: 'иконка истины появится на главном экране',
          },
        ],
      };
    }
    if (browser === 'yandex') {
      return {
        ...base,
        browserLabel: 'Яндекс Браузер',
        pointerPosition: 'bottom-right',
        steps: [
          {
            key: 'menu',
            title: 'откройте меню браузера',
            subtitle: 'нажмите кнопку меню в правом нижнем углу',
          },
          {
            key: 'add_home',
            title: 'выберите «На экран «Домой»»',
            subtitle: 'или «Поделиться» и затем «На экран «Домой»»',
          },
          {
            key: 'confirm',
            title: 'нажмите «Добавить»',
            subtitle: 'иконка истины появится на главном экране',
          },
        ],
      };
    }
    if (browser === 'firefox' || browser === 'edge' || browser === 'opera') {
      return {
        ...base,
        browserLabel: browser === 'firefox' ? 'Firefox' : browser === 'edge' ? 'Edge' : 'Opera',
        pointerPosition: 'bottom-right',
        steps: [
          {
            key: 'share',
            title: 'нажмите «Поделиться»',
            subtitle: 'кнопка в нижней панели браузера',
          },
          {
            key: 'add_home',
            title: 'выберите «На экран «Домой»»',
            subtitle: 'пролистайте открывшееся меню чуть ниже',
          },
          {
            key: 'confirm',
            title: 'нажмите «Добавить»',
            subtitle: 'иконка истины появится на главном экране',
          },
        ],
      };
    }
    return {
      ...base,
      browserLabel: 'Safari',
      pointerPosition: 'bottom-center',
      steps: [
        {
          key: 'share',
          title: 'нажмите «Поделиться»',
          subtitle: 'иконка со стрелкой вверх внизу по центру экрана',
        },
        {
          key: 'add_home',
          title: 'выберите «На экран «Домой»»',
          subtitle: 'пролистайте открывшееся меню чуть ниже',
        },
        {
          key: 'confirm',
          title: 'нажмите «Добавить»',
          subtitle: 'иконка истины появится на главном экране',
        },
      ],
    };
  }

  if (platform === 'android') {
    if (browser === 'yandex') {
      return {
        ...base,
        browserLabel: 'Яндекс Браузер',
        pointerPosition: 'bottom-right',
        steps: [
          {
            key: 'menu',
            title: 'откройте меню браузера',
            subtitle: 'три точки в правом нижнем углу Яндекс Браузера',
          },
          {
            key: 'add_home',
            title: 'нажмите «Добавить ярлык»',
            subtitle: 'или «Установить приложение» в списке меню',
          },
          {
            key: 'confirm',
            title: 'подтвердите добавление',
            subtitle: 'иконка истины появится на главном экране',
          },
        ],
      };
    }
    if (browser === 'samsung') {
      return {
        ...base,
        browserLabel: 'Samsung Internet',
        pointerPosition: 'bottom-right',
        steps: [
          {
            key: 'menu',
            title: 'откройте меню браузера',
            subtitle: 'три полоски в правом нижнем углу экрана',
          },
          {
            key: 'add_home',
            title: 'выберите «Добавить страницу»',
            subtitle: 'затем нажмите «Главный экран»',
          },
          {
            key: 'confirm',
            title: 'подтвердите добавление',
            subtitle: 'иконка истины появится на главном экране',
          },
        ],
      };
    }
    if (browser === 'firefox' || browser === 'edge' || browser === 'opera') {
      return {
        ...base,
        browserLabel: browser === 'firefox' ? 'Firefox' : browser === 'edge' ? 'Edge' : 'Opera',
        pointerPosition: browser === 'edge' ? 'bottom-right' : 'top-right',
        steps: [
          {
            key: 'menu',
            title: 'откройте меню браузера',
            subtitle: browser === 'edge' ? 'кнопка меню внизу справа' : 'три точки в правом верхнем углу',
          },
          {
            key: 'add_home',
            title: 'нажмите «На главный экран»',
            subtitle: 'или пункт «Установить приложение»',
          },
          {
            key: 'confirm',
            title: 'подтвердите установку',
            subtitle: 'иконка истины появится на главном экране',
          },
        ],
      };
    }
    return {
      ...base,
      browserLabel: browser === 'chrome' ? 'Chrome' : 'браузер Android',
      pointerPosition: 'top-right',
      steps: [
        {
          key: 'menu',
          title: 'откройте меню браузера',
          subtitle: 'три точки в правом верхнем углу экрана',
        },
        {
          key: 'add_home',
          title: 'нажмите «Добавить на главный экран»',
          subtitle: 'или пункт «Установить приложение»',
        },
        {
          key: 'confirm',
          title: 'подтвердите установку',
          subtitle: 'иконка истины появится на главном экране',
        },
      ],
    };
  }

  return {
    ...base,
    browserLabel: browser === 'safari' ? 'Safari' : browser === 'yandex' ? 'Яндекс Браузер' : browser === 'chrome' ? 'Chrome' : 'браузер',
    pointerPosition: 'top-right',
    steps: [
      {
        key: browser === 'safari' ? 'share' : 'menu',
        title: browser === 'safari' ? 'нажмите «Поделиться»' : 'нажмите значок установки',
        subtitle: browser === 'safari' ? 'в правом верхнем углу Safari' : 'в правом краю адресной строки',
      },
      {
        key: 'add_home',
        title: browser === 'safari' ? 'выберите «Добавить в Dock»' : 'выберите «Установить»',
        subtitle: 'или пункт «Добавить на главный экран»',
      },
      {
        key: 'confirm',
        title: 'подтвердите установку',
        subtitle: 'истина откроется как отдельное приложение',
      },
    ],
  };
}
