/*
  Компонент Главной страницы Istina-Spa (Lit + JS, светлый DOM).

  Реализует макеты Figma gvjsIjDGC1p43PxlMiMYVB с нативной плавностью iOS:
  - Главная (43:83): нативный scroll-snap 5-секундной карусели (60/120Hz),
    плавно морфящиеся кнопки записаться/детали, блок «намекнуть», быстрые карточки,
    нижний таббар (без обводки, скролл внутри) и коричневый профиль с инициалом.
  - Шторки растут по контенту (height: auto) до max-height (25px под логотипом),
    дальше скроллятся внутри; свайп вниз работает через прямой DOM transform без
    ререндеров Lit на каждый кадр.
  - Карта лояльности (44:1646): кнопка «сформировать код» видна всегда.
  - Флоу «Намекнуть» (44:1497 -> 44:1612 -> финал) с фирменными полями ввода.
*/
import { LitElement, html, svg, nothing } from 'lit';
import {
  destroyGlassTree,
  getSavedThemeMode,
  resolveThemeDark,
  setClientThemeMode,
  subscribeClientTheme,
  syncGlassGroup,
  triggerGlassEffect,
} from './core/istina-glass.js';
import {
  CAROUSEL_INTERVAL_MS,
  STUDIO_ADDRESS,
  STUDIO_COORDS,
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
} from './core/home-state.js';
import { triggerStepHaptic } from './core/haptics.js';
import {
  clampHeight,
  clampWeight,
  MIN_HEIGHT_CM,
  MAX_HEIGHT_CM,
  MIN_WEIGHT_KG,
  MAX_WEIGHT_KG,
} from './core/greeting.js';
import { preloadStudioMap3d } from './studio-map-3d.js';
import './rider-flow.js';
import './seasonal-fx.js';
import './winter-frost-fx.js';

// Вкладки нижнего таббара: все свёрстанные и работающие разделы MVP (неготовые скрыты)
const TABS = Object.freeze([
  { id: 'home', label: 'главная' },
  { id: 'programs', label: 'программы' },
]);

const HEALTH_PRACTICES = Object.freeze([
  {
    id: 'silence-breath',
    title: 'дыхание тишины',
    subtitle: 'рекомендуем сегодня, 7 мин',
    minutes: 7,
    guide: 'вдох 4 сек, пауза 4 сек, спокойный выдох 6 сек',
  },
  {
    id: 'evening-slow',
    title: 'вечернее замедление',
    subtitle: 'снятие напряжения, 10 мин',
    minutes: 10,
    guide: 'мягкое расслабление плеч, шеи и дыхания перед сном',
  },
  {
    id: 'morning-focus',
    title: 'утренний фокус',
    subtitle: 'спокойный старт дня, 5 мин',
    minutes: 5,
    guide: 'три глубоких вдоха и ясное намерение на день',
  },
]);

const BARCODE_BARS = Object.freeze([
  2, 1, 3, 1, 2, 2, 1, 4, 1, 2, 1, 3, 2, 1, 1, 3, 2, 2, 1, 2,
  3, 1, 2, 1, 4, 1, 2, 1, 2, 3, 1, 1, 2, 3, 1, 2, 2, 1, 3, 2,
]);

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const out = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    out[i] = rawData.charCodeAt(i);
  }
  return out;
}

export class IstinaHome extends LitElement {
  static properties = {
    guestName: { type: String },
    guestBirthDate: { type: String },
    guestHeightCm: { type: Number },
    guestWeightKg: { type: Number },
    activeTab: { type: String },
    activeSlide: { type: Number },
    slideCycleKey: { type: Number },
    activeSheet: { type: String },
    closingSheet: { type: Boolean },
    winterFrostVisible: { type: Boolean },
    winterFrostClosing: { type: Boolean },
    bodyMetricTab: { type: String },
    bodyMetricTick: { type: Boolean },
    masterCardOpen: { type: Boolean },
    masterCardClosing: { type: Boolean },
    previewHasVisit: { type: Boolean },
    previewLoyaltyWindow: { type: Boolean },
    previewCertificateKind: { type: String },
    loyaltyCode: { type: String },
    loyaltySecondsLeft: { type: Number },
    loyaltyNotice: { type: String },
    addressCopied: { type: Boolean },
    hintStep: { type: Number },
    hintServiceIndex: { type: Number },
    hintRecipientName: { type: String },
    hintRecipientPhone: { type: String },
    hintPhoneShake: { type: Boolean },
    toastText: { type: String },
    clientData: { type: Object },
    studioConfig: { type: Object },
    dashboardData: { type: Object },
    dashboardError: { type: Boolean },
    selectedMaster: { type: Object },
    visitRatingScore: { type: Number },
    masseurNotes: { type: String },
    privateAvatarUrl: { type: String },
    themeMode: { type: String },
    isDarkTheme: { type: Boolean },
    passcodeEnabled: { type: Boolean },
    pushEnabled: { type: Boolean },
    healthSlide: { type: Number },
    ritualDone: { type: Boolean },
    ritualTime: { type: String },
    ritualDays: { type: String },
    ritualText: { type: String },
    ritualEditing: { type: Boolean },
    feelMood: { type: Number },
    feelEnergy: { type: Number },
    feelTension: { type: Number },
    practiceRunning: { type: Boolean },
    practiceSecondsLeft: { type: Number },
    activeProgram: { type: Object },
    pwaStep: { type: Number },
    reviewBonusPendingView: { type: Boolean },
    reviewCardTilting: { type: Boolean },
  };

  constructor() {
    super();
    this.guestName = '';
    this.guestBirthDate = '';
    this.guestHeightCm = 150;
    this.guestWeightKg = 50;
    this.activeTab = 'home';
    this.activeSlide = 0;
    this.slideCycleKey = 0;
    this.activeSheet = '';
    this.closingSheet = false;
    this.winterFrostVisible = false;
    this.winterFrostClosing = false;
    this._frostHideTimer = null;
    this.bodyMetricTab = 'height';
    this.bodyMetricTick = false;
    this._metricHoldTimer = null;
    this._metricHoldInterval = null;
    this.masterCardOpen = false;
    this.masterCardClosing = false;
    this.previewHasVisit = true;
    this.previewLoyaltyWindow = true;
    this.previewCertificateKind = 'deposit';
    this.loyaltyCode = '';
    this.loyaltySecondsLeft = 0;
    this.loyaltyNotice = '';
    this.addressCopied = false;
    this.hintStep = 0;
    this.hintServiceIndex = 0;
    this.hintRecipientName = '';
    this.hintRecipientPhone = '';
    this.hintPhoneShake = false;
    this.toastText = '';
    this.clientData = null;
    this.studioConfig = {
      bookingUrl: 'https://dikidi.net/',
      bookingMode: 'url',
      bookingInternalRoute: 'programs',
      seasonalEffect: 'none',
      riderFontScale: 100,
      address: STUDIO_ADDRESS,
      addressHint: '',
      coords: STUDIO_COORDS,
      detailsNote: '',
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
      riderTemplate: null,
      masters: [],
      services: [],
    };
    this.dashboardData = null;
    this.dashboardError = false;
    this._hintSubmitting = false;
    this._ratingSubmitting = false;
    this._onGlobalKeyDown = (e) => {
      if (e.key === 'Escape' && this.activeSheet) {
        this._closeSheet();
      }
    };
    this.selectedMaster = null;
    this.visitRatingScore = 76;
    this.masseurNotes = '';
    this.privateAvatarUrl = (() => {
      try {
        return typeof window !== 'undefined' ? window.localStorage.getItem('istina_private_avatar_v1') || '' : '';
      } catch {
        return '';
      }
    })();
    this.themeMode = getSavedThemeMode();
    this.isDarkTheme = resolveThemeDark(this.themeMode);
    this._unsubTheme = null;
    this.passcodeEnabled = false;
    this.pushEnabled = false;
    this.healthSlide = 0;
    const savedRitual = (() => {
      try {
        return typeof window !== 'undefined' ? JSON.parse(window.localStorage.getItem('istina_my_ritual') || 'null') : null;
      } catch {
        return null;
      }
    })();
    this.ritualDone = typeof savedRitual?.done === 'boolean' ? savedRitual.done : true;
    this.ritualTime = savedRitual?.time || '08:30';
    this.ritualDays = savedRitual?.days || 'пн вт ср чт пт';
    this.ritualText = savedRitual?.text || 'стакан тёплой воды, 3 мин дыхания и тишина без экрана';
    this.ritualEditing = false;
    this.feelMood = 72;
    this.feelEnergy = 55;
    this.feelTension = 28;
    this.practiceRunning = false;
    this.practiceSecondsLeft = 7 * 60;
    this.activeProgram = null;
    this.pwaStep = 0;
    this.reviewBonusPendingView = false;
    this.reviewCardTilting = false;
    this._reviewPromptTimer = null;
    this._reviewIdleRaf = 0;
    this._reviewGyroActive = false;
    this._reviewKeyTilt = { rx: 0, ry: 0 };
    this._reviewSpring = { rx: 0, ry: 0, vrx: 0, vry: 0, tx: 0, ty: 0 };
    this._onReviewGyro = (ev) => this._handleReviewGyro(ev);
    this._onReviewKeyGlobal = (ev) => {
      if (this.activeSheet === 'review-bonus' && ev.key === 'Escape') {
        ev.preventDefault();
        this._handleReviewBonusLater();
      }
    };
    this._onReviewReturnVisible = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      this._checkReviewBonusReturn();
    };
    this._practiceTimer = null;

    this._carouselTimer = null;
    this._loyaltyTimer = null;
    this._toastTimer = null;
    this._copyTimer = null;
    this._closeTimer = null;
    this._riderInitialAnswers = {};
    this._masterCloseTimer = null;
    this._pwaPromptTimer = null;
    this._pushPromptTimer = null;
    this._onAppInstalled = () => {
      const platform = detectPwaPlatform(typeof navigator !== 'undefined' ? navigator.userAgent : '');
      this._markPwaInstalled(platform);
      this._deferredInstallPrompt = null;
      if (this.activeSheet === 'pwa-install') {
        this._closeSheet();
      }
    };
    this._deferredInstallPrompt = null;
    this._onBeforeInstallPrompt = (e) => {
      e.preventDefault();
      this._deferredInstallPrompt = e;
      this.requestUpdate();
    };

    // Прямой DOM-драг без Lit-ререндеров для 120Hz плавности
    this._dragSheetEl = null;
    this._dragHandleEl = null;
    this._dragStartY = 0;
    this._dragStartX = 0;
    this._dragStartTime = 0;
    this._dragCurrentY = 0;
    this._isDraggingSheet = false;
    this._deckStartY = 0;

