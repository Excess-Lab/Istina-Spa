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
  CAROUSEL_INTERVAL_MS,
  STUDIO_ADDRESS,
  STUDIO_COORDS,
  buildHintConfirmationCopy,
  formatRuPhoneInput,
  generateOneTimeLoyaltyCode,
  getCarouselActionConfig,
  getProfileInitial,
  getScribblePath,
  isLoyaltyCodeWindowOpen,
  isValidRuPhone,
} from './core/home-state.js';
import { triggerStepHaptic } from './core/haptics.js';

const TABS = Object.freeze([
  { id: 'home', label: 'главная' },
  { id: 'ai', label: 'ии помощник' },
  { id: 'health', label: 'здоровье' },
  { id: 'programs', label: 'программы' },
]);

const HINT_SERVICES = Object.freeze([
  { id: 'taiga', title: 'тайга и тёплые камни', meta: '90 мин, глубокое расслабление', tone: 'warm' },
  { id: 'aroma', title: 'аромаритуал тишины', meta: '60 мин, тёплые масла', tone: 'cream' },
  { id: 'face', title: 'скульптурный уход лица', meta: '60 мин, мягкое восстановление', tone: 'sand' },
  { id: 'spa-day', title: 'вечер в истине', meta: '120 мин, комплексная программа', tone: 'clay' },
  { id: 'deposit', title: 'сертификат на выбор', meta: 'депозит на любые ритуалы', tone: 'mist' },
]);

const BARCODE_BARS = Object.freeze([
  2, 1, 3, 1, 2, 2, 1, 4, 1, 2, 1, 3, 2, 1, 1, 3, 2, 2, 1, 2,
  3, 1, 2, 1, 4, 1, 2, 1, 2, 3, 1, 1, 2, 3, 1, 2, 2, 1, 3, 2,
]);

export class IstinaHome extends LitElement {
  static properties = {
    guestName: { type: String },
    activeTab: { type: String },
    activeSlide: { type: Number },
    slideCycleKey: { type: Number },
    activeSheet: { type: String },
    closingSheet: { type: Boolean },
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
  };

  constructor() {
    super();
    this.guestName = '';
    this.activeTab = 'home';
    this.activeSlide = 0;
    this.slideCycleKey = 0;
    this.activeSheet = '';
    this.closingSheet = false;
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
    this.hintServiceIndex = 2;
    this.hintRecipientName = '';
    this.hintRecipientPhone = '';
    this.hintPhoneShake = false;
    this.toastText = '';
    this.clientData = null;

    this._carouselTimer = null;
    this._loyaltyTimer = null;
    this._toastTimer = null;
    this._closeTimer = null;
    this._masterCloseTimer = null;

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
  }

  createRenderRoot() {
    return this;
  }

  connectedCallback() {
    super.connectedCallback();
    this._restartCarouselTimer();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    clearInterval(this._carouselTimer);
    clearInterval(this._loyaltyTimer);
    clearTimeout(this._toastTimer);
    clearTimeout(this._closeTimer);
    clearTimeout(this._masterCloseTimer);
  }

  _getHomeData() {
    if (this.clientData) {
      return this.clientData;
    }
    if (!this._isLocalhost) {
      return {
        appointment: null,
        subscription: null,
        certificate: null,
        loyalty: { points: 0, tierLabel: 'базовый уровень', cardNumber: '', visitEndIso: null },
        history: [],
      };
    }

    const now = Date.now();
    return {
      appointment: this.previewHasVisit
        ? {
            title: 'тайга и тёплые камни',
            subtitle: 'завтра в 18:30, мастер анна',
            masterName: 'валерия',
            masterExperience: '10 лет опыта',
            masterVideoUrl: '/assets/hero-flower.mp4',
          }
        : null,
      subscription: {
        title: 'абонемент',
        subtitle: 'осталось 1 из 5 визитов',
        totalVisits: 5,
        usedVisits: 4,
      },
      certificate: {
        title: 'сертификат',
        kind: this.previewCertificateKind,
        subtitle:
          this.previewCertificateKind === 'service'
            ? 'на услугу, аромаритуал тишины'
            : 'депозит 5 000 ₽',
      },
      loyalty: {
        points: 1841,
        tierLabel: 'средний уровень',
        cardNumber: 'ISTINA 4820 1941',
        visitEndIso: this.previewLoyaltyWindow ? new Date(now + 10 * 60 * 1000).toISOString() : null,
      },
      history: this.previewHasVisit
        ? [
            { title: 'аромаритуал тишины', date: '18 ноября, мастер анна' },
            { title: 'тайга и тёплые камни', date: '2 ноября, мастер валерия' },
          ]
        : [],
    };
  }

