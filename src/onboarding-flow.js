/*
  Компонент первого входа и знакомства Istina-Spa (Lit + JS, светлый DOM).

  Реализует 6 экранов секции Figma 33:462 + загрузку с логотипом 33:470 поверх
  видео hero-flower.mp4:
  loading -> login (22:40) -> intro (33:375) -> height (29:48) ->
  weight (30:173) -> name (33:397) -> farewell (30:229).
*/
import { LitElement, html, nothing } from 'lit';
import {
  DEFAULT_HEIGHT_CM,
  DEFAULT_WEIGHT_KG,
  IDLE_HINT_DELAY_MS,
  clampHeight,
  clampWeight,
  formatPersonalGreeting,
  getTimeOfDayGreeting,
} from './core/greeting.js';
import { triggerStepHaptic } from './core/haptics.js';

const STAGES = ['loading', 'login', 'intro', 'height', 'weight', 'name', 'farewell'];

export class IstinaApp extends LitElement {
  static properties = {
    stage: { type: String },
    leaving: { type: Boolean },
    heightCm: { type: Number },
    weightKg: { type: Number },
    guestName: { type: String },
    nameShake: { type: Boolean },
    hintNext: { type: Boolean },
    metricTick: { type: Boolean },
    authLoading: { type: Boolean },
    authError: { type: String },
  };

  constructor() {
    super();
    this.stage = 'loading';
    this.leaving = false;
    this.heightCm = DEFAULT_HEIGHT_CM;
    this.weightKg = DEFAULT_WEIGHT_KG;
    this.guestName = '';
    this.nameShake = false;
    this.hintNext = false;
    this.metricTick = false;
    this.authLoading = false;
    this.authError = '';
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

  createRenderRoot() {
    return this;
  }

  connectedCallback() {
    super.connectedCallback();
    const params = new URLSearchParams(window.location.search);
    const initial = params.get('stage');
    if (initial && STAGES.includes(initial)) {
      this.stage = initial;
      return;
    }

    // Загрузка готова, но ждём завершения текущего горизонтального оборота логотипа (0°),
    // чтобы переход в экран входа был абсолютно бесшовным.
    this._stageTimer = setTimeout(() => {
      if (this.stage === 'loading') {
        this._readyToEnter = true;
      }
    }, 1200);
  }

  _handleLogoIteration() {
    if (this.stage === 'loading' && this._readyToEnter) {
      this._readyToEnter = false;
      this.stage = 'login';
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this._clearAllTimers();
  }

  _clearAllTimers() {
    clearTimeout(this._idleTimer);
    clearTimeout(this._stageTimer);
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
        if (this.stage === 'loading') this._readyToEnter = true;
      }, 1200);
      return;
    }

    if (this.stage === 'loading') {
      this.stage = nextStage;
      return;
    }

    this.leaving = true;
    this._stageTimer = setTimeout(() => {
      this.leaving = false;
      this.stage = nextStage;

      if (nextStage === 'intro') {
        this._stageTimer = setTimeout(() => {
          if (this.stage === 'intro') this._goToStage('height');
        }, 1850);
      } else if (nextStage === 'farewell') {
        this._stageTimer = setTimeout(() => {
          if (this.stage === 'farewell') {
            this.dispatchEvent(
              new CustomEvent('istina:onboarding-complete', {
                bubbles: true,
                detail: {
                  heightCm: this.heightCm,
                  weightKg: this.weightKg,
                  name: this.guestName.trim(),
                },
              }),
            );
          }
        }, 2800);
      }
    }, 430);
  }

  async _handleYandexLogin() {
    if (this.authLoading) return;
    this.authLoading = true;
    this.authError = '';

    try {
      const response = await fetch('/api/auth/yandex/url?returnTo=/onboarding');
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

  _submitName() {
    if (!this.guestName.trim()) {
      triggerStepHaptic();
      this.nameShake = false;
      requestAnimationFrame(() => {
        this.nameShake = true;
        const input = this.querySelector('.name-field-input');
        input?.focus();
        setTimeout(() => {
          this.nameShake = false;
        }, 440);
      });
      return;
    }
    this._goToStage('farewell');
  }

  _renderYandexButton() {
    return html`
      <button
        type="button"
        class="yandex-id-btn"
        ?disabled=${this.authLoading}
        @click=${this._handleYandexLogin}
      >
        <span class="yandex-badge" aria-hidden="true">
          <svg width="11" height="15" viewBox="0 0 11 15" fill="none">
            <path
              d="M6.88 15H9.14V0.45H5.88C2.62 0.45 0.9 2.13 0.9 4.62C0.9 6.66 1.85 7.93 3.63 9.08L0.56 15H3.04L6.36 8.6L5.16 7.82C3.78 6.91 3.16 6.08 3.16 4.53C3.16 3.12 4.13 2.22 5.88 2.22H6.88V15Z"
              fill="#FFFFFF"
            />
          </svg>
        </span>
        <span>${this.authLoading ? 'Переходим в Яндекс ID...' : 'Войти с Яндекс ID'}</span>
      </button>
    `;
  }

  _renderStageContent() {
    const leaveClass = this.leaving ? 'is-leaving' : '';

    if (this.stage === 'loading') {
      return nothing;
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

    if (this.stage === 'height') {
      return html`
        <div class="stage-panel ${leaveClass}">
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
              }}
              @keydown=${(e) => {
                if (e.key === 'Enter') this._submitName();
              }}
            />
          </label>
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
      return html`
        <div class="stage-panel center-stage ${leaveClass}">
          <h1 class="stage-title farewell-title">${line1}<br />${line2}</h1>
        </div>
      `;
    }

    return nothing;
  }

  _renderDevPreviewBar() {
    if (!this._isLocalhost) return nothing;
    const labels = {
      loading: '0',
      login: '1 вход',
      intro: '2',
      height: '3 рост',
      weight: '4 вес',
      name: '5 имя',
      farewell: '6 привет',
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
          <video
            class="hero-video"
            src="/assets/hero-flower.mp4"
            autoplay
            muted
            loop
            playsinline
          ></video>
          <div class="hero-tint"></div>
          <div class="hero-blur"></div>
          <div class="hero-fade"></div>
        </div>

        <div class="brand-logo-wrap">
          <div class="brand-logo-3d" @animationiteration=${this._handleLogoIteration}>
            <img class="brand-logo-layer layer-back" src="/assets/logo-istina.svg" alt="" aria-hidden="true" />
            <img class="brand-logo-layer layer-depth-3" src="/assets/logo-istina.svg" alt="" aria-hidden="true" />
            <img class="brand-logo-layer layer-depth-2" src="/assets/logo-istina.svg" alt="" aria-hidden="true" />
            <img class="brand-logo-layer layer-depth-1" src="/assets/logo-istina.svg" alt="" aria-hidden="true" />
            <img class="brand-logo-layer layer-front" src="/assets/logo-istina.svg" alt="Истина" />
          </div>
        </div>

        <section class="onboarding-sheet" aria-live="polite">
          ${this._renderStageContent()}
        </section>
      </main>
      ${this._renderDevPreviewBar()}
    `;
  }
}

customElements.define('istina-app', IstinaApp);
