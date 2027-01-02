/*
  Админ-панель Istina-Spa на Lit + JS в стилистике клиентского приложения.

  Разделы:
  - клиенты (поиск по имени и телефону, история посещений, райдер и заметки
    массажисту; без «Здоровья» и без аватарок гостей);
  - намёки на подарки;
  - карта лояльности (списание по 6-значному коду, баланс, редактирование уровней);
  - абонементы (быстрое списание визита в 1 клик) и сертификаты (депозит / услуга + claim-ссылка);
  - мастера и видеовизитки (загрузка видео и живой предпросмотр карточки);
  - настройки студии (ссылка DIKIDI «записаться», адрес/3D-карта, детали, шаблон райдера).
*/
import { LitElement, html, nothing } from 'lit';
import { INTERNAL_BOOKING_ROUTES, validateBookingTarget } from './core/home-state.js';
import './rider-flow.js';

const ADMIN_TAB_GROUPS = Object.freeze([
  {
    label: 'работа',
    tabs: [
      { id: 'calendar', label: 'календарь' },
      { id: 'clients', label: 'клиенты' },
      { id: 'inventory', label: 'расходники' },
      { id: 'passes', label: 'абонементы' },
    ],
  },
  {
    label: 'гости',
    tabs: [
      { id: 'rider', label: 'райдеры' },
      { id: 'hints', label: 'намёки' },
      { id: 'loyalty', label: 'лояльность' },
      { id: 'push', label: 'пуши' },
    ],
  },
  {
    label: 'студия',
    tabs: [
      { id: 'masters', label: 'мастера' },
      { id: 'settings', label: 'настройки' },
      { id: 'backups', label: 'бэкапы и аудит' },
    ],
  },
]);

const ADMIN_TABS = Object.freeze(ADMIN_TAB_GROUPS.flatMap((g) => g.tabs));

const QUICK_SLOTS = Object.freeze(['10:00', '11:30', '13:00', '15:00', '17:00', '19:00', '20:30']);

const PUSH_PRESETS = Object.freeze([
  {
    id: 'slot',
    label: 'свободное окно',
    title: 'свободное окно в истине',
    body: 'освободилось время на тёплый массаж сегодня, ждём вас',
    url: '/',
  },
  {
    id: 'visit',
    label: 'напоминание о визите',
    title: 'до встречи в истине',
    body: 'напоминаем о вашей записи, детали и маршрут уже в приложении',
    url: '/',
  },
  {
    id: 'program',
    label: 'новая программа',
    title: 'новый тёплый ритуал',
    body: 'появилась сезонная программа с камнями и аромамаслом кедра',
    url: '/',
  },
  {
    id: 'loyalty',
    label: 'баллы лояльности',
    title: 'ваши баллы ждут',
    body: 'можно списать до 10% от следующей процедуры по 6-значному коду',
    url: '/',
  },
]);

