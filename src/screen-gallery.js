/*
  Плавающий переключатель всех 36 экранов и этапов онбординга для поэкранного
  ревью анимаций в ветке feat/silk-animations (удаляется перед продом).
*/
import { LitElement, html, nothing } from 'lit';

export const SCREEN_CATALOG = Object.freeze([
  { id: 1, group: 'онбординг', label: 'Загрузка (splash)', kind: 'stage', stage: 'loading' },
  { id: 2, group: 'онбординг', label: 'Вход (Яндекс ID)', kind: 'stage', stage: 'login' },
  { id: 3, group: 'онбординг', label: 'Давайте знакомиться', kind: 'stage', stage: 'intro' },
  { id: 4, group: 'онбординг', label: 'Дата рождения', kind: 'stage', stage: 'birth' },
  { id: 5, group: 'онбординг', label: 'Рост', kind: 'stage', stage: 'height' },
  { id: 6, group: 'онбординг', label: 'Вес', kind: 'stage', stage: 'weight' },
  { id: 7, group: 'онбординг', label: 'Имя', kind: 'stage', stage: 'name' },
  { id: 8, group: 'онбординг', label: 'Финал приветствия', kind: 'stage', stage: 'farewell' },
  { id: 9, group: 'онбординг', label: 'Возврат гостя', kind: 'stage', stage: 'returning' },
  { id: 10, group: 'онбординг', label: 'Сертификат (Claim)', kind: 'stage', stage: 'claim' },
  { id: 11, group: 'главная', label: 'Главная: визит', kind: 'home', tab: 'home', slide: 0 },
  { id: 12, group: 'главная', label: 'Главная: абонемент', kind: 'home', tab: 'home', slide: 1 },
  { id: 13, group: 'главная', label: 'Главная: сертификат', kind: 'home', tab: 'home', slide: 2 },
  { id: 14, group: 'главная', label: 'Шторка уведомлений', kind: 'notif' },
  { id: 15, group: 'вкладки', label: 'Вкладка: Здоровье', kind: 'home', tab: 'health' },
  { id: 16, group: 'вкладки', label: 'Вкладка: Программы', kind: 'home', tab: 'programs' },
  { id: 17, group: 'вкладки', label: 'Вкладка: Профиль', kind: 'home', tab: 'profile' },
  { id: 18, group: 'шторки', label: 'Детали визита', kind: 'sheet', sheet: 'visit-details' },
  { id: 19, group: 'шторки', label: 'Абонементы и сертификаты', kind: 'sheet', sheet: 'subscription-details' },
  { id: 20, group: 'шторки', label: 'Карта лояльности', kind: 'sheet', sheet: 'loyalty' },
  { id: 21, group: 'шторки', label: 'История посещений', kind: 'sheet', sheet: 'history' },
  { id: 22, group: 'шторки', label: 'Оценка визита', kind: 'sheet', sheet: 'rating' },
  { id: 23, group: 'шторки', label: 'Намекнуть: шаг 1 (услуга)', kind: 'sheet', sheet: 'hint', hintStep: 0 },
  { id: 24, group: 'шторки', label: 'Намекнуть: шаг 2 (кому)', kind: 'sheet', sheet: 'hint', hintStep: 1 },
  { id: 25, group: 'шторки', label: 'Намекнуть: шаг 3 (готово)', kind: 'sheet', sheet: 'hint', hintStep: 2 },
  { id: 26, group: 'шторки', label: 'Настройки и приватность', kind: 'sheet', sheet: 'privacy' },
  { id: 27, group: 'шторки', label: 'Параметры тела', kind: 'sheet', sheet: 'body-metrics' },
  { id: 28, group: 'шторки', label: 'Добавить на экран (PWA)', kind: 'sheet', sheet: 'pwa-install' },
  { id: 29, group: 'шторки', label: 'Push-уведомления (opt-in)', kind: 'sheet', sheet: 'push-optin' },
  { id: 30, group: 'шторки', label: 'Отзыв Яндекс Карты', kind: 'sheet', sheet: 'review-bonus', reviewPending: false },
  { id: 31, group: 'шторки', label: 'Отзыв: спасибо / модерация', kind: 'sheet', sheet: 'review-bonus', reviewPending: true },
  { id: 32, group: 'райдер', label: 'Райдер: шаг 1 (ползунок)', kind: 'rider', riderStep: 0 },
  { id: 33, group: 'райдер', label: 'Райдер: шаг 2 (плашки)', kind: 'rider', riderStep: 1 },
  { id: 34, group: 'райдер', label: 'Райдер: шаг 3 (2 карточки)', kind: 'rider', riderStep: 2 },
  { id: 35, group: 'райдер', label: 'Райдер: шаг 4 (текст)', kind: 'rider', riderStep: 3 },
  { id: 36, group: 'здоровье', label: 'Мой ритуал / практики', kind: 'sheet', sheet: 'health-practices' },
]);

export class IstinaScreenGallery extends LitElement {
  static properties = {
    currentId: { type: Number },
    expanded: { type: Boolean },
  };

  constructor() {
    super();
    this.currentId = 2;
    this.expanded = false;
  }

  createRenderRoot() {
    return this;
  }