    this._isLocalhost =
      typeof window !== 'undefined' &&
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
    this._showDevTools =
      this._isLocalhost && typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('dev') === '1';
  }

  createRenderRoot() {
    return this;
  }

  connectedCallback() {
    super.connectedCallback();
    this._restartCarouselTimer();
    this._loadStudioConfig();
    this._loadClientDashboard();
    this._syncPushState();
    this._handleIncomingClaim();
    if (typeof window !== 'undefined') {
      this._unsubTheme = subscribeClientTheme(({ mode, isDark }) => {
        this.themeMode = mode;
        this.isDarkTheme = isDark;
      });
      window.addEventListener('beforeinstallprompt', this._onBeforeInstallPrompt);
      window.addEventListener('appinstalled', this._onAppInstalled);
      window.addEventListener('focus', this._onReviewReturnVisible);
      window.addEventListener('pageshow', this._onReviewReturnVisible);
      window.addEventListener('keydown', this._onGlobalKeyDown);
      document.addEventListener('visibilitychange', this._onReviewReturnVisible);
      this._scheduleFirstVisitPwaGuide();
      if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(() => preloadStudioMap3d(), { timeout: 1500 });
      } else {
        setTimeout(() => preloadStudioMap3d(), 700);
      }
    }
  }

  async _handleIncomingClaim() {
    if (typeof window === 'undefined') return;
    let type = '';
    let token = '';
    if (window.location.pathname === '/claim') {
      const params = new URLSearchParams(window.location.search);
      type = params.get('type') || '';
      token = params.get('token') || '';
    } else {
      try {
        const saved = JSON.parse(window.sessionStorage.getItem('istina_pending_claim') || 'null');
        if (saved?.type && saved?.token) {
          type = saved.type;
          token = saved.token;
          window.sessionStorage.removeItem('istina_pending_claim');
        }
      } catch {
        // ignore storage errors
      }
    }
    if (!type || !token) return;
    try {
      const res = await fetch('/api/client/claim', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ type, token }),
      });
      const data = await res.json().catch(() => ({}));
      try {
        if (window.location.pathname === '/claim') {
          window.history.replaceState({}, '', '/');
        }
      } catch {
        // ignore
      }
      if (!res.ok) {
        this._showToast(data.error || 'не удалось активировать ссылку');
        return;
      }
      await this._loadClientDashboard();
      this._showToast(type === 'subscription' ? 'абонемент добавлен в ваш кабинет' : 'сертификат добавлен в ваш кабинет');
    } catch {
      this._showToast('нет связи с сервером для активации');
    }
  }

  async _loadStudioConfig() {
    try {
      const res = await fetch('/api/public/config');
      if (res.ok) {
        const cfg = await res.json();
        this.studioConfig = { ...this.studioConfig, ...cfg };
        if (typeof document !== 'undefined') {
          if (cfg.siteTitle) {
            document.title = cfg.siteTitle;
            document.querySelector('meta[property="og:title"]')?.setAttribute('content', cfg.siteTitle);
          }
          if (cfg.siteDescription) {
            document.querySelector('meta[name="description"]')?.setAttribute('content', cfg.siteDescription);
            document
              .querySelector('meta[property="og:description"]')
              ?.setAttribute('content', cfg.siteDescription);
          }
          if (cfg.siteIconUrl) {
            let fav = document.querySelector('link[rel="icon"]');
            if (!fav) {
              fav = document.createElement('link');
              fav.rel = 'icon';
              document.head.appendChild(fav);
            }
            fav.href = cfg.siteIconUrl;
            let apple = document.querySelector('link[rel="apple-touch-icon"]');
            if (!apple) {
              apple = document.createElement('link');
              apple.rel = 'apple-touch-icon';
              document.head.appendChild(apple);
            }
            apple.href = cfg.siteIconUrl;
          }
        }
      }
    } catch {
      // Используем дефолтные значения при офлайне
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    clearInterval(this._carouselTimer);
    clearInterval(this._loyaltyTimer);
    clearTimeout(this._toastTimer);
    clearTimeout(this._copyTimer);
    clearTimeout(this._closeTimer);
    clearTimeout(this._frostHideTimer);
    clearTimeout(this._masterCloseTimer);
    clearTimeout(this._metricHoldTimer);
    clearInterval(this._metricHoldInterval);
    clearTimeout(this._deleteConfirmTimer);
    clearTimeout(this._pwaPromptTimer);
    clearTimeout(this._pushPromptTimer);
    clearTimeout(this._reviewPromptTimer);
    this._stopReviewShimmerEffects();
    clearInterval(this._practiceTimer);
    if (typeof window !== 'undefined') {
      window.removeEventListener('beforeinstallprompt', this._onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', this._onAppInstalled);
      window.removeEventListener('keydown', this._onGlobalKeyDown);
      window.removeEventListener('focus', this._onReviewReturnVisible);
      window.removeEventListener('pageshow', this._onReviewReturnVisible);
      document.removeEventListener('visibilitychange', this._onReviewReturnVisible);
    }
    if (this.privateAvatarUrl && this.privateAvatarUrl.startsWith('blob:')) {
      URL.revokeObjectURL(this.privateAvatarUrl);
    }
    if (this._unsubTheme) {
      this._unsubTheme();
      this._unsubTheme = null;
    }
    destroyGlassTree(this);
  }

  updated(changedProperties) {
    super.updated(changedProperties);
    this._syncGlassSurfaces();
  }

  _syncGlassSurfaces() {
    const isDark = Boolean(this.isDarkTheme);
    const meltPulse = {
      effect: 'melt',
      mode: 'pulse',
      strength: 0.88,
      duration: 980,
      grain: 0.4,
      width: 1.25,
      spread: 1.15,
    };
    const bindings = [
      {
        selector: '.home-nav-pill',
        options: {
          theme: isDark ? 'istina-dock-dark' : 'istina-dock',
          variant: 'dock',
          quality: 'medium',
          clickEffect: meltPulse,
        },
      },
      {
        selector: '.home-nav-indicator',
        options: {
          theme: isDark ? 'istina-loupe-dark' : 'istina-loupe',
          quality: 'medium',
        },
      },
      {
        selector: '.home-profile-btn',
        options: {
          theme: this.privateAvatarUrl ? (isDark ? 'istina-dock-dark' : 'istina-dock') : 'istina-espresso',
          variant: 'pill',
          quality: 'medium',
          clickEffect: meltPulse,
        },
      },
    ];
    if (this.activeSheet && this.studioConfig?.seasonalEffect !== 'snow') {
      bindings.push({
        selector: '.home-sheet-backdrop',
        options: {
          theme: isDark ? 'istina-frost-dark' : 'istina-frost',
          quality: 'medium',
          clickEffect: {
            effect: 'melt',
            mode: 'once',
            strength: 0.94,
            duration: 900,
            grain: 0.48,
            width: 1.4,
            spread: 1.25,
          },
        },
      });
    }
    syncGlassGroup(this, bindings);
  }

  _setThemeMode(mode) {
    triggerStepHaptic();
    const next = setClientThemeMode(mode);
    this.themeMode = next.mode;
    this.isDarkTheme = next.isDark;
    this._showToast(
      next.mode === 'auto' ? 'тема как в системе' : next.mode === 'dark' ? 'тёмная тема' : 'светлая тема',
    );
  }

  _toggleQuickTheme() {
    this._setThemeMode(this.isDarkTheme ? 'light' : 'dark');
  }

  _getCurrentPwaPlatform() {
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    return detectPwaPlatform(ua);
  }

  _isStandalonePwa() {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia?.('(display-mode: standalone)')?.matches === true ||
      window.matchMedia?.('(display-mode: fullscreen)')?.matches === true ||
      window.matchMedia?.('(display-mode: minimal-ui)')?.matches === true ||
      window.navigator?.standalone === true
    );
  }

  _markPwaInstalled(platform = this._getCurrentPwaPlatform()) {
    try {
      window.localStorage.setItem(getPwaStorageKey(platform, 'installed'), '1');
      window.localStorage.setItem(getPwaStorageKey(platform, 'seen'), '1');
    } catch {
      // ignore storage errors
    }
  }

  _markPwaGuideSeen(platform = this._getCurrentPwaPlatform()) {
    try {
      window.localStorage.setItem(getPwaStorageKey(platform, 'seen'), '1');
    } catch {
      // ignore storage errors
    }
  }

  _markPushPromptSeen() {
    try {
      window.localStorage.setItem('istina_push_prompt_seen', '1');
    } catch {
      // ignore storage errors
    }
  }

  _scheduleFirstVisitPushPrompt(delayMs = 1100) {
    if (
      typeof window === 'undefined' ||
      !('serviceWorker' in navigator) ||
      !('PushManager' in window) ||
      typeof Notification === 'undefined' ||
      Notification.permission !== 'default' ||
      this.pushEnabled
    ) {
      return;
    }
    try {
      if (window.localStorage.getItem('istina_push_prompt_seen') === '1') return;
    } catch {
      return;
    }
    clearTimeout(this._pushPromptTimer);
    this._pushPromptTimer = setTimeout(() => {
      if (!this.activeSheet && !this.masterCardOpen && !this.pushEnabled && Notification.permission === 'default') {
        this._openSheet('push-optin');
      }
    }, delayMs);
  }

  async _scheduleFirstVisitPwaGuide() {
    const platform = this._getCurrentPwaPlatform();
    const isStandalone = this._isStandalonePwa();
    if (isStandalone) {
      this._markPwaInstalled(platform);
      this._scheduleFirstVisitPushPrompt(1200);
      return;
    }
    let seenOnPlatform = false;
    let installedOnPlatform = false;
    try {
      seenOnPlatform = window.localStorage.getItem(getPwaStorageKey(platform, 'seen')) === '1';
      installedOnPlatform = window.localStorage.getItem(getPwaStorageKey(platform, 'installed')) === '1';
    } catch {
      return;
    }
    if (!installedOnPlatform && typeof navigator !== 'undefined' && typeof navigator.getInstalledRelatedApps === 'function') {
      try {
        const related = await navigator.getInstalledRelatedApps();
        if (Array.isArray(related) && related.length > 0) {
          installedOnPlatform = true;
          this._markPwaInstalled(platform);
        }
      } catch {
        // ignore unsupported browser errors
      }
    }
    const showPwa = shouldShowPwaInstallPrompt({
      platform,
      isStandalone,
      seenOnPlatform,
      installedOnPlatform,
      hasNativePrompt: Boolean(this._deferredInstallPrompt),
    });
    if (!showPwa) {
      this._scheduleFirstVisitPushPrompt(1200);
      return;
    }
    clearTimeout(this._pwaPromptTimer);
    this._pwaPromptTimer = setTimeout(() => {
      if (!this.activeSheet && !this.masterCardOpen && this.activeTab === 'home') {
        this._openSheet('pwa-install');
      }
    }, 950);
  }

  async _triggerNativePwaInstall() {
    if (!this._deferredInstallPrompt) return;
    triggerStepHaptic();
    const promptEvt = this._deferredInstallPrompt;
    this._deferredInstallPrompt = null;
    try {
      promptEvt.prompt();
      const outcome = await promptEvt.userChoice;
      if (outcome?.outcome === 'accepted') {
        this._markPwaInstalled();
        this._showToast('приложение добавлено на экран домой');
      }
    } catch {
      // ignore
    }
    this._markPwaGuideSeen();
    this._closeSheet();
  }

  async _syncPushState() {
    if (
      typeof window === 'undefined' ||
      !('serviceWorker' in navigator) ||
      !('PushManager' in window) ||
      typeof Notification === 'undefined' ||
      Notification.permission !== 'granted'
    ) {
      this.pushEnabled = false;
      return;
    }
    try {
      const reg = await navigator.serviceWorker.getRegistration('/sw.js');
      const existing = reg ? await reg.pushManager.getSubscription() : null;
      this.pushEnabled = Boolean(existing);
    } catch {
      this.pushEnabled = false;
    }
  }

  async _togglePushNotifications() {
    triggerStepHaptic();
    const next = !this.pushEnabled;

    if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window)) {
      this.pushEnabled = false;
      this._showToast('для push добавьте приложение на экран домой');
      return;
    }

    if (next && typeof Notification !== 'undefined' && Notification.permission === 'denied') {
      this.pushEnabled = false;
      this._showToast('разрешите уведомления в настройках браузера');
      return;
    }

    this.pushEnabled = next;

    try {
      const reg = await navigator.serviceWorker.register('/sw.js');
      if (next) {
        if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
          const perm = await Notification.requestPermission();
          if (perm !== 'granted') {
            this.pushEnabled = false;
            this._showToast('разрешите уведомления в браузере');
            return;
          }
        }
        const keyRes = await fetch('/api/public/push-key');
        if (!keyRes.ok) throw new Error('push-key unavailable');
        const { publicKey } = await keyRes.json();
        const existing = await reg.pushManager.getSubscription();
        const subscription =
          existing ||
          (await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(publicKey),
          }));
        const subRes = await fetch('/api/client/push/subscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ subscription: typeof subscription.toJSON === 'function' ? subscription.toJSON() : subscription }),
        });
        if (!subRes.ok) {
          throw new Error('subscribe failed');
        }
        this.pushEnabled = true;
        this._showToast('push уведомления включены');
      } else {
        const existing = await reg.pushManager.getSubscription();
        if (existing) {
          const endpoint = existing.endpoint;
          await existing.unsubscribe();
          await fetch('/api/client/push/unsubscribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ endpoint }),
          }).catch(() => {});
        }
        this.pushEnabled = false;
        this._showToast('push уведомления отключены');
      }
    } catch {
      this.pushEnabled = false;
      this._showToast(next ? 'не удалось включить push уведомления' : 'push отключены');
    }
  }

  _persistRitual() {
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(
          'istina_my_ritual',
          JSON.stringify({
            done: this.ritualDone,
            time: this.ritualTime,
            days: this.ritualDays,
            text: this.ritualText,
          }),
        );
      }
    } catch {
      // ignore storage quota errors
    }
  }

  async _loadClientDashboard() {
    this.dashboardError = false;
    try {
      const res = await fetch('/api/client/dashboard', { credentials: 'include' });
      if (res.ok) {
        const dash = await res.json();
        this.dashboardData = dash;
        this.dashboardError = false;
        this._maybeOpenReviewBonusPrompt();
        if (dash.settings) {
          this.studioConfig = {
            ...this.studioConfig,
            ...dash.settings,
            masters: dash.masters || [],
            services: Array.isArray(dash.services) ? dash.services : this.studioConfig.services || [],
          };
        }
        if (dash.profile) {
          if (dash.profile.fullName && !this.guestName) this.guestName = dash.profile.fullName;
          if (dash.profile.heightCm) this.guestHeightCm = dash.profile.heightCm;
          if (dash.profile.weightKg) this.guestWeightKg = dash.profile.weightKg;
        }
        if (dash.rider && typeof dash.rider.masseurNotes === 'string' && !this.masseurNotes) {
          this.masseurNotes = dash.rider.masseurNotes;
        }
      } else if (res.status >= 500) {
        this.dashboardError = true;
      }
    } catch {
      this.dashboardError = true;
    }
  }

  _getHomeData() {
    if (this.clientData) {
      return this.clientData;
    }

    const dash = this.dashboardData;
    const rawMasters =
      (Array.isArray(dash?.masters) && dash.masters.length ? dash.masters : this.studioConfig?.masters) || [];
    const masters = rawMasters.map((m) => ({
      id: m.id,
      name: m.name || 'мастер истины',
      experience: m.experienceLabel || (m.experienceYears ? `${m.experienceYears} лет опыта` : ''),
      bio: m.bio || '',
      videoUrl: String(m.videoUrl || '').trim(),
    }));
    const primaryMaster = this.selectedMaster || masters[0] || null;

    const rawServices =
      (Array.isArray(dash?.services) && dash.services.length ? dash.services : this.studioConfig?.services) || [];
    const services = rawServices.map((s) => ({
      ...s,
      title: String(s.name || s.title || '').trim(),
    }));
    const upcoming = dash?.upcomingAppointment || null;
    const apptMaster = upcoming?.masterId
      ? masters.find((m) => m.id === upcoming.masterId) || primaryMaster
      : primaryMaster;
    const apptService = upcoming?.serviceId
      ? services.find((s) => s.id === upcoming.serviceId)
      : null;

    const appointment = upcoming
      ? {
          title: apptService?.title || 'запись в истину',
          subtitle: `${new Intl.DateTimeFormat('ru-RU', {
            day: 'numeric',
            month: 'long',
            hour: '2-digit',
            minute: '2-digit',
          }).format(new Date(upcoming.startAt))}${apptMaster ? `, мастер ${apptMaster.name}` : ''}`,
          masterName: apptMaster?.name || '',
          masterExperience: apptMaster?.experience || '',
          masterVideoUrl: apptMaster?.videoUrl || '',
        }
      : null;

    const sub = dash?.subscription || null;
    const subscription = sub
      ? {
          title: sub.title || 'абонемент',
          subtitle: `осталось ${Math.max(0, sub.totalVisits - sub.usedVisits)} из ${sub.totalVisits} визитов`,
          totalVisits: sub.totalVisits,
          usedVisits: sub.usedVisits,
        }
      : null;

    const rawCerts = Array.isArray(dash?.certificates)
      ? dash.certificates
      : dash?.certificate
        ? [dash.certificate]
        : [];
    const certificates = rawCerts.map((c) => {
      const balance = Number(c.balanceRub ?? c.amountRub ?? 0);
      return {
        id: c.id,
        title: 'сертификат',
        kind: c.kind || 'deposit',
        amountRub: Number(c.amountRub || 0),
        balanceRub: balance,
        serviceTitle: c.serviceTitle || '',
        subtitle:
          c.kind === 'service'
            ? `на услугу, ${c.serviceTitle || 'ритуал истины'}`
            : `депозит ${balance.toLocaleString('ru-RU')} ₽`,
      };
    });
    const certificate = certificates[0] || null;

    const tiers = dash?.loyalty?.tiers || this.studioConfig?.loyaltyTiers || [];
    const visitsCount = Number(dash?.loyalty?.visitsCount || 0);
    const activeTier =
      [...tiers].reverse().find((t) => visitsCount >= (t.minVisits || 0)) ||
      tiers[0] || { name: 'базовый уровень', percent: 3 };

    const history = (Array.isArray(dash?.history) ? dash.history : []).map((h) => {
      const svc = services.find((s) => s.id === h.serviceId);
      const mst = masters.find((m) => m.id === h.masterId);
      const dateStr = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' }).format(new Date(h.startAt));
      return {
        title: svc?.title || 'визит в истину',
        date: mst ? `${dateStr}, мастер ${mst.name}` : dateStr,
      };
    });

    return {
      masters,
      master: primaryMaster,
      services,
      appointment,
      subscription,
      certificate,
      certificates,
      loyalty: {
        points: Number(dash?.loyalty?.points || 0),
        tierLabel: activeTier.name,
        tierPercent: activeTier.percent ?? 3,
        cardNumber: dash?.loyalty?.cardNumber || '',
        visitEndIso: upcoming?.endAt || null,
      },
      history,
      riderFilled: Boolean(dash?.rider && Object.keys(dash.rider.answers || {}).length > 0),
    };
  }

  _getSlides(data) {
    const slides = [
      {
        type: 'visit',
        title: data.appointment
          ? data.appointment.title
          : this.dashboardError
            ? 'нет связи с сервером'
            : 'пока нет записей',
        subtitle: data.appointment
          ? data.appointment.subtitle
          : this.dashboardError
            ? 'не удалось загрузить записи, проверьте интернет и обновите'
            : 'выберите удобное время, чтобы отдохнуть в истине',
        hasAppointment: Boolean(data.appointment),
      },
    ];

    if (data.subscription) {
      slides.push({
        type: 'subscription',
        title: data.subscription.title,
        subtitle: data.subscription.subtitle,
      });
    }

    if (data.certificate) {
      slides.push({
        type: 'certificate',
        title: data.certificate.title,
        subtitle: data.certificate.subtitle,
        certificateKind: data.certificate.kind || 'deposit',
      });
    }

    return slides;
  }

  _restartCarouselTimer() {
    clearInterval(this._carouselTimer);
    this._carouselTimer = setInterval(() => {
      if (this.activeSheet || this.activeTab !== 'home') return;
      const slides = this._getSlides(this._getHomeData());
      if (slides.length <= 1) return;
      const next = (this.activeSlide + 1) % slides.length;
      this._scrollCarouselTo(next, false);
    }, CAROUSEL_INTERVAL_MS);
  }

  _scrollCarouselTo(index, withHaptic = true) {
    const slides = this._getSlides(this._getHomeData());
    if (!slides.length) return;
    const safeIdx = ((index % slides.length) + slides.length) % slides.length;
    const scroller = this.querySelector('.carousel-scroller');
    if (scroller && scroller.clientWidth > 0) {
      scroller.scrollTo({ left: safeIdx * scroller.clientWidth, behavior: 'smooth' });
    }
    this.activeSlide = safeIdx;
    this.slideCycleKey += 1;
    if (withHaptic) triggerStepHaptic();
    this._restartCarouselTimer();
  }

  _onCarouselScroll(event) {
    const el = event.currentTarget;
    if (!el.clientWidth) return;
    const idx = Math.round(el.scrollLeft / el.clientWidth);
    if (idx !== this.activeSlide && idx >= 0) {
      this.activeSlide = idx;
      this.slideCycleKey += 1;
      this._restartCarouselTimer();
    }
  }

  _openSheet(name) {
    clearTimeout(this._closeTimer);
    clearTimeout(this._frostHideTimer);
    triggerStepHaptic();
    this.closingSheet = false;
    this.winterFrostVisible = false;
    this.winterFrostClosing = false;
    this._frostHideTimer = null;
    this.masterCardOpen = false;
    this.masterCardClosing = false;
    this.loyaltyNotice = '';
    this.activeSheet = name;
    if (this.studioConfig?.seasonalEffect === 'snow') {
      clearTimeout(this._frostHideTimer);
      this.winterFrostVisible = true;
      this.winterFrostClosing = false;
    }
    if (name === 'hint') {
      this.hintStep = 0;
      this.hintRecipientName = '';
      this.hintRecipientPhone = '';
      this.hintPhoneShake = false;
    }
    if (name === 'pwa-install') {
      this.pwaStep = 0;
    }
    if (name === 'rider') {
      this._riderInitialAnswers = { ...(this.dashboardData?.rider?.answers || {}) };
    }
    if (name === 'review-bonus') {
      this._reviewPrevFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      this.reviewBonusPendingView = this.dashboardData?.reviewBonus?.status === 'pending';
      this._startReviewShimmerEffects();
    }
  }

  _checkReviewBonusReturn() {
    if (typeof window === 'undefined') return false;
    let awaiting = false;
    try {
      awaiting = window.localStorage.getItem('istina_review_awaiting_return') === '1';
    } catch {
      awaiting = false;
    }
    if (!awaiting) return false;
    try {
      window.localStorage.removeItem('istina_review_awaiting_return');
    } catch {
      // ignore
    }
    this.reviewBonusPendingView = true;
    this.closingSheet = false;
    this.winterFrostVisible = false;
    this.winterFrostClosing = false;
    this._frostHideTimer = null;
    clearTimeout(this._closeTimer);
    clearTimeout(this._frostHideTimer);
    if (this.activeSheet !== 'review-bonus') {
      this._openSheet('review-bonus');
    } else {
      this.requestUpdate();
    }
    return true;
  }

  _maybeOpenReviewBonusPrompt() {
    if (typeof window === 'undefined') return;
    if (this._checkReviewBonusReturn()) return;
    let dismissedAfterVisits = 0;
    try {
      dismissedAfterVisits = Number(window.localStorage.getItem('istina_review_dismissed_visits') || 0) || 0;
    } catch {
      dismissedAfterVisits = 0;
    }
    const shouldShow = shouldShowReviewBonusPrompt({
      studioConfig: this.studioConfig,
      dashboardData: this.dashboardData,
      dismissedAfterVisits,
    });
    if (!shouldShow) return;
    clearTimeout(this._reviewPromptTimer);
    this._reviewPromptTimer = setTimeout(() => {
      if (!this.activeSheet && !this.masterCardOpen && this.activeTab === 'home') {
        this._openSheet('review-bonus');
      }
    }, 1250);
  }

  _isReducedMotion() {
    return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true;
  }

  _applyReviewCardTilt(rx, ry) {
    const card = this.querySelector('.review-shimmer-card');
    if (!card) return;
    if (this._isReducedMotion()) {
      card.style.setProperty('--rx', '0deg');
      card.style.setProperty('--ry', '0deg');
      return;
    }
    const clampRx = Math.max(-13, Math.min(13, rx));
    const clampRy = Math.max(-13, Math.min(13, ry));
    const gx = 50 + clampRy * 3.1;
    const gy = 40 - clampRx * 2.8;
    const shimmer = 50 + clampRy * 3.8 - clampRx * 1.5;
    card.style.setProperty('--rx', `${clampRx.toFixed(3)}deg`);
    card.style.setProperty('--ry', `${clampRy.toFixed(3)}deg`);
    card.style.setProperty('--gx', `${gx.toFixed(2)}%`);
    card.style.setProperty('--gy', `${gy.toFixed(2)}%`);
    card.style.setProperty('--shimmer-pos', `${shimmer.toFixed(2)}%`);
  }

  _handleReviewGyro(ev) {
    if (this.activeSheet !== 'review-bonus' || this.reviewCardTilting || this._isReducedMotion()) return;
    if (typeof ev.beta !== 'number' || typeof ev.gamma !== 'number') return;
    this._reviewGyroActive = true;
    this._reviewSpring.ty = Math.max(-12, Math.min(12, ev.gamma * 0.35));
    this._reviewSpring.tx = Math.max(-12, Math.min(12, (ev.beta - 42) * -0.25));
  }

  _startReviewShimmerEffects() {
    this._stopReviewShimmerEffects();
    if (typeof window === 'undefined') return;
    window.addEventListener('keydown', this._onReviewKeyGlobal);
  }

  _stopReviewShimmerEffects() {
    if (this._reviewIdleRaf) {
      cancelAnimationFrame(this._reviewIdleRaf);
      this._reviewIdleRaf = 0;
    }
    this._reviewGyroActive = false;
    this.reviewCardTilting = false;
    if (typeof window !== 'undefined') {
      window.removeEventListener('deviceorientation', this._onReviewGyro);
      window.removeEventListener('keydown', this._onReviewKeyGlobal);
    }
  }

  _onReviewCardPointerMove(e) {
    if (this._isReducedMotion()) return;
    e.stopPropagation();
    const card = e.currentTarget;
    const r = card.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const nx = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1));
    const ny = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height) * 2 - 1));
    this.reviewCardTilting = true;
    this._reviewSpring.tx = -ny * 12;
    this._reviewSpring.ty = nx * 13;
  }

  _onReviewCardPointerReset(e) {
    e?.stopPropagation?.();
    this.reviewCardTilting = false;
    this._reviewKeyTilt = { rx: 0, ry: 0 };
  }

  _onReviewCardKeyDown(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      this._handleReviewBonusLater();
      return;
    }
    if (this._isReducedMotion()) return;
    const step = 3.5;
    if (e.key === 'ArrowLeft') this._reviewKeyTilt.ry = Math.max(-12, this._reviewKeyTilt.ry - step);
    else if (e.key === 'ArrowRight') this._reviewKeyTilt.ry = Math.min(12, this._reviewKeyTilt.ry + step);
    else if (e.key === 'ArrowUp') this._reviewKeyTilt.rx = Math.min(12, this._reviewKeyTilt.rx + step);
    else if (e.key === 'ArrowDown') this._reviewKeyTilt.rx = Math.max(-12, this._reviewKeyTilt.rx - step);
    else return;
    e.preventDefault();
    this.reviewCardTilting = true;
    this._reviewSpring.tx = this._reviewKeyTilt.rx;
    this._reviewSpring.ty = this._reviewKeyTilt.ry;
  }

  _handleReviewBonusContinue() {
    triggerStepHaptic();
    const url = this.studioConfig?.reviewBonusUrl || 'https://yandex.ru/maps/';
    try {
      window.localStorage.setItem('istina_review_awaiting_return', '1');
    } catch {
      // ignore storage errors
    }
    // Открываем Яндекс Карты синхронно в рамках клика (иначе iOS Safari/PWA блокирует window.open после await)
    const opened = window.open(url, '_blank', 'noopener,noreferrer');
    fetch('/api/client/review-bonus/claim', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      credentials: 'include',
      keepalive: true,
      body: JSON.stringify({}),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.claim) {
          this.dashboardData = {
            ...(this.dashboardData || {}),
            reviewBonus: data.claim,
          };
        }
      })
      .catch(() => {});
    this._closeSheet();
    if (!opened && typeof window !== 'undefined' && !this._isLocalhost) {
      window.location.href = url;
    }
  }

  _handleReviewBonusLater() {
    triggerStepHaptic();
    const historyVisits = Array.isArray(this.dashboardData?.history) ? this.dashboardData.history.length : 0;
    const loyaltyVisits = Number(this.dashboardData?.loyalty?.visitsCount || 0);
    const completedVisits = Math.max(1, historyVisits, loyaltyVisits);
    try {
      window.localStorage.setItem('istina_review_dismissed_visits', String(completedVisits));
    } catch {
      // ignore storage errors
    }
    this._closeSheet();
  }

  _closeSheet(fromDrag = false) {
    if (!this.activeSheet || this.closingSheet) return;
    if (this.activeSheet === 'pwa-install') {
      this._markPwaGuideSeen();
    }
    if (this.activeSheet === 'push-optin') {
      this._markPushPromptSeen();
    }
    if (this.activeSheet === 'health-practice') {
      clearInterval(this._practiceTimer);
      this.practiceRunning = false;
    }
    if (this.activeSheet === 'review-bonus') {
      this._stopReviewShimmerEffects();
      const prev = this._reviewPrevFocus;
      this._reviewPrevFocus = null;
      if (prev && typeof prev.focus === 'function' && prev.isConnected) {
        requestAnimationFrame(() => prev.focus({ preventScroll: true }));
      }
    }
    this._stopBodyMetricHold();
    const backdrop = this.querySelector('.home-sheet-backdrop');
    if (backdrop) {
      const ev = typeof fromDrag === 'object' && fromDrag ? fromDrag : null;
      triggerGlassEffect(backdrop, {
        effect: 'melt',
        x: ev?.clientX,
        y: ev?.clientY,
      });
    }
    this.closingSheet = true;
    this._isDraggingSheet = false;
    if (this.winterFrostVisible) {
      this.winterFrostClosing = true;
      clearTimeout(this._frostHideTimer);
      this._frostHideTimer = setTimeout(() => {
        this.winterFrostVisible = false;
        this.winterFrostClosing = false;
      }, 1850);
    }

    if (fromDrag === true && this._dragSheetEl) {
      // Уводим шторку вниз ровно из текущей позиции свайпа без отскока к 0
      this._dragSheetEl.style.animation = 'none';
      this._dragSheetEl.style.transition = 'transform 420ms cubic-bezier(0.22, 1, 0.36, 1), opacity 360ms ease';
      this._dragSheetEl.style.transform = 'translate3d(0, 108%, 0)';
      this._dragSheetEl.style.opacity = '0';
      if (this._dragHandleEl) {
        this._dragHandleEl.style.animation = 'none';
        this._dragHandleEl.style.transition = 'transform 420ms cubic-bezier(0.22, 1, 0.36, 1), opacity 300ms ease';
        this._dragHandleEl.style.transform = 'translate3d(0, 120px, 0)';
        this._dragHandleEl.style.opacity = '0';
      }
    } else {
      if (this._dragSheetEl) {
        this._dragSheetEl.style.transform = '';
        this._dragSheetEl.style.transition = '';
      }
      if (this._dragHandleEl) {
        this._dragHandleEl.style.transform = '';
        this._dragHandleEl.style.transition = '';
      }
    }
    this._dragSheetEl = null;
    this._dragHandleEl = null;

    clearTimeout(this._closeTimer);
    this._closeTimer = setTimeout(() => {
      this.activeSheet = '';
      this.closingSheet = false;
      this.masterCardOpen = false;
      this.masterCardClosing = false;
      this._restartCarouselTimer();
    }, 540);
  }

  _closeMasterCard() {
    if (!this.masterCardOpen || this.masterCardClosing) return;
    this.masterCardClosing = true;
    clearTimeout(this._masterCloseTimer);
    this._masterCloseTimer = setTimeout(() => {
      this.masterCardOpen = false;
      this.masterCardClosing = false;
    }, 320);
  }

  // Нативный 120Hz свайп вниз для закрытия (прямой DOM transform, без двойного срабатывания touch+pointer)
  _onSheetTouchStart(event) {
    if (event.type?.startsWith('pointer') && event.pointerType === 'touch') return;
    if (event.target.closest('input, textarea, select, button, .hint-deck-area, istina-studio-map-3d')) return;
    const sheetEl = event.currentTarget;
    if (sheetEl.scrollTop > 2) return;
    const point = event.touches ? event.touches[0] : event;
    if (!point) return;
    this._dragSheetEl = sheetEl;
    this._dragHandleEl = sheetEl.parentElement?.querySelector('.sheet-handle-outer') || null;
    this._dragStartY = point.clientY;
    this._dragStartX = point.clientX;
    this._dragStartTime = performance.now();
    this._dragCurrentY = 0;
    this._dragLockedDown = false;
    this._isDraggingSheet = true;
    sheetEl.style.transition = 'none';
    if (this._dragHandleEl) this._dragHandleEl.style.transition = 'none';
  }

  _onSheetTouchMove(event) {
    if (event.type?.startsWith('pointer') && event.pointerType === 'touch') return;
    if (!this._isDraggingSheet || !this._dragSheetEl) return;
    const point = event.touches ? event.touches[0] : event;
    if (!point) return;
    const dy = point.clientY - this._dragStartY;
    const dx = point.clientX - this._dragStartX;

    // Если пользователь начал скроллить контент вверх — сразу отдаём жест нативному скроллу
    if (!this._dragLockedDown && dy < -8) {
      this._isDraggingSheet = false;
      this._dragSheetEl.style.transform = '';
      if (this._dragHandleEl) this._dragHandleEl.style.transform = '';
      return;
    }

    if (!this._dragLockedDown && dy > 6 && Math.abs(dy) > Math.abs(dx)) {
      this._dragLockedDown = true;
    }

    if (this._dragLockedDown) {
      if (event.cancelable) event.preventDefault();
      const clampedDy = dy >= 0 ? dy : dy * 0.16;
      this._dragCurrentY = clampedDy;
      const tf = `translate3d(0, ${clampedDy.toFixed(1)}px, 0)`;
      this._dragSheetEl.style.transform = tf;
      if (this._dragHandleEl) this._dragHandleEl.style.transform = tf;
    }
  }

  _onSheetTouchEnd(event) {
    if (event.type?.startsWith('pointer') && event.pointerType === 'touch') return;
    if (!this._isDraggingSheet || !this._dragSheetEl) return;
    const point = event.changedTouches ? event.changedTouches[0] : event;
    const dy = point ? point.clientY - this._dragStartY : this._dragCurrentY;
    const dx = point ? point.clientX - this._dragStartX : 0;
    const dt = Math.max(1, performance.now() - this._dragStartTime);
    const velocity = dy / dt;

    const sheetEl = this._dragSheetEl;
    const handleEl = this._dragHandleEl;
    const wasDraggingDown = this._dragLockedDown;
    this._isDraggingSheet = false;
    this._dragLockedDown = false;

    // Быстрый флик вниз или перетаскивание > 72px — плавно закрываем из текущей точки
    if (wasDraggingDown && (dy > 72 || (dy > 28 && velocity > 0.38))) {
      this._closeSheet(true);
      return;
    }

    // В «Намекнуть» свайп вправо возвращает на предыдущий шаг
    if (!wasDraggingDown && this.activeSheet === 'hint' && this.hintStep > 0 && this.hintStep < 4 && dx > 68 && Math.abs(dy) < 55) {
      sheetEl.style.transition = 'transform 380ms cubic-bezier(0.22, 1, 0.36, 1)';
      sheetEl.style.transform = 'translate3d(0, 0, 0)';
      triggerStepHaptic();
      this.hintStep -= 1;
      return;
    }

    // Плавный пружинный возврат на место
    sheetEl.style.transition = 'transform 380ms cubic-bezier(0.22, 1, 0.36, 1)';
    sheetEl.style.transform = 'translate3d(0, 0, 0)';
    if (handleEl) {
      handleEl.style.transition = 'transform 380ms cubic-bezier(0.22, 1, 0.36, 1)';
      handleEl.style.transform = 'translate3d(0, 0, 0)';
    }
  }

  _showToast(message) {
    clearTimeout(this._toastTimer);
    this.toastText = message;
    this.dispatchEvent(
      new CustomEvent('istina:toast', {
        bubbles: true,
        composed: true,
        detail: { text: String(message || '') },
      }),
    );
    this._toastTimer = setTimeout(() => {
      this.toastText = '';
    }, 2200);
  }

  _pushInboxDemoNotification() {
    this.dispatchEvent(
      new CustomEvent('istina:notify', {
        bubbles: true,
        composed: true,
        detail: {
          title: 'свободное окно завтра',
          body: 'мастер валерия освободилась на 18:30, ждём вас в истине',
        },
      }),
    );
  }

  _handleBookClick() {
    triggerStepHaptic();
    const action = resolveBookingAction(this.studioConfig);
    if (action.mode === 'internal') {
      if (action.internalRoute === 'programs' || action.internalRoute === 'profile') {
        this.activeTab = action.internalRoute;
        this._closeSheet();
        return;
      }
      if (action.internalRoute === 'rider' || action.internalRoute === 'hint' || action.internalRoute === 'loyalty') {
        this._openSheet(action.internalRoute);
        return;
      }
    }
    const targetUrl = action.url;
    if (this.activeSheet) this._closeSheet();
    if (/^(tel:|mailto:|tg:\/\/)/i.test(targetUrl)) {
      window.location.href = targetUrl;
      return;
    }
    window.open(targetUrl, '_blank', 'noopener,noreferrer');
  }

  _handleDetailsClick(slide) {
    if (slide.type === 'visit') {
      this._openSheet('visit-details');
    } else if (slide.type === 'subscription' || slide.type === 'certificate') {
      this._openSheet('subscription-details');
    }
  }

  _handleCopyAddress() {
    triggerStepHaptic();
    const addr = this.studioConfig?.address || STUDIO_ADDRESS;
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(addr).catch(() => {});
    }
    this.addressCopied = true;
    this._showToast('адрес скопирован');
    clearTimeout(this._copyTimer);
    this._copyTimer = setTimeout(() => {
      this.addressCopied = false;
    }, 2200);
  }

  _handleOpenMaps() {
    triggerStepHaptic();
    const c = this.studioConfig?.coords || STUDIO_COORDS;
    const url = `https://yandex.ru/maps/?rtext=~${c.lat},${c.lon}&rtt=auto`;
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  async _handleGenerateLoyaltyCode(loyalty) {
    triggerStepHaptic();
    const canGenerate = isLoyaltyCodeWindowOpen(loyalty.visitEndIso);
    if (!canGenerate) {
      this.loyaltyCode = '';
      this.loyaltyNotice = 'код доступен за 15 минут до конца визита или сразу после процедуры';
      return;
    }
    this.loyaltyNotice = '';
    try {
      const data = this._getHomeData();
      const res = await fetch('/api/client/loyalty/code', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ serviceTitle: data.appointment?.title || 'визит истины' }),
      });
      if (res.status === 401) {
        this.loyaltyCode = '';
        this.loyaltyNotice = 'войдите через яндекс id, чтобы сформировать код';
        return;
      }
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        this.loyaltyCode = '';
        this.loyaltyNotice = errData.error || 'не удалось сформировать код, попробуйте ещё раз';
        return;
      }
      const issued = await res.json();
      const rawCode = String(issued.code || '').replace(/\D/g, '');
      this.loyaltyCode = rawCode.length === 6 ? `${rawCode.slice(0, 3)} ${rawCode.slice(3)}` : rawCode;
      const ttlSec = issued.expiresAt
        ? Math.max(30, Math.round((Date.parse(issued.expiresAt) - Date.now()) / 1000))
        : 600;
      this.loyaltySecondsLeft = ttlSec;
      clearInterval(this._loyaltyTimer);
      this._loyaltyTimer = setInterval(() => {
        if (this.loyaltySecondsLeft <= 1) {
          clearInterval(this._loyaltyTimer);
          this.loyaltySecondsLeft = 0;
          this.loyaltyCode = '';
          return;
        }
        this.loyaltySecondsLeft -= 1;
      }, 1000);
    } catch {
      this.loyaltyCode = '';
      this.loyaltyNotice = 'нет связи с сервером, попробуйте ещё раз';
    }
  }

  _formatTimer(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  _getHintServices() {
    const data = this._getHomeData();
    return buildHintServices(data.services || []);
  }

  _shiftHintCard(delta) {
    const list = this._getHintServices();
    if (list.length <= 1) return;
    const next = (this.hintServiceIndex + delta + list.length) % list.length;
    this.hintServiceIndex = next;
    triggerStepHaptic();
  }

  _onHintStackWheel(event) {
    if (this._getHintServices().length <= 1) return;
    if (Math.abs(event.deltaY) < 12) return;
    event.preventDefault();
    this._shiftHintCard(event.deltaY > 0 ? 1 : -1);
  }

  _onHintStackPointerDown(event) {
    if (this._getHintServices().length <= 1) return;
    if (event.button !== undefined && event.button !== 0) return;
    const area = event.currentTarget;
    this._deckDragging = true;
    this._deckMoved = false;
    this._deckStartX = event.clientX;
    this._deckStartY = event.clientY;
    this._deckDx = 0;
    this._deckDy = 0;
    this._deckActiveCard = area.querySelector('.hint-deck-card.is-pos-0');
    if (this._deckActiveCard) {
      this._deckActiveCard.style.transition = 'none';
    }
    try {
      area.setPointerCapture(event.pointerId);
    } catch {
      // ignore
    }
  }

  _onHintStackPointerMove(event) {
    if (!this._deckDragging) return;
    const dx = event.clientX - this._deckStartX;
    const dy = event.clientY - this._deckStartY;
    this._deckDx = dx;
    this._deckDy = dy;
    if (Math.abs(dx) > 6 || Math.abs(dy) > 6) {
      this._deckMoved = true;
    }
    if (this._deckActiveCard) {
      const clampedX = Math.max(-120, Math.min(120, dx * 0.65));
      const clampedY = Math.max(-110, Math.min(110, dy * 0.72));
      const rot = clampedX * 0.06 + clampedY * 0.03;
      this._deckActiveCard.style.transform = `translate3d(calc(-50% + ${clampedX}px), calc(-50% + ${clampedY}px), 0) rotate(${rot}deg) scale(1.01)`;
    }
  }

  _onHintStackPointerEnd(event) {
    if (!this._deckDragging) return;
    this._deckDragging = false;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // ignore
    }
    const card = this._deckActiveCard;
    this._deckActiveCard = null;
    if (card) {
      card.style.transition = '';
      card.style.transform = '';
    }
    const dx = this._deckDx || 0;
    const dy = this._deckDy || 0;
    if (Math.abs(dy) >= Math.abs(dx) && Math.abs(dy) > 28) {
      this._shiftHintCard(dy < 0 ? 1 : -1);
    } else if (Math.abs(dx) > 34) {
      this._shiftHintCard(dx < 0 ? 1 : -1);
    }
  }

  _handleHintPhoneInput(event) {
    const formatted = formatRuPhoneInput(event.target.value);
    this.hintRecipientPhone = formatted;
    event.target.value = formatted;
  }

  async _submitHintPhone() {
    if (this._hintSubmitting) return;
    if (!isValidRuPhone(this.hintRecipientPhone)) {
      triggerStepHaptic();
      this.hintPhoneShake = false;
      requestAnimationFrame(() => {
        this.hintPhoneShake = true;
      });
      setTimeout(() => {
        this.hintPhoneShake = false;
      }, 620);
      return;
    }
    triggerStepHaptic();
    const hintServices = this._getHintServices();
    const safeIdx = hintServices.length
      ? ((this.hintServiceIndex % hintServices.length) + hintServices.length) % hintServices.length
      : 0;
    const selectedService = hintServices[safeIdx];
    if (!selectedService) {
      this._showToast('услуги студии пока не добавлены');
      return;
    }
    this._hintSubmitting = true;
    try {
      const res = await fetch('/api/client/hints', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          senderName: this.guestName,
          serviceTitle: selectedService.title,
          recipientName: this.hintRecipientName,
          recipientPhone: this.hintRecipientPhone,
        }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        this._showToast(errData.error || 'не удалось отправить намёк, попробуйте позже');
        return;
      }
      this._showToast('намёк бережно передан');
      this.hintStep = 4;
    } catch {
      this._showToast('нет связи с сервером, попробуйте ещё раз');
    } finally {
      this._hintSubmitting = false;
    }
  }

  async _submitVisitRating() {
    if (this._ratingSubmitting) return;
    triggerStepHaptic();
    this._ratingSubmitting = true;
    try {
      const lastVisitId = this.dashboardData?.history?.[0]?.id || null;
      const res = await fetch('/api/client/visit-rating', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ score: this.visitRatingScore, appointmentId: lastVisitId }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        this._showToast(errData.error || 'не удалось сохранить оценку');
        return;
      }
      this._closeSheet();
      this._showToast('спасибо за оценку визита');
    } catch {
      this._showToast('нет связи с сервером, попробуйте ещё раз');
    } finally {
      this._ratingSubmitting = false;
    }
  }

  async _saveMasseurNotes() {
    triggerStepHaptic();
    try {
      const res = await fetch('/api/client/rider', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ masseurNotes: this.masseurNotes }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        this._showToast(errData.error || 'не удалось сохранить заметку');
        return;
      }
      this._showToast('заметка для массажиста сохранена');
    } catch {
      this._showToast('нет связи с сервером, попробуйте ещё раз');
    }
  }

  _onAvatarSelect(event) {
    const file = event.target.files?.[0];
    if (!file || !file.type.startsWith('image/')) return;
    if (event.target) event.target.value = '';
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        try {
          const maxSide = 720;
          const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
          const w = Math.max(1, Math.round((img.width || 1) * scale));
          const h = Math.max(1, Math.round((img.height || 1) * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx?.drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
          if (this.privateAvatarUrl && this.privateAvatarUrl.startsWith('blob:')) {
            URL.revokeObjectURL(this.privateAvatarUrl);
          }
          this.privateAvatarUrl = dataUrl;
          try {
            window.localStorage.setItem('istina_private_avatar_v1', dataUrl);
          } catch {
            // Если localStorage переполнен, оставляем фото хотя бы на текущую сессию
          }
          this._showToast('фото обновлено (хранится только у вас)');
        } catch {
          this._showToast('не удалось обработать фото');
        }
      };
      img.onerror = () => this._showToast('не удалось прочитать фото');
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  }

  _clearPrivateAvatar() {
    triggerStepHaptic();
    if (this.privateAvatarUrl && this.privateAvatarUrl.startsWith('blob:')) {
      URL.revokeObjectURL(this.privateAvatarUrl);
    }
    this.privateAvatarUrl = '';
    try {
      window.localStorage.removeItem('istina_private_avatar_v1');
    } catch {
      // ignore
    }
    this._showToast('фото профиля удалено');
  }

  _renderAddressBlock() {
    const addr = this.studioConfig?.address || STUDIO_ADDRESS;
    const coords = this.studioConfig?.coords || STUDIO_COORDS;
    return html`
      <div class="sheet-section-title">адрес</div>
      <div class="address-map-card">
        <istina-studio-map-3d
          .lat=${coords.lat}
          .lon=${coords.lon}
          .address=${addr}
        ></istina-studio-map-3d>
        <div class="address-map-footer">
          <span class="address-map-text" @click=${this._handleOpenMaps}>${addr}</span>
          <button
            type="button"
            class="address-copy-pill"
            @click=${(e) => {
              e.stopPropagation();
              this._handleCopyAddress();
            }}
          >
            ${this.addressCopied ? 'скопировано' : 'копировать'}
          </button>
        </div>
      </div>
    `;
  }

  _renderVisitDetailsSheet(data) {
    const visit = data.appointment;
    if (!visit) return nothing;

    return html`
      <div class="home-sheet-backdrop ${this.closingSheet ? 'is-closing' : ''}" @click=${this._closeSheet}>
        ${this.masterCardOpen
          ? html`
              <div
                class="master-spotlight-card ${this.masterCardClosing ? 'is-closing' : ''}"
                @click=${(e) => e.stopPropagation()}
              >
                <video
                  class="master-spotlight-video"
                  src=${visit.masterVideoUrl || '/assets/hero-flower.mp4'}
                  autoplay
                  loop
                  muted
                  .muted=${true}
                  playsinline
                  webkit-playsinline
                ></video>
                <div class="master-spotlight-veil"></div>
                <button
                  type="button"
                  class="master-spotlight-close"
                  @click=${this._closeMasterCard}
                >
                  закрыть
                </button>
                <div class="master-spotlight-info">
                  <div class="master-spotlight-name">${visit.masterName}</div>
                  <div class="master-spotlight-exp">${visit.masterExperience}</div>
                </div>
              </div>
            `
          : html`<div class="sheet-handle-outer" @click=${this._closeSheet}></div>`}

        <div
          class="home-bottom-sheet"
          @click=${(e) => e.stopPropagation()}
          @touchstart=${this._onSheetTouchStart}
          @touchmove=${this._onSheetTouchMove}
          @touchend=${this._onSheetTouchEnd}
          @pointerdown=${this._onSheetTouchStart}
          @pointermove=${this._onSheetTouchMove}
          @pointerup=${this._onSheetTouchEnd}
        >
          <div class="sheet-white-card">
            <div class="carousel-title">${visit.title}</div>
            <div class="carousel-subtitle">${visit.subtitle}</div>
            ${data.appointment.masterVideoUrl
              ? html`
                  <button
                    type="button"
                    class="btn-primary home-cta-btn sheet-master-btn"
                    @click=${() => {
                      triggerStepHaptic();
                      this.masterCardClosing = false;
                      this.masterCardOpen = true;
                    }}
                  >
                    познакомиться с мастером
                  </button>
                `
              : nothing}
          </div>

          ${this._renderAddressBlock()}
        </div>
      </div>
    `;
  }

  _renderSubscriptionDetailsSheet(data) {
    const sub = data.subscription;
    const certs = Array.isArray(data.certificates) ? data.certificates : data.certificate ? [data.certificate] : [];
    if (!sub && certs.length === 0) {
      return html`
        <div class="home-sheet-backdrop ${this.closingSheet ? 'is-closing' : ''}" @click=${this._closeSheet}>
          <div class="sheet-handle-outer" @click=${this._closeSheet}></div>
          <div
            class="home-bottom-sheet"
            @click=${(e) => e.stopPropagation()}
            @touchstart=${this._onSheetTouchStart}
            @touchmove=${this._onSheetTouchMove}
            @touchend=${this._onSheetTouchEnd}
            @pointerdown=${this._onSheetTouchStart}
            @pointermove=${this._onSheetTouchMove}
            @pointerup=${this._onSheetTouchEnd}
          >
            <div class="sheet-white-card">
              <div class="carousel-title">абонементы и сертификаты</div>
              <div class="carousel-subtitle history-empty">
                активных абонементов и сертификатов пока нет, они появятся здесь после оформления в студии
              </div>
              <button
                type="button"
                class="btn-primary home-cta-btn sheet-full-cta"
                @click=${() => {
                  this._handleBookClick({ type: 'visit' });
                }}
              >
                записаться
              </button>
            </div>
          </div>
        </div>
      `;
    }
    const circles = sub
      ? Array.from({ length: sub.totalVisits }, (_, idx) => ({
          idx,
          used: idx < sub.usedVisits,
          scribble: getScribblePath(idx),
        }))
      : [];

    return html`
      <div class="home-sheet-backdrop ${this.closingSheet ? 'is-closing' : ''}" @click=${this._closeSheet}>
        <div class="sheet-handle-outer" @click=${this._closeSheet}></div>
        <div
          class="home-bottom-sheet"
          @click=${(e) => e.stopPropagation()}
          @touchstart=${this._onSheetTouchStart}
          @touchmove=${this._onSheetTouchMove}
          @touchend=${this._onSheetTouchEnd}
          @pointerdown=${this._onSheetTouchStart}
          @pointermove=${this._onSheetTouchMove}
          @pointerup=${this._onSheetTouchEnd}
        >
          ${sub
            ? html`
                <div class="sheet-white-card sheet-sub-card">
                  <div class="carousel-title">${sub.title}</div>
                  <div class="sub-stamps-row" aria-label="использовано ${sub.usedVisits} из ${sub.totalVisits}">
                    ${circles.map(
                      (item) => html`
                        <div class="sub-stamp-circle ${item.used ? 'is-used' : ''}">
                          ${item.used
                            ? html`
                                <svg
                                  class="sub-scribble-svg"
                                  viewBox="0 0 36 32"
                                  fill="none"
                                  aria-hidden="true"
                                  style="--scribble-delay: ${item.idx * 95}ms"
                                >
                                  ${svg`<path class="sub-scribble-path" pathLength="1" d=${item.scribble} />`}
                                </svg>
                              `
                            : nothing}
                        </div>
                      `,
                    )}
                  </div>
                </div>
              `
            : nothing}

          ${certs.map(
            (cert) => html`
              <div class="sheet-white-card">
                <div class="carousel-title">${cert.title}</div>
                <div class="carousel-subtitle">${cert.subtitle}</div>
              </div>
            `,
          )}

          <button
            type="button"
            class="btn-primary home-cta-btn sheet-full-cta"
            @click=${() => this._handleBookClick({ type: sub ? 'subscription' : 'certificate' })}
          >
            записаться
          </button>

          ${this._renderAddressBlock()}
        </div>
      </div>
    `;
  }

  _renderLoyaltySheet(data) {
    const loyalty = data.loyalty;

    return html`
      <div class="home-sheet-backdrop ${this.closingSheet ? 'is-closing' : ''}" @click=${this._closeSheet}>
        <div class="sheet-handle-outer" @click=${this._closeSheet}></div>
        <div
          class="home-bottom-sheet"
          @click=${(e) => e.stopPropagation()}
          @touchstart=${this._onSheetTouchStart}
          @touchmove=${this._onSheetTouchMove}
          @touchend=${this._onSheetTouchEnd}
          @pointerdown=${this._onSheetTouchStart}
          @pointermove=${this._onSheetTouchMove}
          @pointerup=${this._onSheetTouchEnd}
        >
          <div class="sheet-white-card loyalty-card-box">
            <div class="carousel-title">карта лояльности</div>
            <div class="carousel-subtitle">
              ${formatPointsRu(loyalty.points)}, ${loyalty.tierLabel}
            </div>

            <div class="loyalty-barcode-box" aria-label="штрихкод карты лояльности">
              <div class="loyalty-barcode-bars">
                ${BARCODE_BARS.map(
                  (w, i) => html`
                    <span
                      class="loyalty-bar ${i % 2 === 0 ? 'is-ink' : 'is-gap'}"
                      style="flex-grow: ${w}"
                    ></span>
                  `,
                )}
              </div>
              ${loyalty.cardNumber
                ? html`<div class="loyalty-barcode-num">${loyalty.cardNumber}</div>`
                : nothing}
            </div>

            <div class="loyalty-action-area">
              ${this.loyaltyCode
                ? html`
                    <div class="loyalty-code-display">
                      <span class="loyalty-code-digits">${this.loyaltyCode}</span>
                      <span class="loyalty-code-timer">
                        действует ${this._formatTimer(this.loyaltySecondsLeft)}
                      </span>
                    </div>
                  `
                : html`
                    <button
                      type="button"
                      class="btn-primary home-cta-btn loyalty-code-btn"
                      @click=${() => this._handleGenerateLoyaltyCode(loyalty)}
                    >
                      сформировать код
                    </button>
                  `}
              ${this.loyaltyNotice
                ? html`<div class="loyalty-notice">${this.loyaltyNotice}</div>`
                : nothing}
            </div>
          </div>

          <div class="sheet-section-title">правила и уровни</div>
          <div class="loyalty-tier-item" style="margin-bottom: 10px">
            <div class="loyalty-tier-head">
              <span class="loyalty-tier-name">списание баллами</span>
              <span class="loyalty-tier-pct">до ${this.studioConfig?.loyaltyMaxSpendPercent ?? 10}%</span>
            </div>
            <div class="loyalty-tier-desc">
              ${(this.studioConfig?.loyaltyPointsTtlDays ?? 0) > 0
                ? `баллы действуют ${this.studioConfig.loyaltyPointsTtlDays} дней с последнего визита`
                : 'баллы бессрочные и не сгорают'}
            </div>
          </div>
          <div class="loyalty-tiers-list">
            ${(this.studioConfig?.loyaltyTiers || []).map((tier, idx, arr) => {
              const next = arr[idx + 1];
              const rangeLabel =
                idx === 0 && next
                  ? `до ${Math.max(1, next.minVisits - 1)} визитов`
                  : next
                    ? `от ${tier.minVisits} до ${Math.max(tier.minVisits, next.minVisits - 1)} визитов`
                    : `от ${tier.minVisits} визитов`;
              return html`
                <div class="loyalty-tier-item">
                  <div class="loyalty-tier-head">
                    <span class="loyalty-tier-name">${tier.name}</span>
                    <span class="loyalty-tier-pct">${tier.percent}%</span>
                  </div>
                  <div class="loyalty-tier-desc">
                    ${rangeLabel}, кэшбэк баллами от оплаченной услуги
                  </div>
                </div>
              `;
            })}
          </div>
        </div>
      </div>
    `;
  }

  _renderHistorySheet(data) {
    return html`
      <div class="home-sheet-backdrop ${this.closingSheet ? 'is-closing' : ''}" @click=${this._closeSheet}>
        <div class="sheet-handle-outer" @click=${this._closeSheet}></div>
        <div
          class="home-bottom-sheet"
          @click=${(e) => e.stopPropagation()}
          @touchstart=${this._onSheetTouchStart}
          @touchmove=${this._onSheetTouchMove}
          @touchend=${this._onSheetTouchEnd}
          @pointerdown=${this._onSheetTouchStart}
          @pointermove=${this._onSheetTouchMove}
          @pointerup=${this._onSheetTouchEnd}
        >
          <div class="sheet-white-card">
            <div class="carousel-title">история посещений</div>
            ${data.history.length
              ? html`
                  <div class="history-list">
                    ${data.history.map(
                      (item) => html`
                        <div class="history-row">
                          <div class="history-row-title">${item.title}</div>
                          <div class="history-row-date">${item.date}</div>
                        </div>
                      `,
                    )}
                  </div>
                  <button
                    type="button"
                    class="btn-primary home-cta-btn sheet-full-cta"
                    @click=${() => this._openSheet('rating')}
                  >
                    оценить последний визит
                  </button>
                `
              : html`
                  <div class="carousel-subtitle history-empty">
                    пока нет завершённых визитов, здесь появятся ваши посещения и остаток по абонементам
                  </div>
                `}
          </div>
        </div>
      </div>
    `;
  }

  _renderHintFlow() {
    const hintServices = this._getHintServices();
    const safeIdx = hintServices.length
      ? ((this.hintServiceIndex % hintServices.length) + hintServices.length) % hintServices.length
      : 0;
    const selectedService = hintServices[safeIdx] || null;
    const confirmation = buildHintConfirmationCopy(this.hintRecipientName, selectedService?.title);

    if (this.hintStep === 4) {
      return html`
        <div class="home-sheet-backdrop ${this.closingSheet ? 'is-closing' : ''}" @click=${this._closeSheet}>
          <div class="sheet-handle-outer" @click=${this._closeSheet}></div>
          <div
            class="home-bottom-sheet hint-done-sheet"
            @click=${(e) => e.stopPropagation()}
            @touchstart=${this._onSheetTouchStart}
            @touchmove=${this._onSheetTouchMove}
            @touchend=${this._onSheetTouchEnd}
            @pointerdown=${this._onSheetTouchStart}
            @pointermove=${this._onSheetTouchMove}
            @pointerup=${this._onSheetTouchEnd}
          >
            <h2 class="hint-title hint-success-title">${confirmation.title}</h2>
            <p class="hint-subtitle hint-success-body">${confirmation.body}</p>
            <button
              type="button"
              class="btn-primary home-cta-btn"
              @click=${this._closeSheet}
            >
              на главную
            </button>
          </div>
        </div>
      `;
    }

    return html`
      <div
        class="hint-overlay-screen ${this.closingSheet ? 'is-closing' : ''}"
        @touchstart=${this._onSheetTouchStart}
        @touchmove=${this._onSheetTouchMove}
        @touchend=${this._onSheetTouchEnd}
        @pointerdown=${this._onSheetTouchStart}
        @pointermove=${this._onSheetTouchMove}
        @pointerup=${this._onSheetTouchEnd}
      >
        <div class="hint-top-bar">
          ${this.hintStep > 0
            ? html`
                <button
                  type="button"
                  class="flow-back-pill"
                  aria-label="назад"
                  @click=${() => {
                    triggerStepHaptic();
                    this.hintStep = Math.max(0, this.hintStep - 1);
                  }}
                >
                  ‹
                </button>
              `
            : html`<span class="flow-back-spacer" aria-hidden="true"></span>`}
          <div class="sheet-handle hint-handle" @click=${this._closeSheet}></div>
          <span class="flow-back-spacer" aria-hidden="true"></span>
        </div>

        ${this.hintStep === 0
          ? html`
              <div class="hint-step-wrap">
                <div class="hint-step-header">
                  <h2 class="hint-title">намекнуть</h2>
                  <p class="hint-subtitle">
                    вы можете выбрать желаемую услугу, а мы деликатно подскажем об этом человеку
                  </p>
                </div>
                <div class="hint-canvas-placeholder" aria-hidden="true"></div>
                <div class="hint-actions">
                  <button
                    type="button"
                    class="btn-primary home-cta-btn"
                    @click=${() => {
                      triggerStepHaptic();
                      this.hintStep = 1;
                    }}
                  >
                    далее
                  </button>
                </div>
              </div>
            `
          : nothing}

        ${this.hintStep === 1
          ? html`
              <div class="hint-step-wrap">
                <div class="hint-step-header">
                  <h2 class="hint-title">какую услугу хотите?</h2>
                </div>

                ${hintServices.length
                  ? html`
                      <div
                        class="hint-deck-area"
                        @wheel=${this._onHintStackWheel}
                        @pointerdown=${this._onHintStackPointerDown}
                        @pointermove=${this._onHintStackPointerMove}
                        @pointerup=${this._onHintStackPointerEnd}
                        @pointercancel=${this._onHintStackPointerEnd}
                      >
                        <div class="hint-deck-stack">
                          ${hintServices.map((svc, idx) => {
                            const offset = getHintDeckOffset(idx, safeIdx, hintServices.length);
                            if (Math.abs(offset) > 2) return nothing;
                            return html`
                              <button
                                type="button"
                                class="hint-deck-card is-pos-${offset} tone-${svc.tone}"
                                @click=${() => {
                                  if (this._deckMoved) return;
                                  if (offset !== 0) {
                                    this.hintServiceIndex = idx;
                                    triggerStepHaptic();
                                  }
                                }}
                              >
                                <span class="hint-deck-title">${svc.title}</span>
                                ${svc.meta ? html`<span class="hint-deck-meta">${svc.meta}</span>` : nothing}
                              </button>
                            `;
                          })}
                        </div>
                        ${hintServices.length > 1 ? html`<div class="hint-deck-caption">листайте</div>` : nothing}
                      </div>

                      <div class="hint-actions">
                        <button
                          type="button"
                          class="btn-primary home-cta-btn"
                          @click=${() => {
                            triggerStepHaptic();
                            this.hintStep = 2;
                          }}
                        >
                          выбрать
                        </button>
                      </div>
                    `
                  : html`
                      <div class="hint-deck-area">
                        <div class="hint-deck-stack">
                          <div class="hint-deck-card is-pos-0">
                            <span class="hint-deck-title">услуг пока нет</span>
                            <span class="hint-deck-meta">
                              когда студия добавит программы, здесь можно будет выбрать любую
                            </span>
                          </div>
                        </div>
                      </div>

                      <div class="hint-actions">
                        <button
                          type="button"
                          class="btn-primary home-cta-btn"
                          @click=${this._closeSheet}
                        >
                          на главную
                        </button>
                      </div>
                    `}
              </div>
            `
          : nothing}

        ${this.hintStep === 2
          ? html`
              <div class="hint-step-wrap">
                <div class="hint-step-header">
                  <h2 class="hint-title">как зовут человека?</h2>
                </div>

                <div class="hint-input-center">
                  <label class="name-field-wrap">
                    <span class="name-field-label">имя</span>
                    <input
                      class="name-field-input"
                      type="text"
                      autocomplete="off"
                      .value=${this.hintRecipientName}
                      @input=${(e) => {
                        this.hintRecipientName = e.target.value;
                      }}
                    />
                  </label>
                </div>

                <div class="hint-actions">
                  <button
                    type="button"
                    class="btn-primary home-cta-btn"
                    @click=${() => {
                      triggerStepHaptic();
                      this.hintStep = 3;
                    }}
                  >
                    далее
                  </button>
                  <button
                    type="button"
                    class="btn-secondary home-cta-btn"
                    @click=${() => {
                      triggerStepHaptic();
                      this.hintRecipientName = '';
                      this.hintStep = 3;
                    }}
                  >
                    не сообщать
                  </button>
                </div>
              </div>
            `
          : nothing}

        ${this.hintStep === 3
          ? html`
              <div class="hint-step-wrap">
                <div class="hint-step-header">
                  <h2 class="hint-title">укажите номер телефона</h2>
                </div>

                <div class="hint-input-center">
                  <label class="name-field-wrap ${this.hintPhoneShake ? 'is-shake' : ''}">
                    <span class="name-field-label">номер телефона</span>
                    <input
                      class="name-field-input"
                      type="tel"
                      inputmode="tel"
                      autocomplete="tel"
                      .value=${this.hintRecipientPhone}
                      @input=${this._handleHintPhoneInput}
                      @keydown=${(e) => {
                        if (e.key === 'Enter') this._submitHintPhone();
                      }}
                    />
                  </label>
                </div>

                <div class="hint-actions">
                  <button
                    type="button"
                    class="btn-primary home-cta-btn"
                    @click=${this._submitHintPhone}
                  >
                    далее
                  </button>
                </div>
              </div>
            `
          : nothing}
      </div>
    `;
  }

  _renderPwaEdgePointer(position) {
    const isUp = position === 'top-right';
    return html`
      <div class="pwa-edge-pointer is-${position}" aria-hidden="true">
        ${svg`
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            ${isUp
              ? svg`<path d="M6.5 14.5L12 9l5.5 5.5" />`
              : svg`<path d="M6.5 9.5L12 15l5.5-5.5" />`}
          </svg>
        `}
      </div>
    `;
  }

  _renderPwaInstallSheet() {
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    const platform = detectPwaPlatform(ua);
    const browser = detectPwaBrowser(ua);
    const guide = getPwaInstallGuide(platform, browser);
    const hasNativePrompt = Boolean(this._deferredInstallPrompt);
    const step = this.pwaStep || 0;
    const currentStep = step > 0 ? guide.steps[Math.min(step - 1, guide.steps.length - 1)] : null;
    const isLast = step >= guide.steps.length;
    const showPointer = step === 1;
    const isBottomPointer = showPointer && guide.pointerPosition.startsWith('bottom');

    return html`
      <div class="home-sheet-backdrop ${this.closingSheet ? 'is-closing' : ''}" @click=${this._closeSheet}>
        ${showPointer ? this._renderPwaEdgePointer(guide.pointerPosition) : nothing}
        <div class="sheet-handle-outer" @click=${this._closeSheet}></div>
        <div
          class="home-bottom-sheet pwa-full-white-sheet ${isBottomPointer ? 'has-bottom-pointer' : ''}"
          @click=${(e) => e.stopPropagation()}
          @touchstart=${this._onSheetTouchStart}
          @touchmove=${this._onSheetTouchMove}
          @touchend=${this._onSheetTouchEnd}
          @pointerdown=${this._onSheetTouchStart}
          @pointermove=${this._onSheetTouchMove}
          @pointerup=${this._onSheetTouchEnd}
        >
          <div class="sheet-white-card pwa-install-card">
            ${step > 0
              ? html`
                  <div class="pwa-step-dots" aria-label="шаг ${step} из ${guide.steps.length}">
                    ${guide.steps.map(
                      (_, idx) => html`
                        <span class="pwa-step-dot ${idx + 1 === step ? 'is-active' : idx + 1 < step ? 'is-done' : ''}"></span>
                      `,
                    )}
                  </div>
                `
              : nothing}

            <div class="pwa-copy">
              <div class="carousel-title">${step === 0 ? guide.title : currentStep.title}</div>
              <div class="carousel-subtitle">${step === 0 ? guide.subtitle : currentStep.subtitle}</div>
            </div>

            ${step === 0
              ? html`
                  <div class="pwa-actions">
                    <button
                      type="button"
                      class="btn-primary home-cta-btn sheet-full-cta"
                      @click=${() => {
                        triggerStepHaptic();
                        if (hasNativePrompt) {
                          this._triggerNativePwaInstall();
                        } else {
                          this.pwaStep = 1;
                        }
                      }}
                    >
                      ${hasNativePrompt ? 'установить' : 'давайте'}
                    </button>
                    <button
                      type="button"
                      class="pwa-skip-btn"
                      @click=${this._closeSheet}
                    >
                      позже
                    </button>
                  </div>
                `
              : html`
                  <div class="pwa-actions">
                    <button
                      type="button"
                      class="btn-primary home-cta-btn sheet-full-cta"
                      @click=${() => {
                        triggerStepHaptic();
                        if (isLast) {
                          this._closeSheet();
                        } else {
                          this.pwaStep = step + 1;
                        }
                      }}
                    >
                      ${isLast ? 'готово' : 'далее'}
                    </button>
                    <button
                      type="button"
                      class="pwa-skip-btn"
                      @click=${() => {
                        triggerStepHaptic();
                        this.pwaStep = step - 1;
                      }}
                    >
                      назад
                    </button>
                  </div>
                `}
          </div>
        </div>
      </div>
    `;
  }

  _renderReviewBonusSheet() {
    const cfg = this.studioConfig || {};
    const points = Number(cfg.reviewBonusPoints ?? 1000);
    const pointsFormatted = points.toLocaleString('ru-RU');
    const title = cfg.reviewBonusTitle || 'оцените визит в истине';
    const rawSubtitle =
      cfg.reviewBonusSubtitle || `оставьте отзыв на Яндекс Картах и получите ${pointsFormatted} бонусов`;
    const subtitle = rawSubtitle.includes('{points}')
      ? rawSubtitle.replaceAll('{points}', pointsFormatted)
      : /\d/.test(rawSubtitle)
        ? rawSubtitle
        : `${rawSubtitle} (+${pointsFormatted} бонусов)`;
    const moderationText = cfg.reviewBonusModerationText || `в течение ${cfg.reviewBonusModerationHours || 24} часов`;
    const isPending = this.reviewBonusPendingView || this.dashboardData?.reviewBonus?.status === 'pending';

    return html`
      <div
        class="home-sheet-backdrop ${this.closingSheet ? 'is-closing' : ''}"
        role="dialog"
        aria-modal="true"
        aria-label=${title}
        @click=${() => (isPending ? this._closeSheet() : this._handleReviewBonusLater())}
      >
        <div
          class="sheet-handle-outer"
          @click=${() => (isPending ? this._closeSheet() : this._handleReviewBonusLater())}
        ></div>
        <div
          class="home-bottom-sheet review-bonus-sheet"
          @click=${(e) => e.stopPropagation()}
          @touchstart=${this._onSheetTouchStart}
          @touchmove=${this._onSheetTouchMove}
          @touchend=${this._onSheetTouchEnd}
          @pointerdown=${this._onSheetTouchStart}
          @pointermove=${this._onSheetTouchMove}
          @pointerup=${this._onSheetTouchEnd}
        >
          ${isPending
            ? html`
                <div class="pwa-copy review-sheet-copy">
                  <div class="carousel-title">спасибо за отзыв</div>
                  <div class="carousel-subtitle">
                    мы проверим отзыв ${moderationText} и начислим ${pointsFormatted} бонусов на вашу карту
                  </div>
                </div>
                <div class="pwa-actions review-sheet-actions">
                  <button
                    type="button"
                    class="btn-primary home-cta-btn sheet-full-cta"
                    @click=${() => this._closeSheet()}
                  >
                    готово
                  </button>
                </div>
              `
            : html`
                <div class="pwa-copy review-sheet-copy">
                  <div class="carousel-title">${title}</div>
                  <div class="carousel-subtitle">${subtitle}</div>
                </div>
                <div class="pwa-actions review-sheet-actions">
                  <button
                    type="button"
                    class="btn-primary home-cta-btn sheet-full-cta"
                    @click=${() => this._handleReviewBonusContinue()}
                  >
                    продолжить
                  </button>
                  <button
                    type="button"
                    class="pwa-skip-btn"
                    @click=${() => this._handleReviewBonusLater()}
                  >
                    не сейчас
                  </button>
                </div>
              `}
        </div>
      </div>
    `;
  }

  _renderPushOptInSheet() {
    return html`
      <div class="home-sheet-backdrop ${this.closingSheet ? 'is-closing' : ''}" @click=${this._closeSheet}>
        <div class="sheet-handle-outer" @click=${this._closeSheet}></div>
        <div
          class="home-bottom-sheet"
          @click=${(e) => e.stopPropagation()}
          @touchstart=${this._onSheetTouchStart}
          @touchmove=${this._onSheetTouchMove}
          @touchend=${this._onSheetTouchEnd}
          @pointerdown=${this._onSheetTouchStart}
          @pointermove=${this._onSheetTouchMove}
          @pointerup=${this._onSheetTouchEnd}
        >
          <div class="sheet-white-card pwa-install-card">
            <div class="pwa-copy">
              <div class="carousel-title">включить уведомления?</div>
              <div class="carousel-subtitle">
                напомним о визите за сутки и сообщим, если освободится удобное окно. можно отключить в настройках
              </div>
            </div>
            <div class="pwa-actions">
              <button
                type="button"
                class="btn-primary home-cta-btn sheet-full-cta"
                @click=${async () => {
                  this._markPushPromptSeen();
                  this._closeSheet();
                  await this._togglePushNotifications();
                }}
              >
                включить уведомления
              </button>
              <button
                type="button"
                class="pwa-skip-btn"
                @click=${() => {
                  this._markPushPromptSeen();
                  this._closeSheet();
                }}
              >
                не сейчас
              </button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  _renderVisitRatingSheet() {
    const score = this.visitRatingScore;
    const moodText =
      score < 35 ? 'есть что улучшить' : score < 70 ? 'спокойно и приятно' : 'полное расслабление';

    return html`
      <div class="home-sheet-backdrop ${this.closingSheet ? 'is-closing' : ''}" @click=${this._closeSheet}>
        <div class="sheet-handle-outer" @click=${this._closeSheet}></div>
        <div
          class="home-bottom-sheet rating-sheet"
          @click=${(e) => e.stopPropagation()}
          @touchstart=${this._onSheetTouchStart}
          @touchmove=${this._onSheetTouchMove}
          @touchend=${this._onSheetTouchEnd}
          @pointerdown=${this._onSheetTouchStart}
          @pointermove=${this._onSheetTouchMove}
          @pointerup=${this._onSheetTouchEnd}
        >
          <div class="rating-sheet-inner">
            <h2 class="rating-title">как вам визит?</h2>

            <div class="rating-orb-stage" style="--score: ${score / 100}">
              <div class="rating-orb"></div>
              <div class="rating-mood-label">${moodText}</div>
            </div>

            <div class="rating-slider-block">
              <input
                type="range"
                class="istina-range"
                min="0"
                max="100"
                .value=${String(score)}
                @input=${(e) => {
                  const next = Number(e.target.value);
                  if (Math.abs(next - this.visitRatingScore) >= 8) triggerStepHaptic();
                  this.visitRatingScore = next;
                }}
              />
              <div class="rider-slider-ends">
                <span>не понравилось</span>
                <span>понравилось</span>
              </div>
            </div>

            <div class="hint-actions">
              <button type="button" class="btn-primary home-cta-btn" @click=${this._submitVisitRating}>
                оценить
              </button>
              <button type="button" class="rating-skip-link" @click=${this._closeSheet}>
                не оценивать
              </button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  _adjustBodyMetric(kind, delta) {
    triggerStepHaptic();
    if (kind === 'height') {
      const next = clampHeight((this.guestHeightCm || 150) + delta);
      this.guestHeightCm = next;
    } else {
      const next = clampWeight((this.guestWeightKg || 50) + delta);
      this.guestWeightKg = next;
    }
    this.bodyMetricTick = false;
    requestAnimationFrame(() => {
      this.bodyMetricTick = true;
    });
    this._emitBodyMetrics();
  }

  _startBodyMetricHold(kind, delta, event) {
    event?.preventDefault?.();
    this._stopBodyMetricHold();
    this._adjustBodyMetric(kind, delta);
    this._metricHoldTimer = setTimeout(() => {
      this._metricHoldInterval = setInterval(() => {
        this._adjustBodyMetric(kind, delta);
      }, 80);
    }, 340);
  }

  _stopBodyMetricHold() {
    clearTimeout(this._metricHoldTimer);
    clearInterval(this._metricHoldInterval);
    this._metricHoldTimer = null;
    this._metricHoldInterval = null;
  }

  _onBodyMetricInput(kind, event) {
    const raw = String(event?.target?.value || '').replace(/\D+/g, '');
    if (!raw) return;
    const num = Number(raw);
    if (!Number.isFinite(num)) return;
    if (kind === 'height') {
      this.guestHeightCm = clampHeight(num);
    } else {
      this.guestWeightKg = clampWeight(num);
    }
    this._emitBodyMetrics();
  }

  _emitBodyMetrics() {
    this.dispatchEvent(
      new CustomEvent('istina:metrics', {
        detail: {
          heightCm: this.guestHeightCm,
          weightKg: this.guestWeightKg,
        },
        bubbles: true,
        composed: true,
      }),
    );
  }

  _renderPrivacySheet() {
    return html`
      <div class="home-sheet-backdrop ${this.closingSheet ? 'is-closing' : ''}" @click=${this._closeSheet}>
        <div class="sheet-handle-outer" @click=${this._closeSheet}></div>
        <div
          class="home-bottom-sheet privacy-sheet-91"
          @click=${(e) => e.stopPropagation()}
          @touchstart=${this._onSheetTouchStart}
          @touchmove=${this._onSheetTouchMove}
          @touchend=${this._onSheetTouchEnd}
          @pointerdown=${this._onSheetTouchStart}
          @pointermove=${this._onSheetTouchMove}
          @pointerup=${this._onSheetTouchEnd}
        >
          <div class="privacy-sheet-title">настройки<br />и приватность</div>

          <div class="privacy-white-card">
            <div class="priv-row-col" style="margin-bottom: 10px">
              <div class="priv-row-title">оформление</div>
              <div class="priv-row-sub">светлое или тёмное запотевание интерфейса</div>
            </div>
            <div class="theme-mode-segment" role="group" aria-label="выбор темы">
              ${[
                { id: 'auto', label: 'авто' },
                { id: 'light', label: 'светлая' },
                { id: 'dark', label: 'тёмная' },
              ].map(
                (item) => html`
                  <button
                    type="button"
                    class="theme-mode-btn ${this.themeMode === item.id ? 'is-active' : ''}"
                    aria-pressed=${String(this.themeMode === item.id)}
                    @click=${() => this._setThemeMode(item.id)}
                  >
                    ${item.label}
                  </button>
                `,
              )}
            </div>
          </div>

          <div class="privacy-white-card">
            <div class="priv-toggle-row">
              <div class="priv-row-col">
                <div class="priv-row-title">фото профиля</div>
                <div class="priv-row-sub">хранится только на этом устройстве</div>
              </div>
              <div class="priv-photo-actions">
                <label for="istina-avatar-input" class="priv-mini-btn">
                  ${this.privateAvatarUrl ? 'изменить' : 'выбрать'}
                </label>
                ${this.privateAvatarUrl
                  ? html`
                      <button type="button" class="priv-mini-btn priv-mini-btn--ghost" @click=${this._clearPrivateAvatar}>
                        убрать
                      </button>
                    `
                  : nothing}
              </div>
            </div>
          </div>

          <div class="privacy-white-card">
            <div class="priv-toggle-row">
              <div class="priv-row-col">
                <div class="priv-row-title">push уведомления</div>
                <div class="priv-row-sub">напоминания о визитах и ритуалах</div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked=${String(Boolean(this.pushEnabled))}
                aria-label="push уведомления"
                class="istina-switch ${this.pushEnabled ? 'is-on' : ''}"
                @click=${() => this._togglePushNotifications()}
              >
                <span></span>
              </button>
            </div>

            ${!this._isStandalonePwa()
              ? html`
                  <button
                    type="button"
                    class="profile-inner-row"
                    @click=${() => {
                      triggerStepHaptic();
                      this.pwaStep = 0;
                      this.activeSheet = 'pwa-install';
                      this.closingSheet = false;
    this.winterFrostVisible = false;
    this.winterFrostClosing = false;
    this._frostHideTimer = null;
                    }}
                  >
                    <span class="priv-row-title">добавить на главный экран</span>
                    <span class="priv-row-sub">в одно нажатие и без адресной строки</span>
                  </button>
                `
              : nothing}
          </div>

          <div class="privacy-white-card">
            <button
              type="button"
              class="profile-inner-row"
              @click=${() => {
                triggerStepHaptic();
                this._openSheet('body-metrics');
              }}
            >
              <span class="priv-row-title">параметры тела</span>
              <span class="priv-row-sub">изменить рост, вес</span>
            </button>
          </div>

          <div class="privacy-white-card">
            <div class="privacy-card-heading">приватность данных</div>

            <button
              type="button"
              class="profile-inner-row"
              @click=${async () => {
                triggerStepHaptic();
                try {
                  const res = await fetch('/api/client/privacy/export', { credentials: 'include' });
                  if (!res.ok) {
                    this._showToast('войдите в аккаунт для выгрузки');
                    return;
                  }
                  const blob = await res.blob();
                  const url = URL.createObjectURL(blob);
                  const link = document.createElement('a');
                  link.href = url;
                  link.download = 'istina-my-data.json';
                  document.body.appendChild(link);
                  link.click();
                  link.remove();
                  setTimeout(() => URL.revokeObjectURL(url), 1000);
                  this._showToast('файл с вашими данными скачан');
                } catch {
                  this._showToast('не удалось скачать данные');
                }
              }}
            >
              <span class="priv-row-title">скачать мои данные</span>
              <span class="priv-row-sub">выгрузка профиля и анкет</span>
            </button>

            <button
              type="button"
              class="profile-inner-row"
              @click=${async () => {
                triggerStepHaptic();
                if (!this._deleteConfirmArmed) {
                  this._deleteConfirmArmed = true;
                  this._showToast('нажмите ещё раз, чтобы удалить профиль');
                  clearTimeout(this._deleteConfirmTimer);
                  this._deleteConfirmTimer = setTimeout(() => {
                    this._deleteConfirmArmed = false;
                  }, 5000);
                  return;
                }
                this._deleteConfirmArmed = false;
                try {
                  const res = await fetch('/api/client/privacy/delete', {
                    method: 'POST',
                    credentials: 'include',
                  });
                  if (!res.ok) {
                    this._showToast('войдите в аккаунт для удаления');
                    return;
                  }
                  try {
                    window.localStorage.removeItem('istina_body_metrics');
                    window.localStorage.removeItem('istina_notif_wave_shown');
                  } catch {
                    // ignore storage errors
                  }
                  this._showToast('данные удалены');
                  setTimeout(() => {
                    window.location.href = '/';
                  }, 600);
                } catch {
                  this._showToast('не удалось удалить данные');
                }
              }}
            >
              <span class="priv-row-title">отозвать согласие и удалить данные</span>
              <span class="priv-row-sub">полная анонимизация профиля</span>
            </button>
          </div>

          <button
            type="button"
            class="btn-secondary home-cta-btn"
            @click=${async () => {
              triggerStepHaptic();
              await fetch('/api/client/logout', { method: 'POST', credentials: 'include' }).catch(() => {});
              this._closeSheet();
              this._showToast('вы вышли из аккаунта');
              setTimeout(() => {
                window.location.href = '/';
              }, 450);
            }}
          >
            выйти из аккаунта
          </button>
        </div>
      </div>
    `;
  }

  _renderBodyMetricsSheet() {
    const isHeight = this.bodyMetricTab !== 'weight';
    const currentValue = isHeight ? this.guestHeightCm || 150 : this.guestWeightKg || 50;
    const currentUnit = isHeight ? 'см' : 'кг';
    const currentTitle = isHeight ? 'какой у вас рост?' : 'какой у вас вес?';
    const currentKind = isHeight ? 'height' : 'weight';

    return html`
      <div class="home-sheet-backdrop ${this.closingSheet ? 'is-closing' : ''}" @click=${() => this._closeSheet(false)}>
        <div class="sheet-handle-outer" @click=${() => this._closeSheet(false)}></div>
        <div
          class="home-bottom-sheet body-metrics-sheet"
          @click=${(e) => e.stopPropagation()}
          @touchstart=${this._onSheetTouchStart}
          @touchmove=${this._onSheetTouchMove}
          @touchend=${this._onSheetTouchEnd}
          @pointerdown=${this._onSheetTouchStart}
          @pointermove=${this._onSheetTouchMove}
          @pointerup=${this._onSheetTouchEnd}
        >
          <div class="body-metric-switch" role="tablist" aria-label="параметры тела">
            <button
              type="button"
              role="tab"
              class="body-metric-tab ${isHeight ? 'is-active' : ''}"
              @click=${() => {
                triggerStepHaptic();
                this.bodyMetricTab = 'height';
              }}
            >
              рост
            </button>
            <button
              type="button"
              role="tab"
              class="body-metric-tab ${!isHeight ? 'is-active' : ''}"
              @click=${() => {
                triggerStepHaptic();
                this.bodyMetricTab = 'weight';
              }}
            >
              вес
            </button>
          </div>

          <h2 class="stage-title question-title body-metric-question">${currentTitle}</h2>

          <div class="metric-picker body-metric-picker">
            <div class="metric-readout ${this.bodyMetricTick ? 'is-tick' : ''}">
              <span class="metric-value">${currentValue}</span>
              <span class="metric-unit">${currentUnit}</span>
            </div>
            <div class="stepper-pills">
              <button
                type="button"
                class="stepper-btn"
                aria-label=${isHeight ? 'Уменьшить рост' : 'Уменьшить вес'}
                @pointerdown=${(e) => this._startBodyMetricHold(currentKind, -1, e)}
                @pointerup=${() => this._stopBodyMetricHold()}
                @pointerleave=${() => this._stopBodyMetricHold()}
                @pointercancel=${() => this._stopBodyMetricHold()}
              >
                -
              </button>
              <button
                type="button"
                class="stepper-btn"
                aria-label=${isHeight ? 'Увеличить рост' : 'Увеличить вес'}
                @pointerdown=${(e) => this._startBodyMetricHold(currentKind, 1, e)}
                @pointerup=${() => this._stopBodyMetricHold()}
                @pointerleave=${() => this._stopBodyMetricHold()}
                @pointercancel=${() => this._stopBodyMetricHold()}
              >
                +
              </button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  _onHealthCarouselScroll(e) {
    const el = e.currentTarget;
    if (!el || !el.clientWidth) return;
    const idx = Math.round(el.scrollLeft / el.clientWidth);
    if (idx !== this.healthSlide && idx >= 0 && idx < HEALTH_PRACTICES.length) {
      this.healthSlide = idx;
    }
  }

  _scrollHealthTo(idx) {
    const scroller = this.querySelector('.health-carousel-scroller');
    this.healthSlide = idx;
    if (scroller) {
      scroller.scrollTo({ left: idx * scroller.clientWidth, behavior: 'smooth' });
    }
  }

  _startHealthPractice(practice) {
    triggerStepHaptic();
    clearInterval(this._practiceTimer);
    if (practice?.id) {
      const idx = HEALTH_PRACTICES.findIndex((item) => item.id === practice.id);
      if (idx >= 0) this.healthSlide = idx;
    }
    this.practiceSecondsLeft = (practice?.minutes || 7) * 60;
    this.practiceRunning = true;
    this._openSheet('health-practice');
    this._practiceTimer = setInterval(() => {
      if (!this.practiceRunning) return;
      if (this.practiceSecondsLeft <= 1) {
        clearInterval(this._practiceTimer);
        this.practiceRunning = false;
        this.practiceSecondsLeft = 0;
        this._showToast('практика завершена');
        return;
      }
      this.practiceSecondsLeft -= 1;
    }, 1000);
  }

  _savePrivateFeeling() {
    triggerStepHaptic();
    try {
      localStorage.setItem(
        'istina_private_feeling',
        JSON.stringify({
          mood: this.feelMood,
          energy: this.feelEnergy,
          tension: this.feelTension,
          savedAt: new Date().toISOString(),
        }),
      );
    } catch {
      // ignore storage errors
    }
    this._closeSheet();
    this._showToast('сохранено, видите только вы');
  }

  _renderHealthTab() {
    const safeIdx = Math.min(this.healthSlide, HEALTH_PRACTICES.length - 1);
    const current = HEALTH_PRACTICES[safeIdx];

    return html`
      <div class="health-stack">
        <!-- Карусель практик (Figma 83:282) -->
        <div class="home-carousel-card">
          <div class="carousel-dots" role="tablist" aria-label="практики здоровья">
            ${HEALTH_PRACTICES.map(
              (p, idx) => html`
                <button
                  type="button"
                  class="carousel-dot ${idx === safeIdx ? 'is-active' : ''}"
                  aria-label=${p.title}
                  @click=${() => this._scrollHealthTo(idx)}
                ></button>
              `,
            )}
          </div>

          <div class="carousel-scroller health-carousel-scroller" @scroll=${this._onHealthCarouselScroll}>
            ${HEALTH_PRACTICES.map(
              (p, idx) => html`
                <div class="carousel-slide ${idx === safeIdx ? 'is-current' : ''}">
                  <div class="carousel-title">${p.title}</div>
                  <div class="carousel-subtitle">${p.subtitle}</div>
                </div>
              `,
            )}
          </div>
        </div>

        <div class="home-action-row is-split">
          <button
            type="button"
            class="btn-primary home-cta-btn home-action-primary"
            @click=${() => this._startHealthPractice(current)}
          >
            начать
          </button>
          <div class="home-action-details-slot is-visible">
            <button
              type="button"
              class="btn-secondary home-cta-btn"
              @click=${() => this._openSheet('health-practices')}
            >
              все практики
            </button>
          </div>
        </div>

        <button
          type="button"
          class="health-ritual-card"
          @click=${() => {
            triggerStepHaptic();
            this.ritualEditing = false;
            this._openSheet('health-ritual');
          }}
        >
          <div class="home-card-title">мой ритуал</div>
          <div class="health-ritual-meta">
            ${this.ritualDone ? `выполнено, ${this.ritualTime}` : `запланирован, ${this.ritualTime}`}
          </div>
        </button>

        <div class="home-hint-card">
          <div class="home-card-title">самочувствие</div>
          <div class="home-card-desc">
            настроение, энергия и напряжение, видите только вы
          </div>
          <button
            type="button"
            class="btn-primary home-cta-btn"
            @click=${() => {
              triggerStepHaptic();
              this._openSheet('health-feeling');
            }}
          >
            отметить
          </button>
        </div>
      </div>
    `;
  }

  _renderHealthRitualSheet() {
    return html`
      <div class="home-sheet-backdrop ${this.closingSheet ? 'is-closing' : ''}" @click=${this._closeSheet}>
        <div class="sheet-handle-outer" @click=${this._closeSheet}></div>
        <div
          class="home-bottom-sheet privacy-sheet-91"
          @click=${(e) => e.stopPropagation()}
          @touchstart=${this._onSheetTouchStart}
          @touchmove=${this._onSheetTouchMove}
          @touchend=${this._onSheetTouchEnd}
          @pointerdown=${this._onSheetTouchStart}
          @pointermove=${this._onSheetTouchMove}
          @pointerup=${this._onSheetTouchEnd}
        >
          <div class="privacy-white-card health-ritual-sheet-card">
            <div class="home-card-title">мой ритуал</div>
            <div class="health-ritual-schedule">
              ${this.ritualDays}, ${this.ritualTime}, ${this.pushEnabled ? 'пуш вкл' : 'пуш выкл'}
            </div>

            ${this.ritualEditing
              ? html`
                  <div class="health-ritual-edit-col">
                    <input
                      class="health-ritual-input"
                      type="text"
                      .value=${this.ritualTime}
                      @input=${(e) => {
                        this.ritualTime = e.target.value;
                      }}
                    />
                    <textarea
                      class="health-ritual-textarea"
                      rows="3"
                      .value=${this.ritualText}
                      @input=${(e) => {
                        this.ritualText = e.target.value;
                      }}
                    ></textarea>
                  </div>
                `
              : html`<div class="health-ritual-desc">${this.ritualText}</div>`}

            <button
              type="button"
              class="btn-primary home-cta-btn"
              @click=${() => {
                triggerStepHaptic();
                if (this.ritualEditing) {
                  this.ritualEditing = false;
                  this._persistRitual();
                  this._showToast('ритуал сохранён');
                } else {
                  this.ritualDone = !this.ritualDone;
                  this._persistRitual();
                  this._showToast(this.ritualDone ? 'ритуал выполнен' : 'отметка снята');
                }
              }}
            >
              ${this.ritualEditing ? 'сохранить' : this.ritualDone ? 'выполнено' : 'отметить выполненным'}
            </button>
          </div>

          <button
            type="button"
            class="btn-secondary home-cta-btn"
            @click=${() => {
              triggerStepHaptic();
              this.ritualEditing = !this.ritualEditing;
            }}
          >
            ${this.ritualEditing ? 'отмена' : 'изменить ритуал'}
          </button>
        </div>
      </div>
    `;
  }

  _renderHealthFeelingSheet() {
    return html`
      <div class="home-sheet-backdrop ${this.closingSheet ? 'is-closing' : ''}" @click=${this._closeSheet}>
        <div class="sheet-handle-outer" @click=${this._closeSheet}></div>
        <div
          class="home-bottom-sheet health-feeling-sheet"
          @click=${(e) => e.stopPropagation()}
          @touchstart=${this._onSheetTouchStart}
          @touchmove=${this._onSheetTouchMove}
          @touchend=${this._onSheetTouchEnd}
          @pointerdown=${this._onSheetTouchStart}
          @pointermove=${this._onSheetTouchMove}
          @pointerup=${this._onSheetTouchEnd}
        >
          <h2 class="health-feeling-title">как вы себя<br />чувствуете?</h2>

          <div class="health-sliders-stack">
            <div class="health-slider-group">
              <input
                type="range"
                class="istina-range"
                min="0"
                max="100"
                .value=${String(this.feelMood)}
                @input=${(e) => {
                  triggerStepHaptic();
                  this.feelMood = Number(e.target.value);
                }}
              />
              <div class="rider-slider-ends">
                <span>тяжело</span>
                <span>легко</span>
              </div>
            </div>

            <div class="health-slider-group">
              <input
                type="range"
                class="istina-range"
                min="0"
                max="100"
                .value=${String(this.feelEnergy)}
                @input=${(e) => {
                  triggerStepHaptic();
                  this.feelEnergy = Number(e.target.value);
                }}
              />
              <div class="rider-slider-ends">
                <span>устало</span>
                <span>энергично</span>
              </div>
            </div>

            <div class="health-slider-group">
              <input
                type="range"
                class="istina-range"
                min="0"
                max="100"
                .value=${String(this.feelTension)}
                @input=${(e) => {
                  triggerStepHaptic();
                  this.feelTension = Number(e.target.value);
                }}
              />
              <div class="rider-slider-ends">
                <span>мягко</span>
                <span>напряжённо</span>
              </div>
            </div>
          </div>

          <button type="button" class="btn-primary home-cta-btn" @click=${this._savePrivateFeeling}>
            сохранить
          </button>
        </div>
      </div>
    `;
  }

  _renderHealthPracticesSheet() {
    return html`
      <div class="home-sheet-backdrop ${this.closingSheet ? 'is-closing' : ''}" @click=${this._closeSheet}>
        <div class="sheet-handle-outer" @click=${this._closeSheet}></div>
        <div
          class="home-bottom-sheet privacy-sheet-91"
          @click=${(e) => e.stopPropagation()}
          @touchstart=${this._onSheetTouchStart}
          @touchmove=${this._onSheetTouchMove}
          @touchend=${this._onSheetTouchEnd}
          @pointerdown=${this._onSheetTouchStart}
          @pointermove=${this._onSheetTouchMove}
          @pointerup=${this._onSheetTouchEnd}
        >
          <div class="privacy-sheet-title">все практики</div>
          <div class="privacy-white-card">
            ${HEALTH_PRACTICES.map(
              (p) => html`
                <button
                  type="button"
                  class="profile-inner-row"
                  @click=${() => this._startHealthPractice(p)}
                >
                  <span class="priv-row-title">${p.title}</span>
                  <span class="priv-row-sub">${p.subtitle}</span>
                </button>
              `,
            )}
          </div>
        </div>
      </div>
    `;
  }

  _renderHealthPracticePlayerSheet() {
    const safeIdx = Math.min(this.healthSlide, HEALTH_PRACTICES.length - 1);
    const current = HEALTH_PRACTICES[safeIdx];
    const mins = String(Math.floor(this.practiceSecondsLeft / 60)).padStart(2, '0');
    const secs = String(this.practiceSecondsLeft % 60).padStart(2, '0');

    return html`
      <div
        class="home-sheet-backdrop ${this.closingSheet ? 'is-closing' : ''}"
        @click=${() => {
          clearInterval(this._practiceTimer);
          this.practiceRunning = false;
          this._closeSheet();
        }}
      >
        <div
          class="sheet-handle-outer"
          @click=${() => {
            clearInterval(this._practiceTimer);
            this.practiceRunning = false;
            this._closeSheet();
          }}
        ></div>
        <div
          class="home-bottom-sheet health-feeling-sheet"
          @click=${(e) => e.stopPropagation()}
          @touchstart=${this._onSheetTouchStart}
          @touchmove=${this._onSheetTouchMove}
          @touchend=${this._onSheetTouchEnd}
          @pointerdown=${this._onSheetTouchStart}
          @pointermove=${this._onSheetTouchMove}
          @pointerup=${this._onSheetTouchEnd}
        >
          <h2 class="health-feeling-title">${current.title}</h2>
          <div class="health-breath-circle ${this.practiceRunning ? 'is-breathing' : ''}">
            <span class="health-breath-timer">${mins}:${secs}</span>
          </div>
          <div class="health-breath-guide">${current.guide}</div>
          <button
            type="button"
            class="btn-primary home-cta-btn"
            @click=${() => {
              triggerStepHaptic();
              this.practiceRunning = !this.practiceRunning;
            }}
          >
            ${this.practiceRunning ? 'пауза' : 'продолжить'}
          </button>
        </div>
      </div>
    `;
  }

  _openMasterCard(master = null) {
    if (master) this.selectedMaster = master;
    this.masterCardClosing = false;
    this.masterCardOpen = true;
  }

  _renderProgramsTab(data) {
    const mastersList = data.masters || [];
    const services = data.services || [];
    return html`
      <div class="programs-stack home-tab-view">
        ${mastersList.length
          ? html`
              <div class="programs-section-title">
                ${mastersList.length === 1 ? 'наш мастер' : 'наши мастера'}
              </div>
              <div
                class="programs-masters-scroller ${mastersList.length === 1 ? 'is-single' : ''}"
                @scroll=${(e) => {
                  const el = e.currentTarget;
                  const card = el.querySelector('.program-visual-card');
                  if (!card) return;
                  const step = card.offsetWidth + 10;
                  const idx = Math.max(0, Math.min(mastersList.length - 1, Math.round(el.scrollLeft / step)));
                  const dots = el.nextElementSibling?.querySelectorAll('.programs-masters-dot');
                  dots?.forEach((d, i) => d.classList.toggle('is-active', i === idx));
                }}
              >
                ${mastersList.map(
                  (master) => html`
                    <button
                      type="button"
                      class="program-visual-card ${master.videoUrl ? '' : 'is-no-video'}"
                      @click=${() => {
                        triggerStepHaptic();
                        this._openMasterCard(master);
                      }}
                    >
                      ${master.videoUrl
                        ? html`
                            <video
                              class="program-visual-video"
                              .src=${master.videoUrl}
                              autoplay
                              muted
                              .muted=${true}
                              loop
                              playsinline
                              webkit-playsinline
                            ></video>
                          `
                        : nothing}
                      <div class="program-visual-scrim" aria-hidden="true"></div>
                      <div class="program-visual-info">
                        <div class="program-visual-title">${master.name}</div>
                        <div class="program-visual-sub">${master.experience}</div>
                      </div>
                    </button>
                  `,
                )}
              </div>
              ${mastersList.length > 1
                ? html`
                    <div class="programs-masters-dots" aria-hidden="true">
                      ${mastersList.map(
                        (_, idx) => html`<span class="programs-masters-dot ${idx === 0 ? 'is-active' : ''}"></span>`,
                      )}
                    </div>
                  `
                : nothing}
            `
          : nothing}

        <!-- Секция «вам подходит» -->
        <div class="programs-section-title">вам подходит</div>

        ${services.length
          ? services.map(
              (svc) => html`
                <button
                  type="button"
                  class="program-visual-card program-visual-card--soft"
                  @click=${() => {
                    triggerStepHaptic();
                    this.activeProgram = {
                      title: svc.title,
                      subtitle: `${svc.durationMinutes || 60} мин`,
                      duration: `${svc.durationMinutes || 60} мин`,
                      price: svc.priceRub ? `${Number(svc.priceRub).toLocaleString('ru-RU')} ₽` : '',
                      description: String(svc.description || '').trim(),
                    };
                    this._openSheet('program-details');
                  }}
                >
                  <div class="program-visual-info">
                    <div class="program-visual-title program-visual-title--dark">${svc.title}</div>
                    <div class="program-visual-sub program-visual-sub--dark">
                      ${svc.durationMinutes || 60} мин${svc.priceRub ? `, ${Number(svc.priceRub).toLocaleString('ru-RU')} ₽` : ''}
                    </div>
                  </div>
                </button>
              `,
            )
          : html`
              <div class="program-visual-card program-visual-card--soft">
                <div class="program-visual-info">
                  <div class="program-visual-title program-visual-title--dark">программы скоро появятся</div>
                  <div class="program-visual-sub program-visual-sub--dark">
                    скоро здесь появятся ритуалы и спа-программы студии
                  </div>
                </div>
              </div>
            `}
      </div>
    `;
  }

  _renderProgramDetailsSheet() {
    const prog = this.activeProgram;
    if (!prog) return nothing;
    return html`
      <div class="home-sheet-backdrop ${this.closingSheet ? 'is-closing' : ''}" @click=${this._closeSheet}>
        <div class="sheet-handle-outer" @click=${this._closeSheet}></div>
        <div
          class="home-bottom-sheet privacy-sheet-91"
          @click=${(e) => e.stopPropagation()}
          @touchstart=${this._onSheetTouchStart}
          @touchmove=${this._onSheetTouchMove}
          @touchend=${this._onSheetTouchEnd}
          @pointerdown=${this._onSheetTouchStart}
          @pointermove=${this._onSheetTouchMove}
          @pointerup=${this._onSheetTouchEnd}
        >
          <div class="privacy-white-card health-ritual-sheet-card">
            <div class="home-card-title">${prog.title}</div>
            <div class="health-ritual-schedule">
              ${prog.subtitle}${prog.price ? `, ${prog.price}` : ''}
            </div>
            ${prog.description ? html`<div class="health-ritual-desc">${prog.description}</div>` : nothing}
            <button
              type="button"
              class="btn-primary home-cta-btn"
              @click=${() => {
                triggerStepHaptic();
                this._handleBookClick({ type: 'appointment' });
              }}
            >
              записаться
            </button>
          </div>
        </div>
      </div>
    `;
  }

  _renderProfileTab(data) {
    const displayName = this.guestName || 'гость истины';
    const displayHeight = this.guestHeightCm ? `${this.guestHeightCm} см` : 'не указан';
    const displayWeight = this.guestWeightKg ? `${this.guestWeightKg} кг` : 'не указан';
    const initial = getProfileInitial(this.guestName);
    const tierPercent = data.loyalty?.tierPercent ?? 3;
    const pointsText = formatPointsRu(data.loyalty?.points ?? 0);

    return html`
      <div class="profile-stack profile-tg-stack home-tab-view">
        <!-- Бесшовная фото-шапка гостя от края до края шторки (тап — сменить фото) -->
        <label for="istina-avatar-input" class="tg-profile-hero ${this.privateAvatarUrl ? 'has-photo' : ''}">
          ${this.privateAvatarUrl
            ? html`<img class="tg-profile-photo" src=${this.privateAvatarUrl} alt="" />`
            : html`
                <div class="tg-profile-fallback" aria-hidden="true">
                  <span class="tg-profile-fallback-initial">${initial}</span>
                </div>
              `}
          <div class="tg-profile-scrim" aria-hidden="true"></div>
          <div class="tg-profile-identity">
            <div class="tg-profile-name">${displayName}</div>
            <div class="tg-profile-status">кэшбэк ${tierPercent}%, ${pointsText}</div>
          </div>
        </label>

        <!-- Родная стилистика Истины: воздух, 2 пилюли, анкета, быстрые карточки -->
        <div class="profile-tg-body">
          <div class="profile-metrics-row">
            <button
              type="button"
              class="profile-metric-pill"
              @click=${() => {
                triggerStepHaptic();
                this._openSheet('body-metrics');
              }}
            >
              <span class="profile-metric-lbl">рост</span>
              <span class="profile-metric-val">${displayHeight}</span>
            </button>
            <button
              type="button"
              class="profile-metric-pill"
              @click=${() => {
                triggerStepHaptic();
                this._openSheet('body-metrics');
              }}
            >
              <span class="profile-metric-lbl">вес</span>
              <span class="profile-metric-val">${displayWeight}</span>
            </button>
          </div>

          <button
            type="button"
            class="profile-rider-single"
            @click=${() => {
              triggerStepHaptic();
              this._openSheet('rider');
            }}
          >
            <span class="priv-row-title">анкета и предпочтения</span>
            <span class="priv-row-sub">
              ${data.riderFilled ? 'райдер гостя заполнен, можно изменить' : 'заполните предпочтения для мастера'}
            </span>
          </button>

          <div class="home-quick-row">
            <button type="button" class="home-quick-card" @click=${() => this._openSheet('loyalty')}>
              <span class="home-quick-title">карта<br />лояльности</span>
              <span class="home-quick-desc">${pointsText}, ${tierPercent}%</span>
            </button>
            <button
              type="button"
              class="home-quick-card"
              @click=${() => this._openSheet('subscription-details')}
            >
              <span class="home-quick-title">абонементы<br />и сертификаты</span>
              <span class="home-quick-desc">активные и остаток</span>
            </button>
          </div>

          <div class="home-quick-row">
            <button type="button" class="home-quick-card" @click=${() => this._openSheet('history')}>
              <span class="home-quick-title">история<br />посещений</span>
              <span class="home-quick-desc">прошлые визиты</span>
            </button>
            <button type="button" class="home-quick-card" @click=${() => this._openSheet('privacy')}>
              <span class="home-quick-title">настройки и<br />приватность</span>
              <span class="home-quick-desc">тема, фото, данные</span>
            </button>
          </div>
        </div>
      </div>
    `;
  }

  render() {
    if (typeof this.classList !== 'undefined') {
      this.classList.toggle('is-winter-frost', this.studioConfig?.seasonalEffect === 'snow');
    }
    const data = this._getHomeData();
    const slides = this._getSlides(data);
    const safeSlideIdx = Math.min(this.activeSlide, Math.max(0, slides.length - 1));
    const currentSlide = slides[safeSlideIdx];
    const actions = getCarouselActionConfig(currentSlide?.type, {
      hasAppointment: currentSlide?.hasAppointment,
      certificateKind: currentSlide?.certificateKind,
    });
    const initial = getProfileInitial(this.guestName);

    return html`
      <input
        id="istina-avatar-input"
        class="sr-only-input"
        type="file"
        accept="image/*"
        @change=${this._onAvatarSelect}
      />
      <section class="home-sheet" aria-label="главная страница истины">
        <div class="home-scroll">
          ${this.activeTab === 'home'
            ? html`
                <div class="home-tab-view home-main-view">
                <div class="home-carousel-card">
                  <div class="carousel-dots" role="tablist" aria-label="карточки главной">
                    ${slides.map(
                      (s, idx) => html`
                        <button
                          type="button"
                          class="carousel-dot ${idx === safeSlideIdx ? 'is-active' : ''}"
                          aria-label=${s.title}
                          @click=${() => this._scrollCarouselTo(idx)}
                        >
                          ${idx === safeSlideIdx
                            ? html`<span class="carousel-dot-fill" data-cycle=${this.slideCycleKey}></span>`
                            : nothing}
                        </button>
                      `,
                    )}
                  </div>

                  <div class="carousel-scroller" @scroll=${this._onCarouselScroll}>
                    ${slides.map(
                      (s, idx) => html`
                        <div class="carousel-slide ${idx === safeSlideIdx ? 'is-current' : ''}">
                          <div class="carousel-title">${s.title}</div>
                          <div class="carousel-subtitle">${s.subtitle}</div>
                        </div>
                      `,
                    )}
                  </div>
                </div>

                <div class="home-action-row ${actions.showDetails ? 'is-split' : 'is-single'}">
                  <button
                    type="button"
                    class="btn-primary home-cta-btn home-action-primary"
                    @click=${() => this._handleBookClick(currentSlide)}
                  >
                    ${actions.primaryLabel}
                  </button>
                  <div class="home-action-details-slot ${actions.showDetails ? 'is-visible' : ''}">
                    <button
                      type="button"
                      class="btn-secondary home-cta-btn"
                      tabindex=${actions.showDetails ? '0' : '-1'}
                      @click=${() => this._handleDetailsClick(currentSlide)}
                    >
                      детали
                    </button>
                  </div>
                </div>

                <div class="home-blocks-stack">
                  ${shouldShowRiderBanner(data)
                    ? html`
                        <div class="home-hint-card home-rider-banner">
                          <div class="home-card-title">
                            ${data?.riderFilled
                              ? 'райдер гостя'
                              : data?.appointment
                                ? 'заполните райдер к визиту'
                                : 'заполните райдер'}
                          </div>
                          <div class="home-card-desc">
                            ${data?.riderFilled
                              ? 'ваши предпочтения по силе массажа и акцентам сохранены, можно обновить в любой момент'
                              : 'расскажите о желаемой силе массажа и акцентах, чтобы мастер подготовился заранее'}
                          </div>
                          <button
                            type="button"
                            class="btn-primary home-cta-btn"
                            @click=${() => {
                              triggerStepHaptic();
                              this._openSheet('rider');
                            }}
                          >
                            ${data?.riderFilled ? 'изменить' : 'заполнить'}
                          </button>
                        </div>
                      `
                    : nothing}

                  <div class="home-hint-card">
                    <div class="home-card-title">намекнуть</div>
                    <div class="home-card-desc">
                      выберите желаемую услугу, а студия деликатно подскажет близкому человеку
                    </div>
                    <button
                      type="button"
                      class="btn-primary home-cta-btn"
                      @click=${() => this._openSheet('hint')}
                    >
                      давайте
                    </button>
                  </div>

                  <div class="home-quick-row">
                    <button
                      type="button"
                      class="home-quick-card"
                      @click=${() => this._openSheet('loyalty')}
                    >
                      <span class="home-quick-title">карта<br />лояльности</span>
                      <span class="home-quick-desc">код и баланс баллов</span>
                    </button>

                    <button
                      type="button"
                      class="home-quick-card"
                      @click=${() => this._openSheet('history')}
                    >
                      <span class="home-quick-title">история<br />посещений</span>
                      <span class="home-quick-desc">остаток и история</span>
                    </button>
                  </div>
                </div>
                </div>
              `
            : this.activeTab === 'health'
              ? this._renderHealthTab()
              : this.activeTab === 'programs'
                ? this._renderProgramsTab(data)
                : this._renderProfileTab(data)}
        </div>
        <div class="home-bottom-fade" aria-hidden="true">
          <i></i><i></i><i></i><i></i>
        </div>
      </section>

      <!-- Нижний таббар: нативное слияние @edinstvo/glass (merge) + бегущая линза -->
      <edinstvo-glass-group
        class="home-nav-wrap"
        merge
        quality="medium"
        tempo="quick"
        role="navigation"
        aria-label="разделы приложения"
      >
        <div class="home-nav-row">
        ${(() => {
          const activeTabIdx = TABS.findIndex((tab) => {
            const isInlineTab = tab.id === 'home' || tab.id === 'health' || tab.id === 'programs';
            return isInlineTab
              ? this.activeTab === tab.id && !this.activeSheet
              : this.activeSheet === tab.id;
          });
          return html`
            <div
              class="home-nav-pill"
              style=${`--tab-count: ${TABS.length}; --active-tab-idx: ${Math.max(0, activeTabIdx)};`}
            >
              <div class="home-nav-scroll">
                <span
                  class="home-nav-indicator"
                  data-glass-indicator
                  aria-hidden="true"
                  style=${`opacity: ${activeTabIdx < 0 ? 0 : 1};`}
                ></span>
                ${TABS.map((tab) => {
                  const isInlineTab = tab.id === 'home' || tab.id === 'health' || tab.id === 'programs';
                  const isActive = isInlineTab
                    ? this.activeTab === tab.id && !this.activeSheet
                    : this.activeSheet === tab.id;
                  return html`
                    <button
                      type="button"
                      class="home-nav-tab ${isActive ? 'is-active' : ''}"
                      @click=${(e) => {
                        triggerStepHaptic();
                        const pill = this.querySelector('.home-nav-pill');
                        if (pill) {
                          triggerGlassEffect(pill, {
                            effect: 'melt',
                            x: e?.clientX,
                            y: e?.clientY,
                          });
                        }
                        if (isInlineTab) {
                          if (this.activeSheet) this._closeSheet();
                          this.activeTab = tab.id;
                        } else {
                          this.activeTab = 'home';
                          this._openSheet(tab.id);
                        }
                      }}
                    >
                      ${tab.label}
                    </button>
                  `;
                })}
              </div>
            </div>
          `;
        })()}

        <button
          type="button"
          class="home-profile-btn ${this.activeTab === 'profile' ? 'is-active' : ''} ${this.privateAvatarUrl ? 'has-avatar' : ''}"
          aria-label="профиль"
          @click=${(e) => {
            triggerStepHaptic();
            const pill = this.querySelector('.home-nav-pill');
            if (pill) {
              triggerGlassEffect(pill, {
                effect: 'melt',
                x: e?.clientX,
                y: e?.clientY,
              });
            }
            if (this.activeSheet) this._closeSheet();
            this.activeTab = this.activeTab === 'profile' ? 'home' : 'profile';
          }}
        >
          ${this.privateAvatarUrl
            ? html`<img class="home-profile-avatar-img" src=${this.privateAvatarUrl} alt="" />`
            : initial}
        </button>
        </div>
      </edinstvo-glass-group>

      ${this.activeSheet === 'visit-details' ? this._renderVisitDetailsSheet(data) : nothing}
      ${this.activeSheet === 'subscription-details' ? this._renderSubscriptionDetailsSheet(data) : nothing}
      ${this.activeSheet === 'loyalty' ? this._renderLoyaltySheet(data) : nothing}
      ${this.activeSheet === 'history' ? this._renderHistorySheet(data) : nothing}
      ${this.activeSheet === 'hint' ? this._renderHintFlow() : nothing}
      ${this.activeSheet === 'rating' ? this._renderVisitRatingSheet() : nothing}
      ${this.activeSheet === 'privacy' ? this._renderPrivacySheet() : nothing}
      ${this.activeSheet === 'body-metrics' ? this._renderBodyMetricsSheet() : nothing}
      ${this.activeSheet === 'health-ritual' ? this._renderHealthRitualSheet() : nothing}
      ${this.activeSheet === 'health-feeling' ? this._renderHealthFeelingSheet() : nothing}
      ${this.activeSheet === 'health-practices' ? this._renderHealthPracticesSheet() : nothing}
      ${this.activeSheet === 'health-practice' ? this._renderHealthPracticePlayerSheet() : nothing}
      ${this.activeSheet === 'program-details' ? this._renderProgramDetailsSheet() : nothing}
      ${this.studioConfig?.seasonalEffect === 'snow' && (this.activeSheet || this.winterFrostVisible)
        ? html`<istina-winter-frost
            class="${this.winterFrostClosing || this.closingSheet ? 'is-closing' : ''}"
            data-closing=${this.winterFrostClosing || this.closingSheet ? 'true' : 'false'}
          ></istina-winter-frost>`
        : nothing}
      ${this.studioConfig?.seasonalEffect && this.studioConfig.seasonalEffect !== 'none'
        ? html`<istina-seasonal-fx .effect=${this.studioConfig.seasonalEffect}></istina-seasonal-fx>`
        : nothing}

      ${this.activeSheet === 'pwa-install' ? this._renderPwaInstallSheet() : nothing}
      ${this.activeSheet === 'push-optin' ? this._renderPushOptInSheet() : nothing}
      ${this.activeSheet === 'review-bonus' ? this._renderReviewBonusSheet() : nothing}
      ${this.masterCardOpen && this.activeSheet !== 'visit-details' && this.selectedMaster
        ? html`
            <div
              class="home-sheet-backdrop ${this.masterCardClosing ? 'is-closing' : ''}"
              @click=${this._closeMasterCard}
            >
              <div
                class="master-spotlight-card ${this.masterCardClosing ? 'is-closing' : ''}"
                @click=${(e) => e.stopPropagation()}
              >
                <video
                  class="master-spotlight-video"
                  src=${this.selectedMaster.videoUrl || '/assets/hero-flower.mp4'}
                  autoplay
                  loop
                  muted
                  .muted=${true}
                  playsinline
                  webkit-playsinline
                ></video>
                <div class="master-spotlight-veil"></div>
                <button
                  type="button"
                  class="master-spotlight-close"
                  @click=${this._closeMasterCard}
                >
                  закрыть
                </button>
                <div class="master-spotlight-info">
                  <div class="master-spotlight-name">${this.selectedMaster.name}</div>
                  <div class="master-spotlight-exp">${this.selectedMaster.experience}</div>
                </div>
              </div>
            </div>
          `
        : nothing}

      ${this.activeSheet === 'rider'
        ? html`
            <istina-rider-flow
              .steps=${this.studioConfig?.riderTemplate}
              .answers=${this._riderInitialAnswers}
              .fontScale=${this.studioConfig?.riderFontScale ?? 100}
              @istina:rider-close=${this._closeSheet}
              @istina:rider-saved=${(event) => {
                const savedAnswers = event?.detail?.answers || {};
                this.dashboardData = {
                  ...(this.dashboardData || {}),
                  rider: {
                    ...(this.dashboardData?.rider || {}),
                    answers: savedAnswers,
                  },
                };
                this._closeSheet();
                this._showToast('райдер сохранён');
              }}
            ></istina-rider-flow>
          `
        : nothing}

      ${this._showDevTools
        ? html`
            <div class="home-dev-toggles" role="toolbar" aria-label="dev-инструменты">
              <button
                type="button"
                class="dev-preview-btn"
                @click=${() => {
                  this._pushInboxDemoNotification();
                }}
              >
                тест уведомл.
              </button>
            </div>
          `
        : nothing}
    `;
  }
}

customElements.define('istina-home', IstinaHome);
