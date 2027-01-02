/*
  Компонент первого входа и знакомства Istina-Spa (Lit + JS, светлый DOM).

  Реализует 6 экранов секции Figma 33:462 + загрузку с логотипом 33:470 поверх
  видео hero-flower.mp4:
  loading -> login (22:40) -> intro (33:375) -> height (29:48) ->
  weight (30:173) -> name (33:397) -> farewell (30:229).
*/
import { LitElement, html, svg, nothing } from 'lit';
import {
  DEFAULT_HEIGHT_CM,
  DEFAULT_WEIGHT_KG,
  IDLE_HINT_DELAY_MS,
  clampHeight,
  clampWeight,
  formatPersonalGreeting,
  getFarewellSizeTier,
  getTimeOfDayGreeting,
  parseBirthDayMonth,
} from './core/greeting.js';
import { triggerStepHaptic } from './core/haptics.js';
import { HeroVideoCanvasPlayer } from './core/hero-video-decoder.js';
import './home-screen.js';
import './aura-wave-fx.js';

const STAGES = ['loading', 'login', 'claim', 'intro', 'birth', 'height', 'weight', 'name', 'farewell', 'returning', 'home'];

const LOGO_GLYPHS = Object.freeze([
  {
    delay: '0ms',
    d: 'M16.7 38.25L21.6 37.85V6.24995L9.8 37.95L13.9 38.25V38.95H0V38.25C0 38.25 2.3 38.2 2.95 38C4.1 37.7 4.5 37 4.65 36.05C4.8 35.4 4.8 34.2 4.8 33.25V9.64995C4.8 8.69995 4.8 7.49995 4.65 6.84995C4.5 5.89995 4.1 5.19995 2.95 4.89995C2.3 4.69995 0 4.64995 0 4.64995V3.94995H13.9V4.64995L9 5.04995V37.75L21.2 4.99995L16.7 4.64995V3.94995H30.65V4.64995C30.65 4.64995 28.35 4.69995 27.7 4.89995C26.5 5.19995 26.15 5.89995 26 6.84995C25.85 7.49995 25.85 8.69995 25.8 9.64995V33.25C25.85 34.2 25.85 35.4 26 36.05C26.15 37 26.5 37.7 27.7 38C28.35 38.2 30.65 38.25 30.65 38.25V38.95H16.7V38.25Z',
  },
  {
    delay: '160ms',
    d: 'M55.6406 0V13.2H54.9406C52.1906 8.25 47.9406 5.6 42.7406 5.6C26.9906 5.6 33.1406 37.15 50.1406 37.15C53.3906 37.15 56.2406 34.45 56.2406 28.65C56.2406 23 52.4406 15.35 52.4406 15.35L53.1406 15C54.6906 18.2 57.0406 24.05 57.0406 28.6C57.0406 36.3 52.2906 39.5 46.7406 39.5C35.1406 39.5 31.1406 27.2 31.1406 21.35C31.1406 9.1 38.4406 3.1 46.8406 3.1C51.3906 3.1 54.3406 5.8 54.3406 5.8L54.9406 0H55.6406Z',
  },
  {
    delay: '320ms',
    d: 'M94.5698 4.59995C90.4198 4.59995 86.6198 17.05 85.2198 21.6C82.8698 29.75 79.4198 38.95 79.4198 38.95H74.9698C78.4198 29.35 88.0198 4.59995 81.5698 4.59995C77.0198 4.59995 72.9698 19.35 71.9698 22.4L72.0698 22C69.7698 30.1 66.5198 39 66.5198 39L62.0198 38.95C62.8198 36.7 63.9698 33.65 65.1198 30.25L55.5198 8.09995C54.5198 5.04995 56.9698 3.94995 59.6698 3.94995H68.9198C73.2698 3.94995 74.3698 7.14995 74.3698 10.75C74.3698 11.5 74.2698 12.45 74.0698 13.55C75.3698 9.84995 78.1698 3.69995 81.7698 3.69995C86.7698 3.69995 87.3698 7.54995 87.3698 11.15C87.3698 11.75 87.2698 12.45 87.1698 13.3C88.5198 9.59995 91.3198 3.69995 94.8198 3.69995C99.8698 3.69995 100.72 7.69995 100.72 11.3C100.72 11.8 100.67 12.4 100.57 13L109.72 34.3C111.07 37.5499 109.27 39.05 105.82 39L95.9698 38.95C91.7698 38.95 89.1198 36.45 90.5698 32C93.7198 22.4 100.92 4.59995 94.5698 4.59995ZM65.5198 29.1C69.1698 18.2 72.7698 4.74995 66.9198 4.74995H59.6198C56.9698 4.74995 55.1698 5.79995 56.5698 8.54995L65.5198 29.1ZM100.32 14.5C99.6698 17.95 98.1698 22.3 97.0198 26C93.6698 36.5 92.0698 37.9 97.8698 38.15L105.87 38.2C107.27 38.2 108.52 38 109.07 37.25C109.57 36.55 109.42 35.55 108.67 33.9L100.32 14.5Z',
  },
  {
    delay: '480ms',
    d: 'M125.636 38.25L130.536 37.85V6.24995L118.736 37.95L122.836 38.25V38.95H108.936V38.25C108.936 38.25 111.236 38.2 111.886 38C113.036 37.7 113.436 37 113.586 36.05C113.736 35.4 113.736 34.2 113.736 33.25V9.64995C113.736 8.69995 113.736 7.49995 113.586 6.84995C113.436 5.89995 113.036 5.19995 111.886 4.89995C111.236 4.69995 108.936 4.64995 108.936 4.64995V3.94995H122.836V4.64995L117.936 5.04995V37.75L130.136 4.99995L125.636 4.64995V3.94995H140.436V4.64995L134.736 5.09995V20.5H148.136V5.04995L143.236 4.64995V3.94995H157.186V4.64995C157.186 4.64995 154.886 4.69995 154.236 4.89995C153.036 5.19995 152.686 5.89995 152.536 6.84995C152.386 7.49995 152.386 9.19995 152.336 10.5V33.25C152.386 34.2 152.386 35.4 152.536 36.05C152.686 37 153.036 37.7 154.236 38C154.886 38.2 157.186 38.25 157.186 38.25V38.95H143.236V38.25L148.136 37.85V21.3H134.736V37.8L140.436 38.25V38.95H125.636V38.25Z',
  },
  {
    delay: '640ms',
    d: 'M186.353 38.25L190.553 37.9L183.453 18.9L168.353 27.65L163.403 37.8L174.103 38.25V38.95H156.703V38.25C156.703 38.25 159.403 38.15 160.353 37.85C161.453 37.5 162.303 36.9 163.103 35.85C163.903 34.75 165.153 32.45 165.303 32.2L167.753 27.05L175.403 11.3C175.853 10.4 176.703 8.49995 177.253 7.04995C177.553 6.19995 177.403 5.04995 175.703 4.94995C175.003 4.94995 167.503 4.64995 167.503 4.64995V3.94995H182.353L192.853 32C193.753 34.35 194.953 37.4 197.753 37.95C198.903 38.2 200.703 38.25 200.703 38.25V38.95H186.353V38.25ZM168.953 26.35L183.153 18.15L178.703 6.29995L168.953 26.35Z',
  },
]);