  async _selectScreen(entry) {
    if (!entry) return;
    this.currentId = entry.id;
    const app = document.querySelector('istina-app');
    if (!app) return;

    if (entry.kind === 'stage') {
      app.notifDrawerOpen = false;
      // Используем плавный переход _goToStage, если доступен, чтобы тестировать реальную анимацию!
      if (typeof app._goToStage === 'function') {
        app._goToStage(entry.stage);
      } else {
        app.leaving = false;
        app.stage = entry.stage;
        app.requestUpdate?.();
      }
      return;
    }

    if (app.stage !== 'home') {
      if (typeof app._enterHomeSmooth === 'function') {
        app._enterHomeSmooth();
      } else {
        app.leaving = false;
        app.stage = 'home';
        app.requestUpdate?.();
      }
      await new Promise((r) => setTimeout(r, 120));
    }

    if (entry.kind === 'notif') {
      const home = document.querySelector('istina-home');
      if (home) {
        home.activeSheet = '';
        home.closingSheet = false;
      }
      if (!app._getUnreadNotifications?.().length) {
        app.notifications = [
          { id: 'preview-1', title: 'напоминание о визите', body: 'ждём вас сегодня в 17:00', time: 'сейчас', read: false },
        ];
      }
      app.notifDrawerOpen = true;
      app.notifDrawerClosing = false;
      app.requestUpdate?.();
      return;
    }

    app.notifDrawerOpen = false;
    const home = document.querySelector('istina-home');
    if (!home) return;

    if (entry.kind === 'home') {
      home.activeSheet = '';
      home.closingSheet = false;
      home.activeTab = entry.tab || 'home';
      if (typeof entry.slide === 'number') {
        home.activeSlide = entry.slide;
        requestAnimationFrame(() => home._scrollCarouselTo?.(entry.slide, false));
      }
      home.requestUpdate?.();
      return;
    }

    if (entry.kind === 'sheet') {
      home.activeTab = 'home';
      home.closingSheet = false;
      if (entry.sheet === 'hint' && typeof entry.hintStep === 'number') {
        home.hintStep = entry.hintStep;
      }
      if (entry.sheet === 'review-bonus') {
        home.reviewBonusPendingView = Boolean(entry.reviewPending);
      }
      home._openSheet?.(entry.sheet);
      if (entry.sheet === 'hint' && typeof entry.hintStep === 'number') {
        home.hintStep = entry.hintStep;
      }
      if (entry.sheet === 'review-bonus') {
        home.reviewBonusPendingView = Boolean(entry.reviewPending);
      }
      home.requestUpdate?.();
      return;
    }

    if (entry.kind === 'rider') {
      home.activeTab = 'home';
      home._openSheet?.('rider');
      home.requestUpdate?.();
      await new Promise((r) => setTimeout(r, 60));
      const rider = document.querySelector('istina-rider-flow');
      if (rider) {
        const maxIdx = Math.max(0, (rider.steps?.length || 1) - 1);
        rider.stepIndex = Math.min(maxIdx, entry.riderStep || 0);
        rider.requestUpdate?.();
      }
    }
  }

  _step(delta) {
    const idx = SCREEN_CATALOG.findIndex((s) => s.id === this.currentId);
    const nextIdx = (idx + delta + SCREEN_CATALOG.length) % SCREEN_CATALOG.length;
    this._selectScreen(SCREEN_CATALOG[nextIdx]);
  }

  render() {
    const current = SCREEN_CATALOG.find((s) => s.id === this.currentId) || SCREEN_CATALOG[0];
    return html`
      <div class="screen-gallery-root">
        <div class="screen-gallery-bar">
          <button type="button" class="screen-gallery-nav" aria-label="предыдущий экран" @click=${() => this._step(-1)}>
            ◀
          </button>
          <button
            type="button"
            class="screen-gallery-toggle"
            @click=${() => {
              this.expanded = !this.expanded;
            }}
          >
            экран ${current.id}/${SCREEN_CATALOG.length}: ${current.label}
          </button>
          <button type="button" class="screen-gallery-nav" aria-label="следующий экран" @click=${() => this._step(1)}>
            ▶
          </button>
        </div>

        ${this.expanded
          ? html`
              <div class="screen-gallery-drawer">
                <div class="screen-gallery-grid">
                  ${SCREEN_CATALOG.map(
                    (item) => html`
                      <button
                        type="button"
                        class="screen-gallery-item ${item.id === this.currentId ? 'is-active' : ''}"
                        @click=${() => {
                          this._selectScreen(item);
                          this.expanded = false;
                        }}
                      >
                        <span class="screen-gallery-num">${item.id}</span>
                        <span class="screen-gallery-name">${item.label}</span>
                      </button>
                    `,
                  )}
                </div>
              </div>
            `
          : nothing}
      </div>
    `;
  }
}

if (typeof customElements !== 'undefined' && !customElements.get('istina-screen-gallery')) {
  customElements.define('istina-screen-gallery', IstinaScreenGallery);
}

export function mountScreenGallery() {
  if (typeof document === 'undefined') return;
  const attach = () => {
    if (!document.querySelector('istina-screen-gallery')) {
      document.body.appendChild(document.createElement('istina-screen-gallery'));
    }
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', attach, { once: true });
  } else {
    attach();
  }
}