  _getSlides(data) {
    const slides = [
      {
        type: 'visit',
        title: data.appointment ? data.appointment.title : 'пока нет записей',
        subtitle: data.appointment
          ? data.appointment.subtitle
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
    triggerStepHaptic();
    this.closingSheet = false;
    this.masterCardOpen = false;
    this.masterCardClosing = false;
    this.loyaltyNotice = '';
    this.activeSheet = name;
    if (name === 'hint') {
      this.hintStep = 0;
      this.hintRecipientName = '';
      this.hintRecipientPhone = '';
      this.hintPhoneShake = false;
    }
  }

  _closeSheet() {
    if (!this.activeSheet || this.closingSheet) return;
    this.closingSheet = true;
    this._isDraggingSheet = false;
    if (this._dragSheetEl) {
      this._dragSheetEl.style.transform = '';
      this._dragSheetEl.style.transition = '';
    }
    if (this._dragHandleEl) {
      this._dragHandleEl.style.transform = '';
      this._dragHandleEl.style.transition = '';
    }
    clearTimeout(this._closeTimer);
    this._closeTimer = setTimeout(() => {
      this.activeSheet = '';
      this.closingSheet = false;
      this.masterCardOpen = false;
      this.masterCardClosing = false;
      this._restartCarouselTimer();
    }, 390);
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

  // Нативный 120Hz свайп вниз для закрытия (прямой DOM transform, 0 ререндеров во время движения)
  _onSheetTouchStart(event) {
    if (event.target.closest('input, button, .hint-deck-area')) return;
    const sheetEl = event.currentTarget;
    if (sheetEl.scrollTop > 4) return;
    const point = event.touches ? event.touches[0] : event;
    this._dragSheetEl = sheetEl;
    this._dragHandleEl = sheetEl.parentElement?.querySelector('.sheet-handle-outer') || null;
    this._dragStartY = point.clientY;
    this._dragStartX = point.clientX;
    this._dragStartTime = performance.now();
    this._dragCurrentY = 0;
    this._isDraggingSheet = true;
    sheetEl.style.transition = 'none';
    if (this._dragHandleEl) this._dragHandleEl.style.transition = 'none';
  }

  _onSheetTouchMove(event) {
    if (!this._isDraggingSheet || !this._dragSheetEl) return;
    const point = event.touches ? event.touches[0] : event;
    const dy = point.clientY - this._dragStartY;
    const dx = point.clientX - this._dragStartX;
    if (dy <= 0 && Math.abs(dx) < 10) {
      this._dragCurrentY = 0;
      return;
    }
    if (dy > 0 && Math.abs(dy) > Math.abs(dx)) {
      if (event.cancelable) event.preventDefault();
      this._dragCurrentY = dy;
      const tf = `translate3d(0, ${dy}px, 0)`;
      this._dragSheetEl.style.transform = tf;
      if (this._dragHandleEl) this._dragHandleEl.style.transform = tf;
    }
  }

  _onSheetTouchEnd(event) {
    if (!this._isDraggingSheet || !this._dragSheetEl) return;
    const point = event.changedTouches ? event.changedTouches[0] : event;
    const dy = point.clientY - this._dragStartY;
    const dx = point.clientX - this._dragStartX;
    const dt = Math.max(1, performance.now() - this._dragStartTime);
    const velocity = dy / dt;

    const sheetEl = this._dragSheetEl;
    const handleEl = this._dragHandleEl;
    this._isDraggingSheet = false;

    // Быстрый свайп вниз или перетаскивание > 76px — плавно закрываем
    if (dy > 76 || (dy > 32 && velocity > 0.45)) {
      this._closeSheet();
      return;
    }

    // В «Намекнуть» свайп вправо возвращает на предыдущий шаг
    if (this.activeSheet === 'hint' && this.hintStep > 0 && this.hintStep < 4 && dx > 68 && Math.abs(dy) < 55) {
      sheetEl.style.transition = 'transform 380ms cubic-bezier(0.22, 1, 0.36, 1)';
      sheetEl.style.transform = 'translate3d(0, 0, 0)';
      triggerStepHaptic();
      this.hintStep -= 1;
      return;
    }

    // Плавный пружинный возврат на место
    sheetEl.style.transition = 'transform 420ms cubic-bezier(0.22, 1, 0.36, 1)';
    sheetEl.style.transform = 'translate3d(0, 0, 0)';
    if (handleEl) {
      handleEl.style.transition = 'transform 420ms cubic-bezier(0.22, 1, 0.36, 1)';
      handleEl.style.transform = 'translate3d(0, 0, 0)';
    }
  }

  _showToast(message) {
    clearTimeout(this._toastTimer);
    this.toastText = message;
    this._toastTimer = setTimeout(() => {
      this.toastText = '';
    }, 2400);
  }

  _handleBookClick(slide) {
    triggerStepHaptic();
    if (slide?.type === 'certificate' && slide.certificateKind === 'service') {
      this._showToast('переход к записи на выбранную услугу');
      return;
    }
    this._showToast('открываем выбор времени для записи');
  }

  _handleDetailsClick(slide) {
    if (slide.type === 'visit') {
      this._openSheet('visit-details');
    } else if (slide.type === 'subscription') {
      this._openSheet('subscription-details');
    }
  }

  _handleCopyAddress() {
    triggerStepHaptic();
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(STUDIO_ADDRESS).catch(() => {});
    }
    this.addressCopied = true;
    this._showToast('адрес скопирован');
    setTimeout(() => {
      this.addressCopied = false;
    }, 2200);
  }

  _handleOpenMaps() {
    triggerStepHaptic();
    const url = `https://yandex.ru/maps/?rtext=~${STUDIO_COORDS.lat},${STUDIO_COORDS.lon}&rtt=auto`;
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  _handleGenerateLoyaltyCode(loyalty) {
    triggerStepHaptic();
    const canGenerate = isLoyaltyCodeWindowOpen(loyalty.visitEndIso);
    if (!canGenerate) {
      this.loyaltyCode = '';
      this.loyaltyNotice = 'код доступен за 15 минут до конца визита или сразу после процедуры';
      return;
    }
    this.loyaltyNotice = '';
    this.loyaltyCode = generateOneTimeLoyaltyCode();
    this.loyaltySecondsLeft = 600;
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
  }

  _formatTimer(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  _shiftHintCard(delta) {
    const next = (this.hintServiceIndex + delta + HINT_SERVICES.length) % HINT_SERVICES.length;
    this.hintServiceIndex = next;
    triggerStepHaptic();
  }

  _onHintStackWheel(event) {
    if (Math.abs(event.deltaY) < 12) return;
    event.preventDefault();
    this._shiftHintCard(event.deltaY > 0 ? 1 : -1);
  }

  _onHintStackTouchStart(event) {
    const point = event.touches ? event.touches[0] : event;
    this._deckStartY = point.clientY;
  }

  _onHintStackTouchEnd(event) {
    const point = event.changedTouches ? event.changedTouches[0] : event;
    const dy = point.clientY - this._deckStartY;
    if (Math.abs(dy) > 26) {
      this._shiftHintCard(dy < 0 ? 1 : -1);
    }
  }

  _handleHintPhoneInput(event) {
    const formatted = formatRuPhoneInput(event.target.value);
    this.hintRecipientPhone = formatted;
    event.target.value = formatted;
  }

  _submitHintPhone() {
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
    this.hintStep = 4;
  }

  _renderAddressBlock() {
    return html`
      <div class="sheet-section-title">адрес</div>
      <div class="address-map-card" @click=${this._handleOpenMaps}>
        <div class="address-map-preview" aria-hidden="true">
          <div class="address-map-grid"></div>
          <div class="address-map-building address-map-building--main"></div>
          <div class="address-map-building address-map-building--a"></div>
          <div class="address-map-building address-map-building--b"></div>
          <div class="address-map-pin">
            <span class="address-map-pin-pulse"></span>
            <span class="address-map-pin-dot"></span>
          </div>
        </div>
        <div class="address-map-footer">
          <span class="address-map-text">${STUDIO_ADDRESS}</span>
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
                  playsinline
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
          </div>

          ${this._renderAddressBlock()}
        </div>
      </div>
    `;
  }

  _renderSubscriptionDetailsSheet(data) {
    const sub = data.subscription;
    if (!sub) return nothing;
    const circles = Array.from({ length: sub.totalVisits }, (_, idx) => ({
      idx,
      used: idx < sub.usedVisits,
      scribble: getScribblePath(idx),
    }));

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

          <button
            type="button"
            class="btn-primary home-cta-btn sheet-full-cta"
            @click=${() => this._handleBookClick({ type: 'subscription' })}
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
              ${loyalty.points} балла, ${loyalty.tierLabel}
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

          <div class="sheet-section-title">какие уровни бывают?</div>
          <div class="loyalty-tiers-list">
            <div class="loyalty-tier-item">
              <div class="loyalty-tier-head">
                <span class="loyalty-tier-name">базовый уровень</span>
                <span class="loyalty-tier-pct">3%</span>
              </div>
              <div class="loyalty-tier-desc">до 7 визитов, кэшбэк баллами от оплаченной услуги</div>
            </div>
            <div class="loyalty-tier-item">
              <div class="loyalty-tier-head">
                <span class="loyalty-tier-name">средний уровень</span>
                <span class="loyalty-tier-pct">5%</span>
              </div>
              <div class="loyalty-tier-desc">от 8 до 15 визитов, списание до 10% от услуги</div>
            </div>
            <div class="loyalty-tier-item">
              <div class="loyalty-tier-head">
                <span class="loyalty-tier-name">высокий уровень</span>
                <span class="loyalty-tier-pct">7%</span>
              </div>
              <div class="loyalty-tier-desc">от 16 визитов, баллы хранятся 6 месяцев</div>
            </div>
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
            <div class="carousel-title">история посещения</div>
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
    const selectedService = HINT_SERVICES[this.hintServiceIndex];
    const confirmation = buildHintConfirmationCopy(this.hintRecipientName, selectedService?.title);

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
        <div class="sheet-handle hint-handle" @click=${this._closeSheet}></div>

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

                <div
                  class="hint-deck-area"
                  @wheel=${this._onHintStackWheel}
                  @touchstart=${this._onHintStackTouchStart}
                  @touchend=${this._onHintStackTouchEnd}
                  @pointerdown=${this._onHintStackTouchStart}
                  @pointerup=${this._onHintStackTouchEnd}
                >
                  <div class="hint-deck-stack">
                    ${HINT_SERVICES.map((svc, idx) => {
                      let offset = idx - this.hintServiceIndex;
                      const half = Math.floor(HINT_SERVICES.length / 2);
                      if (offset > half) offset -= HINT_SERVICES.length;
                      if (offset < -half) offset += HINT_SERVICES.length;
                      return html`
                        <button
                          type="button"
                          class="hint-deck-card is-pos-${offset} tone-${svc.tone}"
                          @click=${() => {
                            if (offset !== 0) {
                              this.hintServiceIndex = idx;
                              triggerStepHaptic();
                            }
                          }}
                        >
                          <span class="hint-deck-title">${svc.title}</span>
                          <span class="hint-deck-meta">${svc.meta}</span>
                        </button>
                      `;
                    })}
                  </div>
                  <div class="hint-deck-caption">листайте</div>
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
                      placeholder="+7"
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

        ${this.hintStep === 4
          ? html`
              <div class="hint-step-wrap hint-success-wrap">
                <div class="hint-success-orb" aria-hidden="true"></div>
                <h2 class="hint-title hint-success-title">${confirmation.title}</h2>
                <p class="hint-subtitle hint-success-body">${confirmation.body}</p>
                <div class="hint-actions">
                  <button
                    type="button"
                    class="btn-primary home-cta-btn"
                    @click=${this._closeSheet}
                  >
                    на главную
                  </button>
                </div>
              </div>
            `
          : nothing}
      </div>
    `;
  }

  _renderSecondaryTab() {
    const map = {
      ai: {
        title: 'ии помощник',
        text: 'персональный спокойный ассистент по ритуалам и восстановлению скоро откроется здесь',
      },
      health: {
        title: 'здоровье',
        text: 'ваше личное пространство медитаций, ритуалов и самочувствия, скрытое от студии',
      },
      programs: {
        title: 'программы',
        text: 'подборка массажей, спа-программ и подарочных сертификатов истины',
      },
    };
    const info = map[this.activeTab] || map.ai;
    return html`
      <div class="home-tab-placeholder">
        <div class="home-white-card">
          <div class="carousel-title">${info.title}</div>
          <div class="carousel-subtitle home-placeholder-text">${info.text}</div>
        </div>
      </div>
    `;
  }

  render() {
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
      <section class="home-sheet" aria-label="главная страница истины">
        <div class="home-scroll">
          ${this.activeTab === 'home'
            ? html`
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
                      <span class="home-quick-desc">qr и баланс баллов</span>
                    </button>

                    <button
                      type="button"
                      class="home-quick-card"
                      @click=${() => this._openSheet('history')}
                    >
                      <span class="home-quick-title">история<br />посещения</span>
                      <span class="home-quick-desc">остаток и история</span>
                    </button>
                  </div>
                </div>
              `
            : this._renderSecondaryTab()}
        </div>

        ${this.toastText ? html`<div class="home-toast">${this.toastText}</div>` : nothing}
      </section>

      <!-- Нижний мягкий блюр и таббар строго по Figma 43:102 (без обводки, скролл внутри) -->
      <div class="home-bottom-fade" aria-hidden="true"></div>
      <nav class="home-nav-wrap" aria-label="разделы приложения">
        <div class="home-nav-pill">
          <div class="home-nav-scroll">
            ${TABS.map(
              (tab) => html`
                <button
                  type="button"
                  class="home-nav-tab ${this.activeTab === tab.id ? 'is-active' : ''}"
                  @click=${() => {
                    triggerStepHaptic();
                    this.activeTab = tab.id;
                  }}
                >
                  ${tab.label}
                </button>
              `,
            )}
          </div>
          <div class="home-nav-edge-fade" aria-hidden="true"></div>
        </div>

        <button
          type="button"
          class="home-profile-btn"
          aria-label="профиль"
          @click=${() => this._showToast('профиль откроется в следующем этапе')}
        >
          ${initial}
        </button>
      </nav>

      ${this.activeSheet === 'visit-details' ? this._renderVisitDetailsSheet(data) : nothing}
      ${this.activeSheet === 'subscription-details' ? this._renderSubscriptionDetailsSheet(data) : nothing}
      ${this.activeSheet === 'loyalty' ? this._renderLoyaltySheet(data) : nothing}
      ${this.activeSheet === 'history' ? this._renderHistorySheet(data) : nothing}
      ${this.activeSheet === 'hint' ? this._renderHintFlow() : nothing}

      ${this._isLocalhost
        ? html`
            <div class="home-dev-toggles" role="toolbar" aria-label="состояния превью">
              <button
                type="button"
                class="dev-preview-btn ${this.previewHasVisit ? 'is-on' : ''}"
                aria-current=${this.previewHasVisit ? 'true' : 'false'}
                @click=${() => {
                  this.previewHasVisit = !this.previewHasVisit;
                }}
              >
                ${this.previewHasVisit ? 'визит: есть' : 'визит: нет'}
              </button>
              <button
                type="button"
                class="dev-preview-btn ${this.previewLoyaltyWindow ? 'is-on' : ''}"
                aria-current=${this.previewLoyaltyWindow ? 'true' : 'false'}
                @click=${() => {
                  this.previewLoyaltyWindow = !this.previewLoyaltyWindow;
                }}
              >
                ${this.previewLoyaltyWindow ? 'код: 15 мин' : 'код: скрыт'}
              </button>
              <button
                type="button"
                class="dev-preview-btn"
                @click=${() => {
                  this.previewCertificateKind =
                    this.previewCertificateKind === 'deposit' ? 'service' : 'deposit';
                }}
              >
                серт: ${this.previewCertificateKind === 'deposit' ? 'депозит' : 'услуга'}
              </button>
            </div>
          `
        : nothing}
    `;
  }
}

customElements.define('istina-home', IstinaHome);