function toLocalDateKey(date) {
  const d = date instanceof Date ? date : new Date(date);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function toLocalTimeLabel(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (!Number.isFinite(d.getTime())) return String(isoStr).slice(11, 16);
  const h = String(d.getHours()).padStart(2, '0');
  const m = String(d.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

function readCookie(name) {
  const m = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : '';
}

export class IstinaAdmin extends LitElement {
  static properties = {
    authenticated: { type: Boolean },
    sessionChecked: { type: Boolean },
    activeTab: { type: String },
    loginEmail: { type: String },
    loginPassword: { type: String },
    loginTotp: { type: String },
    errorText: { type: String },
    toastText: { type: String },
    searchQuery: { type: String },
    clients: { type: Array },
    hints: { type: Array },
    loyaltyAccounts: { type: Array },
    reviewBonusClaims: { type: Array },
    subscriptions: { type: Array },
    certificates: { type: Array },
    masters: { type: Array },
    ratings: { type: Array },
    riders: { type: Array },
    riderSearchQuery: { type: String },
    riderSubTab: { type: String },
    settings: { type: Object },
    redeemCode: { type: String },
    redeemPoints: { type: Number },
    newSubTitle: { type: String },
    newSubTotal: { type: Number },
    newSubClientId: { type: String },
    newCertKind: { type: String },
    newCertAmount: { type: Number },
    newCertService: { type: String },
    newCertClientId: { type: String },
    lastClaimUrl: { type: String },
    editMasterId: { type: Number },
    editMasterName: { type: String },
    editMasterExp: { type: Number },
    editMasterBio: { type: String },
    editMasterVideoUrl: { type: String },
    pushStatus: { type: Object },
    pushCampaigns: { type: Array },
    pushTitle: { type: String },
    pushBody: { type: String },
    pushUrl: { type: String },
    pushTargetMode: { type: String },
    pushTargetClientIds: { type: Array },
    backupStatus: { type: Object },
    backupRuns: { type: Array },
    backupBusy: { type: Boolean },
    auditLogs: { type: Array },
    passkeys: { type: Array },
    passkeyLabel: { type: String },
    passkeyBusy: { type: Boolean },
    services: { type: Array },
    editServiceId: { type: Number },
    newServiceName: { type: String },
    newServiceMinutes: { type: Number },
    newServicePrice: { type: Number },
    newServiceDescription: { type: String },
    newServiceConsumables: { type: Array },
    privacyPhone: { type: String },
    adjustClientId: { type: Number },
    adjustPoints: { type: Number },
    isNight: { type: Boolean },
    newClientName: { type: String },
    newClientPhone: { type: String },
    newClientBirth: { type: String },
    appointments: { type: Array },
    editingApptId: { type: Number },
    editApptDate: { type: String },
    editApptTime: { type: String },
    editApptDuration: { type: Number },
    editApptMasterId: { type: String },
    editApptNotes: { type: String },
    calendarDate: { type: String },
    calendarWeekOffset: { type: Number },
    qbClientId: { type: String },
    qbGuestName: { type: String },
    qbGuestPhone: { type: String },
    qbMasterId: { type: String },
    qbServiceName: { type: String },
    qbDate: { type: String },
    qbTime: { type: String },
    qbDuration: { type: Number },
    qbNotes: { type: String },
    qbSubmitting: { type: Boolean },
    qbError: { type: String },
    inventoryItems: { type: Array },
    inventoryLogs: { type: Array },
    inventorySummary: { type: Object },
    invSearch: { type: String },
    invCategoryFilter: { type: String },
    invOnlyLow: { type: Boolean },
    invEditId: { type: Number },
    invName: { type: String },
    invCategory: { type: String },
    invUnit: { type: String },
    invQuantity: { type: Number },
    invMinQuantity: { type: Number },
    invDefaultStep: { type: Number },
    invCostPerUnit: { type: Number },
    invSupplier: { type: String },
    invNotes: { type: String },
    invServiceLinks: { type: Array },
    invAdjustItemId: { type: Number },
    invAdjustDelta: { type: Number },
    invAdjustReason: { type: String },
    invDeductServiceId: { type: String },
    invConfirmDeleteId: { type: Number },
    spotlightOpen: { type: Boolean },
    spotlightQuery: { type: String },
    spotlightIdx: { type: Number },
    pendingConfirmKey: { type: String },
    certRedeemId: { type: Number },
    certRedeemAmount: { type: Number },
  };

  constructor() {
    super();
    this.authenticated = false;
    this.sessionChecked = false;
    this.activeTab = 'calendar';
    this.loginEmail = '';
    this.loginPassword = '';
    this.loginTotp = '';
    this.errorText = '';
    this.toastText = '';
    this.searchQuery = '';
    this.clients = [];
    this.hints = [];
    this.loyaltyAccounts = [];
    this.reviewBonusClaims = [];
    this.subscriptions = [];
    this.certificates = [];
    this.masters = [];
    this.ratings = [];
    this.riders = [];
    this.riderSearchQuery = '';
    this.riderSubTab = 'recent';
    this.settings = {
      siteTitle: 'Истина, студия спа и массажа',
      siteDescription:
        'Истина, студия спа и массажа в Волжском. Пространство восстановления, где забота о себе становится частью образа жизни: индивидуальный подход, высокий уровень сервиса, лёгкость и гармония.',
      bookingUrl: 'https://dikidi.net/',
      riderFontScale: 100,
      address: 'ул. 40 лет Победы, 1, Волжский',
      addressHint: '',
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
      riderTemplate: [],
      certificateOnboarding: {
        greetingTitle: 'вам подарили\nсертификат в истину',
        greetingSubtitle: 'пространство восстановления, тишины и бережной заботы о себе',
        slides: [
          {
            id: 'welcome_text',
            title: 'тёплый повод\nзамедлиться',
            body: 'выберите удобное время для визита, а мы подготовим всё для вашего полного расслабления',
          },
        ],
        ctaLabel: 'забрать сертификат',
      },
    };
    this.redeemCode = '';
    this.redeemPoints = 0;
    this.newSubTitle = 'абонемент на 5 визитов';
    this.newSubTotal = 5;
    this.newSubClientId = '';
    this.newCertKind = 'deposit';
    this.newCertAmount = 5000;
    this.newCertService = '';
    this.newCertClientId = '';
    this.lastClaimUrl = '';
    this.editMasterId = 0;
    this.editMasterName = '';
    this.editMasterExp = 0;
    this.editMasterBio = '';
    this.editMasterVideoUrl = '';
    this.pushStatus = { configured: false, ephemeral: true, subscribersCount: 0, campaignsCount: 0 };
    this.pushCampaigns = [];
    this.pushTitle = 'свободное окно в истине';
    this.pushBody = 'освободилось время на тёплый массаж сегодня, ждём вас';
    this.pushUrl = '/';
    this.pushTargetMode = 'all';
    this.pushTargetClientIds = [];
    this.backupStatus = { vkConfigured: false, peerIdMasked: '', runsCount: 0 };
    this.backupRuns = [];
    this.backupBusy = false;
    this.auditLogs = [];
    this.passkeys = [];
    this.passkeyLabel = '';
    this.passkeyBusy = false;
    this.services = [];
    this.editServiceId = 0;
    this.newServiceName = '';
    this.newServiceMinutes = 60;
    this.newServicePrice = 4500;
    this.newServiceDescription = '';
    this.newServiceConsumables = [];
    this.privacyPhone = '';
    this.adjustClientId = 1;
    this.adjustPoints = 100;
    this.isNight = false;
    this.newClientName = '';
    this.newClientPhone = '';
    this.newClientBirth = '';
    this.appointments = [];
    this.editingApptId = null;
    this.editApptDate = '';
    this.editApptTime = '12:00';
    this.editApptDuration = 60;
    this.editApptMasterId = '';
    this.editApptNotes = '';
    this.calendarDate = toLocalDateKey(new Date());
    this.calendarWeekOffset = 0;
    this.qbClientId = '';
    this.qbGuestName = '';
    this.qbGuestPhone = '';
    this.qbMasterId = '';
    this.qbServiceName = '';
    this.qbDate = toLocalDateKey(new Date());
    this.qbTime = '15:00';
    this.qbDuration = 90;
    this.qbNotes = '';
    this.qbSubmitting = false;
    this.qbError = '';
    this.inventoryItems = [];
    this.inventoryLogs = [];
    this.inventorySummary = { totalItems: 0, lowStockCount: 0, outOfStockCount: 0, totalValueRub: 0, categories: [] };
    this.invSearch = '';
    this.invCategoryFilter = 'all';
    this.invOnlyLow = false;
    this.invEditId = 0;
    this.invName = '';
    this.invCategory = 'расходники';
    this.invUnit = 'шт';
    this.invQuantity = 0;
    this.invMinQuantity = 5;
    this.invDefaultStep = 1;
    this.invCostPerUnit = 0;
    this.invSupplier = '';
    this.invNotes = '';
    this.invServiceLinks = [];
    this.invAdjustItemId = 0;
    this.invAdjustDelta = 0;
    this.invAdjustReason = '';
    this.invDeductServiceId = '';
    this.invConfirmDeleteId = 0;
    this.spotlightOpen = false;
    this.spotlightQuery = '';
    this.spotlightIdx = 0;
    this.pendingConfirmKey = '';
    this.certRedeemId = 0;
    this.certRedeemAmount = 0;
    this._confirmTimer = null;
    try {
      this.isNight = window.localStorage.getItem('istina_admin_night') === '1';
    } catch {
      this.isNight = false;
    }
    this._onGlobalKeydown = this._handleGlobalKeydown.bind(this);
    this._toastTimer = null;
  }

  createRenderRoot() {
    return this;
  }

  connectedCallback() {
    super.connectedCallback();
    window.addEventListener('keydown', this._onGlobalKeydown);
    this._checkSession();
  }

  disconnectedCallback() {
    window.removeEventListener('keydown', this._onGlobalKeydown);
    super.disconnectedCallback();
  }

  _handleGlobalKeydown(e) {
    if (!this.authenticated) return;
    if ((e.metaKey || e.ctrlKey) && String(e.key || '').toLowerCase() === 'k') {
      e.preventDefault();
      this.spotlightOpen = !this.spotlightOpen;
      this.spotlightQuery = '';
      if (this.spotlightOpen) {
        this.updateComplete.then(() => {
          this.querySelector('.admin-spotlight-input')?.focus();
        });
      }
      return;
    }
    if (e.key === 'Escape') {
      if (this.spotlightOpen) {
        this.spotlightOpen = false;
      } else if (this.invAdjustItemId) {
        this.invAdjustItemId = 0;
      } else if (this.editingApptId) {
        this.editingApptId = null;
      }
    }
  }

  _notify(msg) {
    clearTimeout(this._toastTimer);
    this.toastText = msg;
    this._toastTimer = setTimeout(() => {
      this.toastText = '';
    }, 2600);
  }

  async _api(path, { method = 'GET', body = null } = {}) {
    const headers = { 'content-type': 'application/json' };
    if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(method)) {
      const csrf = readCookie('istina_admin_csrf') || readCookie('istina_csrf');
      if (csrf) headers['x-istina-csrf'] = csrf;
    }
    const res = await fetch(path, {
      method,
      headers,
      credentials: 'same-origin',
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Ошибка ${res.status}`);
    }
    return data;
  }

  async _checkSession() {
    try {
      const data = await this._api('/api/auth/session');
      if (data.authenticated) {
        this.authenticated = true;
        await this._loadAll();
      }
    } catch {
      this.authenticated = false;
    } finally {
      this.sessionChecked = true;
    }
  }

  _requireTwoClickConfirm(key, promptText) {
    if (this.pendingConfirmKey === key) {
      clearTimeout(this._confirmTimer);
      this.pendingConfirmKey = '';
      return true;
    }
    this.pendingConfirmKey = key;
    clearTimeout(this._confirmTimer);
    this._confirmTimer = setTimeout(() => {
      if (this.pendingConfirmKey === key) this.pendingConfirmKey = '';
    }, 4500);
    this._notify(promptText || 'нажмите ещё раз в течение 4 секунд для подтверждения');
    return false;
  }

  _statusLabel(status) {
    const map = {
      scheduled: 'запланирован',
      confirmed: 'подтверждён',
      completed: 'завершён',
      cancelled: 'отменён',
      no_show: 'не пришёл',
    };
    return map[status] || status || 'запланирован';
  }

  _pluralYears(n) {
    const abs = Math.abs(Number(n) || 0) % 100;
    const mod10 = abs % 10;
    if (abs >= 11 && abs <= 14) return 'лет';
    if (mod10 === 1) return 'год';
    if (mod10 >= 2 && mod10 <= 4) return 'года';
    return 'лет';
  }

  async _handleLogin(e) {
    e.preventDefault();
    this.errorText = '';
    try {
      await this._api('/api/auth/login', {
        method: 'POST',
        body: {
          email: this.loginEmail,
          password: this.loginPassword,
          totpCode: this.loginTotp,
        },
      });
      this.authenticated = true;
      await this._loadAll();
    } catch (err) {
      this.errorText = err.message || 'Не удалось войти';
    }
  }

  async _loadAll() {
    try {
      const [
        calendarRes,
        clientsRes,
        hintsRes,
        loyaltyRes,
        subsRes,
        certsRes,
        mastersRes,
        settingsRes,
        ratingsRes,
        pushRes,
        backupsRes,
        auditRes,
        servicesRes,
        passkeysRes,
        reviewBonusRes,
        inventoryRes,
        ridersRes,
      ] = await Promise.all([
        this._api('/api/istina/calendar'),
        this._api('/api/istina/clients/search', { method: 'POST', body: { query: '' } }),
        this._api('/api/istina/hints'),
        this._api('/api/istina/loyalty'),
        this._api('/api/istina/subscriptions'),
        this._api('/api/istina/certificates'),
        this._api('/api/istina/masters'),
        this._api('/api/istina/settings'),
        this._api('/api/istina/ratings'),
        this._api('/api/istina/push'),
        this._api('/api/istina/backups').catch(() => ({ status: null, runs: [] })),
        this._api('/api/istina/audit?limit=40').catch(() => ({ logs: [] })),
        this._api('/api/istina/services'),
        this._api('/api/auth/passkey/list').catch(() => ({ passkeys: [] })),
        this._api('/api/istina/review-bonus').catch(() => ({ claims: [] })),
        this._api('/api/istina/inventory').catch(() => ({ items: [], logs: [], summary: {} })),
        this._api('/api/istina/riders').catch(() => ({ riders: [] })),
      ]);
      this.appointments = calendarRes?.appointments || [];
      this.clients = clientsRes.clients || [];
      this.hints = hintsRes.hints || [];
      this.loyaltyAccounts = loyaltyRes.accounts || [];
      this.subscriptions = subsRes.subscriptions || [];
      this.certificates = certsRes.certificates || [];
      this.masters = mastersRes.masters || [];
      this.ratings = ratingsRes.ratings || [];
      if (settingsRes.settings) this.settings = settingsRes.settings;
      if (pushRes?.status) this.pushStatus = pushRes.status;
      this.pushCampaigns = pushRes?.campaigns || [];
      if (backupsRes?.status) this.backupStatus = backupsRes.status;
      this.backupRuns = backupsRes?.runs || [];
      this.auditLogs = auditRes?.logs || [];
      this.services = servicesRes?.services || [];
      this.passkeys = passkeysRes?.passkeys || [];
      this.reviewBonusClaims = reviewBonusRes?.claims || [];
      this.riders = ridersRes?.riders || [];
      this._applyInventoryPayload(inventoryRes);
      if (this.masters.length && !this.editMasterId) {
        this._selectMaster(this.masters[0]);
      }
    } catch (err) {
      this._notify(err.message);
    }
  }

  _applyInventoryPayload(data) {
    if (!data) return;
    this.inventoryItems = Array.isArray(data.items) ? data.items : [];
    this.inventoryLogs = Array.isArray(data.logs) ? data.logs : [];
    this.inventorySummary = data.summary || {
      totalItems: this.inventoryItems.length,
      lowStockCount: 0,
      outOfStockCount: 0,
      totalValueRub: 0,
      categories: [],
    };
  }

  _resetInventoryForm() {
    this.invEditId = 0;
    this.invName = '';
    this.invCategory = 'расходники';
    this.invUnit = 'шт';
    this.invQuantity = 0;
    this.invMinQuantity = 5;
    this.invDefaultStep = 1;
    this.invCostPerUnit = 0;
    this.invSupplier = '';
    this.invNotes = '';
    this.invServiceLinks = [];
  }

  _editInventoryItem(item) {
    this.invEditId = Number(item.id);
    this.invName = item.name || '';
    this.invCategory = item.category || 'расходники';
    this.invUnit = item.unit || 'шт';
    this.invQuantity = Number(item.quantity ?? 0);
    this.invMinQuantity = Number(item.minQuantity ?? 0);
    this.invDefaultStep = Number(item.defaultStep ?? 1);
    this.invCostPerUnit = Number(item.costPerUnitRub ?? 0);
    this.invSupplier = item.supplier || '';
    this.invNotes = item.notes || '';
    this.invServiceLinks = Array.isArray(item.serviceLinks) ? item.serviceLinks.map((l) => ({ ...l })) : [];
  }

  _toggleInvServiceLink(serviceId, checked) {
    const sid = Number(serviceId);
    const list = (this.invServiceLinks || []).filter((l) => Number(l.serviceId) !== sid);
    if (checked) {
      list.push({ serviceId: sid, amount: Math.max(0.1, Number(this.invDefaultStep) || 1) });
    }
    this.invServiceLinks = list;
  }

  _updateInvServiceLinkAmount(serviceId, amount) {
    const sid = Number(serviceId);
    this.invServiceLinks = (this.invServiceLinks || []).map((l) =>
      Number(l.serviceId) === sid ? { ...l, amount: Math.max(0.1, Number(amount) || 1) } : l,
    );
  }

  async _handleSaveInventoryItem(e) {
    e.preventDefault();
    if (!this.invName.trim()) {
      this._notify('укажите название расходника');
      return;
    }
    try {
      const payload = {
        name: this.invName.trim(),
        category: this.invCategory.trim() || 'расходники',
        unit: this.invUnit.trim() || 'шт',
        quantity: Number(this.invQuantity) || 0,
        minQuantity: Number(this.invMinQuantity) || 0,
        defaultStep: Math.max(0.1, Number(this.invDefaultStep) || 1),
        costPerUnitRub: Math.max(0, Number(this.invCostPerUnit) || 0),
        supplier: this.invSupplier.trim(),
        notes: this.invNotes.trim(),
        serviceLinks: this.invServiceLinks || [],
      };
      const isEdit = this.invEditId > 0;
      const res = await this._api(isEdit ? `/api/istina/inventory/${this.invEditId}` : '/api/istina/inventory', {
        method: isEdit ? 'PATCH' : 'POST',
        body: payload,
      });
      this._applyInventoryPayload(res.inventory);
      this._notify(isEdit ? 'позиция обновлена' : 'расходник добавлен на склад');
      this._resetInventoryForm();
    } catch (err) {
      this._notify(err.message);
    }
  }

  async _handleQuickAdjustInventory(item, delta, reason = '') {
    try {
      const res = await this._api(`/api/istina/inventory/${item.id}/adjust`, {
        method: 'POST',
        body: { delta, reason },
      });
      this._applyInventoryPayload(res.inventory);
      this._notify(`${item.name}: ${res.item.quantity} ${item.unit}`);
    } catch (err) {
      this._notify(err.message);
    }
  }

  async _handleCustomAdjustInventory(e) {
    e.preventDefault();
    if (!this.invAdjustItemId || !Number(this.invAdjustDelta)) {
      this._notify('укажите количество изменения');
      return;
    }
    try {
      const res = await this._api(`/api/istina/inventory/${this.invAdjustItemId}/adjust`, {
        method: 'POST',
        body: {
          delta: Number(this.invAdjustDelta),
          reason: this.invAdjustReason.trim(),
        },
      });
      this._applyInventoryPayload(res.inventory);
      this._notify(`остаток обновлён: ${res.item.quantity} ${res.item.unit}`);
      this.invAdjustItemId = 0;
      this.invAdjustDelta = 0;
      this.invAdjustReason = '';
    } catch (err) {
      this._notify(err.message);
    }
  }

  async _handleDeductServiceInventory() {
    const sid = Number(this.invDeductServiceId);
    if (!sid) {
      this._notify('выберите услугу для списания');
      return;
    }
    try {
      const svc = (this.services || []).find((s) => Number(s.id) === sid);
      const res = await this._api('/api/istina/inventory/deduct-service', {
        method: 'POST',
        body: { serviceId: sid, serviceName: svc?.name || '' },
      });
      this._applyInventoryPayload(res.inventory);
      this._notify(`списано позиций по услуге: ${res.deducted?.length || 0}`);
    } catch (err) {
      this._notify(err.message);
    }
  }

  async _handleDeleteInventoryItem(item) {
    if (this.invConfirmDeleteId !== item.id) {
      this.invConfirmDeleteId = item.id;
      clearTimeout(this._invDeleteConfirmTimer);
      this._invDeleteConfirmTimer = setTimeout(() => {
        if (this.invConfirmDeleteId === item.id) this.invConfirmDeleteId = 0;
      }, 4000);
      return;
    }
    this.invConfirmDeleteId = 0;
    try {
      const res = await this._api(`/api/istina/inventory/${item.id}`, { method: 'DELETE' });
      this._applyInventoryPayload(res.inventory);
      if (this.invEditId === item.id) this._resetInventoryForm();
      this._notify(`позиция «${item.name}» удалена`);
    } catch (err) {
      this._notify(err.message);
    }
  }

  _copyRestockList() {
    const low = (this.inventoryItems || []).filter((i) => i.quantity <= i.minQuantity);
    if (!low.length) {
      this._notify('все позиции в норме');
      return;
    }
    const lines = low.map((i) => {
      const need = Math.max(i.defaultStep || 1, Math.ceil((i.minQuantity * 2 - i.quantity) * 10) / 10);
      const sup = i.supplier ? ` (${i.supplier})` : '';
      return `- ${i.name}: осталось ${i.quantity} ${i.unit}, докупить ~${need} ${i.unit}${sup}`;
    });
    const text = `Закупка расходников Истина:\n${lines.join('\n')}`;
    navigator.clipboard?.writeText(text).then(
      () => this._notify('список закупки скопирован'),
      () => this._notify('не удалось скопировать'),
    );
  }

  _applyPushPreset(preset) {
    this.pushTitle = preset.title;
    this.pushBody = preset.body;
    this.pushUrl = preset.url || '/';
    this._notify(`шаблон «${preset.label}» подставлен`);
  }

  _getUpcomingBirthdays(daysAhead = 14) {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const results = [];
    for (const c of this.clients || []) {
      const raw = String(c?.birthDate || '').trim();
      if (!raw) continue;
      let day = 0;
      let month = 0;
      const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(raw);
      const ruMatch = /^(\d{1,2})[./-](\d{1,2})/.exec(raw);
      if (isoMatch) {
        month = Number(isoMatch[2]);
        day = Number(isoMatch[3]);
      } else if (ruMatch) {
        day = Number(ruMatch[1]);
        month = Number(ruMatch[2]);
      }
      if (!day || !month || day < 1 || day > 31 || month < 1 || month > 12) continue;

      let candidate = new Date(now.getFullYear(), month - 1, day);
      if (candidate.getTime() < todayStart) {
        candidate = new Date(now.getFullYear() + 1, month - 1, day);
      }
      const daysUntil = Math.round((candidate.getTime() - todayStart) / 86400000);
      if (daysUntil >= 0 && daysUntil <= daysAhead) {
        const dateLabel = `${String(day).padStart(2, '0')}.${String(month).padStart(2, '0')}`;
        const whenLabel =
          daysUntil === 0 ? 'сегодня' : daysUntil === 1 ? 'завтра' : `через ${daysUntil} дн.`;
        results.push({ client: c, day, month, daysUntil, dateLabel, whenLabel });
      }
    }
    return results.sort((a, b) => a.daysUntil - b.daysUntil);
  }

  _openBirthdayPush(client) {
    const firstName = String(client?.fullName || '').trim().split(/\s+/)[0] || '';
    this.activeTab = 'push';
    this.pushTargetMode = 'selected';
    this.pushTargetClientIds = [client.id];
    this.pushTitle = firstName ? `с днём рождения, ${firstName}!` : 'с днём рождения!';
    this.pushBody = 'дарим тепло, заботу и особенный повод провести время для себя в истине';
    this.pushUrl = '/';
    this._notify('черновик поздравления готов, можно править и отправлять');
  }

  _openBirthdayCert(client) {
    this.activeTab = 'passes';
    this.newCertClientId = String(client.id);
    this._notify(`выбран гость ${client.fullName || `#${client.id}`} для выдачи сертификата`);
  }

  _renderBirthdaysCard({ hideIfEmpty = false } = {}) {
    const upcoming = this._getUpcomingBirthdays(14);
    if (hideIfEmpty && !upcoming.length) return nothing;
    return html`
      <div class="admin-card admin-stack" style="margin-bottom: 16px">
        <div class="admin-cal-head">
          <div>
            <h2 class="admin-h2">дни рождения клиентов (ближайшие 14 дней)</h2>
            <p class="admin-sub">можно в один клик отправить поздравление пушем или выдать подарочный сертификат</p>
          </div>
          ${upcoming.length ? html`<span class="admin-badge">${upcoming.length}</span>` : nothing}
        </div>
        <div class="admin-list">
          ${upcoming.length
            ? upcoming.map(
                ({ client, dateLabel, whenLabel, daysUntil }) => html`
                  <div class="admin-list-row">
                    <div>
                      <div class="admin-row-title">
                        ${client.fullName || 'без имени'}
                        ${daysUntil === 0 ? html`<span class="admin-badge" style="margin-left: 6px">сегодня</span>` : nothing}
                      </div>
                      <div class="admin-row-meta">
                        др ${dateLabel} (${whenLabel})${client.phoneFormatted ? `, ${client.phoneFormatted}` : ''}
                      </div>
                    </div>
                    <div class="admin-row-actions">
                      <button
                        type="button"
                        class="admin-mini-btn"
                        @click=${() => this._openBirthdayPush(client)}
                      >
                        поздравить пушем
                      </button>
                      <button
                        type="button"
                        class="admin-mini-btn"
                        @click=${() => this._openBirthdayCert(client)}
                      >
                        сертификат
                      </button>
                    </div>
                  </div>
                `,
              )
            : html`<div class="admin-empty">в ближайшие 14 дней дней рождения у клиентов нет</div>`}
        </div>
      </div>
    `;
  }

  _togglePushClient(id) {
    const cur = Array.isArray(this.pushTargetClientIds) ? this.pushTargetClientIds : [];
    this.pushTargetClientIds = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
  }

  async _handleSendPush(e, dryRun = false) {
    if (e) e.preventDefault();
    if (this.pushTargetMode === 'selected' && !this.pushTargetClientIds.length) {
      this._notify('выберите хотя бы одного гостя');
      return;
    }
    try {
      const res = await this._api('/api/istina/push/send', {
        method: 'POST',
        body: {
          title: this.pushTitle,
          body: this.pushBody,
          url: this.pushUrl || '/',
          clientIds: this.pushTargetMode === 'selected' ? this.pushTargetClientIds : null,
          dryRun,
        },
      });
      await this._loadAll();
      const c = res.campaign;
      this._notify(
        dryRun
          ? `тест пройден, получателей: ${c.targeted}`
          : `пуш отправлен: ${c.sent} из ${c.targeted}`,
      );
    } catch (err) {
      this._notify(err.message);
    }
  }

  async _handleVkBackup() {
    if (this.backupBusy) return;
    this.backupBusy = true;
    try {
      const res = await this._api('/api/istina/backups/vk', { method: 'POST', body: {} });
      await this._loadAll();
      this._notify(`бэкап отправлен в VK (${res.record.filename})`);
    } catch (err) {
      await this._loadAll();
      this._notify(err.message);
    } finally {
      this.backupBusy = false;
    }
  }

  async _handleDownloadBackup() {
    if (this.backupBusy) return;
    this.backupBusy = true;
    try {
      const res = await this._api('/api/istina/backups/download', { method: 'POST', body: {} });
      const blob = new Blob([res.content], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = res.filename;
      a.click();
      URL.revokeObjectURL(url);
      await this._loadAll();
      this._notify(`архив скачан (${res.filename})`);
    } catch (err) {
      this._notify(err.message);
    } finally {
      this.backupBusy = false;
    }
  }

  async _handleAdjustLoyalty(clientId, deltaPoints, deltaVisits = 0) {
    try {
      await this._api('/api/istina/loyalty/adjust', {
        method: 'POST',
        body: { clientId: Number(clientId), deltaPoints: Number(deltaPoints), deltaVisits: Number(deltaVisits) },
      });
      await this._loadAll();
      this._notify('баланс лояльности обновлён');
    } catch (err) {
      this._notify(err.message);
    }
  }

  async _handleCreateService(e) {
    e.preventDefault();
    if (!this.newServiceName.trim()) return;
    try {
      const payload = {
        name: this.newServiceName.trim(),
        durationMinutes: Number(this.newServiceMinutes) || 60,
        priceRub: Number(this.newServicePrice) || 0,
        description: String(this.newServiceDescription || '').trim(),
        consumables: this.newServiceConsumables || [],
      };
      if (this.editServiceId) {
        await this._api(`/api/istina/services/${this.editServiceId}`, {
          method: 'PUT',
          body: payload,
        });
        this._notify('программа обновлена');
      } else {
        await this._api('/api/istina/services', {
          method: 'POST',
          body: payload,
        });
        this._notify('программа добавлена');
      }
      this._resetServiceForm();
      await this._loadAll();
    } catch (err) {
      this._notify(err.message);
    }
  }

  _startEditService(svc) {
    this.editServiceId = svc.id;
    this.newServiceName = svc.name || '';
    this.newServiceMinutes = Number(svc.durationMinutes) || 60;
    this.newServicePrice = Number(svc.priceRub) || 0;
    this.newServiceDescription = svc.description || '';
    const linked = [];
    for (const item of this.inventoryItems || []) {
      const link = (item.serviceLinks || []).find((l) => Number(l.serviceId) === Number(svc.id));
      if (link && link.amount > 0) {
        linked.push({ itemId: Number(item.id), amount: Number(link.amount) });
      }
    }
    this.newServiceConsumables = linked;
  }

  _resetServiceForm() {
    this.editServiceId = 0;
    this.newServiceName = '';
    this.newServiceMinutes = 60;
    this.newServicePrice = 4500;
    this.newServiceDescription = '';
    this.newServiceConsumables = [];
  }

  _toggleServiceConsumable(item, checked) {
    const iid = Number(item.id);
    const list = (this.newServiceConsumables || []).filter((c) => Number(c.itemId) !== iid);
    if (checked) {
      list.push({ itemId: iid, amount: Math.max(0.1, Number(item.defaultStep) || 1) });
    }
    this.newServiceConsumables = list;
  }

  _updateServiceConsumableAmount(itemId, amount) {
    const iid = Number(itemId);
    this.newServiceConsumables = (this.newServiceConsumables || []).map((c) =>
      Number(c.itemId) === iid ? { ...c, amount: Math.max(0.1, Number(amount) || 1) } : c,
    );
  }

  async _handleDeleteService(id) {
    if (!this._requireTwoClickConfirm(`del-svc-${id}`, 'нажмите ещё раз, чтобы удалить программу')) return;
    try {
      await this._api(`/api/istina/services/${id}`, { method: 'DELETE' });
      await this._loadAll();
      this._notify('услуга удалена');
    } catch (err) {
      this._notify(err.message);
    }
  }

  async _handlePrivacyAction(action) {
    const phone = this.privacyPhone.trim();
    if (!phone) {
      this._notify('введите номер телефона гостя');
      return;
    }
    if (
      (action === 'delete' || action === 'revoke') &&
      !this._requireTwoClickConfirm(
        `privacy-${action}-${phone}`,
        action === 'delete'
          ? 'нажмите ещё раз для необратимого удаления ПДн гостя'
          : 'нажмите ещё раз для отзыва согласия гостя',
      )
    ) {
      return;
    }
    try {
      const res = await this._api(`/api/istina/privacy/${action}`, {
        method: 'POST',
        body: { phone },
      });
      if (action === 'export' && res.data) {
        const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `istina-152fz-export.json`;
        a.click();
        URL.revokeObjectURL(url);
        this._notify('экспорт 152-фз скачан');
      } else {
        await this._loadAll();
        this._notify(action === 'delete' ? 'данные субъекта анонимизированы' : 'согласие отозвано');
      }
    } catch (err) {
      this._notify(err.message);
    }
  }

  _b64UrlToBytes(b64url) {
    const pad = '='.repeat((4 - (b64url.length % 4)) % 4);
    const base64 = (b64url + pad).replace(/-/g, '+').replace(/_/g, '/');
    const raw = atob(base64);
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
    return out;
  }

  _bytesToB64Url(buf) {
    const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }

  async _handlePasskeyLogin() {
    if (!window.PublicKeyCredential) {
      this.errorText = 'Браузер не поддерживает passkey';
      return;
    }
    this.errorText = '';
    this.passkeyBusy = true;
    try {
      const options = await this._api('/api/auth/passkey/login-options', { method: 'POST', body: {} });
      const assertion = await navigator.credentials.get({
        publicKey: {
          challenge: this._b64UrlToBytes(options.challenge),
          rpId: options.rpId,
          userVerification: options.userVerification || 'required',
        },
      });
      if (!assertion) throw new Error('Вход по passkey отменён');
      await this._api('/api/auth/passkey/login', {
        method: 'POST',
        body: {
          credential: {
            id: assertion.id,
            rawId: this._bytesToB64Url(assertion.rawId),
            type: assertion.type,
            response: {
              clientDataJSON: this._bytesToB64Url(assertion.response.clientDataJSON),
              authenticatorData: this._bytesToB64Url(assertion.response.authenticatorData),
              signature: this._bytesToB64Url(assertion.response.signature),
              userHandle: assertion.response.userHandle ? this._bytesToB64Url(assertion.response.userHandle) : null,
            },
          },
        },
      });
      this.authenticated = true;
      await this._loadAll();
    } catch (err) {
      if (err?.name === 'NotAllowedError') {
        this.errorText = 'вход по passkey отменён или ключ для этого домена не найден';
      } else {
        this.errorText = err.message || 'Не удалось войти по passkey';
      }
    } finally {
      this.passkeyBusy = false;
    }
  }

  async _handleRegisterPasskey() {
    if (!window.PublicKeyCredential) {
      this._notify('Браузер не поддерживает passkey');
      return;
    }
    this.passkeyBusy = true;
    try {
      const options = await this._api('/api/auth/passkey/register-options', { method: 'POST', body: {} });
      const created = await navigator.credentials.create({
        publicKey: {
          challenge: this._b64UrlToBytes(options.challenge),
          rp: options.rp,
          user: {
            id: this._b64UrlToBytes(options.user.id),
            name: options.user.name,
            displayName: options.user.displayName,
          },
          pubKeyCredParams: options.pubKeyCredParams,
          authenticatorSelection: options.authenticatorSelection,
          attestation: options.attestation || 'none',
          excludeCredentials: (options.excludeCredentials || []).map((c) => ({
            type: c.type,
            id: this._b64UrlToBytes(c.id),
            transports: c.transports,
          })),
        },
      });
      if (!created) throw new Error('Создание passkey отменено');
      const transports = typeof created.response.getTransports === 'function' ? created.response.getTransports() : [];
      await this._api('/api/auth/passkey/register', {
        method: 'POST',
        body: {
          label: this.passkeyLabel,
          credential: {
            id: created.id,
            rawId: this._bytesToB64Url(created.rawId),
            type: created.type,
            response: {
              clientDataJSON: this._bytesToB64Url(created.response.clientDataJSON),
              attestationObject: this._bytesToB64Url(created.response.attestationObject),
              transports,
            },
          },
        },
      });
      this.passkeyLabel = '';
      await this._loadAll();
      this._notify('passkey добавлен');
    } catch (err) {
      if (err?.name === 'NotAllowedError') {
        this._notify('добавление passkey отменено или запрещено для этого домена');
      } else {
        this._notify(err.message || 'Не удалось добавить passkey');
      }
    } finally {
      this.passkeyBusy = false;
    }
  }

  async _handleDeletePasskey(id) {
    if (!this._requireTwoClickConfirm(`del-pk-${id}`, 'нажмите ещё раз, чтобы удалить passkey')) return;
    try {
      await this._api(`/api/auth/passkey/${id}`, { method: 'DELETE' });
      await this._loadAll();
      this._notify('passkey удалён');
    } catch (err) {
      this._notify(err.message);
    }
  }

  async _searchClients(e) {
    e.preventDefault();
    try {
      const q = String(this.searchQuery || '').trim();
      this._clientsSearchFiltered = Boolean(q);
      const res = await this._api('/api/istina/clients/search', {
        method: 'POST',
        body: { query: q },
      });
      this.clients = res.clients || [];
    } catch (err) {
      this._notify(err.message);
    }
  }

  async _setHintStatus(id, status) {
    try {
      await this._api(`/api/istina/hints/${id}`, { method: 'PATCH', body: { status } });
      await this._loadAll();
      this._notify('статус намёка обновлён');
    } catch (err) {
      this._notify(err.message);
    }
  }

  async _handleRedeemCode(e) {
    e.preventDefault();
    try {
      const res = await this._api('/api/istina/loyalty/redeem', {
        method: 'POST',
        body: {
          code: this.redeemCode,
          pointsToSpend: Number(this.redeemPoints) || 0,
        },
      });
      this.redeemCode = '';
      this.redeemPoints = 0;
      await this._loadAll();
      this._notify(`код принят, процедура: ${res.serviceTitle}`);
    } catch (err) {
      this._notify(err.message);
    }
  }

  async _handleCreateSub(e) {
    e.preventDefault();
    try {
      const clientId = this.newSubClientId ? Number(this.newSubClientId) : null;
      const res = await this._api('/api/istina/subscriptions', {
        method: 'POST',
        body: {
          title: this.newSubTitle,
          totalVisits: Number(this.newSubTotal) || 5,
          ...(clientId ? { clientId } : {}),
        },
      });
      this.lastClaimUrl = clientId
        ? ''
        : /^https?:\/\//i.test(res.claimUrl)
          ? res.claimUrl
          : `${window.location.origin}${res.claimUrl}`;
      this.newSubClientId = '';
      await this._loadAll();
      this._notify(clientId ? 'абонемент выдан гостю' : 'абонемент создан, ссылка готова');
    } catch (err) {
      this._notify(err.message);
    }
  }

  async _handleConsumeSub(id) {
    try {
      await this._api(`/api/istina/subscriptions/${id}/consume`, { method: 'POST', body: {} });
      await this._loadAll();
      this._notify('списано 1 посещение');
    } catch (err) {
      this._notify(err.message);
    }
  }

  async _handleRedeemCert(cert, customAmount = null) {
    try {
      const body = {};
      if (cert.kind === 'deposit') {
        const balance = Number(cert.balanceRub ?? cert.amountRub ?? 0);
        if (customAmount === null) {
          this.certRedeemId = cert.id;
          this.certRedeemAmount = balance;
          return;
        }
        const amount = Math.round(Number(customAmount));
        if (!Number.isFinite(amount) || amount <= 0) {
          this._notify('укажите корректную сумму больше 0 ₽');
          return;
        }
        body.amountRub = amount;
      } else {
        if (!this._requireTwoClickConfirm(`redeem-cert-${cert.id}`, 'нажмите ещё раз, чтобы погасить сертификат')) return;
      }
      const res = await this._api(`/api/istina/certificates/${cert.id}/redeem`, {
        method: 'POST',
        body,
      });
      this.certRedeemId = 0;
      await this._loadAll();
      if (cert.kind === 'deposit') {
        const left = Number(res?.certificate?.balanceRub ?? 0);
        this._notify(
          left > 0
            ? `списано ${Number(res.spentRub || 0).toLocaleString('ru-RU')} ₽, остаток ${left.toLocaleString('ru-RU')} ₽`
            : 'сертификат полностью использован',
        );
      } else {
        this._notify('сертификат погашен');
      }
    } catch (err) {
      this._notify(err.message);
    }
  }

  async _handleDeleteCert(cert) {
    if (!this._requireTwoClickConfirm(`del-cert-${cert.id}`, 'нажмите ещё раз, чтобы удалить сертификат')) return;
    try {
      await this._api(`/api/istina/certificates/${cert.id}`, { method: 'DELETE' });
      await this._loadAll();
      this._notify('сертификат удалён');
    } catch (err) {
      this._notify(err.message);
    }
  }

  async _handleCreateCert(e) {
    e.preventDefault();
    try {
      const clientId = this.newCertClientId ? Number(this.newCertClientId) : null;
      const res = await this._api('/api/istina/certificates', {
        method: 'POST',
        body: {
          kind: this.newCertKind,
          amountRub: Number(this.newCertAmount) || 0,
          serviceTitle: this.newCertService,
          ...(clientId ? { clientId } : {}),
        },
      });
      this.lastClaimUrl = clientId
        ? ''
        : /^https?:\/\//i.test(res.claimUrl)
          ? res.claimUrl
          : `${window.location.origin}${res.claimUrl}`;
      this.newCertClientId = '';
      await this._loadAll();
      this._notify(clientId ? 'сертификат выдан гостю' : 'сертификат выпущен, ссылка готова');
    } catch (err) {
      this._notify(err.message);
    }
  }

  _getCertOnboarding() {
    return (
      this.settings?.certificateOnboarding || {
        greetingTitle: 'вам подарили\nсертификат в истину',
        greetingSubtitle: 'пространство восстановления, тишины и бережной заботы о себе',
        slides: [],
        ctaLabel: 'забрать сертификат',
      }
    );
  }

  _updateCertOnboarding(field, value) {
    const cur = this._getCertOnboarding();
    this.settings = {
      ...this.settings,
      certificateOnboarding: { ...cur, [field]: value },
    };
  }

  _addCertSlide() {
    const cur = this._getCertOnboarding();
    const slides = Array.isArray(cur.slides) ? cur.slides : [];
    this._updateCertOnboarding('slides', [
      ...slides,
      { id: `slide_${Date.now()}`, title: 'заголовок экрана', body: 'текст для получателя сертификата' },
    ]);
  }

  _updateCertSlide(index, field, value) {
    const cur = this._getCertOnboarding();
    const slides = (cur.slides || []).map((s, idx) => (idx === index ? { ...s, [field]: value } : s));
    this._updateCertOnboarding('slides', slides);
  }

  _moveCertSlide(index, delta) {
    const cur = this._getCertOnboarding();
    const slides = [...(cur.slides || [])];
    const target = index + delta;
    if (target < 0 || target >= slides.length) return;
    [slides[index], slides[target]] = [slides[target], slides[index]];
    this._updateCertOnboarding('slides', slides);
  }

  _removeCertSlide(index) {
    const cur = this._getCertOnboarding();
    const slides = (cur.slides || []).filter((_, idx) => idx !== index);
    this._updateCertOnboarding('slides', slides);
  }

  _selectMaster(m) {
    this.editMasterId = m.id;
    this.editMasterName = m.name;
    this.editMasterExp = m.experienceYears || 0;
    this.editMasterBio = m.bio || '';
    this.editMasterVideoUrl = m.videoUrl || '';
  }

  async _onMasterVideoFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('video/')) {
      this._notify('выберите видео-файл mp4 / webm / mov');
      return;
    }
    this._notify('загружаем видео на сервер');
    try {
      const csrf = readCookie('istina_admin_csrf') || readCookie('istina_csrf');
      const res = await fetch('/api/istina/masters/upload-video', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'content-type': file.type || 'video/mp4',
          ...(csrf ? { 'x-istina-csrf': csrf } : {}),
        },
        body: file,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Не удалось загрузить видео');
      this.editMasterVideoUrl = data.videoUrl;
      this._notify('видео загружено, нажмите «сохранить мастера»');
    } catch (err) {
      this._notify(err.message);
    }
  }

  async _handleSaveMaster(e) {
    e.preventDefault();
    try {
      const body = {
        name: this.editMasterName,
        experienceYears: Number(this.editMasterExp) || 0,
        bio: this.editMasterBio,
        videoUrl: this.editMasterVideoUrl,
      };
      if (this.editMasterId) {
        await this._api(`/api/istina/masters/${this.editMasterId}`, { method: 'PATCH', body });
      } else {
        await this._api('/api/istina/masters', { method: 'POST', body });
      }
      await this._loadAll();
      this._notify('профиль мастера сохранён');
    } catch (err) {
      this._notify(err.message);
    }
  }

  async _handleIconUpload(event) {
    const file = event?.target?.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      this._notify('иконка слишком большая (максимум 2 мб)');
      return;
    }
    try {
      const res = await fetch('/api/istina/settings/upload-icon', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'content-type': file.type || 'image/png',
          'x-istina-csrf': readCookie('istina_admin_csrf') || readCookie('istina_csrf') || this.csrfToken || '',
        },
        body: file,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Не удалось загрузить иконку');
      this.settings = { ...this.settings, ...data.settings };
      this._notify('иконка сайта обновлена');
    } catch (err) {
      this._notify(err.message);
    }
  }

  async _handleSubscribeAdminPush() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      this._notify('браузер не поддерживает web push');
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        this._notify('разрешите уведомления в браузере');
        return;
      }
      const reg = await navigator.serviceWorker.register('/sw.js');
      const keyRes = await fetch('/api/public/push-key');
      if (!keyRes.ok) throw new Error('не удалось получить VAPID ключ');
      const { publicKey } = await keyRes.json();
      const pad = '='.repeat((4 - (publicKey.length % 4)) % 4);
      const raw = atob((publicKey + pad).replace(/-/g, '+').replace(/_/g, '/'));
      const appServerKey = Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
      const sub =
        (await reg.pushManager.getSubscription()) ||
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: appServerKey }));
      await this._api('/api/istina/push/subscribe-admin', {
        method: 'POST',
        body: { subscription: sub.toJSON() },
      });
      await this._loadAll();
      this._notify('push-уведомления админу о новых намёках включены');
    } catch (err) {
      this._notify(err.message || 'push будут активны на https');
    }
  }

  async _handleResolveReviewBonus(clientId, decision) {
    try {
      await this._api(`/api/istina/review-bonus/${clientId}/resolve`, {
        method: 'POST',
        body: { decision },
      });
      await this._loadAll();
      this._notify(decision === 'approve' ? 'отзыв подтверждён, бонусы начислены' : 'заявка отклонена');
    } catch (err) {
      this._notify(err.message);
    }
  }

  async _handleSaveSettings(e) {
    e.preventDefault();
    const check = validateBookingTarget({
      mode: this.settings.bookingMode || 'url',
      url: this.settings.bookingUrl || '',
      internalRoute: this.settings.bookingInternalRoute || 'programs',
    });
    if (!check.ok) {
      this._notify(check.error);
      return;
    }
    const cleanRiderTemplate = Array.isArray(this.settings.riderTemplate)
      ? this.settings.riderTemplate.map((s) => {
          const copy = { ...s };
          delete copy._optionsRaw;
          return copy;
        })
      : this.settings.riderTemplate;
    try {
      const res = await this._api('/api/istina/settings', {
        method: 'PATCH',
        body: {
          ...this.settings,
          riderTemplate: cleanRiderTemplate,
          bookingMode: check.value.mode,
          bookingUrl: check.value.mode === 'url' ? check.value.url : this.settings.bookingUrl,
          bookingInternalRoute: check.value.internalRoute,
        },
      });
      this.settings = res.settings;
      this._notify('настройки студии сохранены');
    } catch (err) {
      this._notify(err.message);
    }
  }

  _updateTierField(index, field, value) {
    const tiers = (this.settings.loyaltyTiers || []).map((t, idx) =>
      idx === index ? { ...t, [field]: field === 'name' ? value : Number(value) || 0 } : t,
    );
    this.settings = { ...this.settings, loyaltyTiers: tiers };
  }

  _addRiderStep(type) {
    const current = Array.isArray(this.settings.riderTemplate) ? this.settings.riderTemplate : [];
    const id = `step_${Date.now()}`;
    const nextStep =
      type === 'text'
        ? { id, type: 'text', title: 'что ещё важно знать?', placeholder: 'свободный ответ гостя', required: false, skippable: true }
        : type === 'slider'
          ? {
              id,
              type: 'slider',
              title: 'насколько комфортно?',
              leftLabel: 'мягко',
              rightLabel: 'глубоко',
              options: ['очень мягко', 'мягко', 'средняя', 'умеренная', 'глубокая'],
              defaultValue: 2,
              required: false,
              skippable: true,
            }
          : type === 'cards'
            ? {
                id,
                type: 'cards',
                title: 'как провести\nсеанс?',
                options: [
                  { id: 'opt_1', title: 'в тишине', subtitle: 'минимум разговоров' },
                  { id: 'opt_2', title: 'можно пообщаться', subtitle: 'в спокойном темпе' },
                ],
                required: false,
                skippable: true,
              }
            : {
                id,
                type: 'multi',
                selectionMode: 'multi',
                title: 'выберите варианты',
                options: ['вариант 1', 'вариант 2'],
                required: false,
                skippable: true,
              };
    this.settings = { ...this.settings, riderTemplate: [...current, nextStep] };
  }

  _moveRiderStep(index, delta) {
    const list = [...(this.settings.riderTemplate || [])];
    const target = index + delta;
    if (target < 0 || target >= list.length) return;
    [list[index], list[target]] = [list[target], list[index]];
    this.settings = { ...this.settings, riderTemplate: list };
  }

  _updateRiderCardOption(stepIdx, optIdx, key, value) {
    const list = (this.settings.riderTemplate || []).map((s, idx) => {
      if (idx !== stepIdx) return s;
      const opts = (s.options || []).map((o, oi) => (oi === optIdx ? { ...o, [key]: value } : o));
      return { ...s, options: opts };
    });
    this.settings = { ...this.settings, riderTemplate: list };
  }

  _updateRiderStep(index, field, value) {
    const list = (this.settings.riderTemplate || []).map((s, idx) => {
      if (idx !== index) return s;
      if (field === 'selectionMode') {
        const nextMode = value === 'single' ? 'single' : 'multi';
        return { ...s, selectionMode: nextMode, type: nextMode };
      }
      if (field === 'optionsText') {
        return {
          ...s,
          _optionsRaw: value,
          options: value.split(',').map((v) => v.trim()).filter(Boolean),
        };
      }
      return { ...s, [field]: value };
    });
    this.settings = { ...this.settings, riderTemplate: list };
  }

  _removeRiderStep(index) {
    const list = (this.settings.riderTemplate || []).filter((_, idx) => idx !== index);
    this.settings = { ...this.settings, riderTemplate: list };
  }

  _renderLogin() {
    return html`
      <div class="admin-login-wrap ${this.isNight ? 'is-night' : ''}">
        <form class="admin-card admin-login-card" @submit=${this._handleLogin}>
          <div class="admin-brand">ИСтИНа</div>
          <h1 class="admin-h1">вход в админку</h1>
          <p class="admin-sub">email, пароль и одноразовый код totp</p>

          <label class="admin-field">
            <span>email</span>
            <input
              type="email"
              required
              .value=${this.loginEmail}
              @input=${(e) => {
                this.loginEmail = e.target.value;
              }}
            />
          </label>
          <label class="admin-field">
            <span>пароль</span>
            <input
              type="password"
              required
              .value=${this.loginPassword}
              @input=${(e) => {
                this.loginPassword = e.target.value;
              }}
            />
          </label>
          <label class="admin-field">
            <span>код totp (6 цифр)</span>
            <input
              type="text"
              inputmode="numeric"
              .value=${this.loginTotp}
              @input=${(e) => {
                this.loginTotp = e.target.value;
              }}
            />
          </label>

          ${this.errorText ? html`<div class="admin-error">${this.errorText}</div>` : nothing}
          <button type="submit" class="btn-primary home-cta-btn">войти</button>
          ${typeof window !== 'undefined' && window.PublicKeyCredential
            ? html`
                <button
                  type="button"
                  class="admin-chip"
                  ?disabled=${this.passkeyBusy}
                  @click=${this._handlePasskeyLogin}
                >
                  ${this.passkeyBusy ? 'проверка' : 'войти по passkey'}
                </button>
              `
            : nothing}
        </form>
      </div>
    `;
  }

  _getCalendarWeekDays() {
    const base = new Date();
    base.setHours(0, 0, 0, 0);
    base.setDate(base.getDate() + this.calendarWeekOffset * 7);
    const fmtWd = new Intl.DateTimeFormat('ru-RU', { weekday: 'short' });
    const days = [];
    for (let i = 0; i < 7; i += 1) {
      const d = new Date(base);
      d.setDate(base.getDate() + i);
      const key = toLocalDateKey(d);
      const count = this.appointments.filter((a) => a.startAt && toLocalDateKey(new Date(a.startAt)) === key).length;
      days.push({
        key,
        weekday: fmtWd.format(d),
        dayNum: d.getDate(),
        count,
      });
    }
    return days;
  }

  async _handleQuickBook(e) {
    e.preventDefault();
    if (this.qbSubmitting) return;
    this.qbError = '';
    this.qbSubmitting = true;
    try {
      let clientId = this.qbClientId ? Number(this.qbClientId) : 0;
      if (!clientId) {
        if (!this.qbGuestName.trim() || !this.qbGuestPhone.trim()) {
          this.qbError = 'выберите гостя из списка или введите имя и телефон';
          this._notify(this.qbError);
          return;
        }
        const created = await this._api('/api/istina/clients/create', {
          method: 'POST',
          body: {
            fullName: this.qbGuestName.trim(),
            phone: this.qbGuestPhone.trim(),
            reuseIfExists: true,
          },
        });
        clientId = created.client?.id;
      }
      if (!clientId) {
        throw new Error('не удалось определить гостя для записи');
      }

      const cleanDate = String(this.qbDate || '').trim();
      const cleanTime = String(this.qbTime || '15:00').trim().slice(0, 5);
      const startDate = new Date(`${cleanDate}T${cleanTime}:00`);
      if (!cleanDate || !Number.isFinite(startDate.getTime())) {
        throw new Error('укажите корректную дату и время записи');
      }
      const endDate = new Date(startDate.getTime() + (Number(this.qbDuration) || 60) * 60000);
      const startIso = startDate.toISOString();
      const endIso = endDate.toISOString();

      const notesParts = [];
      if (this.qbServiceName.trim()) notesParts.push(this.qbServiceName.trim());
      if (this.qbNotes.trim()) notesParts.push(this.qbNotes.trim());

      const cleanSvcName = String(this.qbServiceName || '').trim().toLowerCase();
      const matchedService = cleanSvcName
        ? (this.services || []).find((s) => String(s.name || '').trim().toLowerCase() === cleanSvcName)
        : null;
      await this._api('/api/istina/appointments/create', {
        method: 'POST',
        body: {
          clientId,
          masterId: this.qbMasterId ? Number(this.qbMasterId) : null,
          serviceId: matchedService ? Number(matchedService.id) : null,
          startAt: startIso,
          endAt: endIso,
          notes: notesParts.join(', ') || null,
        },
      });

      this.calendarDate = cleanDate;
      this.qbGuestName = '';
      this.qbGuestPhone = '';
      this.qbNotes = '';
      this.qbError = '';
      await this._loadAll();
      this._notify('запись создана в календаре');
    } catch (err) {
      this.qbError = err.message || 'не удалось создать запись';
      this._notify(this.qbError);
    } finally {
      this.qbSubmitting = false;
    }
  }

  async _handleApptStatus(id, status) {
    try {
      const res = await this._api(`/api/istina/appointments/${id}`, { method: 'PATCH', body: { status } });
      await this._loadAll();
      if (res?.autoDeducted?.length) {
        this._notify(`визит завершён, автосписано расходников: ${res.autoDeducted.length}`);
      } else {
        this._notify('статус записи обновлён');
      }
    } catch (err) {
      this._notify(err.message);
    }
  }

  _startEditAppt(a) {
    this.editingApptId = a.id;
    const d = a.startAt ? new Date(a.startAt) : null;
    const valid = d && Number.isFinite(d.getTime());
    const pad = (n) => String(n).padStart(2, '0');
    this.editApptDate = valid ? toLocalDateKey(d) : this.calendarDate;
    this.editApptTime = valid ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : '12:00';
    const durMin = Math.max(
      15,
      Math.round((Date.parse(a.endAt) - Date.parse(a.startAt)) / 60000) || 60,
    );
    this.editApptDuration = durMin;
    this.editApptMasterId = a.masterId ? String(a.masterId) : '';
    this.editApptNotes = a.notes || '';
  }

  async _saveEditAppt(e) {
    e.preventDefault();
    if (!this.editingApptId) return;
    try {
      const cleanDate = String(this.editApptDate || '').trim();
      const cleanTime = String(this.editApptTime || '12:00').trim().slice(0, 5);
      const startDate = new Date(`${cleanDate}T${cleanTime}:00`);
      if (!cleanDate || !Number.isFinite(startDate.getTime())) {
        throw new Error('укажите корректную дату и время записи');
      }
      const endDate = new Date(startDate.getTime() + (Number(this.editApptDuration) || 60) * 60000);
      const startIso = startDate.toISOString();
      const endIso = endDate.toISOString();
      await this._api(`/api/istina/appointments/${this.editingApptId}`, {
        method: 'PATCH',
        body: {
          startAt: startIso,
          endAt: endIso,
          masterId: this.editApptMasterId ? Number(this.editApptMasterId) : null,
          notes: this.editApptNotes.trim() || null,
        },
      });
      this.editingApptId = null;
      await this._loadAll();
      this._notify('запись обновлена');
    } catch (err) {
      this._notify(err.message);
    }
  }

  async _handleCreateClient(e) {
    e.preventDefault();
    if (!this.newClientName.trim() || !this.newClientPhone.trim()) {
      this._notify('укажите имя и телефон гостя');
      return;
    }
    try {
      await this._api('/api/istina/clients/create', {
        method: 'POST',
        body: {
          fullName: this.newClientName.trim(),
          phone: this.newClientPhone.trim(),
          birthDate: this.newClientBirth.trim() || null,
        },
      });
      this.newClientName = '';
      this.newClientPhone = '';
      this.newClientBirth = '';
      await this._loadAll();
      this._notify('клиент добавлен');
    } catch (err) {
      this._notify(err.message);
    }
  }

  async _handleLogout() {
    try {
      await this._api('/api/auth/logout', { method: 'POST', body: {} });
    } catch {
      // ignore
    }
    this.authenticated = false;
  }

  _toggleTheme() {
    this.isNight = !this.isNight;
    try {
      window.localStorage.setItem('istina_admin_night', this.isNight ? '1' : '0');
    } catch {
      // ignore
    }
  }

  _todayLabel() {
    return new Intl.DateTimeFormat('ru-RU', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    }).format(new Date());
  }

  _formatRiderDate(isoStr) {
    if (!isoStr) return '';
    const d = new Date(isoStr);
    if (!Number.isFinite(d.getTime())) return '';
    return new Intl.DateTimeFormat('ru-RU', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d);
  }

  _formatRiderEntries(answers) {
    if (!answers || typeof answers !== 'object') return [];
    const defaultLabels = {
      intensity: 'сила массажа',
      pressure: 'сила массажа',
      zones: 'акцент',
      silence: 'формат сеанса',
      free_note: 'пожелания',
      temperature: 'температура',
      aroma: 'аромат',
    };
    const defaultSliderOptions = ['очень мягко', 'мягко', 'средняя', 'умеренная', 'глубокая'];
    const templateMap = new Map();
    const optionLabelMap = new Map();
    const sliderOptionsMap = new Map();
    for (const step of this.settings?.riderTemplate || []) {
      if (!step?.id) continue;
      const cleanTitle = String(step.title || '')
        .replace(/\n+/g, ' ')
        .replace(/\?+$/, '')
        .trim();
      if (cleanTitle) templateMap.set(step.id, cleanTitle);
      if (Array.isArray(step.options)) {
        if (step.type === 'slider') {
          sliderOptionsMap.set(step.id, step.options.map((o) => String(o ?? '')));
        }
        const sub = new Map();
        for (const opt of step.options) {
          if (opt && typeof opt === 'object' && opt.id && opt.title) {
            sub.set(String(opt.id), String(opt.title));
          }
        }
        if (sub.size) optionLabelMap.set(step.id, sub);
      }
    }
    const builtInValues = {
      silence: 'в тишине',
      talk: 'можно пообщаться',
    };
    const entries = [];
    for (const [key, rawVal] of Object.entries(answers)) {
      let text = '';
      if (Array.isArray(rawVal)) {
        text = rawVal.map((v) => String(v ?? '').trim()).filter(Boolean).join(', ');
      } else {
        const str = String(rawVal ?? '').trim();
        if (str) {
          const optMap = optionLabelMap.get(key);
          const sliderOpts = sliderOptionsMap.get(key) || ((key === 'intensity' || key === 'pressure') ? defaultSliderOptions : null);
          const numIdx = /^\d+$/.test(str) ? Number(str) : -1;
          text =
            (sliderOpts && numIdx >= 0 && numIdx < sliderOpts.length ? sliderOpts[numIdx] : '') ||
            optMap?.get(str) ||
            builtInValues[str] ||
            str;
        }
      }
      if (!text) continue;
      entries.push({
        label: templateMap.get(key) || defaultLabels[key] || key,
        value: text,
      });
    }
    return entries;
  }

  render() {
    if (!this.sessionChecked) {
      return html`<div class="admin-login-wrap ${this.isNight ? 'is-night' : ''}"><div class="admin-sub">загрузка</div></div>`;
    }
    if (!this.authenticated) return this._renderLogin();

    const todayKey = toLocalDateKey(new Date());
    const todayApptsCount = this.appointments.filter((a) => a.startAt && toLocalDateKey(new Date(a.startAt)) === todayKey).length;

    const currentTabObj = ADMIN_TABS.find((t) => t.id === this.activeTab) || ADMIN_TABS[0];

    const tabBadges = {
      calendar: todayApptsCount,
      rider: this.riders.length,
      hints: this.hints.filter((h) => h.status === 'new').length,
      inventory: this.inventorySummary?.lowStockCount || 0,
    };

    const overviewStats = [
      { tab: 'calendar', value: todayApptsCount, label: 'сегодня' },
      { tab: 'clients', value: this.clients.length, label: 'клиенты' },
      { tab: 'inventory', value: this.inventorySummary?.lowStockCount ?? 0, label: 'к закупке' },
      { tab: 'hints', value: this.hints.filter((h) => h.status === 'new').length, label: 'новые намёки' },
    ];

    return html`
      <div class="admin-shell ${this.isNight ? 'is-night' : ''}">
        <aside class="admin-sidebar">
          <div class="admin-brand-row">
            <span class="admin-brand">ISTINA</span>
          </div>
          <nav class="admin-nav">
            ${ADMIN_TAB_GROUPS.map(
              (group) => html`
                <div class="admin-nav-group">
                  <div class="admin-nav-label">${group.label}</div>
                  ${group.tabs.map(
                    (t) => html`
                      <button
                        type="button"
                        class="admin-tab ${this.activeTab === t.id ? 'is-active' : ''}"
                        @click=${() => {
                          this.activeTab = t.id;
                        }}
                      >
                        <span>${t.label}</span>
                        ${tabBadges[t.id] > 0 ? html`<span class="admin-tab-count">${tabBadges[t.id]}</span>` : nothing}
                      </button>
                    `,
                  )}
                </div>
              `,
            )}
          </nav>

          <div class="admin-sidebar-footer">
            <div class="admin-status-dot-row">
              <span class="admin-dot ${this.pushStatus?.configured ? '' : 'admin-dot--warn'}"></span>
              <span>push: ${this.pushStatus?.configured ? 'активен' : 'dev'}</span>
            </div>
            <div class="admin-status-dot-row">
              <span class="admin-dot ${this.backupStatus?.vkConfigured ? '' : 'admin-dot--warn'}"></span>
              <span>бэкап: ${this.backupStatus?.vkConfigured ? 'vk' : 'локально'}</span>
            </div>
          </div>
        </aside>

        <section class="admin-workspace">
          <header class="admin-workspace-head">
            <div>
              <h1 class="admin-hero-title">${currentTabObj.label}</h1>
              <p class="admin-date-label">${this._todayLabel()}</p>
            </div>
            <div class="admin-head-actions">
              <button
                type="button"
                class="admin-pill-btn"
                @click=${() => {
                  this.spotlightOpen = true;
                  this.spotlightQuery = '';
                  this.updateComplete.then(() => this.querySelector('.admin-spotlight-input')?.focus());
                }}
              >
                поиск <span class="admin-kbd">⌘K</span>
              </button>
              <button type="button" class="admin-pill-btn" @click=${this._toggleTheme}>
                ${this.isNight ? 'светлая' : 'тёмная'}
              </button>
              <button type="button" class="admin-pill-btn" @click=${this._handleLogout}>
                выйти
              </button>
            </div>
          </header>

          ${this.activeTab === 'calendar'
            ? html`
                <div class="admin-overview-bar">
                  <div class="admin-overview-stats">
                    ${overviewStats.map(
                      (m) => html`
                        <button
                          type="button"
                          class="admin-stat-inline"
                          @click=${() => {
                            this.activeTab = m.tab;
                          }}
                        >
                          <span class="admin-stat-val">${m.value}</span>
                          <span class="admin-stat-lbl">${m.label}</span>
                        </button>
                      `,
                    )}
                  </div>
                  <form class="admin-quick-code-form" @submit=${this._handleRedeemCode}>
                    <input
                      class="admin-quick-code-input"
                      type="text"
                      inputmode="numeric"
                      placeholder="код гостя (6 цифр)"
                      .value=${this.redeemCode}
                      @input=${(e) => {
                        this.redeemCode = e.target.value;
                      }}
                    />
                    <button type="submit" class="admin-pill-btn admin-pill-btn--primary">принять</button>
                  </form>
                </div>
              `
            : nothing}

          <div class="admin-panel">
            <main class="admin-main">
          ${this.activeTab === 'calendar'
            ? (() => {
                const weekDays = this._getCalendarWeekDays();
                const dayAppts = this.appointments
                  .filter((a) => a.startAt && toLocalDateKey(new Date(a.startAt)) === this.calendarDate)
                  .sort((a, b) => String(a.startAt).localeCompare(String(b.startAt)));
                const clientMap = new Map(this.clients.map((c) => [c.id, c]));
                const masterMap = new Map(this.masters.map((m) => [m.id, m]));
                return html`
                  ${this._renderBirthdaysCard({ hideIfEmpty: true })}
                  <div class="admin-grid-2">
                    <div class="admin-card admin-stack">
                      <div class="admin-cal-head">
                        <div>
                          <h2 class="admin-h2">календарь записей</h2>
                          <p class="admin-sub">выберите день, чтобы посмотреть записи и поменять статус</p>
                        </div>
                        <div class="admin-row-actions">
                          <button
                            type="button"
                            class="admin-chip"
                            @click=${() => {
                              this.calendarWeekOffset -= 1;
                            }}
                          >
                            ←
                          </button>
                          <button
                            type="button"
                            class="admin-chip"
                            @click=${() => {
                              this.calendarWeekOffset = 0;
                              this.calendarDate = toLocalDateKey(new Date());
                              this.qbDate = this.calendarDate;
                            }}
                          >
                            сегодня
                          </button>
                          <button
                            type="button"
                            class="admin-chip"
                            @click=${() => {
                              this.calendarWeekOffset += 1;
                            }}
                          >
                            →
                          </button>
                        </div>
                      </div>

                      <div class="admin-cal-strip">
                        ${weekDays.map(
                          (d) => html`
                            <button
                              type="button"
                              class="admin-cal-day ${this.calendarDate === d.key ? 'is-active' : ''}"
                              @click=${() => {
                                this.calendarDate = d.key;
                                this.qbDate = d.key;
                              }}
                            >
                              <span class="admin-cal-wd">${d.weekday}</span>
                              <span class="admin-cal-num">${d.dayNum}</span>
                              <span class="admin-cal-cnt">${d.count || ''}</span>
                            </button>
                          `,
                        )}
                      </div>

                      <div class="admin-list">
                        ${dayAppts.length
                          ? dayAppts.map((a) => {
                              const cl = clientMap.get(a.clientId);
                              const ms = masterMap.get(a.masterId);
                              const timeRange = `${toLocalTimeLabel(a.startAt)} - ${toLocalTimeLabel(a.endAt)}`;
                              return html`
                                <div class="admin-list-row">
                                  <div>
                                    <div class="admin-row-title">
                                      ${timeRange} ${cl?.fullName || `клиент #${a.clientId}`}
                                    </div>
                                    <div class="admin-row-meta">
                                      ${ms ? `мастер: ${ms.name}` : 'мастер не выбран'}${a.notes ? `, ${a.notes}` : ''}
                                    </div>
                                    <div class="admin-row-meta">статус: ${this._statusLabel(a.status)}</div>
                                  </div>
                                  <div class="admin-row-actions">
                                    <button
                                      type="button"
                                      class="admin-chip ${this.editingApptId === a.id ? 'is-on' : ''}"
                                      @click=${() => {
                                        if (this.editingApptId === a.id) this.editingApptId = null;
                                        else this._startEditAppt(a);
                                      }}
                                    >
                                      изменить
                                    </button>
                                    <button
                                      type="button"
                                      class="admin-chip ${a.status === 'confirmed' ? 'is-on' : ''}"
                                      @click=${() => this._handleApptStatus(a.id, 'confirmed')}
                                    >
                                      подтвердить
                                    </button>
                                    <button
                                      type="button"
                                      class="admin-chip ${a.status === 'completed' ? 'is-on' : ''}"
                                      @click=${() => this._handleApptStatus(a.id, 'completed')}
                                    >
                                      завершить
                                    </button>
                                    <button
                                      type="button"
                                      class="admin-chip"
                                      @click=${() => this._handleApptStatus(a.id, 'cancelled')}
                                    >
                                      отмена
                                    </button>
                                  </div>
                                </div>
                                ${this.editingApptId === a.id
                                  ? html`
                                      <form class="admin-card admin-stack" @submit=${this._saveEditAppt}>
                                        <div class="admin-row-title">редактировать запись #${a.id}</div>
                                        <div class="admin-grid-2">
                                          <label class="admin-field">
                                            <span>дата</span>
                                            <input
                                              type="date"
                                              class="admin-input"
                                              .value=${this.editApptDate}
                                              @input=${(e) => {
                                                this.editApptDate = e.target.value;
                                              }}
                                            />
                                          </label>
                                          <label class="admin-field">
                                            <span>время</span>
                                            <input
                                              type="time"
                                              class="admin-input"
                                              .value=${this.editApptTime}
                                              @input=${(e) => {
                                                this.editApptTime = e.target.value;
                                              }}
                                            />
                                          </label>
                                        </div>
                                        <div class="admin-grid-2">
                                          <label class="admin-field">
                                            <span>длительность (мин)</span>
                                            <input
                                              type="number"
                                              min="15"
                                              max="300"
                                              step="15"
                                              class="admin-input"
                                              .value=${String(this.editApptDuration)}
                                              @input=${(e) => {
                                                this.editApptDuration = Number(e.target.value) || 60;
                                              }}
                                            />
                                          </label>
                                          <label class="admin-field">
                                            <span>мастер</span>
                                            <select
                                              class="admin-input"
                                              .value=${this.editApptMasterId}
                                              @change=${(e) => {
                                                this.editApptMasterId = e.target.value;
                                              }}
                                            >
                                              <option value="">не выбран</option>
                                              ${this.masters.map(
                                                (m) => html`<option value=${String(m.id)}>${m.name}</option>`,
                                              )}
                                            </select>
                                          </label>
                                        </div>
                                        <label class="admin-field">
                                          <span>заметка</span>
                                          <input
                                            type="text"
                                            class="admin-input"
                                            .value=${this.editApptNotes}
                                            @input=${(e) => {
                                              this.editApptNotes = e.target.value;
                                            }}
                                          />
                                        </label>
                                        <div class="admin-row-actions">
                                          <button type="submit" class="admin-btn-primary">сохранить</button>
                                          <button
                                            type="button"
                                            class="admin-chip"
                                            @click=${() => {
                                              this.editingApptId = null;
                                            }}
                                          >
                                            отмена
                                          </button>
                                        </div>
                                      </form>
                                    `
                                  : nothing}
                              `;
                            })
                          : html`<div class="admin-empty">на ${this.calendarDate} записей пока нет</div>`}
                      </div>
                    </div>

                    <form class="admin-card admin-stack" @submit=${this._handleQuickBook}>
                      <h2 class="admin-h2">быстрая запись</h2>
                      <p class="admin-sub">выберите существующего гостя или сразу введите нового</p>

                      <label class="admin-field">
                        <span>существующий гость</span>
                        <select
                          class="admin-input"
                          .value=${this.qbClientId}
                          @change=${(e) => {
                            this.qbClientId = e.target.value;
                          }}
                        >
                          <option value="">новый гость (ввести ниже)</option>
                          ${this.clients.map(
                            (c) => html`
                              <option value=${String(c.id)}>
                                ${c.fullName || 'без имени'} (${c.phoneFormatted || `#${c.id}`})
                              </option>
                            `,
                          )}
                        </select>
                      </label>

                      ${!this.qbClientId
                        ? html`
                            <div class="admin-inline-form">
                              <input
                                class="admin-input"
                                type="text"
                                placeholder="имя гостя"
                                .value=${this.qbGuestName}
                                @input=${(e) => {
                                  this.qbGuestName = e.target.value;
                                }}
                              />
                              <input
                                class="admin-input"
                                type="tel"
                                placeholder="+7 999 000 00 00"
                                .value=${this.qbGuestPhone}
                                @input=${(e) => {
                                  this.qbGuestPhone = e.target.value;
                                }}
                              />
                            </div>
                          `
                        : nothing}

                      <div class="admin-inline-form">
                        <label class="admin-field" style="flex: 1">
                          <span>дата</span>
                          <input
                            type="date"
                            .value=${this.qbDate}
                            @input=${(e) => {
                              this.qbDate = e.target.value;
                            }}
                          />
                        </label>
                        <label class="admin-field" style="width: 120px">
                          <span>время</span>
                          <input
                            type="time"
                            .value=${this.qbTime}
                            @input=${(e) => {
                              this.qbTime = e.target.value;
                            }}
                          />
                        </label>
                      </div>

                      <div class="admin-row-actions">
                        ${QUICK_SLOTS.map(
                          (slot) => html`
                            <button
                              type="button"
                              class="admin-chip ${this.qbTime === slot ? 'is-on' : ''}"
                              @click=${() => {
                                this.qbTime = slot;
                              }}
                            >
                              ${slot}
                            </button>
                          `,
                        )}
                      </div>

                      <div class="admin-inline-form">
                        <label class="admin-field" style="flex: 1">
                          <span>мастер</span>
                          <select
                            class="admin-input"
                            .value=${this.qbMasterId}
                            @change=${(e) => {
                              this.qbMasterId = e.target.value;
                            }}
                          >
                            <option value="">мастер не выбран</option>
                            ${this.masters.map(
                              (m) => html`<option value=${String(m.id)}>${m.name}</option>`,
                            )}
                          </select>
                        </label>
                        <label class="admin-field" style="width: 120px">
                          <span>длительность</span>
                          <select
                            class="admin-input"
                            .value=${String(this.qbDuration)}
                            @change=${(e) => {
                              this.qbDuration = Number(e.target.value) || 60;
                            }}
                          >
                            <option value="60">60 мин</option>
                            <option value="90">90 мин</option>
                            <option value="120">120 мин</option>
                          </select>
                        </label>
                      </div>

                      <label class="admin-field">
                        <span>процедура</span>
                        <input
                          type="text"
                          placeholder="тайга и тёплые камни"
                          .value=${this.qbServiceName}
                          @input=${(e) => {
                            this.qbServiceName = e.target.value;
                          }}
                        />
                      </label>

                      <label class="admin-field">
                        <span>заметка массажисту (шифруется)</span>
                        <input
                          type="text"
                          placeholder="например: тишина, бережно в шее"
                          .value=${this.qbNotes}
                          @input=${(e) => {
                            this.qbNotes = e.target.value;
                          }}
                        />
                      </label>

                      ${this.qbError ? html`<p class="admin-error">${this.qbError}</p>` : nothing}
                      <button type="submit" class="btn-primary home-cta-btn" ?disabled=${this.qbSubmitting}>
                        ${this.qbSubmitting ? 'записываем' : 'записать гостя'}
                      </button>
                    </form>
                  </div>
                `;
              })()
            : nothing}

          ${this.activeTab === 'clients'
            ? html`
                <div class="admin-card">
                  <h2 class="admin-h2">клиенты и история посещений</h2>
                  <p class="admin-sub">поиск по имени или номеру телефона, без раздела «здоровье» и аватарок</p>
                  <form class="admin-inline-form" @submit=${this._searchClients}>
                    <input
                      class="admin-input"
                      type="search"
                      placeholder="поиск: имя или +7..."
                      .value=${this.searchQuery}
                      @input=${(e) => {
                        this.searchQuery = e.target.value;
                        if (!this.searchQuery.trim() && this._clientsSearchFiltered) {
                          this._clientsSearchFiltered = false;
                          this._searchClients({ preventDefault() {} });
                        }
                      }}
                    />
                    <button type="submit" class="btn-primary home-cta-btn admin-btn-sm">найти</button>
                  </form>

                  <form class="admin-inline-form" @submit=${this._handleCreateClient}>
                    <input
                      class="admin-input"
                      type="text"
                      placeholder="добавить гостя: имя"
                      .value=${this.newClientName}
                      @input=${(e) => {
                        this.newClientName = e.target.value;
                      }}
                    />
                    <input
                      class="admin-input"
                      type="tel"
                      placeholder="+7 999 000 00 00"
                      .value=${this.newClientPhone}
                      @input=${(e) => {
                        this.newClientPhone = e.target.value;
                      }}
                    />
                    <input
                      class="admin-input admin-input-narrow"
                      type="text"
                      placeholder="дд.мм"
                      .value=${this.newClientBirth}
                      @input=${(e) => {
                        this.newClientBirth = e.target.value;
                      }}
                    />
                    <button type="submit" class="btn-secondary home-cta-btn admin-btn-sm">+ добавить</button>
                  </form>

                  <div class="admin-list">
                    ${(() => {
                      const q = String(this.searchQuery || '').trim().toLowerCase();
                      const loyaltyByClient = new Map((this.loyaltyAccounts || []).map((a) => [a.clientId, a]));
                      const visibleClients = q
                        ? (this.clients || []).filter((c) => {
                            const hay = `${c.fullName || ''} ${c.phoneFormatted || ''} ${c.phone || ''} ${c.birthDate || ''} #${c.id}`.toLowerCase();
                            return hay.includes(q);
                          })
                        : this.clients || [];
                      return visibleClients.length
                        ? visibleClients.map((c) => {
                            const visits = Math.max(
                              Number(c.visitsCount || 0),
                              Number(loyaltyByClient.get(c.id)?.visitsCount || 0),
                            );
                            return html`
                              <div class="admin-list-row">
                                <div>
                                  <div class="admin-row-title">${c.fullName || 'без имени'}</div>
                                  <div class="admin-row-meta">
                                    ${c.phoneFormatted || 'телефон не указан'}, визитов: ${visits}
                                  </div>
                                </div>
                                <div class="admin-row-meta">
                                  ${c.birthDate ? `др ${c.birthDate}` : ''}
                                  ${c.metadata?.heightCm ? `, ${c.metadata.heightCm} см` : ''}
                                  ${c.metadata?.weightKg ? `, ${c.metadata.weightKg} кг` : ''}
                                </div>
                              </div>
                            `;
                          })
                        : html`<div class="admin-empty">пока нет клиентов по этому запросу</div>`;
                    })()}
                  </div>
                </div>

                <div class="admin-grid-2" style="margin-top: 16px">
                  ${this._renderBirthdaysCard({ hideIfEmpty: false })}
                  <div class="admin-card admin-stack">
                    <h2 class="admin-h2">оценки визитов</h2>
                    <p class="admin-sub">обратная связь с экрана «как вам визит?»</p>
                    <div class="admin-list">
                      ${this.ratings.length
                        ? this.ratings.map(
                            (r) => html`
                              <div class="admin-list-row">
                                <div class="admin-row-title">оценка ${r.score}%</div>
                                <div class="admin-row-meta">клиент #${r.clientId || 'гость'}</div>
                              </div>
                            `,
                          )
                        : html`<div class="admin-empty">оценок пока нет</div>`}
                    </div>
                  </div>

                  <div class="admin-card admin-stack">
                    <h2 class="admin-h2">приватность 152-фз</h2>
                    <p class="admin-sub">экспорт, отзыв согласия или анонимизация данных по номеру телефона</p>
                    <input
                      class="admin-input"
                      type="tel"
                      placeholder="+7 (999) 000-00-00"
                      .value=${this.privacyPhone}
                      @input=${(e) => {
                        this.privacyPhone = e.target.value;
                      }}
                    />
                    <div class="admin-row-actions">
                      <button type="button" class="admin-chip" @click=${() => this._handlePrivacyAction('export')}>
                        экспорт json
                      </button>
                      <button
                        type="button"
                        class="admin-chip"
                        @click=${() => this._handlePrivacyAction('revoke-consent')}
                      >
                        отозвать согласие
                      </button>
                      <button type="button" class="admin-chip" @click=${() => this._handlePrivacyAction('delete')}>
                        удалить пдн
                      </button>
                    </div>
                  </div>
                </div>
              `
            : nothing}

          ${this.activeTab === 'rider'
            ? html`
                <div class="admin-stack">
                  <div class="admin-rider-subbar">
                    <div class="admin-row-actions">
                      <button
                        type="button"
                        class="admin-chip ${this.riderSubTab !== 'builder' ? 'is-on' : ''}"
                        @click=${() => {
                          this.riderSubTab = 'recent';
                        }}
                      >
                        последние райдеры (${this.riders.length})
                      </button>
                      <button
                        type="button"
                        class="admin-chip ${this.riderSubTab === 'builder' ? 'is-on' : ''}"
                        @click=${() => {
                          this.riderSubTab = 'builder';
                        }}
                      >
                        конструктор вопросов
                      </button>
                    </div>
                  </div>

                  ${this.riderSubTab !== 'builder'
                    ? html`
                        <div class="admin-card admin-stack">
                          <div class="admin-rider-head">
                            <div>
                              <h2 class="admin-h2">последние заполненные райдеры</h2>
                              <p class="admin-sub">
                                имя гостя, последние 4 цифры телефона и актуальные предпочтения перед сеансом
                              </p>
                            </div>
                            <input
                              class="admin-input admin-rider-search"
                              type="search"
                              placeholder="поиск по имени или 4 цифрам"
                              .value=${this.riderSearchQuery}
                              @input=${(e) => {
                                this.riderSearchQuery = e.target.value;
                              }}
                            />
                          </div>

                          <div class="admin-list">
                            ${(() => {
                              const q = String(this.riderSearchQuery || '').trim().toLowerCase();
                              const filtered = q
                                ? this.riders.filter(
                                    (r) =>
                                      String(r.clientName || '').toLowerCase().includes(q) ||
                                      String(r.phoneLast4 || '').includes(q),
                                  )
                                : this.riders;
                              if (!filtered.length) {
                                return html`<div class="admin-empty">
                                  ${q ? 'ничего не найдено по этому запросу' : 'заполненных райдеров пока нет'}
                                </div>`;
                              }
                              return filtered.map((r) => {
                                const entries = this._formatRiderEntries(r.answers);
                                const dateLabel = this._formatRiderDate(r.updatedAt);
                                return html`
                                  <div class="admin-rider-card">
                                    <div class="admin-rider-card-top">
                                      <div class="admin-rider-guest">
                                        <span class="admin-row-title">${r.clientName || 'гость'}</span>
                                        ${r.phoneLast4
                                          ? html`<span class="admin-rider-last4">**** ${r.phoneLast4}</span>`
                                          : html`<span class="admin-rider-last4 is-muted">без номера</span>`}
                                      </div>
                                      ${dateLabel
                                        ? html`<span class="admin-row-meta">${dateLabel}</span>`
                                        : nothing}
                                    </div>
                                    ${entries.length
                                      ? html`
                                          <div class="admin-rider-answers">
                                            ${entries.map(
                                              (entry) => html`
                                                <div class="admin-rider-answer-item">
                                                  <span class="admin-rider-answer-k">${entry.label}</span>
                                                  <span class="admin-rider-answer-v">${entry.value}</span>
                                                </div>
                                              `,
                                            )}
                                          </div>
                                        `
                                      : nothing}
                                    ${r.masseurNotes
                                      ? html`
                                          <div class="admin-rider-note">
                                            <span class="admin-rider-answer-k">заметка массажисту</span>
                                            <span class="admin-rider-answer-v">${r.masseurNotes}</span>
                                          </div>
                                        `
                                      : nothing}
                                  </div>
                                `;
                              });
                            })()}
                          </div>
                        </div>
                      `
                    : html`
                <div class="admin-grid-2">
                  <form class="admin-card admin-stack" @submit=${this._handleSaveSettings}>
                    <h2 class="admin-h2">конструктор райдера гостя</h2>
                    <p class="admin-sub">
                      добавляйте вопросы, меняйте порядок и сохраняйте, изменения сразу появятся у клиентов
                    </p>
                    <label class="admin-field">
                      <span>масштаб текста в райдере: ${this.settings.riderFontScale ?? 100}%</span>
                      <input
                        type="range"
                        min="75"
                        max="125"
                        step="5"
                        .value=${String(this.settings.riderFontScale ?? 100)}
                        @input=${(e) => {
                          this.settings = { ...this.settings, riderFontScale: Number(e.target.value) || 100 };
                        }}
                      />
                    </label>
                    <div class="admin-row-actions">
                      <button type="button" class="admin-chip" @click=${() => this._addRiderStep('slider')}>
                        + ползунок
                      </button>
                      <button type="button" class="admin-chip" @click=${() => this._addRiderStep('multi')}>
                        + выбор плашек
                      </button>
                      <button type="button" class="admin-chip" @click=${() => this._addRiderStep('cards')}>
                        + 2 карточки
                      </button>
                      <button type="button" class="admin-chip" @click=${() => this._addRiderStep('text')}>
                        + свободный текст
                      </button>
                    </div>

                    <div class="admin-list">
                      ${(this.settings.riderTemplate || []).map(
                        (step, idx, arr) => html`
                          <div class="admin-list-row" style="align-items: flex-start">
                            <div class="admin-stack" style="flex: 1; min-width: 200px">
                              <div class="admin-row-meta">
                                шаг ${idx + 1}:
                                ${step.type === 'text'
                                  ? 'свободный текст'
                                  : step.type === 'slider'
                                    ? 'ползунок'
                                    : step.type === 'cards'
                                      ? '2 карточки'
                                      : 'выбор плашек'}
                              </div>
                              <input
                                class="admin-input"
                                type="text"
                                placeholder="вопрос"
                                .value=${step.title || ''}
                                @input=${(e) => this._updateRiderStep(idx, 'title', e.target.value)}
                              />
                              ${step.type === 'text'
                                ? html`
                                    <input
                                      class="admin-input"
                                      type="text"
                                      placeholder="подсказка в поле ввода"
                                      .value=${step.placeholder || ''}
                                      @input=${(e) => this._updateRiderStep(idx, 'placeholder', e.target.value)}
                                    />
                                  `
                                : step.type === 'multi' || step.type === 'single'
                                  ? html`
                                      <input
                                        class="admin-input"
                                        type="text"
                                        placeholder="варианты через запятую"
                                        .value=${step._optionsRaw !== undefined
                                          ? step._optionsRaw
                                          : Array.isArray(step.options)
                                            ? step.options.join(', ')
                                            : ''}
                                        @input=${(e) => this._updateRiderStep(idx, 'optionsText', e.target.value)}
                                      />
                                      <div class="admin-row-actions">
                                        ${(() => {
                                          const isSingle =
                                            step.selectionMode === 'single' ||
                                            (step.type === 'single' && step.selectionMode !== 'multi');
                                          return html`
                                            <button
                                              type="button"
                                              class="admin-chip ${isSingle ? 'is-on' : ''}"
                                              @click=${() => this._updateRiderStep(idx, 'selectionMode', 'single')}
                                            >
                                              один вариант
                                            </button>
                                            <button
                                              type="button"
                                              class="admin-chip ${!isSingle ? 'is-on' : ''}"
                                              @click=${() => this._updateRiderStep(idx, 'selectionMode', 'multi')}
                                            >
                                              несколько
                                            </button>
                                          `;
                                        })()}
                                        <button
                                          type="button"
                                          class="admin-chip ${step.required === true ? 'is-on' : ''}"
                                          @click=${() => this._updateRiderStep(idx, 'required', step.required !== true)}
                                        >
                                          ${step.required === true ? 'обязательный' : 'необязательный'}
                                        </button>
                                      </div>
                                    `
                                  : step.type === 'slider'
                                    ? html`
                                        <div class="admin-inline-form">
                                          <input
                                            class="admin-input"
                                            type="text"
                                            placeholder="левая подпись"
                                            .value=${step.leftLabel || ''}
                                            @input=${(e) => this._updateRiderStep(idx, 'leftLabel', e.target.value)}
                                          />
                                          <input
                                            class="admin-input"
                                            type="text"
                                            placeholder="правая подпись"
                                            .value=${step.rightLabel || ''}
                                            @input=${(e) => this._updateRiderStep(idx, 'rightLabel', e.target.value)}
                                          />
                                        </div>
                                        <input
                                          class="admin-input"
                                          type="text"
                                          placeholder="все значения через запятую (минимум 2), например: мягкая, умеренная, интенсивная"
                                          .value=${step._optionsRaw !== undefined
                                            ? step._optionsRaw
                                            : Array.isArray(step.options)
                                              ? step.options.join(', ')
                                              : ''}
                                          @input=${(e) => this._updateRiderStep(idx, 'optionsText', e.target.value)}
                                        />
                                      `
                                    : step.type === 'cards'
                                      ? html`
                                          ${(step.options || []).map(
                                            (opt, oi) => html`
                                              <div class="admin-inline-form">
                                                <input
                                                  class="admin-input"
                                                  type="text"
                                                  placeholder="заголовок карточки"
                                                  .value=${opt.title || ''}
                                                  @input=${(e) =>
                                                    this._updateRiderCardOption(idx, oi, 'title', e.target.value)}
                                                />
                                                <input
                                                  class="admin-input"
                                                  type="text"
                                                  placeholder="подпись"
                                                  .value=${opt.subtitle || ''}
                                                  @input=${(e) =>
                                                    this._updateRiderCardOption(idx, oi, 'subtitle', e.target.value)}
                                                />
                                              </div>
                                            `,
                                          )}
                                        `
                                      : nothing}
                            </div>
                            <div class="admin-row-actions">
                              <button
                                type="button"
                                class="admin-chip"
                                ?disabled=${idx === 0}
                                @click=${() => this._moveRiderStep(idx, -1)}
                              >
                                ↑
                              </button>
                              <button
                                type="button"
                                class="admin-chip"
                                ?disabled=${idx === arr.length - 1}
                                @click=${() => this._moveRiderStep(idx, 1)}
                              >
                                ↓
                              </button>
                              <button type="button" class="admin-chip" @click=${() => this._removeRiderStep(idx)}>
                                удалить
                              </button>
                            </div>
                          </div>
                        `,
                      )}
                    </div>

                    <button type="submit" class="btn-primary home-cta-btn">сохранить шаблон райдера</button>
                  </form>

                  <div class="admin-card admin-preview-col">
                    <h2 class="admin-h2">живой предпросмотр у гостя</h2>
                    <p class="admin-sub">можно кликать шаги «далее» и «назад» прямо здесь</p>
                    <div class="admin-rider-phone">
                      <istina-rider-flow
                        .steps=${this.settings.riderTemplate?.length ? this.settings.riderTemplate : undefined}
                        .fontScale=${this.settings.riderFontScale ?? 100}
                        .previewOnly=${true}
                        @istina:rider-saved=${() => this._notify('предпросмотр райдера пройден до конца')}
                        @istina:rider-close=${() => {}}
                      ></istina-rider-flow>
                    </div>
                  </div>
                </div>
                    `}
                </div>
              `
            : nothing}

          ${this.activeTab === 'hints'
            ? html`
                <div class="admin-card">
                  <h2 class="admin-h2">намёки на подарки</h2>
                  <p class="admin-sub">кто и на какую процедуру попросил деликатно намекнуть близкому</p>
                  <div class="admin-list">
                    ${this.hints.length
                      ? this.hints.map(
                          (h) => html`
                            <div class="admin-list-row">
                              <div>
                                <div class="admin-row-title">${h.serviceTitle}</div>
                                <div class="admin-row-meta">
                                  получатель: ${h.recipientName || 'не указано'}, ${h.recipientPhone}
                                </div>
                              </div>
                              <div class="admin-row-actions">
                                <button
                                  type="button"
                                  class="admin-chip ${h.status === 'contacted' ? 'is-on' : ''}"
                                  @click=${() => this._setHintStatus(h.id, 'contacted')}
                                >
                                  связались
                                </button>
                                <button
                                  type="button"
                                  class="admin-chip ${h.status === 'completed' ? 'is-on' : ''}"
                                  @click=${() => this._setHintStatus(h.id, 'completed')}
                                >
                                  выполнено
                                </button>
                              </div>
                            </div>
                          `,
                        )
                      : html`<div class="admin-empty">входящих намёков пока нет</div>`}
                  </div>
                </div>
              `
            : nothing}

          ${this.activeTab === 'loyalty'
            ? html`
                <div class="admin-grid-2">
                  <form class="admin-card" @submit=${this._handleRedeemCode}>
                    <h2 class="admin-h2">списать баллы по коду</h2>
                    <p class="admin-sub">введите 6-значный код гостя, процедура подтянется автоматически</p>
                    <label class="admin-field">
                      <span>код гостя</span>
                      <input
                        type="text"
                        placeholder="123 456"
                        .value=${this.redeemCode}
                        @input=${(e) => {
                          this.redeemCode = e.target.value;
                        }}
                      />
                    </label>
                    <label class="admin-field">
                      <span>списать баллов (до ${this.settings.loyaltyMaxSpendPercent ?? 10}% от услуги)</span>
                      <input
                        type="number"
                        min="0"
                        .value=${String(this.redeemPoints)}
                        @input=${(e) => {
                          this.redeemPoints = Number(e.target.value) || 0;
                        }}
                      />
                    </label>
                    <button type="submit" class="btn-primary home-cta-btn">подтвердить списание</button>
                  </form>

                  <form class="admin-card" @submit=${this._handleSaveSettings}>
                    <h2 class="admin-h2">названия уровней лояльности</h2>
                    <p class="admin-sub">изменяются прямо здесь и сразу обновляются у гостей</p>
                    ${(this.settings.loyaltyTiers || []).map(
                      (tier, idx) => html`
                        <div class="admin-tier-edit">
                          <input
                            type="text"
                            .value=${tier.name}
                            @input=${(e) => this._updateTierField(idx, 'name', e.target.value)}
                          />
                          <input
                            type="number"
                            class="admin-input-narrow"
                            .value=${String(tier.percent)}
                            @input=${(e) => this._updateTierField(idx, 'percent', e.target.value)}
                          />
                          <span class="admin-row-meta">%</span>
                        </div>
                      `,
                    )}
                    <div class="admin-inline-form" style="margin-top: 12px">
                      <label class="admin-field" style="flex: 1">
                        <span>макс. списание баллами (%)</span>
                        <input
                          type="number"
                          min="1"
                          max="100"
                          .value=${String(this.settings.loyaltyMaxSpendPercent ?? 10)}
                          @input=${(e) => {
                            this.settings = {
                              ...this.settings,
                              loyaltyMaxSpendPercent: Math.max(1, Math.min(100, Number(e.target.value) || 1)),
                            };
                          }}
                        />
                      </label>
                      <label class="admin-field" style="flex: 1">
                        <span>срок жизни баллов (дней, 0 = бессрочно)</span>
                        <input
                          type="number"
                          min="0"
                          max="1825"
                          .value=${String(this.settings.loyaltyPointsTtlDays ?? 0)}
                          @input=${(e) => {
                            this.settings = {
                              ...this.settings,
                              loyaltyPointsTtlDays: Math.max(0, Math.min(1825, Number(e.target.value) || 0)),
                            };
                          }}
                        />
                      </label>
                    </div>
                    <button type="submit" class="btn-primary home-cta-btn">сохранить правила лояльности</button>
                  </form>
                </div>

                <div class="admin-grid-2" style="margin-top: 16px">
                  <form class="admin-card admin-stack" @submit=${this._handleSaveSettings}>
                    <h2 class="admin-h2">бонус за отзыв на Яндекс Картах</h2>
                    <p class="admin-sub">показывается гостю один раз после первого завершённого визита</p>
                    <div class="admin-row-actions">
                      <button
                        type="button"
                        class="admin-chip ${this.settings.reviewBonusEnabled ? 'is-on' : ''}"
                        @click=${() => {
                          this.settings = { ...this.settings, reviewBonusEnabled: !this.settings.reviewBonusEnabled };
                        }}
                      >
                        ${this.settings.reviewBonusEnabled ? 'включено' : 'выключено'}
                      </button>
                    </div>
                    <label class="admin-field">
                      <span>ссылка на карточку в Яндекс Картах</span>
                      <input
                        type="text"
                        placeholder="https://yandex.ru/maps/org/..."
                        .value=${this.settings.reviewBonusUrl || ''}
                        @input=${(e) => {
                          this.settings = { ...this.settings, reviewBonusUrl: e.target.value };
                        }}
                      />
                    </label>
                    <div class="admin-inline-form">
                      <label class="admin-field" style="flex: 1">
                        <span>бонусов за отзыв</span>
                        <input
                          type="number"
                          min="0"
                          max="50000"
                          .value=${String(this.settings.reviewBonusPoints ?? 1000)}
                          @input=${(e) => {
                            this.settings = { ...this.settings, reviewBonusPoints: Number(e.target.value) || 0 };
                          }}
                        />
                      </label>
                      <label class="admin-field" style="flex: 1">
                        <span>модерация (часов)</span>
                        <input
                          type="number"
                          min="1"
                          max="720"
                          .value=${String(this.settings.reviewBonusModerationHours ?? 24)}
                          @input=${(e) => {
                            this.settings = { ...this.settings, reviewBonusModerationHours: Number(e.target.value) || 24 };
                          }}
                        />
                      </label>
                    </div>
                    <label class="admin-field">
                      <span>заголовок предложения</span>
                      <input
                        type="text"
                        .value=${this.settings.reviewBonusTitle || ''}
                        @input=${(e) => {
                          this.settings = { ...this.settings, reviewBonusTitle: e.target.value };
                        }}
                      />
                    </label>
                    <label class="admin-field">
                      <span>подзаголовок</span>
                      <input
                        type="text"
                        .value=${this.settings.reviewBonusSubtitle || ''}
                        @input=${(e) => {
                          this.settings = { ...this.settings, reviewBonusSubtitle: e.target.value };
                        }}
                      />
                    </label>
                    <label class="admin-field">
                      <span>текст срока модерации (после возврата гостя)</span>
                      <input
                        type="text"
                        placeholder="в течение 24 часов"
                        .value=${this.settings.reviewBonusModerationText || ''}
                        @input=${(e) => {
                          this.settings = { ...this.settings, reviewBonusModerationText: e.target.value };
                        }}
                      />
                    </label>
                    <button type="submit" class="btn-primary home-cta-btn">сохранить настройки отзыва</button>
                  </form>

                  <div class="admin-card admin-stack">
                    <h2 class="admin-h2">проверка отзывов на Яндекс Картах</h2>
                    <p class="admin-sub">
                      ожидают проверки: ${(this.reviewBonusClaims || []).filter((c) => c.status === 'pending').length}
                    </p>
                    <div class="admin-list">
                      ${(this.reviewBonusClaims || []).length
                        ? this.reviewBonusClaims.map((c) => {
                            const yaFullName = [c.yandexFirstName, c.yandexLastName].filter(Boolean).join(' ').trim();
                            const yaHandle = c.yandexLogin ? `@${c.yandexLogin}` : c.yandexEmail || '';
                            return html`
                              <div class="admin-list-row">
                                <div>
                                  <div class="admin-row-title">${yaFullName || c.clientName}</div>
                                  <div class="admin-row-meta">
                                    ${yaHandle ? `Яндекс: ${yaHandle}` : 'Яндекс ID без логина'}
                                    ${yaFullName && c.clientName && yaFullName !== c.clientName
                                      ? `, в приложении: ${c.clientName}`
                                      : ''}
                                  </div>
                                  <div class="admin-row-meta">
                                    +${c.points} б, статус:
                                    ${c.status === 'pending'
                                      ? c.overdue
                                        ? 'нужно проверить (срок истёк)'
                                        : 'на проверке'
                                      : c.status === 'approved'
                                        ? 'подтверждён'
                                        : 'отклонён'}
                                  </div>
                                </div>
                                ${c.status === 'pending'
                                  ? html`
                                      <div class="admin-row-actions">
                                        <button
                                          type="button"
                                          class="admin-chip is-on"
                                          @click=${() => this._handleResolveReviewBonus(c.clientId, 'approve')}
                                        >
                                          подтвердить +${c.points} б
                                        </button>
                                        <button
                                          type="button"
                                          class="admin-chip"
                                          @click=${() => this._handleResolveReviewBonus(c.clientId, 'reject')}
                                        >
                                          отклонить
                                        </button>
                                      </div>
                                    `
                                  : nothing}
                              </div>
                            `;
                          })
                        : html`<div class="admin-empty">заявок на проверку отзывов пока нет</div>`}
                    </div>
                  </div>
                </div>

                <div class="admin-card admin-stack" style="margin-top: 16px">
                  <h2 class="admin-h2">балансы и ручная корректировка</h2>
                  <p class="admin-sub">быстрое начисление или списание баллов и учёт визита по аккаунту</p>
                  <div class="admin-list">
                    ${this.loyaltyAccounts.length
                      ? this.loyaltyAccounts.map(
                          (acc) => html`
                            <div class="admin-list-row">
                              <div>
                                <div class="admin-row-title">карта ${acc.cardNumber}</div>
                                <div class="admin-row-meta">
                                  клиент #${acc.clientId}, ${acc.points} баллов, визитов: ${acc.visitsCount || 0}
                                </div>
                              </div>
                              <div class="admin-row-actions">
                                <button
                                  type="button"
                                  class="admin-chip"
                                  @click=${() => this._handleAdjustLoyalty(acc.clientId, 100, 0)}
                                >
                                  +100 б
                                </button>
                                <button
                                  type="button"
                                  class="admin-chip"
                                  @click=${() => this._handleAdjustLoyalty(acc.clientId, -100, 0)}
                                >
                                  -100 б
                                </button>
                                <button
                                  type="button"
                                  class="admin-chip"
                                  @click=${() => this._handleAdjustLoyalty(acc.clientId, 0, 1)}
                                >
                                  +1 визит
                                </button>
                              </div>
                            </div>
                          `,
                        )
                      : html`<div class="admin-empty">карт лояльности пока нет</div>`}
                  </div>
                </div>
              `
            : nothing}

          ${this.activeTab === 'passes'
            ? (() => {
                const clientMap = new Map(this.clients.map((c) => [c.id, c]));
                const certOb = this._getCertOnboarding();
                return html`
                  ${this.lastClaimUrl
                    ? html`
                        <div class="admin-card admin-claim-banner">
                          <div>
                            <div class="admin-row-title">одноразовая ссылка выдачи</div>
                            <div class="admin-row-meta" style="word-break: break-all">${this.lastClaimUrl}</div>
                          </div>
                          <div class="admin-row-actions">
                            <button
                              type="button"
                              class="admin-chip is-on"
                              @click=${() => {
                                navigator.clipboard?.writeText(this.lastClaimUrl).catch(() => {});
                                this._notify('ссылка скопирована');
                              }}
                            >
                              скопировать
                            </button>
                            <a
                              class="admin-chip"
                              href=${this.lastClaimUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              открыть
                            </a>
                          </div>
                        </div>
                      `
                    : nothing}

                  <div class="admin-grid-2">
                    <div class="admin-card admin-stack">
                      <h2 class="admin-h2">абонементы (быстрое списание)</h2>
                      <form class="admin-stack" @submit=${this._handleCreateSub}>
                        <div class="admin-inline-form">
                          <input
                            class="admin-input"
                            type="text"
                            .value=${this.newSubTitle}
                            @input=${(e) => {
                              this.newSubTitle = e.target.value;
                            }}
                          />
                          <input
                            class="admin-input admin-input-narrow"
                            type="number"
                            min="1"
                            max="30"
                            .value=${String(this.newSubTotal)}
                            @input=${(e) => {
                              this.newSubTotal = Number(e.target.value) || 5;
                            }}
                          />
                        </div>
                        <label class="admin-field">
                          <span>кому выдать</span>
                          <select
                            class="admin-input"
                            .value=${this.newSubClientId}
                            @change=${(e) => {
                              this.newSubClientId = e.target.value;
                            }}
                          >
                            <option value="">по ссылке (гость заберёт сам)</option>
                            ${this.clients.map(
                              (c) => html`
                                <option value=${String(c.id)}>
                                  ${c.fullName || 'без имени'} (${c.phoneFormatted || `#${c.id}`})
                                </option>
                              `,
                            )}
                          </select>
                        </label>
                        <button type="submit" class="btn-primary home-cta-btn">
                          ${this.newSubClientId ? 'выдать гостю' : 'выпустить и получить ссылку'}
                        </button>
                      </form>
                      <div class="admin-list">
                        ${this.subscriptions.length
                          ? this.subscriptions.map((s) => {
                              const owner = s.clientId ? clientMap.get(s.clientId) : null;
                              return html`
                                <div class="admin-list-row">
                                  <div>
                                    <div class="admin-row-title">${s.title}</div>
                                    <div class="admin-row-meta">
                                      использовано ${s.usedVisits} из ${s.totalVisits},
                                      ${s.clientId
                                        ? `гость: ${owner?.fullName || `#${s.clientId}`}`
                                        : 'ожидает активации по ссылке'}
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    class="btn-primary home-cta-btn admin-btn-sm"
                                    ?disabled=${s.usedVisits >= s.totalVisits}
                                    @click=${() => this._handleConsumeSub(s.id)}
                                  >
                                    списать 1 визит
                                  </button>
                                </div>
                              `;
                            })
                          : html`<div class="admin-empty">абонементов пока нет</div>`}
                      </div>
                    </div>

                    <div class="admin-card admin-stack">
                      <h2 class="admin-h2">сертификаты (депозит / услуга)</h2>
                      <form class="admin-stack" @submit=${this._handleCreateCert}>
                        <div class="admin-row-actions">
                          <button
                            type="button"
                            class="admin-chip ${this.newCertKind === 'deposit' ? 'is-on' : ''}"
                            @click=${() => {
                              this.newCertKind = 'deposit';
                            }}
                          >
                            депозит
                          </button>
                          <button
                            type="button"
                            class="admin-chip ${this.newCertKind === 'service' ? 'is-on' : ''}"
                            @click=${() => {
                              this.newCertKind = 'service';
                            }}
                          >
                            на услугу
                          </button>
                        </div>
                        ${this.newCertKind === 'deposit'
                          ? html`
                              <label class="admin-field">
                                <span>номинал (₽)</span>
                                <input
                                  type="number"
                                  min="500"
                                  step="500"
                                  .value=${String(this.newCertAmount)}
                                  @input=${(e) => {
                                    this.newCertAmount = Number(e.target.value) || 0;
                                  }}
                                />
                              </label>
                            `
                          : html`
                              <label class="admin-field">
                                <span>название услуги</span>
                                <input
                                  type="text"
                                  .value=${this.newCertService}
                                  @input=${(e) => {
                                    this.newCertService = e.target.value;
                                  }}
                                />
                              </label>
                            `}
                        <label class="admin-field">
                          <span>кому выдать</span>
                          <select
                            class="admin-input"
                            .value=${this.newCertClientId}
                            @change=${(e) => {
                              this.newCertClientId = e.target.value;
                            }}
                          >
                            <option value="">по ссылке (с онбордингом подарка)</option>
                            ${this.clients.map(
                              (c) => html`
                                <option value=${String(c.id)}>
                                  ${c.fullName || 'без имени'} (${c.phoneFormatted || `#${c.id}`})
                                </option>
                              `,
                            )}
                          </select>
                        </label>
                        <button type="submit" class="btn-primary home-cta-btn">
                          ${this.newCertClientId ? 'выдать гостю' : 'выпустить и получить ссылку'}
                        </button>
                      </form>
                      <div class="admin-list">
                        ${this.certificates.length
                          ? this.certificates.map((c) => {
                              const owner = c.clientId ? clientMap.get(c.clientId) : null;
                              const balance = Number(c.balanceRub ?? c.amountRub ?? 0);
                              const isUsed = c.status === 'used' || Boolean(c.usedAt) || (c.kind === 'deposit' && balance <= 0);
                              const label =
                                c.kind === 'service'
                                  ? `на услугу: ${c.serviceTitle || 'ритуал истины'}`
                                  : `депозит ${balance.toLocaleString('ru-RU')} ₽ из ${Number(c.amountRub || 0).toLocaleString('ru-RU')} ₽`;
                              return html`
                                <div class="admin-list-row">
                                  <div>
                                    <div class="admin-row-title">${label}</div>
                                    <div class="admin-row-meta">
                                      ${isUsed ? 'использован, ' : ''}${c.clientId
                                        ? `гость: ${owner?.fullName || `#${c.clientId}`}`
                                        : 'ожидает активации по ссылке'}
                                    </div>
                                  </div>
                                  <div class="admin-row-actions">
                                    ${!isUsed
                                      ? html`
                                          ${c.kind === 'deposit' && this.certRedeemId === c.id
                                            ? html`
                                                <input
                                                  class="admin-input"
                                                  style="width: 110px"
                                                  type="number"
                                                  min="1"
                                                  .value=${String(this.certRedeemAmount || 0)}
                                                  @input=${(e) => {
                                                    this.certRedeemAmount = Number(e.target.value) || 0;
                                                  }}
                                                />
                                                <button
                                                  type="button"
                                                  class="admin-mini-btn"
                                                  @click=${() => this._handleRedeemCert(c, this.certRedeemAmount)}
                                                >
                                                  подтвердить
                                                </button>
                                                <button
                                                  type="button"
                                                  class="admin-mini-btn"
                                                  @click=${() => {
                                                    this.certRedeemId = 0;
                                                  }}
                                                >
                                                  отмена
                                                </button>
                                              `
                                            : html`
                                                <button
                                                  type="button"
                                                  class="admin-mini-btn"
                                                  @click=${() => this._handleRedeemCert(c)}
                                                >
                                                  ${c.kind === 'deposit' ? 'списать' : 'погасить'}
                                                </button>
                                              `}
                                        `
                                      : nothing}
                                    <button
                                      type="button"
                                      class="admin-mini-btn is-danger"
                                      @click=${() => this._handleDeleteCert(c)}
                                    >
                                      удалить
                                    </button>
                                  </div>
                                </div>
                              `;
                            })
                          : html`<div class="admin-empty">сертификатов пока нет</div>`}
                      </div>
                    </div>
                  </div>

                  <div class="admin-grid-2" style="margin-top: 16px">
                    <form class="admin-card admin-stack" @submit=${this._handleSaveSettings}>
                      <h2 class="admin-h2">конструктор онбординга сертификата</h2>
                      <p class="admin-sub">
                        что увидит человек, когда откроет подарочную ссылку сертификата: приветствие и экраны с текстом
                      </p>

                      <label class="admin-field">
                        <span>приветствие (экран 1, можно с переносом строки)</span>
                        <textarea
                          rows="2"
                          .value=${certOb.greetingTitle || ''}
                          @input=${(e) => this._updateCertOnboarding('greetingTitle', e.target.value)}
                        ></textarea>
                      </label>
                      <label class="admin-field">
                        <span>подзаголовок приветствия</span>
                        <input
                          type="text"
                          .value=${certOb.greetingSubtitle || ''}
                          @input=${(e) => this._updateCertOnboarding('greetingSubtitle', e.target.value)}
                        />
                      </label>
                      <label class="admin-field">
                        <span>текст финальной кнопки</span>
                        <input
                          type="text"
                          .value=${certOb.ctaLabel || 'забрать сертификат'}
                          @input=${(e) => this._updateCertOnboarding('ctaLabel', e.target.value)}
                        />
                      </label>

                      <div class="admin-row-actions">
                        <button type="button" class="admin-chip" @click=${this._addCertSlide}>
                          + добавить экран текста
                        </button>
                      </div>

                      <div class="admin-list">
                        ${(certOb.slides || []).map(
                          (slide, idx, arr) => html`
                            <div class="admin-list-row" style="align-items: flex-start">
                              <div class="admin-stack" style="flex: 1">
                                <div class="admin-row-meta">экран ${idx + 2}</div>
                                <input
                                  class="admin-input"
                                  type="text"
                                  placeholder="заголовок экрана"
                                  .value=${slide.title || ''}
                                  @input=${(e) => this._updateCertSlide(idx, 'title', e.target.value)}
                                />
                                <textarea
                                  class="admin-input"
                                  rows="2"
                                  placeholder="текст экрана"
                                  .value=${slide.body || ''}
                                  @input=${(e) => this._updateCertSlide(idx, 'body', e.target.value)}
                                ></textarea>
                              </div>
                              <div class="admin-row-actions">
                                <button
                                  type="button"
                                  class="admin-chip"
                                  ?disabled=${idx === 0}
                                  @click=${() => this._moveCertSlide(idx, -1)}
                                >
                                  ↑
                                </button>
                                <button
                                  type="button"
                                  class="admin-chip"
                                  ?disabled=${idx === arr.length - 1}
                                  @click=${() => this._moveCertSlide(idx, 1)}
                                >
                                  ↓
                                </button>
                                <button
                                  type="button"
                                  class="admin-chip"
                                  @click=${() => this._removeCertSlide(idx)}
                                >
                                  удалить
                                </button>
                              </div>
                            </div>
                          `,
                        )}
                      </div>

                      <button type="submit" class="btn-primary home-cta-btn">сохранить онбординг сертификата</button>
                    </form>

                    <div class="admin-card admin-stack">
                      <h2 class="admin-h2">предпросмотр экранов подарка</h2>
                      <p class="admin-sub">последовательность шагов при открытии ссылки сертификата</p>
                      <div class="admin-list">
                        <div class="admin-push-preview">
                          <div class="admin-push-preview-head">
                            <span class="admin-push-preview-app">экран 1, приветствие</span>
                            <span class="admin-push-preview-time">сертификат</span>
                          </div>
                          <div class="admin-push-preview-title" style="white-space: pre-line">
                            ${certOb.greetingTitle || 'вам подарили сертификат в истину'}
                          </div>
                          <div class="admin-push-preview-body">${certOb.greetingSubtitle || ''}</div>
                        </div>
                        ${(certOb.slides || []).map(
                          (slide, idx) => html`
                            <div class="admin-push-preview">
                              <div class="admin-push-preview-head">
                                <span class="admin-push-preview-app">экран ${idx + 2}, текст</span>
                                <span class="admin-push-preview-time">
                                  ${idx === (certOb.slides || []).length - 1
                                    ? certOb.ctaLabel || 'забрать сертификат'
                                    : 'далее'}
                                </span>
                              </div>
                              <div class="admin-push-preview-title" style="white-space: pre-line">
                                ${slide.title || 'без заголовка'}
                              </div>
                              <div class="admin-push-preview-body">${slide.body || ''}</div>
                            </div>
                          `,
                        )}
                      </div>
                    </div>
                  </div>
                `;
              })()
            : nothing}

          ${this.activeTab === 'masters'
            ? html`
                <div class="admin-grid-2">
                  <form class="admin-card" @submit=${this._handleSaveMaster}>
                    <h2 class="admin-h2">мастера и видеовизитки</h2>
                    <div class="admin-row-actions">
                      ${this.masters.map(
                        (m) => html`
                          <button
                            type="button"
                            class="admin-chip ${this.editMasterId === m.id ? 'is-on' : ''}"
                            @click=${() => this._selectMaster(m)}
                          >
                            ${m.name}
                          </button>
                        `,
                      )}
                      <button
                        type="button"
                        class="admin-chip"
                        @click=${() => {
                          this.editMasterId = 0;
                          this.editMasterName = '';
                          this.editMasterExp = 5;
                          this.editMasterBio = '';
                          this.editMasterVideoUrl = '';
                        }}
                      >
                        + новый мастер
                      </button>
                    </div>

                    <label class="admin-field">
                      <span>имя мастера</span>
                      <input
                        type="text"
                        required
                        .value=${this.editMasterName}
                        @input=${(e) => {
                          this.editMasterName = e.target.value;
                        }}
                      />
                    </label>
                    <label class="admin-field">
                      <span>опыт (лет)</span>
                      <input
                        type="number"
                        min="0"
                        max="60"
                        .value=${String(this.editMasterExp)}
                        @input=${(e) => {
                          this.editMasterExp = Number(e.target.value) || 0;
                        }}
                      />
                    </label>
                    <label class="admin-field">
                      <span>описание</span>
                      <input
                        type="text"
                        .value=${this.editMasterBio}
                        @input=${(e) => {
                          this.editMasterBio = e.target.value;
                        }}
                      />
                    </label>
                    <label class="admin-field">
                      <span>загрузить видеовизитку (mp4 / webm / mov, до 25 мб)</span>
                      <input type="file" accept="video/mp4,video/webm,video/quicktime" @change=${this._onMasterVideoFile} />
                    </label>
                    <div class="admin-row-actions">
                      <button type="submit" class="btn-primary home-cta-btn">сохранить мастера</button>
                      ${this.editMasterVideoUrl
                        ? html`
                            <button
                              type="button"
                              class="btn-secondary home-cta-btn"
                              @click=${() => {
                                this.editMasterVideoUrl = '';
                                this._notify('видео убрано, нажмите «сохранить мастера»');
                              }}
                            >
                              убрать видео
                            </button>
                          `
                        : nothing}
                    </div>
                  </form>

                  <div class="admin-card admin-preview-col">
                    <div class="admin-sub">предпросмотр у клиента (как в 44:1382)</div>
                    ${this.editMasterVideoUrl
                      ? html`
                          <div class="master-spotlight-card admin-master-preview">
                            <video
                              class="master-spotlight-video"
                              src=${this.editMasterVideoUrl}
                              autoplay
                              loop
                              muted
                              playsinline
                            ></video>
                            <div class="master-spotlight-veil"></div>
                            <span class="master-spotlight-close">закрыть</span>
                            <div class="master-spotlight-info">
                              <div class="master-spotlight-name">${this.editMasterName || 'имя мастера'}</div>
                              <div class="master-spotlight-exp">${this.editMasterExp} ${this._pluralYears(this.editMasterExp)} опыта</div>
                            </div>
                          </div>
                        `
                      : html`
                          <div class="admin-empty">
                            видео не загружено, кнопка «познакомиться с мастером» у клиента скрыта
                          </div>
                        `}
                  </div>
                </div>
              `
            : nothing}

          ${this.activeTab === 'settings'
            ? html`
                <div class="admin-grid-2">
                  <form class="admin-card admin-stack" @submit=${this._handleSaveSettings}>
                    <h2 class="admin-h2">описание сайта и предпросмотр (SEO / Telegram)</h2>
                    <p class="admin-sub">текст из существующей Истины, можно менять прямо здесь</p>
                    <label class="admin-field">
                      <span>заголовок сайта (${(this.settings.siteTitle || '').length}/120)</span>
                      <input
                        type="text"
                        maxlength="120"
                        .value=${this.settings.siteTitle || ''}
                        @input=${(e) => {
                          this.settings = { ...this.settings, siteTitle: e.target.value };
                        }}
                      />
                    </label>
                    <label class="admin-field">
                      <span>описание сайта (${(this.settings.siteDescription || '').length}/320)</span>
                      <textarea
                        rows="4"
                        maxlength="320"
                        .value=${this.settings.siteDescription || ''}
                        @input=${(e) => {
                          this.settings = { ...this.settings, siteDescription: e.target.value };
                        }}
                      ></textarea>
                    </label>
                    <button type="submit" class="btn-primary home-cta-btn">сохранить описание</button>
                  </form>

                  <div class="admin-card admin-stack">
                    <h2 class="admin-h2">предпросмотр ссылки</h2>
                    <p class="admin-sub">так сайт выглядит в поиске и при отправке в Telegram</p>
                    <div class="admin-push-preview">
                      <div class="admin-push-preview-head">
                        <span class="admin-push-preview-app">istina.makark.ru</span>
                        <span class="admin-push-preview-time">https</span>
                      </div>
                      <div class="admin-push-preview-title">
                        ${this.settings.siteTitle || 'Истина, студия спа и массажа'}
                      </div>
                      <div class="admin-push-preview-body">
                        ${this.settings.siteDescription || 'Описание студии'}
                      </div>
                    </div>

                    <div style="border-top: 1px solid rgba(81,51,46,0.1); padding-top: 14px; margin-top: 4px" class="admin-stack">
                      <h3 class="admin-h2" style="font-size: 15px">иконка сайта (favicon / iOS)</h3>
                      <p class="admin-sub">
                        рекомендуемые размеры: квадрат 512×512 PNG для экрана домой iOS/PWA, 180×180 Apple Touch Icon, 32×32 PNG или SVG для вкладки браузера (до 2 МБ)
                      </p>
                      <div class="admin-row-actions" style="align-items: center; gap: 12px">
                        ${this.settings.siteIconUrl
                          ? html`
                              <img
                                src=${this.settings.siteIconUrl}
                                alt="иконка сайта"
                                style="width: 48px; height: 48px; border-radius: 12px; object-fit: cover; border: 1px solid rgba(81,51,46,0.14)"
                              />
                              <img
                                src=${this.settings.siteIconUrl}
                                alt="favicon 16px"
                                style="width: 18px; height: 18px; border-radius: 4px; object-fit: cover"
                              />
                            `
                          : html`<span class="admin-sub">иконка не загружена</span>`}
                        <label class="admin-chip" style="cursor: pointer">
                          загрузить иконку
                          <input
                            type="file"
                            accept="image/png,image/svg+xml,image/webp,image/x-icon"
                            style="display: none"
                            @change=${this._handleIconUpload}
                          />
                        </label>
                        ${this.settings.siteIconUrl
                          ? html`
                              <button
                                type="button"
                                class="admin-chip"
                                @click=${async () => {
                                  try {
                                    await this._api('/api/istina/settings', {
                                      method: 'PATCH',
                                      body: { siteIconUrl: '' },
                                    });
                                    this.settings = { ...this.settings, siteIconUrl: '' };
                                    this._notify('иконка сайта убрана');
                                  } catch (err) {
                                    this._notify(err.message || 'не удалось убрать иконку');
                                  }
                                }}
                              >
                                убрать
                              </button>
                            `
                          : nothing}
                      </div>
                    </div>

                    <div style="border-top: 1px solid rgba(81,51,46,0.1); padding-top: 14px" class="admin-stack">
                      <h3 class="admin-h2" style="font-size: 15px">сезонные эффекты на сайте</h3>
                      <p class="admin-sub">мягкая анимация поверх интерфейса у гостей (выключается в один клик)</p>
                      <div class="admin-row-actions">
                        ${[
                          { id: 'none', label: 'выключено' },
                          { id: 'snow', label: 'падающий снег' },
                          { id: 'petals', label: 'розовые листочки' },
                        ].map(
                          (fx) => html`
                            <button
                              type="button"
                              class="admin-chip ${(this.settings.seasonalEffect || 'none') === fx.id ? 'is-on' : ''}"
                              @click=${async () => {
                                this.settings = { ...this.settings, seasonalEffect: fx.id };
                                try {
                                  const res = await this._api('/api/istina/settings', {
                                    method: 'PATCH',
                                    body: { seasonalEffect: fx.id },
                                  });
                                  this.settings = res.settings;
                                  this._notify(`эффект: ${fx.label}`);
                                } catch (err) {
                                  this._notify(err.message);
                                }
                              }}
                            >
                              ${fx.label}
                            </button>
                          `,
                        )}
                      </div>
                    </div>

                    <div style="border-top: 1px solid rgba(81,51,46,0.1); padding-top: 14px" class="admin-stack">
                      <h3 class="admin-h2" style="font-size: 15px">push-уведомления админу о намёках</h3>
                      <p class="admin-sub">
                        подписанных устройств админа: ${this.pushStatus?.adminSubscribersCount || 0} (намёки приходят только вам, клиенты их не видят)
                      </p>
                      <button type="button" class="admin-chip" @click=${this._handleSubscribeAdminPush}>
                        включить push о новых намёках на этом устройстве
                      </button>
                    </div>
                  </div>
                </div>

                <form class="admin-card" style="margin-top: 16px" @submit=${this._handleSaveSettings}>
                  <h2 class="admin-h2">настройки студии и кнопки «записаться»</h2>
                  <p class="admin-sub">все изменения сразу применяются в клиентском приложении</p>
                  <div class="admin-field">
                    <span>куда ведёт кнопка «записаться»</span>
                    <div class="admin-row-actions">
                      <button
                        type="button"
                        class="admin-chip ${(this.settings.bookingMode || 'url') === 'url' ? 'is-on' : ''}"
                        @click=${() => {
                          this.settings = { ...this.settings, bookingMode: 'url' };
                        }}
                      >
                        внешняя ссылка
                      </button>
                      <button
                        type="button"
                        class="admin-chip ${this.settings.bookingMode === 'internal' ? 'is-on' : ''}"
                        @click=${() => {
                          this.settings = {
                            ...this.settings,
                            bookingMode: 'internal',
                            bookingInternalRoute: this.settings.bookingInternalRoute || 'programs',
                          };
                        }}
                      >
                        раздел сайта
                      </button>
                    </div>
                  </div>
                  ${this.settings.bookingMode === 'internal'
                    ? html`
                        <label class="admin-field">
                          <span>раздел приложения</span>
                          <select
                            class="admin-input"
                            .value=${this.settings.bookingInternalRoute || 'programs'}
                            @change=${(e) => {
                              this.settings = { ...this.settings, bookingInternalRoute: e.target.value };
                            }}
                          >
                            ${INTERNAL_BOOKING_ROUTES.map(
                              (r) => html`<option value=${r.id} ?selected=${(this.settings.bookingInternalRoute || 'programs') === r.id}>${r.label}</option>`,
                            )}
                          </select>
                        </label>
                      `
                    : html`
                        <label class="admin-field">
                          <span>ссылка «записаться» (https://, tel: или tg://)</span>
                          <input
                            type="text"
                            placeholder="https://dikidi.net/"
                            .value=${this.settings.bookingUrl || ''}
                            @input=${(e) => {
                              this.settings = { ...this.settings, bookingUrl: e.target.value };
                            }}
                          />
                        </label>
                      `}
                  <label class="admin-field">
                    <span>адрес студии</span>
                    <input
                      type="text"
                      required
                      .value=${this.settings.address || ''}
                      @input=${(e) => {
                        this.settings = { ...this.settings, address: e.target.value };
                      }}
                    />
                  </label>
                  <label class="admin-field">
                    <span>ориентир входа (в деталях)</span>
                    <input
                      type="text"
                      .value=${this.settings.addressHint || ''}
                      @input=${(e) => {
                        this.settings = { ...this.settings, addressHint: e.target.value };
                      }}
                    />
                  </label>
                  <label class="admin-field">
                    <span>текст в деталях визита</span>
                    <input
                      type="text"
                      .value=${this.settings.detailsNote || ''}
                      @input=${(e) => {
                        this.settings = { ...this.settings, detailsNote: e.target.value };
                      }}
                    />
                  </label>

                  <div class="admin-stack">
                    <h2 class="admin-h2">конструктор шаблона райдера</h2>
                    <p class="admin-sub">шаблон райдера настраивается в разделе «райдеры» с живым превью</p>
                    <div class="admin-row-actions">
                      <button
                        type="button"
                        class="admin-chip is-on"
                        @click=${() => {
                          this.activeTab = 'rider';
                          this.riderSubTab = 'builder';
                        }}
                      >
                        открыть конструктор райдера
                      </button>
                    </div>
                  </div>

                  <button type="submit" class="btn-primary home-cta-btn">сохранить настройки</button>
                </form>

                <div class="admin-card admin-stack" style="margin-top: 16px">
                  <h2 class="admin-h2">спа-программы и услуги</h2>
                  <p class="admin-sub">показываются клиентам во вкладке «программы» и в колоде «намекнуть»</p>
                  <form class="admin-stack" @submit=${this._handleCreateService}>
                    <div class="admin-inline-form">
                      <input
                        class="admin-input"
                        type="text"
                        placeholder="название программы"
                        .value=${this.newServiceName}
                        @input=${(e) => {
                          this.newServiceName = e.target.value;
                        }}
                      />
                      <input
                        class="admin-input admin-input-narrow"
                        type="number"
                        min="15"
                        placeholder="мин"
                        .value=${String(this.newServiceMinutes)}
                        @input=${(e) => {
                          this.newServiceMinutes = Number(e.target.value) || 60;
                        }}
                      />
                      <input
                        class="admin-input admin-input-narrow"
                        type="number"
                        min="0"
                        placeholder="₽"
                        .value=${String(this.newServicePrice)}
                        @input=${(e) => {
                          this.newServicePrice = Number(e.target.value) || 0;
                        }}
                      />
                    </div>
                    <textarea
                      class="admin-input"
                      rows="2"
                      placeholder="описание программы (показывается клиенту в деталях)"
                      .value=${this.newServiceDescription}
                      @input=${(e) => {
                        this.newServiceDescription = e.target.value;
                      }}
                    ></textarea>
                    ${(this.inventoryItems || []).length
                      ? html`
                          <div class="admin-subcard">
                            <div class="admin-row-title">автосписание расходников после процедуры</div>
                            <div class="admin-row-meta" style="margin-bottom:8px;">
                              отметьте, сколько тратится за 1 визит, спишется автоматически при завершении записи
                            </div>
                            <div class="admin-list">
                              ${this.inventoryItems.map((item) => {
                                const entry = (this.newServiceConsumables || []).find(
                                  (c) => Number(c.itemId) === Number(item.id),
                                );
                                return html`
                                  <div class="admin-list-row" style="gap: 8px;">
                                    <label style="display:flex;align-items:center;gap:8px;flex:1;margin:0;cursor:pointer;">
                                      <input
                                        type="checkbox"
                                        ?checked=${Boolean(entry)}
                                        @change=${(e) => this._toggleServiceConsumable(item, e.target.checked)}
                                      />
                                      <span>${item.name}</span>
                                    </label>
                                    ${entry
                                      ? html`
                                          <input
                                            type="number"
                                            class="admin-input admin-input-narrow"
                                            step="any"
                                            min="0.1"
                                            style="width: 84px;"
                                            .value=${String(entry.amount)}
                                            @input=${(e) => this._updateServiceConsumableAmount(item.id, e.target.value)}
                                          />
                                          <span class="admin-row-meta">${item.unit}</span>
                                        `
                                      : nothing}
                                  </div>
                                `;
                              })}
                            </div>
                          </div>
                        `
                      : nothing}
                    <div class="admin-row-actions">
                      <button type="submit" class="btn-primary home-cta-btn admin-btn-sm">
                        ${this.editServiceId ? 'сохранить' : 'добавить'}
                      </button>
                      ${this.editServiceId
                        ? html`
                            <button type="button" class="admin-chip" @click=${() => this._resetServiceForm()}>
                              отмена
                            </button>
                          `
                        : nothing}
                    </div>
                  </form>
                  <div class="admin-list">
                    ${this.services.length
                      ? this.services.map(
                          (s) => html`
                            <div class="admin-list-row">
                              <div>
                                <div class="admin-row-title">${s.name}</div>
                                <div class="admin-row-meta">${s.durationMinutes} мин, ${s.priceRub} ₽</div>
                                ${s.description ? html`<div class="admin-row-meta">${s.description}</div>` : nothing}
                                ${(() => {
                                  const used = (this.inventoryItems || [])
                                    .map((it) => {
                                      const l = (it.serviceLinks || []).find((x) => Number(x.serviceId) === Number(s.id));
                                      return l ? `${it.name} ${l.amount} ${it.unit}` : null;
                                    })
                                    .filter(Boolean);
                                  return used.length
                                    ? html`<div class="admin-row-meta">автосписание: ${used.join(', ')}</div>`
                                    : nothing;
                                })()}
                              </div>
                              <div class="admin-row-actions">
                                <button
                                  type="button"
                                  class="admin-chip"
                                  @click=${() => this._startEditService(s)}
                                >
                                  править
                                </button>
                                <button
                                  type="button"
                                  class="admin-chip"
                                  @click=${() => this._handleDeleteService(s.id)}
                                >
                                  удалить
                                </button>
                              </div>
                            </div>
                          `,
                        )
                      : html`<div class="admin-empty">услуг пока не добавлено</div>`}
                  </div>
                </div>
              `
            : nothing}

          ${this.activeTab === 'push'
            ? html`
                <div class="admin-grid">
                  <form class="admin-card admin-stack" @submit=${(e) => this._handleSendPush(e, false)}>
                    <h2 class="admin-h2">быстрая отправка push</h2>
                    <p class="admin-sub">
                      подписчиков: ${this.pushStatus?.subscribersCount ?? 0},
                      vapid: ${this.pushStatus?.configured ? 'настроен' : 'временный dev-ключ'}
                    </p>

                    <div class="admin-stack" style="gap: 6px">
                      <span class="admin-row-meta">готовые шаблоны в 1 клик</span>
                      <div class="admin-row-actions">
                        ${PUSH_PRESETS.map(
                          (p) => html`
                            <button
                              type="button"
                              class="admin-chip"
                              @click=${() => this._applyPushPreset(p)}
                            >
                              ${p.label}
                            </button>
                          `,
                        )}
                      </div>
                    </div>

                    <div class="admin-stack" style="gap: 6px">
                      <span class="admin-row-meta">кому отправить</span>
                      <div class="admin-row-actions">
                        <button
                          type="button"
                          class="admin-chip ${this.pushTargetMode === 'all' ? 'is-on' : ''}"
                          @click=${() => {
                            this.pushTargetMode = 'all';
                          }}
                        >
                          всем подписчикам
                        </button>
                        <button
                          type="button"
                          class="admin-chip ${this.pushTargetMode === 'selected' ? 'is-on' : ''}"
                          @click=${() => {
                            this.pushTargetMode = 'selected';
                          }}
                        >
                          выбранным гостям
                        </button>
                      </div>
                      ${this.pushTargetMode === 'selected'
                        ? html`
                            <div class="admin-row-actions">
                              ${this.clients.length
                                ? this.clients.map((c) => {
                                    const active = (this.pushTargetClientIds || []).includes(c.id);
                                    return html`
                                      <button
                                        type="button"
                                        class="admin-chip ${active ? 'is-on' : ''}"
                                        @click=${() => this._togglePushClient(c.id)}
                                      >
                                        ${c.fullName || `клиент #${c.id}`}
                                      </button>
                                    `;
                                  })
                                : html`<span class="admin-row-meta">список клиентов пуст</span>`}
                            </div>
                          `
                        : nothing}
                    </div>

                    <label class="admin-field">
                      <span>заголовок (${(this.pushTitle || '').length}/80)</span>
                      <input
                        type="text"
                        maxlength="80"
                        .value=${this.pushTitle}
                        @input=${(e) => {
                          this.pushTitle = e.target.value;
                        }}
                        required
                      />
                    </label>
                    <label class="admin-field">
                      <span>текст уведомления (${(this.pushBody || '').length}/220)</span>
                      <textarea
                        rows="3"
                        maxlength="220"
                        .value=${this.pushBody}
                        @input=${(e) => {
                          this.pushBody = e.target.value;
                        }}
                        required
                      ></textarea>
                    </label>

                    <div class="admin-stack" style="gap: 6px">
                      <span class="admin-row-meta">экран при нажатии</span>
                      <div class="admin-row-actions">
                        <button
                          type="button"
                          class="admin-chip ${this.pushUrl === '/' ? 'is-on' : ''}"
                          @click=${() => {
                            this.pushUrl = '/';
                          }}
                        >
                          главная
                        </button>
                        <button
                          type="button"
                          class="admin-chip ${this.pushUrl === '/?stage=home' ? 'is-on' : ''}"
                          @click=${() => {
                            this.pushUrl = '/?stage=home';
                          }}
                        >
                          личный кабинет
                        </button>
                      </div>
                    </div>

                    <div class="admin-row-actions">
                      <button type="submit" class="btn-primary home-cta-btn">отправить пуш</button>
                      <button
                        type="button"
                        class="btn-secondary home-cta-btn"
                        @click=${(e) => this._handleSendPush(e, true)}
                      >
                        тест без отправки
                      </button>
                    </div>
                  </form>

                  <div class="admin-card admin-stack">
                    <h2 class="admin-h2">предпросмотр и история</h2>
                    <div class="admin-push-preview">
                      <div class="admin-push-preview-head">
                        <span class="admin-push-preview-app">истина</span>
                        <span class="admin-push-preview-time">сейчас</span>
                      </div>
                      <div class="admin-push-preview-title">${this.pushTitle || 'заголовок'}</div>
                      <div class="admin-push-preview-body">${this.pushBody || 'текст уведомления'}</div>
                    </div>
                    <div class="admin-list">
                      ${this.pushCampaigns.length === 0
                        ? html`<div class="admin-empty">рассылок пока не было</div>`
                        : this.pushCampaigns.map(
                            (c) => html`
                              <div class="admin-list-row">
                                <div>
                                  <div class="admin-row-title">${c.title}</div>
                                  <div class="admin-row-meta">${c.body}</div>
                                  <div class="admin-row-meta">
                                    ${c.dryRun ? 'тест' : `отправлено ${c.sent}/${c.targeted}`},
                                    ошибок ${c.failed}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  class="admin-chip"
                                  @click=${() => {
                                    this.pushTitle = c.title;
                                    this.pushBody = c.body;
                                    this.pushUrl = c.url || '/';
                                    this._notify('рассылка загружена в конструктор');
                                  }}
                                >
                                  повторить
                                </button>
                              </div>
                            `,
                          )}
                    </div>
                  </div>
                </div>
              `
            : nothing}

          ${this.activeTab === 'backups'
            ? html`
                <div class="admin-grid">
                  <div class="admin-card admin-stack">
                    <h2 class="admin-h2">зашифрованные vk-бэкапы</h2>
                    <p class="admin-sub">
                      архив сжимается gzip и шифруется AES-256-GCM мастер-ключом. Без ключа файл в VK прочитать невозможно.
                    </p>
                    <div class="admin-row-meta">
                      статус VK:
                      ${this.backupStatus?.vkConfigured
                        ? `подключён (чат ${this.backupStatus.peerIdMasked})`
                        : 'не задан ISTINA_VK_BACKUP_TOKEN / ISTINA_VK_BACKUP_PEER_ID в .env'}
                    </div>
                    ${this.backupStatus?.autoEnabled
                      ? html`
                          <div class="admin-row-meta">
                            автобэкап: каждые ${this.backupStatus.intervalHours || 24} ч${this.backupStatus.nextRunAt
                              ? `, следующий ${new Date(this.backupStatus.nextRunAt).toLocaleString('ru-RU')}`
                              : ''}
                          </div>
                        `
                      : nothing}
                    <div class="admin-row-actions">
                      <button
                        type="button"
                        class="btn-primary home-cta-btn"
                        ?disabled=${this.backupBusy}
                        @click=${this._handleVkBackup}
                      >
                        отправить бэкап в vk
                      </button>
                      <button
                        type="button"
                        class="btn-secondary home-cta-btn"
                        ?disabled=${this.backupBusy}
                        @click=${this._handleDownloadBackup}
                      >
                        скачать зашифрованный архив
                      </button>
                    </div>
                  </div>

                  <div class="admin-card admin-stack">
                    <h2 class="admin-h2">журнал бэкапов</h2>
                    <div class="admin-list">
                      ${this.backupRuns.length === 0
                        ? html`<div class="admin-empty">бэкапов пока не запускалось</div>`
                        : this.backupRuns.map(
                            (run) => html`
                              <div class="admin-list-row">
                                <div>
                                  <div class="admin-row-title">
                                    ${run.target === 'vk' ? 'vk' : 'файл'} (${run.status})
                                  </div>
                                  <div class="admin-row-meta">${run.filename}</div>
                                  <div class="admin-row-meta">
                                    ${(run.bytes / 1024).toFixed(1)} КБ, sha256 ${String(run.sha256 || '').slice(0, 12)}
                                  </div>
                                  ${run.error ? html`<div class="admin-row-meta">${run.error}</div>` : nothing}
                                </div>
                              </div>
                            `,
                          )}
                    </div>
                  </div>
                </div>

                <div class="admin-grid-2" style="margin-top: 16px">
                  <div class="admin-card admin-stack">
                    <h2 class="admin-h2">журнал аудита</h2>
                    <p class="admin-sub">последние защищённые действия в админке</p>
                    <div class="admin-list">
                      ${this.auditLogs.length
                        ? this.auditLogs.slice(0, 15).map(
                            (log) => html`
                              <div class="admin-list-row">
                                <div>
                                  <div class="admin-row-title">${log.action}</div>
                                  <div class="admin-row-meta">
                                    ${log.entity_type || log.entityType || 'system'}${log.entity_id || log.entityId ? ` #${log.entity_id || log.entityId}` : ''},
                                    статус: ${log.status}
                                  </div>
                                </div>
                              </div>
                            `,
                          )
                        : html`<div class="admin-empty">записей аудита пока нет</div>`}
                    </div>
                  </div>

                  <div class="admin-card admin-stack">
                    <h2 class="admin-h2">passkeys администратора</h2>
                    <p class="admin-sub">ключи входа с проверкой биометрии и шифрованием ГОСТ Кузнечик</p>
                    <div class="admin-row-actions">
                      <input
                        type="text"
                        placeholder="название устройства (например macbook)"
                        .value=${this.passkeyLabel}
                        @input=${(e) => {
                          this.passkeyLabel = e.target.value;
                        }}
                      />
                      <button
                        type="button"
                        class="btn-primary"
                        ?disabled=${this.passkeyBusy}
                        @click=${this._handleRegisterPasskey}
                      >
                        ${this.passkeyBusy ? 'ожидание' : 'добавить passkey'}
                      </button>
                    </div>
                    <div class="admin-list">
                      ${this.passkeys.length
                        ? this.passkeys.map(
                            (pk) => html`
                              <div class="admin-list-row">
                                <div class="admin-row-title">${pk.label || `ключ #${pk.id}`}</div>
                                <button
                                  type="button"
                                  class="admin-chip"
                                  @click=${() => this._handleDeletePasskey(pk.id)}
                                >
                                  удалить
                                </button>
                              </div>
                            `,
                          )
                        : html`<div class="admin-empty">passkeys пока не привязаны</div>`}
                    </div>
                  </div>
                </div>
              `
            : nothing}

          ${this.activeTab === 'inventory' ? this._renderInventoryTab() : nothing}
            </main>
          </div>
        </section>

        ${this.spotlightOpen ? this._renderSpotlight() : nothing}
        ${this.toastText ? html`<div class="home-toast">${this.toastText}</div>` : nothing}
      </div>
    `;
  }

  _renderSpotlight() {
    const q = (this.spotlightQuery || '').trim().toLowerCase();
    const tabMatches = ADMIN_TABS.filter((t) => !q || t.label.toLowerCase().includes(q)).map((t) => ({
      kind: 'раздел',
      label: t.label,
      run: () => {
        this.activeTab = t.id;
        this.spotlightOpen = false;
      },
    }));
    const clientMatches = (this.clients || [])
      .filter((c) => q && `${c.fullName || ''} ${c.phone || ''}`.toLowerCase().includes(q))
      .slice(0, 5)
      .map((c) => ({
        kind: 'клиент',
        label: `${c.fullName || 'гость'} ${c.phone || ''}`.trim(),
        run: () => {
          this.activeTab = 'clients';
          this.searchQuery = c.fullName || c.phone || '';
          this.spotlightOpen = false;
        },
      }));
    const invMatches = (this.inventoryItems || [])
      .filter((i) => q && `${i.name} ${i.category} ${i.supplier}`.toLowerCase().includes(q))
      .slice(0, 5)
      .map((i) => ({
        kind: `${i.quantity} ${i.unit}`,
        label: i.name,
        run: () => {
          this.activeTab = 'inventory';
          this.invSearch = i.name;
          this.spotlightOpen = false;
        },
      }));
    const results = [...tabMatches, ...clientMatches, ...invMatches];

    return html`
      <div
        class="admin-spotlight-backdrop"
        @click=${() => {
          this.spotlightOpen = false;
        }}
      >
        <div class="admin-spotlight" @click=${(e) => e.stopPropagation()}>
          <input
            type="text"
            class="admin-spotlight-input"
            placeholder="быстрый переход: раздел, клиент или расходник"
            .value=${this.spotlightQuery}
            @input=${(e) => {
              this.spotlightQuery = e.target.value;
              this.spotlightIdx = 0;
            }}
            @keydown=${(e) => {
              if (!results.length) return;
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                this.spotlightIdx = (this.spotlightIdx + 1) % results.length;
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                this.spotlightIdx = (this.spotlightIdx - 1 + results.length) % results.length;
              } else if (e.key === 'Enter') {
                e.preventDefault();
                const target = results[Math.min(this.spotlightIdx, results.length - 1)];
                target?.run();
              }
            }}
          />
          <div class="admin-spotlight-list">
            ${results.length
              ? results.map(
                  (r, idx) => html`
                    <button
                      type="button"
                      class="admin-spotlight-item ${idx === Math.min(this.spotlightIdx, results.length - 1) ? 'is-selected' : ''}"
                      @click=${r.run}
                    >
                      <span>${r.label}</span>
                      <span class="admin-kbd">${r.kind}</span>
                    </button>
                  `,
                )
              : html`<div class="admin-empty">ничего не найдено</div>`}
          </div>
        </div>
      </div>
    `;
  }

  _renderInventoryTab() {
    const items = this.inventoryItems || [];
    const summary = this.inventorySummary || {};
    const categories = summary.categories || [];
    const q = (this.invSearch || '').trim().toLowerCase();
    const filtered = items.filter((item) => {
      if (this.invOnlyLow && item.quantity > item.minQuantity) return false;
      if (this.invCategoryFilter !== 'all' && item.category !== this.invCategoryFilter) return false;
      if (q) {
        const hay = `${item.name} ${item.category} ${item.supplier} ${item.notes}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const lowItems = items.filter((i) => i.quantity <= i.minQuantity);
    const categoryHints = ['масла', 'текстиль', 'маски', 'уход', 'одноразовое', 'прочее'];
    const unitHints = ['шт', 'мл', 'г', 'пар', 'уп', 'л', 'рулон'];
    const servicesWithLinks = (this.services || []).filter((s) =>
      items.some((item) => (item.serviceLinks || []).some((l) => Number(l.serviceId) === Number(s.id))),
    );

    return html`
      <div class="admin-grid">
        <div class="admin-card">
          <h2 class="admin-h2">
            ${this.invEditId ? 'редактировать расходник' : 'новый расходник на склад'}
          </h2>
          <p class="admin-sub">
            универсальный учёт любых расходников: масла, простыни, скрабы, обёртывания, маски, кремы, тапочки и прочее.
          </p>
          <form class="admin-stack" @submit=${this._handleSaveInventoryItem}>
            <label class="admin-field">
              <span>название</span>
              <input
                type="text"
                class="admin-input"
                required
                placeholder="например: масло кедровое или тапочки одноразовые"
                .value=${this.invName}
                @input=${(e) => {
                  this.invName = e.target.value;
                }}
              />
            </label>

            <div class="admin-grid-2">
              <label class="admin-field">
                <span>категория (любая)</span>
                <input
                  type="text"
                  class="admin-input"
                  placeholder="масла, текстиль, маски, одноразовое"
                  .value=${this.invCategory}
                  @input=${(e) => {
                    this.invCategory = e.target.value;
                  }}
                />
              </label>
              <label class="admin-field">
                <span>единица измерения</span>
                <input
                  type="text"
                  class="admin-input"
                  placeholder="шт, мл, г, пар, уп"
                  .value=${this.invUnit}
                  @input=${(e) => {
                    this.invUnit = e.target.value;
                  }}
                />
              </label>
            </div>

            <div class="admin-row-actions" style="flex-wrap: wrap; gap: 6px;">
              ${categoryHints.map(
                (cat) => html`
                  <button
                    type="button"
                    class="admin-chip ${this.invCategory === cat ? 'is-on' : ''}"
                    @click=${() => {
                      this.invCategory = cat;
                    }}
                  >
                    ${cat}
                  </button>
                `,
              )}
            </div>

            <div class="admin-row-actions" style="flex-wrap: wrap; gap: 6px;">
              ${unitHints.map(
                (u) => html`
                  <button
                    type="button"
                    class="admin-chip ${this.invUnit === u ? 'is-on' : ''}"
                    @click=${() => {
                      this.invUnit = u;
                    }}
                  >
                    ${u}
                  </button>
                `,
              )}
            </div>

            <div class="admin-grid-2">
              <label class="admin-field">
                <span>текущий остаток</span>
                <input
                  type="number"
                  class="admin-input"
                  step="any"
                  min="0"
                  .value=${String(this.invQuantity)}
                  @input=${(e) => {
                    this.invQuantity = Number(e.target.value);
                  }}
                />
              </label>
              <label class="admin-field">
                <span>минимум (напомнить докупить)</span>
                <input
                  type="number"
                  class="admin-input"
                  step="any"
                  min="0"
                  .value=${String(this.invMinQuantity)}
                  @input=${(e) => {
                    this.invMinQuantity = Number(e.target.value);
                  }}
                />
              </label>
            </div>

            <div class="admin-grid-2">
              <label class="admin-field">
                <span>шаг быстрого списания (+/-)</span>
                <input
                  type="number"
                  class="admin-input"
                  step="any"
                  min="0.1"
                  .value=${String(this.invDefaultStep)}
                  @input=${(e) => {
                    this.invDefaultStep = Number(e.target.value);
                  }}
                />
              </label>
              <label class="admin-field">
                <span>цена закупки за 1 ${this.invUnit || 'ед.'} (₽)</span>
                <input
                  type="number"
                  class="admin-input"
                  step="any"
                  min="0"
                  .value=${String(this.invCostPerUnit)}
                  @input=${(e) => {
                    this.invCostPerUnit = Number(e.target.value);
                  }}
                />
              </label>
            </div>

            <div class="admin-grid-2">
              <label class="admin-field">
                <span>поставщик или ссылка</span>
                <input
                  type="text"
                  class="admin-input"
                  placeholder="где заказываем"
                  .value=${this.invSupplier}
                  @input=${(e) => {
                    this.invSupplier = e.target.value;
                  }}
                />
              </label>
              <label class="admin-field">
                <span>заметка</span>
                <input
                  type="text"
                  class="admin-input"
                  placeholder="объём упаковки, аромат, размер"
                  .value=${this.invNotes}
                  @input=${(e) => {
                    this.invNotes = e.target.value;
                  }}
                />
              </label>
            </div>

            ${(this.services || []).length
              ? html`
                  <div class="admin-subcard">
                    <div class="admin-row-title">техкарта: расход на услуги (опционально)</div>
                    <p class="admin-row-meta">отметьте услуги, чтобы списывать этот расходник за 1 клик по ритуалу.</p>
                    <div class="admin-list">
                      ${this.services.map((svc) => {
                        const link = (this.invServiceLinks || []).find((l) => Number(l.serviceId) === Number(svc.id));
                        return html`
                          <div class="admin-list-row" style="gap: 8px;">
                            <label style="display:flex;align-items:center;gap:8px;flex:1;margin:0;cursor:pointer;">
                              <input
                                type="checkbox"
                                ?checked=${Boolean(link)}
                                @change=${(e) => this._toggleInvServiceLink(svc.id, e.target.checked)}
                              />
                              <span>${svc.name}</span>
                            </label>
                            ${link
                              ? html`
                                  <input
                                    type="number"
                                    class="admin-input admin-input-narrow"
                                    step="any"
                                    min="0.1"
                                    style="width: 84px;"
                                    .value=${String(link.amount)}
                                    @input=${(e) => this._updateInvServiceLinkAmount(svc.id, e.target.value)}
                                  />
                                  <span class="admin-row-meta">${this.invUnit || 'шт'}</span>
                                `
                              : nothing}
                          </div>
                        `;
                      })}
                    </div>
                  </div>
                `
              : nothing}

            <div class="admin-row-actions">
              <button type="submit" class="btn-primary">
                ${this.invEditId ? 'сохранить изменения' : 'добавить расходник'}
              </button>
              ${this.invEditId
                ? html`
                    <button type="button" class="admin-chip" @click=${this._resetInventoryForm}>
                      отмена
                    </button>
                  `
                : nothing}
            </div>
          </form>

          ${servicesWithLinks.length
            ? html`
                <div class="admin-subcard" style="margin-top: 16px;">
                  <div class="admin-row-title">быстрое списание по услуге</div>
                  <p class="admin-row-meta">списывает все расходники из техкарты выбранного ритуала за один визит.</p>
                  <div class="admin-inline-form">
                    <select
                      class="admin-input"
                      .value=${this.invDeductServiceId}
                      @change=${(e) => {
                        this.invDeductServiceId = e.target.value;
                      }}
                    >
                      <option value="">выберите услугу</option>
                      ${servicesWithLinks.map(
                        (s) => html`<option value=${String(s.id)}>${s.name}</option>`,
                      )}
                    </select>
                    <button type="button" class="btn-primary admin-btn-sm" @click=${this._handleDeductServiceInventory}>
                      списать за визит
                    </button>
                  </div>
                </div>
              `
            : nothing}
        </div>

        <div class="admin-card">
          <h2 class="admin-h2">
            склад расходников (${summary.totalItems || 0})
          </h2>
          <div class="admin-row-actions" style="flex-wrap: wrap; gap: 8px; margin-bottom: 12px;">
            <span class="admin-chip">позиций: ${summary.totalItems || 0}</span>
            <button
              type="button"
              class="admin-chip ${this.invOnlyLow ? 'is-on' : ''}"
              @click=${() => {
                this.invOnlyLow = !this.invOnlyLow;
              }}
            >
              к закупке: ${summary.lowStockCount || 0}
            </button>
            ${summary.totalValueRub > 0
              ? html`<span class="admin-chip">стоимость: ${summary.totalValueRub} ₽</span>`
              : nothing}
            ${lowItems.length
              ? html`
                  <button type="button" class="admin-chip" @click=${this._copyRestockList}>
                    скопировать список закупки
                  </button>
                `
              : nothing}
          </div>

          <div class="admin-grid-2" style="margin-bottom: 10px;">
            <input
              type="text"
              class="admin-input"
              placeholder="поиск по названию или поставщику"
              .value=${this.invSearch}
              @input=${(e) => {
                this.invSearch = e.target.value;
              }}
            />
            <select
              class="admin-input"
              .value=${this.invCategoryFilter}
              @change=${(e) => {
                this.invCategoryFilter = e.target.value;
              }}
            >
              <option value="all">все категории</option>
              ${categories.map((cat) => html`<option value=${cat}>${cat}</option>`)}
            </select>
          </div>

          ${this.invAdjustItemId
            ? html`
                <form class="admin-subcard admin-stack" style="margin-bottom: 12px;" @submit=${this._handleCustomAdjustInventory}>
                  <div class="admin-row-title">
                    движение: ${(items.find((i) => i.id === this.invAdjustItemId)?.name) || ''}
                  </div>
                  <div class="admin-grid-2">
                    <label class="admin-field">
                      <span>изменение (+ приход, - списание)</span>
                      <input
                        type="number"
                        class="admin-input"
                        step="any"
                        .value=${String(this.invAdjustDelta)}
                        @input=${(e) => {
                          this.invAdjustDelta = Number(e.target.value);
                        }}
                      />
                    </label>
                    <label class="admin-field">
                      <span>причина</span>
                      <input
                        type="text"
                        class="admin-input"
                        placeholder="закупка, визит, инвентаризация"
                        .value=${this.invAdjustReason}
                        @input=${(e) => {
                          this.invAdjustReason = e.target.value;
                        }}
                      />
                    </label>
                  </div>
                  <div class="admin-row-actions">
                    <button type="submit" class="btn-primary admin-btn-sm">провести</button>
                    <button
                      type="button"
                      class="admin-chip"
                      @click=${() => {
                        this.invAdjustItemId = 0;
                      }}
                    >
                      отмена
                    </button>
                  </div>
                </form>
              `
            : nothing}

          <div class="admin-list">
            ${filtered.length
              ? filtered.map((item) => {
                  const isOut = item.quantity <= 0;
                  const isLow = item.quantity <= item.minQuantity;
                  const statusLabel = isOut ? 'закончилось' : isLow ? 'нужно докупить' : 'в норме';
                  const step = item.defaultStep || 1;
                  return html`
                    <div class="admin-list-row" style="flex-direction: column; align-items: stretch; gap: 8px;">
                      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;">
                        <div>
                          <div class="admin-row-title">${item.name}</div>
                          <div class="admin-row-meta">
                            ${item.category}, мин. ${item.minQuantity} ${item.unit}${item.supplier ? `, ${item.supplier}` : ''}${item.notes ? `, ${item.notes}` : ''}
                          </div>
                        </div>
                        <div style="text-align:right;white-space:nowrap;">
                          <div class="admin-row-title">${item.quantity} ${item.unit}</div>
                          <div class="admin-row-meta" style=${isLow ? 'color:#b4432c;font-weight:600;' : ''}>
                            ${statusLabel}
                          </div>
                        </div>
                      </div>
                      <div class="admin-row-actions" style="flex-wrap: wrap; gap: 6px;">
                        <button
                          type="button"
                          class="admin-chip"
                          @click=${() => this._handleQuickAdjustInventory(item, -step, 'быстрое списание')}
                        >
                          -${step} ${item.unit}
                        </button>
                        <button
                          type="button"
                          class="admin-chip"
                          @click=${() => this._handleQuickAdjustInventory(item, step, 'быстрый приход')}
                        >
                          +${step} ${item.unit}
                        </button>
                        <button
                          type="button"
                          class="admin-chip"
                          @click=${() => {
                            this.invAdjustItemId = item.id;
                            this.invAdjustDelta = step;
                            this.invAdjustReason = '';
                          }}
                        >
                          движение
                        </button>
                        <button
                          type="button"
                          class="admin-chip"
                          @click=${() => this._editInventoryItem(item)}
                        >
                          изменить
                        </button>
                        <button
                          type="button"
                          class="admin-mini-btn is-danger"
                          @click=${() => this._handleDeleteInventoryItem(item)}
                        >
                          ${this.invConfirmDeleteId === item.id ? 'точно удалить?' : 'удалить'}
                        </button>
                      </div>
                    </div>
                  `;
                })
              : html`<div class="admin-empty">расходников пока нет, добавьте первую позицию слева</div>`}
          </div>

          ${(this.inventoryLogs || []).length
            ? html`
                <div class="admin-subcard" style="margin-top: 16px;">
                  <div class="admin-row-title">журнал движений</div>
                  <div class="admin-list">
                    ${this.inventoryLogs.slice(0, 15).map(
                      (log) => html`
                        <div class="admin-list-row">
                          <div>
                            <div class="admin-row-title">
                              ${log.itemName}: ${log.delta > 0 ? `+${log.delta}` : log.delta} ${log.unit || ''}
                            </div>
                            <div class="admin-row-meta">
                              ${log.reason}, остаток ${log.quantityAfter} ${log.unit || ''}
                            </div>
                          </div>
                          <div class="admin-row-meta" style="white-space:nowrap;">
                            ${new Date(log.createdAt).toLocaleString('ru-RU', {
                              day: '2-digit',
                              month: '2-digit',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </div>
                        </div>
                      `,
                    )}
                  </div>
                </div>
              `
            : nothing}
        </div>
      </div>
    `;
  }
}

customElements.define('istina-admin', IstinaAdmin);