export class IstinaApp extends LitElement {
  static properties = {
    stage: { type: String },
    leaving: { type: Boolean },
    birthDay: { type: String },
    birthMonth: { type: String },
    birthShake: { type: Boolean },
    heightCm: { type: Number },
    weightKg: { type: Number },
    guestName: { type: String },
    nameShake: { type: Boolean },
    nameError: { type: String },
    hintNext: { type: Boolean },
    metricTick: { type: Boolean },
    authLoading: { type: Boolean },
    authError: { type: String },
    topNotice: { type: String },
    topNoticeKey: { type: Number },
    notifications: { type: Array },
    notifBannerVisible: { type: Boolean },
    notifBannerLeaving: { type: Boolean },
    notifCountSwap: { type: Number },
    notifDrawerOpen: { type: Boolean },
    notifDrawerClosing: { type: Boolean },
    notifDrawerWaveClearing: { type: Boolean },
    waveActive: { type: Boolean },
    waveDirection: { type: String },
    homeMorphActive: { type: Boolean },
    claimType: { type: String },
    claimToken: { type: String },
    claimPreview: { type: Object },
    claimStep: { type: Number },
    claimStepLeaving: { type: Boolean },
    claimStepAnimKey: { type: Number },
    claimBusy: { type: Boolean },
    claimError: { type: String },
    claimSuccess: { type: Boolean },
    heroVideoMode: { type: String },
  };

  constructor() {
    super();
    this.stage = 'loading';
    this.leaving = false;
    this.birthDay = '';
    this.birthMonth = '';
    this.birthShake = false;
    this.heightCm = DEFAULT_HEIGHT_CM;
    this.weightKg = DEFAULT_WEIGHT_KG;
    this.guestName = '';
    this.nameShake = false;
    this.nameError = '';
    this.hintNext = false;
    this.metricTick = false;
    this.authLoading = false;
    this.authError = '';
    this.topNotice = '';
    this.heroVideoMode = this._isIosStandalonePwa()
      ? HeroVideoCanvasPlayer.isSupported()
        ? 'canvas'
        : 'webp'
      : 'video';
    this.topNoticeKey = 0;
    this.notifications = [];
    this.notifBannerVisible = false;
    this.notifBannerLeaving = false;
    this.notifCountSwap = 0;
    this.notifDrawerOpen = false;
    this.notifDrawerClosing = false;
    this.notifDrawerWaveClearing = false;
    this._pendingReadNotifications = null;
    this.waveActive = false;
    this.waveDirection = 'down';
    this.homeMorphActive = false;
    this.claimType = '';
    this.claimToken = '';
    this.claimPreview = null;
    this.claimStep = 0;
    this.claimStepLeaving = false;
    this.claimStepAnimKey = 0;
    this.claimBusy = false;
    this._claimStepTimer = null;
    this.claimError = '';
    this.claimSuccess = false;
    this._homeMorphTimer = null;
    this._notificationsLoaded = false;
    this._bannerLeaveTimer = null;
    this._metricsSaveTimer = null;
    this._authenticatedClient = null;
    try {
      const saved = JSON.parse(window.localStorage.getItem('istina_body_metrics') || 'null');
      if (saved && Number.isFinite(Number(saved.heightCm))) {
        this.heightCm = clampHeight(saved.heightCm);
      }
      if (saved && Number.isFinite(Number(saved.weightKg))) {
        this.weightKg = clampWeight(saved.weightKg);
      }
    } catch {
      // ignore storage errors
    }
    this._noticeTimer = null;
    this._bannerHideTimer = null;
    this._waveTimer = null;
    this._notifCloseTimer = null;
    this._idleTimer = null;
    this._stageTimer = null;
    this._holdTimer = null;
    this._holdInterval = null;
    this._readyToEnter = false;
    this._greeting = getTimeOfDayGreeting();
    this._isLocalhost =
      typeof window !== 'undefined' &&
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
  }

  _getUnreadNotifications() {
    return (this.notifications || []).filter((n) => !n.isRead);
  }

  _triggerAuraWave(direction = 'down') {
    clearTimeout(this._waveTimer);
    this.waveActive = false;
    this.waveDirection = direction;
    this.topNoticeKey += 1;
    requestAnimationFrame(() => {
      this.waveActive = true;
    });
    this._waveTimer = setTimeout(() => {
      this.waveActive = false;
    }, 2800);
  }

  _hasSeenNotifWave() {
    try {
      return window.localStorage.getItem('istina_notif_wave_shown') === '1';
    } catch {
      return false;
    }
  }

  _setSeenNotifWave(seen) {
    try {
      if (seen) window.localStorage.setItem('istina_notif_wave_shown', '1');
      else window.localStorage.removeItem('istina_notif_wave_shown');
    } catch {
      // ignore storage errors
    }
  }

  async _loadNotificationsFromDb() {
    if (this._notificationsLoaded) return;
    this._notificationsLoaded = true;
    try {
      const resp = await fetch('/api/client/notifications', { credentials: 'include' });
      if (!resp.ok) return;
      const data = await resp.json();
      if (Array.isArray(data.notifications)) {
        this.notifications = data.notifications;
        if (data.unreadCount > 0) {
          this._showNotifBannerTemporarily();
          // Волну показываем только один раз при первом получении; при обновлении страницы — уже без волны
          if (!this._hasSeenNotifWave()) {
            this._setSeenNotifWave(true);
            this._triggerAuraWave('down');
          }
        } else {
          this._setSeenNotifWave(false);
        }
      }
    } catch {
      // Сервер недоступен — остаёмся в локальном режиме
    }
  }

  _showNotifBannerTemporarily() {
    clearTimeout(this._bannerHideTimer);
    clearTimeout(this._bannerLeaveTimer);
    this.notifBannerLeaving = false;
    this.notifBannerVisible = true;
    // Показываем текст «у вас N уведомлений» 12 секунд, затем мягко через блюр возвращаем логотип ИСТИНА
    this._bannerHideTimer = setTimeout(() => {
      this.notifBannerLeaving = true;
      this._bannerLeaveTimer = setTimeout(() => {
        this.notifBannerVisible = false;
        this.notifBannerLeaving = false;
      }, 420);
    }, 12000);
  }

  _openNotifDrawer() {
    if (!this._getUnreadNotifications().length) return;
    this.notifDrawerClosing = false;
    this.notifDrawerWaveClearing = false;
    this.notifDrawerOpen = true;
  }

  _handleQuickToast(event) {
    const text = String(event?.detail?.text || '').trim();
    if (!text) return;
    clearTimeout(this._noticeTimer);
    this.topNotice = text;
    this._noticeTimer = setTimeout(() => {
      this.topNotice = '';
    }, 2200);
  }

  _handleMetricsUpdate(event) {
    const nextH = clampHeight(event?.detail?.heightCm ?? this.heightCm);
    const nextW = clampWeight(event?.detail?.weightKg ?? this.weightKg);
    this.heightCm = nextH;
    this.weightKg = nextW;
    try {
      window.localStorage.setItem('istina_body_metrics', JSON.stringify({ heightCm: nextH, weightKg: nextW }));
    } catch {
      // ignore storage errors
    }
    clearTimeout(this._metricsSaveTimer);
    this._metricsSaveTimer = setTimeout(() => {
      fetch('/api/client/onboarding', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          heightCm: nextH,
          weightKg: nextW,
          name: this.guestName || undefined,
        }),
      }).catch(() => {});
    }, 450);
  }

  _formatNotifWord(count) {
    const mod10 = count % 10;
    const mod100 = count % 100;
    if (mod10 === 1 && mod100 !== 11) return 'уведомление';
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'уведомления';
    return 'уведомлений';
  }

  async _handleTopNotify(event) {
    const title = String(event?.detail?.title || event?.detail?.text || '').trim();
    if (!title) return;
    const body = String(event?.detail?.body || 'студия «истина» отправила вам сообщение').trim();
    const nowTime = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' }).format(new Date());
    const hadUnreadBefore = this._getUnreadNotifications().length > 0;
    const tempItem = {
      id: Date.now() + Math.random(),
      title,
      body,
      time: nowTime,
      isRead: false,
    };
    this.notifications = [tempItem, ...(this.notifications || [])].slice(0, 40);
    this.notifCountSwap += 1;
    this._showNotifBannerTemporarily();

    // Волна только на первое уведомление; если уже есть непрочитанные — просто плавная смена текста через блюр
    if (!hadUnreadBefore && !this._hasSeenNotifWave()) {
      this._setSeenNotifWave(true);
      this._triggerAuraWave('down');
    }

    try {
      const resp = await fetch('/api/client/notifications', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title, body }),
      });
      if (resp.ok) {
        const data = await resp.json();
        if (Array.isArray(data.notifications)) {
          this.notifications = data.notifications;
        }
      }
    } catch {
      // Если бэкенд не отвечает, оставляем локальное уведомление
    }
  }

  _closeNotifDrawer() {
    if (!this.notifDrawerOpen || this.notifDrawerClosing || this.notifDrawerWaveClearing) return;
    this.notifDrawerClosing = true;
    clearTimeout(this._notifCloseTimer);
    this._notifCloseTimer = setTimeout(() => {
      this.notifDrawerOpen = false;
      this.notifDrawerClosing = false;
    }, 450);
  }

  _finishWaveClearNotifications() {
    if (!this.notifDrawerWaveClearing && !this.notifDrawerOpen) return;
    clearTimeout(this._notifCloseTimer);
    if (Array.isArray(this._pendingReadNotifications)) {
      this.notifications = this._pendingReadNotifications;
      this._pendingReadNotifications = null;
    } else {
      this.notifications = (this.notifications || []).map((n) => ({ ...n, isRead: true }));
    }
    this.notifDrawerOpen = false;
    this.notifDrawerClosing = false;
    this.notifDrawerWaveClearing = false;
    this._setSeenNotifWave(false);
  }

  async _markAllNotificationsRead() {
    if (this.notifDrawerWaveClearing) return;
    clearTimeout(this._bannerHideTimer);
    clearTimeout(this._bannerLeaveTimer);
    clearTimeout(this._notifCloseTimer);
    this.notifBannerVisible = false;
    this.notifBannerLeaving = false;
    this._pendingReadNotifications = null;

    if (this.notifDrawerOpen) {
      // Шторка остаётся на месте и стирается фронтом обратной волны снизу вверх
      this.notifDrawerClosing = false;
      this.notifDrawerWaveClearing = true;
      this._notifCloseTimer = setTimeout(() => {
        this._finishWaveClearNotifications();
      }, 1900);
    } else {
      this.notifications = (this.notifications || []).map((n) => ({ ...n, isRead: true }));
      this._setSeenNotifWave(false);
    }

    // При прочтении — волна идёт в обратную сторону (снизу вверх) и стирает шторку за собой
    this._triggerAuraWave('up');

    try {
      const resp = await fetch('/api/client/notifications/read', {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (resp.ok) {
        const data = await resp.json();
        if (Array.isArray(data.notifications)) {
          if (this.notifDrawerWaveClearing) {
            this._pendingReadNotifications = data.notifications;
          } else {
            this.notifications = data.notifications;
          }
        }
      }
    } catch {
      // Локально пометится прочитанным по завершении волны
    }
  }

  createRenderRoot() {
    return this;
  }

  _applyAuthenticatedClient(client) {
    if (!client) return;
    this._authenticatedClient = client;
    if (client.fullName) this.guestName = client.fullName;
    const h = client.heightCm ?? client.metadata?.heightCm;
    const w = client.weightKg ?? client.metadata?.weightKg;
    if (h) this.heightCm = clampHeight(h);
    if (w) this.weightKg = clampWeight(w);
    const rawBirth = String(client.birthDate || '').trim();
    if (rawBirth) {
      const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(rawBirth);
      const dmMatch = /^(\d{2})\.(\d{2})/.exec(rawBirth);
      if (isoMatch) {
        this.birthMonth = isoMatch[2];
        this.birthDay = isoMatch[3];
      } else if (dmMatch) {
        this.birthDay = dmMatch[1];
        this.birthMonth = dmMatch[2];
      }
    }
  }

  _savePendingClaim(type, token) {
    try {
      window.sessionStorage.setItem('istina_pending_claim', JSON.stringify({ type, token }));
    } catch {
      // ignore storage errors
    }
  }

  _clearPendingClaim() {
    try {
      window.sessionStorage.removeItem('istina_pending_claim');
    } catch {
      // ignore storage errors
    }
  }

  _goToClaimStep(nextStep) {
    if (this.claimStepLeaving || nextStep === this.claimStep) return;
    triggerStepHaptic();
    clearTimeout(this._claimStepTimer);
    this.claimStepLeaving = true;
    this._claimStepTimer = setTimeout(() => {
      this.claimStep = nextStep;
      this.claimStepAnimKey += 1;
      this.claimStepLeaving = false;
    }, 280);
  }

  async _initClaimFlow(type, token) {
    clearTimeout(this._claimStepTimer);
    this.claimType = type;
    this.claimToken = token;
    this.claimStep = 0;
    this.claimStepLeaving = false;
    this.claimStepAnimKey = 0;
    this.claimError = '';
    this.claimSuccess = false;
    this.claimPreview = null;
    this.claimBusy = true;
    let shouldAutoClaim = false;
    try {
      const saved = JSON.parse(window.sessionStorage.getItem('istina_pending_claim') || 'null');
      if (saved?.token === token && saved?.type === type && saved?.autoClaim) {
        shouldAutoClaim = true;
      }
    } catch {
      // ignore
    }
    this._savePendingClaim(type, token);
    this.stage = 'claim';

    try {
      const [meRes, prevRes] = await Promise.all([
        fetch('/api/client/me', { credentials: 'include' }).catch(() => null),
        fetch(`/api/public/claim-preview?type=${encodeURIComponent(type)}&token=${encodeURIComponent(token)}`).catch(
          () => null,
        ),
      ]);
      if (meRes && meRes.ok) {
        const meData = await meRes.json().catch(() => null);
        if (meData?.client) this._applyAuthenticatedClient(meData.client);
      }
      if (prevRes && prevRes.ok) {
        this.claimPreview = await prevRes.json().catch(() => null);
      } else {
        const errData = prevRes ? await prevRes.json().catch(() => ({})) : {};
        this.claimError = errData.error || 'ссылка активации не найдена или устарела';
      }
    } catch {
      this.claimError = 'нет связи с сервером, попробуйте обновить страницу';
    } finally {
      this.claimBusy = false;
    }

    if (shouldAutoClaim && this._authenticatedClient && this.claimPreview && !this.claimPreview.claimed) {
      await this._handleConfirmClaim();
    }
  }

  async _handleConfirmClaim() {
    if (this.claimBusy) return;
    if (!this._authenticatedClient) {
      const returnTo = `/claim?type=${encodeURIComponent(this.claimType)}&token=${encodeURIComponent(this.claimToken)}`;
      await this._handleYandexLogin(returnTo);
      return;
    }
    this.claimBusy = true;
    this.claimError = '';
    try {
      const res = await fetch('/api/client/claim', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ type: this.claimType, token: this.claimToken }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        this.claimError = data.error || 'не удалось активировать ссылку';
        return;
      }
      this._clearPendingClaim();
      this.claimSuccess = true;
      try {
        window.history.replaceState({}, '', '/');
      } catch {
        // ignore history errors
      }
      this._stageTimer = setTimeout(() => {
        if (this.stage === 'claim') this._goToStage('home');
      }, 1700);
    } catch {
      this.claimError = 'нет связи с сервером, попробуйте ещё раз';
    } finally {
      this.claimBusy = false;
    }
  }

  connectedCallback() {
    super.connectedCallback();
    const params = new URLSearchParams(window.location.search);
    if (window.location.pathname === '/claim') {
      const claimType = params.get('type') || 'certificate';
      const claimToken = params.get('token') || '';
      if (claimToken) {
        this._initClaimFlow(claimType, claimToken);
        return;
      }
    }

    const nextParam = params.get('next');
    if (nextParam && nextParam.startsWith('/claim?')) {
      try {
        const nextUrl = new URL(nextParam, window.location.origin);
        const t = nextUrl.searchParams.get('type');
        const tok = nextUrl.searchParams.get('token');
        if (t && tok) this._savePendingClaim(t, tok);
      } catch {
        // ignore invalid next param
      }
    }

    const authErrorParam = params.get('authError');
    if (authErrorParam) {
      this.authError = authErrorParam;
    }

    const initial = params.get('stage');
    if (initial && STAGES.includes(initial)) {
      this.stage = initial;
      if (initial === 'intro' || initial === 'returning') {
        fetch('/api/client/me', { credentials: 'include' })
          .then((res) => (res.ok ? res.json() : null))
          .then((data) => {
            if (data?.client) this._applyAuthenticatedClient(data.client);
          })
          .catch(() => {});
        try {
          window.history.replaceState({}, '', '/');
        } catch {
          // ignore history errors
        }
      }
      if (initial === 'intro') {
        this._stageTimer = setTimeout(() => {
          if (this.stage === 'intro') this._goToStage('birth');
        }, 1850);
      } else if (initial === 'returning') {
        this._stageTimer = setTimeout(() => {
          if (this.stage === 'returning') this._goToStage('home');
        }, 1900);
      } else if (initial === 'farewell') {
        this._stageTimer = setTimeout(() => {
          if (this.stage === 'farewell') this._goToStage('home');
        }, 2100);
      }
      return;
    }

    // Параллельно с анимацией логотипа проверяем, авторизован ли гость,
    // и дожидаемся ответа /api/client/me вместе с минимальной задержкой сплеша (без гонки на медленной сети).
    const mePromise = new Promise((resolve) => {
      const netTimeout = setTimeout(() => resolve(null), 6000);
      fetch('/api/client/me', { credentials: 'include' })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          clearTimeout(netTimeout);
          if (data?.client) this._applyAuthenticatedClient(data.client);
          resolve(data?.client || null);
        })
        .catch(() => {
          clearTimeout(netTimeout);
          resolve(null);
        });
    });

    const minSplashDelay = new Promise((resolve) => {
      this._stageTimer = setTimeout(resolve, 3350);
    });

    Promise.all([minSplashDelay, mePromise]).then(() => {
      if (this.stage === 'loading') {
        if (this._authenticatedClient) {
          const done = Boolean(
            this._authenticatedClient.onboardingCompleted ||
              this._authenticatedClient.metadata?.onboardingCompletedAt,
          );
          this._goToStage(done ? 'returning' : 'intro');
        } else {
          this.stage = 'login';
        }
      }
    });
  }

  _isIosStandalonePwa() {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
    const isStandalone =
      navigator.standalone === true ||
      window.matchMedia?.('(display-mode: standalone)')?.matches === true ||
      window.matchMedia?.('(display-mode: fullscreen)')?.matches === true;
    if (!isStandalone) return false;
    const ua = navigator.userAgent || '';
    const isIos =
      /iPhone|iPad|iPod/i.test(ua) ||
      (navigator.platform === 'MacIntel' && Number(navigator.maxTouchPoints) > 1);
    return isIos;
  }

  _activateHeroFallback() {
    if (this.heroVideoMode === 'video' && HeroVideoCanvasPlayer.isSupported()) {
      this.heroVideoMode = 'canvas';
      return;
    }
    this.heroVideoMode = 'webp';
  }

  _startHeroCanvasPlayer() {
    if (this.heroVideoMode !== 'canvas' || this._heroCanvasPlayer) return;
    const canvas = this.querySelector('canvas.hero-video');
    if (!canvas) return;
    this._heroCanvasPlayer = new HeroVideoCanvasPlayer(canvas, '/assets/hero-flower.mp4?v=loop', {
      onFallback: () => {
        this._heroCanvasPlayer = null;
        if (this.isConnected) {
          this.heroVideoMode = 'webp';
        }
      },
    });
    this._heroCanvasPlayer.start();
  }

  firstUpdated() {
    if (this.heroVideoMode === 'canvas') {
      this._startHeroCanvasPlayer();
      return;
    }
    if (this.heroVideoMode === 'webp') return;
    const video = this.querySelector('video.hero-video');
    if (video) {
      this._prepareHeroVideoElement(video);
      this._ensureHeroVideoPlaying();
      // Если iOS/Safari (например, режим энергосбережения) держит FigFilePlayer на паузе,
      // переключаемся на аппаратный WebCodecs VideoDecoder (или WebP)
      this._videoFallbackTimer = setTimeout(() => {
        const el = this.querySelector('video.hero-video');
        if (!el || this.heroVideoMode !== 'video') return;
        if (el.readyState < 2 || (el.paused && el.currentTime < 0.05)) {
          this._activateHeroFallback();
        }
      }, 1200);
    }
    this._onWindowLoadVideo = () => {
      this._ensureHeroVideoPlaying();
    };
    this._onVisibilityResume = () => {
      if (document.visibilityState === 'visible') {
        this._ensureHeroVideoPlaying();
        clearTimeout(this._videoResumeTimer);
        this._videoResumeTimer = setTimeout(() => this._ensureHeroVideoPlaying(), 260);
      }
    };
    this._onUserUnlockVideo = () => {
      this._ensureHeroVideoPlaying();
    };
    window.addEventListener('load', this._onWindowLoadVideo, { once: true });
    document.addEventListener('visibilitychange', this._onVisibilityResume);
    window.addEventListener('pageshow', this._onVisibilityResume);
    window.addEventListener('focus', this._onVisibilityResume);
    window.addEventListener('touchend', this._onUserUnlockVideo, { passive: true, capture: true });
    window.addEventListener('click', this._onUserUnlockVideo, { passive: true, capture: true });
  }

  _prepareHeroVideoElement(video) {
    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
    video.autoplay = true;
    video.loop = true;
    video.disableRemotePlayback = true;
    video.setAttribute('muted', '');
    video.setAttribute('playsinline', '');
    video.setAttribute('webkit-playsinline', '');
  }

  _removeVideoUnlockListeners() {
    if (!this._onUserUnlockVideo) return;
    window.removeEventListener('touchend', this._onUserUnlockVideo, true);
    window.removeEventListener('click', this._onUserUnlockVideo, true);
  }

  _ensureHeroVideoPlaying() {
    if (this.heroVideoMode !== 'video') return;
    const video = this.querySelector('video.hero-video');
    if (!video) return;
    this._prepareHeroVideoElement(video);
    if (!video.paused && video.currentTime > 0.05 && video.readyState >= 3) return;
    const p = video.play();
    if (p && typeof p.catch === 'function') {
      p.catch((err) => {
        if (err && err.name === 'NotAllowedError') {
          this._activateHeroFallback();
        }
      });
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this._clearAllTimers();
    clearInterval(this._holdInterval);
    this._holdInterval = null;
    clearTimeout(this._videoResumeTimer);
    clearTimeout(this._videoFallbackTimer);
    if (this._heroCanvasPlayer) {
      this._heroCanvasPlayer.destroy();
      this._heroCanvasPlayer = null;
    }
    if (this._onWindowLoadVideo) {
      window.removeEventListener('load', this._onWindowLoadVideo);
    }
    if (this._onVisibilityResume) {
      document.removeEventListener('visibilitychange', this._onVisibilityResume);
      window.removeEventListener('pageshow', this._onVisibilityResume);
      window.removeEventListener('focus', this._onVisibilityResume);
    }
    this._removeVideoUnlockListeners();
  }

  updated(changed) {
    super.updated(changed);
    if (changed.has('heroVideoMode') && this.heroVideoMode === 'canvas') {
      this._startHeroCanvasPlayer();
    }
    if (changed.has('stage')) {
      this._ensureHeroVideoPlaying();
      if (this.stage === 'home') {
        this._loadNotificationsFromDb();
      }
    }
  }

  _clearAllTimers() {
    clearTimeout(this._idleTimer);
    clearTimeout(this._stageTimer);
    clearTimeout(this._bannerHideTimer);
    clearTimeout(this._bannerLeaveTimer);
    clearTimeout(this._waveTimer);
    clearTimeout(this._noticeTimer);
    clearTimeout(this._notifCloseTimer);
    clearTimeout(this._homeMorphTimer);
    clearTimeout(this._metricsSaveTimer);
    clearTimeout(this._claimStepTimer);
    this._stopHold();
  }

  _clearIdleHint() {
    clearTimeout(this._idleTimer);
    this.hintNext = false;
  }

  _armIdleHint() {
    // Если кнопка «далее» уже моргает, повторная правка значения не должна её выключать.
    if (this.hintNext) return;
    clearTimeout(this._idleTimer);
    this._idleTimer = setTimeout(() => {
      if (this.stage === 'height' || this.stage === 'weight') {
        this.hintNext = true;
      }
    }, IDLE_HINT_DELAY_MS);
  }

  _goToStage(nextStage) {
    this._clearIdleHint();
    this._stopHold();
    clearTimeout(this._stageTimer);
    this._readyToEnter = false;
    this.authError = '';

    if (nextStage === 'loading') {
      this.leaving = false;
      this.stage = 'loading';
      this._stageTimer = setTimeout(() => {
        if (this.stage === 'loading') {
          if (this._authenticatedClient) this._goToStage('returning');
          else this.stage = 'login';
        }
      }, 3350);
      return;
    }

    if (this.stage === 'loading') {
      this.stage = nextStage;
      if (nextStage === 'intro') {
        this._stageTimer = setTimeout(() => {
          if (this.stage === 'intro') this._goToStage('birth');
        }, 1850);
      } else if (nextStage === 'returning') {
        this._stageTimer = setTimeout(() => {
          if (this.stage === 'returning') this._goToStage('home');
        }, 1900);
      }
      return;
    }

    this.leaving = true;
    const fromFullGreeting = this.stage === 'farewell' || this.stage === 'returning';
    this._stageTimer = setTimeout(() => {
      this.leaving = false;
      if (nextStage === 'home' && fromFullGreeting) {
        clearTimeout(this._homeMorphTimer);
        this.homeMorphActive = true;
        this._homeMorphTimer = setTimeout(() => {
          this.homeMorphActive = false;
        }, 780);
      }
      this.stage = nextStage;

      if (nextStage === 'intro') {
        this._stageTimer = setTimeout(() => {
          if (this.stage === 'intro') this._goToStage('birth');
        }, 1850);
      } else if (nextStage === 'returning') {
        this._stageTimer = setTimeout(() => {
          if (this.stage === 'returning') this._goToStage('home');
        }, 1900);
      } else if (nextStage === 'farewell') {
        this._stageTimer = setTimeout(() => {
          if (this.stage === 'farewell') {
            this.nameError = '';
    const birth = parseBirthDayMonth(this.birthDay, this.birthMonth);
            this.dispatchEvent(
              new CustomEvent('istina:onboarding-complete', {
                bubbles: true,
                detail: {
                  birthDate: birth.valid ? birth.value : null,
                  heightCm: this.heightCm,
                  weightKg: this.weightKg,
                  name: this.guestName.trim(),
                },
              }),
            );
            this._goToStage('home');
          }
        }, 2800);
      }
    }, 430);
  }

  async _handleYandexLogin(returnTo = '/') {
    if (this.authLoading) return;
    this.authLoading = true;
    this.authError = '';
    const safeReturnTo = typeof returnTo === 'string' && returnTo.startsWith('/') ? returnTo : '/';

    try {
      const response = await fetch(`/api/auth/yandex/url?returnTo=${encodeURIComponent(safeReturnTo)}`);
      const data = await response.json().catch(() => ({}));
      if (response.ok && data?.url) {
        window.location.href = data.url;
        return;
      }
      this.authError = data?.error || 'Вход через Яндекс ID временно недоступен.';
    } catch {
      this.authError = 'Нет связи с сервером авторизации.';
    } finally {
      this.authLoading = false;
    }
  }

  _adjustMetric(kind, delta) {
    if (kind === 'height') {
      const next = clampHeight(this.heightCm + delta);
      if (next === this.heightCm) return;
      this.heightCm = next;
    } else {
      const next = clampWeight(this.weightKg + delta);
      if (next === this.weightKg) return;
      this.weightKg = next;
    }

    triggerStepHaptic();
    this.metricTick = true;
    setTimeout(() => {
      this.metricTick = false;
    }, 150);
    this._armIdleHint();
  }

  _startHold(kind, delta, event) {
    event.preventDefault();
    this._adjustMetric(kind, delta);
    this._stopHold();
    this._holdTimer = setTimeout(() => {
      this._holdInterval = setInterval(() => {
        this._adjustMetric(kind, delta);
      }, 95);
    }, 360);
  }

  _stopHold() {
    clearTimeout(this._holdTimer);
    clearInterval(this._holdInterval);
    this._holdTimer = null;
    this._holdInterval = null;
  }

  _submitBirth() {
    const parsed = parseBirthDayMonth(this.birthDay, this.birthMonth);
    if (!parsed.valid || parsed.empty) {
      triggerStepHaptic();
      this.birthShake = false;
      requestAnimationFrame(() => {
        this.birthShake = true;
        setTimeout(() => {
          this.birthShake = false;
        }, 560);
      });
      return;
    }
    this._goToStage('height');
  }

  async _submitName() {
    if (!this.guestName.trim()) {
      triggerStepHaptic();
      this.nameShake = false;
      requestAnimationFrame(() => {
        this.nameShake = true;
        const input = this.querySelector('.name-field-input');
        input?.focus();
        setTimeout(() => {
          this.nameShake = false;
        }, 560);
      });
      return;
    }

    this.nameError = '';
    const birth = parseBirthDayMonth(this.birthDay, this.birthMonth);
    // Сохраняем параметры онбординга в зашифрованную БД, если клиент вошёл через Яндекс ID.
    if (this._authenticatedClient) {
      try {
        const res = await fetch('/api/client/onboarding', {
          method: 'POST',
          credentials: 'include',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            name: this.guestName.trim(),
            birthDate: birth.valid ? birth.value : null,
            heightCm: this.heightCm,
            weightKg: this.weightKg,
          }),
        });
        if (!res.ok) {
          this.nameError = 'не удалось сохранить профиль, попробуйте ещё раз';
          return;
        }
      } catch {
        this.nameError = 'нет связи с сервером, попробуйте ещё раз';
        return;
      }
    }

    this._goToStage('farewell');
  }

  _renderYandexButton(label = 'Войти с Яндекс ID', returnTo = '/') {
    return html`
      <button
        type="button"
        class="yandex-id-btn"
        ?disabled=${this.authLoading}
        @click=${() => this._handleYandexLogin(returnTo)}
      >
        <span class="yandex-badge" aria-hidden="true">
          <svg width="11" height="15" viewBox="0 0 11 15" fill="none">
            <path
              d="M6.88 15H9.14V0.45H5.88C2.62 0.45 0.9 2.13 0.9 4.62C0.9 6.66 1.85 7.93 3.63 9.08L0.56 15H3.04L6.36 8.6L5.16 7.82C3.78 6.91 3.16 6.08 3.16 4.53C3.16 3.12 4.13 2.22 5.88 2.22H6.88V15Z"
              fill="#FFFFFF"
            />
          </svg>
        </span>
        <span>${this.authLoading ? 'Переходим в Яндекс ID' : label}</span>
      </button>
    `;
  }

  _renderClaimStage(leaveClass) {
    const returnTo = `/claim?type=${encodeURIComponent(this.claimType)}&token=${encodeURIComponent(this.claimToken)}`;
    const finishToHome = () => {
      this._clearPendingClaim();
      try {
        window.history.replaceState({}, '', '/');
      } catch {
        // ignore
      }
      this._goToStage(this._authenticatedClient ? 'home' : 'login');
    };

    if (this.claimBusy && !this.claimPreview && !this.claimError) {
      return html`
        <div class="stage-panel center-stage ${leaveClass}">
          <h1 class="stage-title">открываем<br />подарок</h1>
        </div>
      `;
    }

    if (this.claimSuccess) {
      const isSub = this.claimType === 'subscription';
      return html`
        <div class="stage-panel center-stage ${leaveClass}">
          <h1 class="stage-title">${isSub ? html`абонемент<br />добавлен` : html`сертификат<br />у вас`}</h1>
          <p class="login-subtitle">уже ждёт вас на главном экране кабинета</p>
        </div>
      `;
    }

    if (!this.claimPreview) {
      return html`
        <div class="stage-panel ${leaveClass}">
          <h1 class="stage-title question-title">ссылка не найдена</h1>
          <p class="login-subtitle">${this.claimError || 'проверьте ссылку или свяжитесь со студией'}</p>
          <div class="sheet-actions">
            <button type="button" class="btn-primary" @click=${finishToHome}>на главную</button>
          </div>
        </div>
      `;
    }

    if (this.claimPreview.claimed) {
      return html`
        <div class="stage-panel ${leaveClass}">
          <h1 class="stage-title question-title">уже активирован</h1>
          <p class="login-subtitle">
            ${this.claimType === 'subscription'
              ? 'этот абонемент уже привязан к аккаунту'
              : 'этот сертификат уже привязан к аккаунту'}
          </p>
          <div class="sheet-actions">
            <button type="button" class="btn-primary" @click=${finishToHome}>перейти в истину</button>
          </div>
        </div>
      `;
    }

    const co = this.claimPreview.onboarding || {};
    const isSub = this.claimPreview.type === 'subscription';
    const valueText = isSub
      ? `${this.claimPreview.totalVisits} визитов`
      : this.claimPreview.kind === 'service'
        ? `«${this.claimPreview.serviceTitle || 'ритуал истины'}»`
        : `${Number(this.claimPreview.amountRub || 0).toLocaleString('ru-RU')} ₽`;
    const cardKindLabel = isSub ? 'абонемент' : 'сертификат';

    const rawGreetingSub =
      co.greetingSubtitle || 'пространство восстановления, тишины и бережной заботы о себе';
    const greetingBody = rawGreetingSub.includes('{value}')
      ? rawGreetingSub.replaceAll('{value}', valueText)
      : `на ${valueText}, ${rawGreetingSub}`;

    const slides = isSub
      ? [
          {
            title: 'вам выдан\nабонемент',
            body: `на ${valueText}, после активации он появится на главном экране и в разделе абонементов`,
            isGreeting: true,
          },
        ]
      : [
          {
            title: co.greetingTitle || 'вам подарили\nсертификат в истину',
            body: greetingBody,
            isGreeting: true,
          },
          ...(Array.isArray(co.slides) ? co.slides : []).map((s) => ({
            title: s.title || '',
            body: String(s.body || '').replaceAll('{value}', valueText),
            isGreeting: false,
          })),
        ];

    const safeIdx = Math.max(0, Math.min(this.claimStep, slides.length - 1));
    const current = slides[safeIdx];
    const isLast = safeIdx >= slides.length - 1;
    const ctaLabel = isSub ? 'забрать абонемент' : co.ctaLabel || 'забрать сертификат';
    const animClass = this.claimStepLeaving
      ? 'is-leaving'
      : this.claimStepAnimKey % 2 === 0
        ? 'is-enter-a'
        : 'is-enter-b';

    return html`
      <div class="stage-panel claim-stage-panel ${leaveClass}">
        ${slides.length > 1
          ? html`
              <div class="claim-step-dots" aria-hidden="true">
                ${slides.map((_, idx) => html`<span class="claim-step-dot ${idx === safeIdx ? 'is-active' : ''}"></span>`)}
              </div>
            `
          : nothing}

        <div class="claim-slide-content ${animClass}">
          ${current.title
            ? html`
                <h1 class="stage-title claim-slide-title ${current.isGreeting ? 'login-title' : 'question-title'}">
                  ${String(current.title)
                    .split('\n')
                    .map((line, i) => (i > 0 ? html`<br />${line}` : line))}
                </h1>
              `
            : nothing}
          ${current.body ? html`<p class="login-subtitle claim-slide-body">${current.body}</p>` : nothing}
          ${this.claimError ? html`<p class="login-error">${this.claimError}</p>` : nothing}
        </div>

        <div class="sheet-actions claim-slide-actions">
          ${!isLast
            ? html`
                <button
                  type="button"
                  class="btn-primary"
                  ?disabled=${this.claimStepLeaving}
                  @click=${() => this._goToClaimStep(safeIdx + 1)}
                >
                  далее
                </button>
              `
            : this._authenticatedClient
              ? html`
                  <button
                    type="button"
                    class="btn-primary"
                    ?disabled=${this.claimBusy || this.claimStepLeaving}
                    @click=${this._handleConfirmClaim}
                  >
                    ${this.claimBusy ? 'активируем' : ctaLabel}
                  </button>
                `
              : html`
                  <button
                    type="button"
                    class="yandex-id-btn"
                    ?disabled=${this.authLoading}
                    @click=${() => {
                      try {
                        window.sessionStorage.setItem(
                          'istina_pending_claim',
                          JSON.stringify({ type: this.claimType, token: this.claimToken, autoClaim: true }),
                        );
                      } catch {
                        // ignore
                      }
                      this._handleYandexLogin(returnTo);
                    }}
                  >
                    <span class="yandex-badge" aria-hidden="true">
                      <svg width="11" height="15" viewBox="0 0 11 15" fill="none">
                        <path
                          d="M6.88 15H9.14V0.45H5.88C2.62 0.45 0.9 2.13 0.9 4.62C0.9 6.66 1.85 7.93 3.63 9.08L0.56 15H3.04L6.36 8.6L5.16 7.82C3.78 6.91 3.16 6.08 3.16 4.53C3.16 3.12 4.13 2.22 5.88 2.22H6.88V15Z"
                          fill="#FFFFFF"
                        />
                      </svg>
                    </span>
                    <span>${this.authLoading ? 'Переходим в Яндекс ID' : 'Войти с Яндекс ID и забрать'}</span>
                  </button>
                `}
          ${safeIdx > 0
            ? html`
                <button
                  type="button"
                  class="btn-secondary"
                  ?disabled=${this.claimStepLeaving}
                  @click=${() => this._goToClaimStep(safeIdx - 1)}
                >
                  назад
                </button>
              `
            : nothing}
        </div>
      </div>
    `;
  }

  _renderStageContent() {
    const leaveClass = this.leaving ? 'is-leaving' : '';

    if (this.stage === 'loading') {
      return nothing;
    }

    if (this.stage === 'claim') {
      return this._renderClaimStage(leaveClass);
    }

    if (this.stage === 'login') {
      return html`
        <div class="stage-panel ${leaveClass}">
          <h1 class="stage-title login-title">${this._greeting.text}</h1>
          <p class="login-subtitle">
            используйте свой аккаунт яндекса для быстрого и удобного входа
          </p>
          ${this.authError ? html`<p class="login-error">${this.authError}</p>` : nothing}
          ${this._renderYandexButton()}
        </div>
      `;
    }

    if (this.stage === 'intro') {
      return html`
        <div class="stage-panel center-stage ${leaveClass}">
          <h1 class="stage-title">давайте<br />знакомиться!</h1>
        </div>
      `;
    }

    if (this.stage === 'birth') {
      return html`
        <div class="stage-panel ${leaveClass}">
          <button
            type="button"
            class="flow-back-pill onboarding-back-pill"
            aria-label="назад"
            @click=${() => this._goToStage('name')}
          >
            ‹
          </button>
          <h1 class="stage-title question-title">укажите дату рождения</h1>
          <div class="birth-fields-row">
            <label class="name-field-wrap ${this.birthShake ? 'is-shake' : ''}">
              <span class="name-field-label">день</span>
              <input
                type="text"
                inputmode="numeric"
                maxlength="2"
                class="name-field-input birth-day-input"
                .value=${this.birthDay}
                @input=${(e) => {
                  const clean = e.target.value.replace(/\D+/g, '').slice(0, 2);
                  e.target.value = clean;
                  this.birthDay = clean;
                  if (clean.length === 2) {
                    this.querySelector('.birth-month-input')?.focus();
                  }
                }}
              />
            </label>
            <label class="name-field-wrap ${this.birthShake ? 'is-shake' : ''}">
              <span class="name-field-label">месяц</span>
              <input
                type="text"
                inputmode="numeric"
                maxlength="2"
                class="name-field-input birth-month-input"
                .value=${this.birthMonth}
                @input=${(e) => {
                  const clean = e.target.value.replace(/\D+/g, '').slice(0, 2);
                  e.target.value = clean;
                  this.birthMonth = clean;
                }}
                @keydown=${(e) => {
                  if (e.key === 'Enter') this._submitBirth();
                }}
              />
            </label>
          </div>
          <div class="sheet-actions">
            <button
              type="button"
              class="btn-primary"
              @click=${this._submitBirth}
            >
              далее
            </button>
            <button
              type="button"
              class="btn-secondary"
              @click=${() => {
                this.birthDay = '';
                this.birthMonth = '';
                this._goToStage('height');
              }}
            >
              пропустить
            </button>
          </div>
        </div>
      `;
    }

    if (this.stage === 'height') {
      return html`
        <div class="stage-panel ${leaveClass}">
          <button
            type="button"
            class="flow-back-pill onboarding-back-pill"
            aria-label="назад"
            @click=${() => this._goToStage('birth')}
          >
            ‹
          </button>
          <h1 class="stage-title question-title">какой у вас рост?</h1>
          <div class="metric-picker">
            <div class="metric-readout ${this.metricTick ? 'is-tick' : ''}">
              <span class="metric-value">${this.heightCm}</span>
              <span class="metric-unit">см</span>
            </div>
            <div class="stepper-pills">
              <button
                type="button"
                class="stepper-btn"
                aria-label="Уменьшить рост"
                @pointerdown=${(e) => this._startHold('height', -1, e)}
                @pointerup=${this._stopHold}
                @pointerleave=${this._stopHold}
                @pointercancel=${this._stopHold}
                @keydown=${(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    this._adjustMetric('height', -1);
                  }
                }}
              >
                -
              </button>
              <button
                type="button"
                class="stepper-btn"
                aria-label="Увеличить рост"
                @pointerdown=${(e) => this._startHold('height', 1, e)}
                @pointerup=${this._stopHold}
                @pointerleave=${this._stopHold}
                @pointercancel=${this._stopHold}
                @keydown=${(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    this._adjustMetric('height', 1);
                  }
                }}
              >
                +
              </button>
            </div>
          </div>
          <div class="sheet-actions">
            <button
              type="button"
              class="btn-primary ${this.hintNext ? 'is-hinting' : ''}"
              @click=${() => this._goToStage('weight')}
            >
              далее
            </button>
            <button
              type="button"
              class="btn-secondary"
              @click=${() => this._goToStage('weight')}
            >
              пропустить
            </button>
          </div>
        </div>
      `;
    }

    if (this.stage === 'weight') {
      return html`
        <div class="stage-panel ${leaveClass}">
          <button
            type="button"
            class="flow-back-pill onboarding-back-pill"
            aria-label="назад"
            @click=${() => this._goToStage('height')}
          >
            ‹
          </button>
          <h1 class="stage-title question-title">какой у вас вес?</h1>
          <div class="metric-picker">
            <div class="metric-readout ${this.metricTick ? 'is-tick' : ''}">
              <span class="metric-value">${this.weightKg}</span>
              <span class="metric-unit">кг</span>
            </div>
            <div class="stepper-pills">
              <button
                type="button"
                class="stepper-btn"
                aria-label="Уменьшить вес"
                @pointerdown=${(e) => this._startHold('weight', -1, e)}
                @pointerup=${this._stopHold}
                @pointerleave=${this._stopHold}
                @pointercancel=${this._stopHold}
                @keydown=${(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    this._adjustMetric('weight', -1);
                  }
                }}
              >
                -
              </button>
              <button
                type="button"
                class="stepper-btn"
                aria-label="Увеличить вес"
                @pointerdown=${(e) => this._startHold('weight', 1, e)}
                @pointerup=${this._stopHold}
                @pointerleave=${this._stopHold}
                @pointercancel=${this._stopHold}
                @keydown=${(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    this._adjustMetric('weight', 1);
                  }
                }}
              >
                +
              </button>
            </div>
          </div>
          <div class="sheet-actions">
            <button
              type="button"
              class="btn-primary ${this.hintNext ? 'is-hinting' : ''}"
              @click=${() => this._goToStage('name')}
            >
              далее
            </button>
            <button
              type="button"
              class="btn-secondary"
              @click=${() => this._goToStage('name')}
            >
              пропустить
            </button>
          </div>
        </div>
      `;
    }

    if (this.stage === 'name') {
      return html`
        <div class="stage-panel ${leaveClass}">
          <h1 class="stage-title question-title">как к вам обращаться?</h1>
          <label class="name-field-wrap ${this.nameShake ? 'is-shake' : ''}">
            <span class="name-field-label">имя</span>
            <input
              type="text"
              class="name-field-input"
              autocomplete="given-name"
              .value=${this.guestName}
              @input=${(e) => {
                this.guestName = e.target.value;
                if (this.nameError) this.nameError = '';
              }}
              @keydown=${(e) => {
                if (e.key === 'Enter') this._submitName();
              }}
            />
          </label>
          ${this.nameError ? html`<p class="login-error">${this.nameError}</p>` : nothing}
          <div class="sheet-actions">
            <button
              type="button"
              class="btn-primary"
              @click=${this._submitName}
            >
              далее
            </button>
          </div>
        </div>
      `;
    }

    if (this.stage === 'farewell') {
      const [line1, line2] = formatPersonalGreeting(this.guestName);
      const tier = getFarewellSizeTier(this.guestName);
      return html`
        <div class="stage-panel center-stage ${leaveClass}">
          <h1 class="stage-title farewell-title" data-size=${tier}>
            <span>${line1}</span>
            <span class="farewell-name">${line2}</span>
          </h1>
        </div>
      `;
    }

    if (this.stage === 'returning') {
      const cleanName = String(this.guestName || '').trim().toLowerCase();
      const greetLine = cleanName ? `${this._greeting.text},` : `${this._greeting.text}!`;
      const tier = getFarewellSizeTier(cleanName || this._greeting.text);
      return html`
        <div class="stage-panel center-stage returning-stage ${leaveClass}">
          <h1 class="stage-title farewell-title" data-size=${tier}>
            <span>${greetLine}</span>
            ${cleanName ? html`<span class="farewell-name">${cleanName}</span>` : nothing}
          </h1>
        </div>
      `;
    }

    return nothing;
  }

  _renderDevPreviewBar() {
    const showDev =
      this._isLocalhost && typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('dev') === '1';
    if (!showDev) return nothing;
    const labels = {
      loading: '0',
      login: '1 вход',
      intro: '2',
      birth: '3 др',
      height: '4 рост',
      weight: '5 вес',
      name: '6 имя',
      farewell: '7 привет',
      returning: '7б вход',
      home: '8 главная',
    };
    return html`
      <div class="dev-preview-bar" role="toolbar" aria-label="Переключение экранов для проверки">
        ${STAGES.map(
          (st) => html`
            <button
              type="button"
              class="dev-preview-btn"
              aria-current=${this.stage === st ? 'true' : 'false'}
              @click=${() => this._goToStage(st)}
            >
              ${labels[st]}
            </button>
          `,
        )}
      </div>
    `;
  }

  render() {
    return html`
      <main class="istina-viewport" data-stage=${this.stage}>
        <div class="hero-media">
          ${this.heroVideoMode === 'canvas'
            ? html`<canvas class="hero-video" aria-hidden="true"></canvas>`
            : this.heroVideoMode === 'webp'
              ? html`
                  <img
                    class="hero-video"
                    src="/assets/hero-flower.webp?v=loop"
                    alt=""
                    aria-hidden="true"
                    decoding="async"
                  />
                `
              : html`
                  <video
                    class="hero-video"
                    src="/assets/hero-flower.mp4?v=loop"
                    preload="auto"
                    autoplay
                    muted
                    .muted=${true}
                    loop
                    playsinline
                    webkit-playsinline
                    disableRemotePlayback
                    @loadeddata=${() => this._ensureHeroVideoPlaying()}
                    @canplay=${() => this._ensureHeroVideoPlaying()}
                    @error=${() => this._activateHeroFallback()}
                  ></video>
                `}
          <div class="hero-tint"></div>
        </div>

        <span class="hero-frost" aria-hidden="true">
          <i></i><i></i><i></i><i></i><i></i><i></i>
        </span>

        <div
          class="brand-logo-wrap ${this.stage === 'home' && ((this.notifBannerVisible && !this.notifBannerLeaving) || this.topNotice) ? 'is-notifying' : ''} ${this.stage === 'home' && this._getUnreadNotifications().length ? 'has-unread' : ''}"
          @click=${() => {
            if (this.stage !== 'home') return;
            if (this.notifDrawerOpen) {
              this._closeNotifDrawer();
            } else if (this._getUnreadNotifications().length) {
              this._openNotifDrawer();
            }
          }}
        >
          <svg
            class="brand-logo-svg"
            viewBox="0 0 200.703 39.5"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            role="img"
            aria-label="Истина"
          >
            <defs>
              <mask id="istina-wave-mask">
                <path
                  class="logo-wave-mask-shape"
                  d="M-40 -10 H215 C224 0 205 14 218 24 C228 32 214 44 210 52 H-40 Z"
                  fill="white"
                />
              </mask>
            </defs>

            ${LOGO_GLYPHS.map(
              (g) => svg`
                <path
                  class="logo-stroke-glyph"
                  style=${`--draw-delay: ${g.delay}`}
                  pathLength="1"
                  d=${g.d}
                />
              `,
            )}

            <g class="logo-fill-group" mask="url(#istina-wave-mask)">
              ${LOGO_GLYPHS.map((g) => svg`<path d=${g.d} fill="#ffffff" />`)}
            </g>
          </svg>

          ${this.stage === 'home' && this.topNotice
            ? html`<div class="top-wave-notice top-wave-notice--passive" role="status">${this.topNotice}</div>`
            : this.stage === 'home' && this.notifBannerVisible && this._getUnreadNotifications().length
              ? html`
                  <button
                    type="button"
                    class="top-wave-notice ${this.notifBannerLeaving ? 'is-leaving' : ''}"
                    role="status"
                    aria-live="polite"
                  >
                    <span class="top-wave-notice-text"
                      ><span>у вас</span
                      ><span
                        class="top-wave-notice-num ${this.notifCountSwap > 1
                          ? this.notifCountSwap % 2 === 0
                            ? 'is-swap-a'
                            : 'is-swap-b'
                          : ''}"
                        >${this._getUnreadNotifications().length}</span
                      ><span>${this._formatNotifWord(this._getUnreadNotifications().length)}</span></span
                    >
                  </button>
                `
              : nothing}
        </div>

        ${this.stage === 'home' && this.notifDrawerOpen
          ? html`
              <div
                class="top-notif-backdrop ${this.notifDrawerClosing ? 'is-closing' : ''} ${this.notifDrawerWaveClearing ? 'is-wave-clearing' : ''}"
                @click=${this._closeNotifDrawer}
              >
                <div class="top-notif-sheet" @click=${(e) => e.stopPropagation()}>
                  <div class="top-notif-list">
                    ${this._getUnreadNotifications().map(
                      (n, idx) => html`
                        <div class="top-notif-card" style=${`--enter-i:${idx}`}>
                          <div class="top-notif-card-top">
                            <span class="top-notif-card-title">${n.title}</span>
                            <span class="top-notif-card-time">${n.time}</span>
                          </div>
                          <div class="top-notif-card-body">${n.body}</div>
                        </div>
                      `,
                    )}
                  </div>

                  <button
                    type="button"
                    class="btn-primary home-cta-btn"
                    @click=${this._markAllNotificationsRead}
                  >
                    прочитать всё
                  </button>

                  <div class="top-notif-handle" @click=${this._closeNotifDrawer}></div>
                </div>
              </div>
            `
          : nothing}

        ${this.stage === 'home' && this.waveActive
          ? html`<istina-aura-wave
              .triggerKey=${this.topNoticeKey}
              .direction=${this.waveDirection}
              @aura-wave-wipe-done=${this._finishWaveClearNotifications}
            ></istina-aura-wave>`
          : nothing}

        ${this.stage === 'home'
          ? html`
              <istina-home
                .guestName=${this.guestName}
                .guestBirthDate=${this.birthDay && this.birthMonth ? `${this.birthDay}.${this.birthMonth}` : ''}
                .guestHeightCm=${this.heightCm}
                .guestWeightKg=${this.weightKg}
                @istina:notify=${this._handleTopNotify}
                @istina:toast=${this._handleQuickToast}
                @istina:metrics=${this._handleMetricsUpdate}
              ></istina-home>
              ${this.homeMorphActive ? html`<div class="home-morph-curtain" aria-hidden="true"></div>` : nothing}
            `
          : html`
              <section class="onboarding-sheet" aria-live="polite">
                ${this._renderStageContent()}
              </section>
            `}
      </main>
      ${this._renderDevPreviewBar()}
    `;
  }
}

customElements.define('istina-app', IstinaApp);
