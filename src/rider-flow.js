/*
  Универсальный движок типовых экранов райдера (Figma 82:281).
  Рендерит шаги динамически по шаблону из настроек админки (/api/public/config):
  - slider (ползунок, как сила массажа 82:282)
  - multi (множественный выбор крупных плашек 82:326)
  - cards (выбор одной из 2 крупных карточек 82:373)
  - text (свободная заметка)
  Один вопрос на экран, много воздуха, тактильная отдача, без прогресс-баров.
*/
import { LitElement, html, nothing } from 'lit';
import { triggerStepHaptic } from './core/haptics.js';

export const FALLBACK_RIDER_TEMPLATE = Object.freeze([
  {
    id: 'intensity',
    type: 'slider',
    title: 'какая сила\nмассажа?',
    leftLabel: 'мягко',
    rightLabel: 'глубоко',
    options: ['очень мягко', 'мягко', 'средняя', 'уверенная', 'глубокая'],
    defaultValue: 2,
    skippable: true,
  },
  {
    id: 'zones',
    type: 'multi',
    title: 'на чём сделать\nакцент?',
    options: ['шея и плечи', 'спина', 'поясница', 'стопы и ноги'],
    skippable: true,
  },
  {
    id: 'silence',
    type: 'cards',
    title: 'как провести\nсеанс?',
    options: [
      { id: 'silence', title: 'в тишине', subtitle: 'минимум разговоров' },
      { id: 'talk', title: 'можно пообщаться', subtitle: 'в спокойном темпе' },
    ],
    skippable: false,
  },
  {
    id: 'free_note',
    type: 'text',
    title: 'есть ли пожелания\nили ограничения?',
    placeholder: 'напишите свободно, что важно знать мастеру',
    skippable: true,
  },
]);

export class IstinaRiderFlow extends LitElement {
  static properties = {
    steps: { type: Array },
    stepIndex: { type: Number },
    answers: { type: Object },
    saving: { type: Boolean },
    shakeError: { type: Boolean },
  };

  constructor() {
    super();
    this.steps = FALLBACK_RIDER_TEMPLATE;
    this.stepIndex = 0;
    this.answers = { intensity: 2, zones: ['шея и плечи', 'спина'], silence: 'silence' };
    this.saving = false;
    this.shakeError = false;
  }

  createRenderRoot() {
    return this;
  }

  _setAnswer(key, value) {
    triggerStepHaptic();
    this.answers = { ...this.answers, [key]: value };
  }

  _toggleMulti(key, option) {
    triggerStepHaptic();
    const current = Array.isArray(this.answers[key]) ? this.answers[key] : [];
    const next = current.includes(option)
      ? current.filter((item) => item !== option)
      : [...current, option];
    this.answers = { ...this.answers, [key]: next };
  }

  _isStepAnswered(step) {
    if (!step) return true;
    const val = this.answers[step.id];
    if (step.type === 'multi') return Array.isArray(val) && val.length > 0;
    if (step.type === 'cards') return Boolean(val);
    if (step.type === 'text') return String(val || '').trim().length > 0;
    return true;
  }

  _goPrev() {
    if (this.stepIndex <= 0) return;
    triggerStepHaptic();
    this.shakeError = false;
    this.stepIndex -= 1;
  }

  async _goNext() {
    triggerStepHaptic();
    const list = this.steps?.length ? this.steps : FALLBACK_RIDER_TEMPLATE;
    const step = list[Math.min(this.stepIndex, list.length - 1)];
    if (!this._isStepAnswered(step)) {
      this.shakeError = false;
      requestAnimationFrame(() => {
        this.shakeError = true;
      });
      setTimeout(() => {
        this.shakeError = false;
      }, 520);
      return;
    }
    this.shakeError = false;
    if (this.stepIndex < list.length - 1) {
      this.stepIndex += 1;
      return;
    }
    this.saving = true;
    try {
      const res = await fetch('/api/client/rider', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ answers: this.answers }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        this.dispatchEvent(
          new CustomEvent('istina:quick-toast', {
            bubbles: true,
            composed: true,
            detail: { text: errData.error || 'не удалось сохранить райдер, войдите в аккаунт' },
          }),
        );
        return;
      }
      this.dispatchEvent(
        new CustomEvent('istina:rider-saved', {
          bubbles: true,
          detail: { answers: this.answers },
        }),
      );
    } catch {
      this.dispatchEvent(
        new CustomEvent('istina:quick-toast', {
          bubbles: true,
          composed: true,
          detail: { text: 'нет связи с сервером, попробуйте ещё раз' },
        }),
      );
    } finally {
      this.saving = false;
    }
  }

  _close() {
    this.dispatchEvent(new CustomEvent('istina:rider-close', { bubbles: true }));
  }

  _onSwipeStart(event) {
    if (event.target.closest('input, textarea, button')) return;
    const el = event.currentTarget;
    const pt = event.touches ? event.touches[0] : event;
    this._swipeEl = el;
    this._swipeStartY = pt.clientY;
    this._swipeDy = 0;
    this._swiping = true;
    el.style.transition = 'none';
  }

  _onSwipeMove(event) {
    if (!this._swiping || !this._swipeEl) return;
    const pt = event.touches ? event.touches[0] : event;
    const dy = pt.clientY - this._swipeStartY;
    if (dy <= 0) {
      this._swipeDy = 0;
      this._swipeEl.style.transform = '';
      return;
    }
    this._swipeDy = dy;
    this._swipeEl.style.transform = `translate3d(0, ${dy}px, 0)`;
  }

  _onSwipeEnd() {
    if (!this._swiping || !this._swipeEl) return;
    const el = this._swipeEl;
    const dy = this._swipeDy || 0;
    this._swiping = false;
    this._swipeEl = null;
    if (dy > 85) {
      el.style.transition = 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)';
      el.style.transform = 'translate3d(0, 100%, 0)';
      setTimeout(() => this._close(), 220);
      return;
    }
    el.style.transition = 'transform 340ms cubic-bezier(0.22, 1, 0.36, 1)';
    el.style.transform = '';
  }

  render() {
    const list = this.steps?.length ? this.steps : FALLBACK_RIDER_TEMPLATE;
    const step = list[Math.min(this.stepIndex, list.length - 1)];
    const isLast = this.stepIndex >= list.length - 1;
    const longestWordLen = Math.max(
      0,
      ...String(step.title || '')
        .split(/[\s\n]+/)
        .map((w) => w.length),
    );
    const titleSize = longestWordLen >= 14 ? 'sm' : longestWordLen >= 11 ? 'md' : 'lg';

    return html`
      <div
        class="hint-overlay-screen rider-flow-screen"
        @touchstart=${this._onSwipeStart}
        @touchmove=${this._onSwipeMove}
        @touchend=${this._onSwipeEnd}
        @pointerdown=${this._onSwipeStart}
        @pointermove=${this._onSwipeMove}
        @pointerup=${this._onSwipeEnd}
      >
        <div class="sheet-handle hint-handle" @click=${this._close}></div>

        <div class="rider-step-body">
          <h2 class="rider-question-title" data-size=${titleSize}>
            ${String(step.title || '').split('\n').map((line, i) => (i > 0 ? html`<br />${line}` : line))}
          </h2>

          <div class="rider-control-center ${this.shakeError ? 'is-shake' : ''}">
            ${step.type === 'slider'
              ? html`
                  <div class="rider-slider-wrap">
                    <div class="rider-slider-readout">
                      ${step.options?.[Number(this.answers[step.id] ?? step.defaultValue ?? 2)] || 'средняя'}
                    </div>
                    <input
                      type="range"
                      class="istina-range"
                      min="0"
                      max=${Math.max(1, (step.options?.length || 5) - 1)}
                      step="1"
                      .value=${String(this.answers[step.id] ?? step.defaultValue ?? 2)}
                      @input=${(e) => this._setAnswer(step.id, Number(e.target.value))}
                    />
                    <div class="rider-slider-ends">
                      <span>${step.leftLabel || 'мягко'}</span>
                      <span>${step.rightLabel || 'глубоко'}</span>
                    </div>
                  </div>
                `
              : nothing}

            ${step.type === 'multi'
              ? html`
                  <div class="rider-pills-col">
                    ${(step.options || []).map((opt) => {
                      const active = Array.isArray(this.answers[step.id]) && this.answers[step.id].includes(opt);
                      return html`
                        <button
                          type="button"
                          class="rider-pill-choice ${active ? 'is-selected' : ''}"
                          @click=${() => this._toggleMulti(step.id, opt)}
                        >
                          ${opt}
                        </button>
                      `;
                    })}
                  </div>
                `
              : nothing}

            ${step.type === 'cards'
              ? html`
                  <div class="rider-cards-col">
                    ${(step.options || []).map((opt) => {
                      const active = this.answers[step.id] === opt.id;
                      return html`
                        <button
                          type="button"
                          class="rider-big-card ${active ? 'is-selected' : ''}"
                          @click=${() => this._setAnswer(step.id, opt.id)}
                        >
                          <span class="rider-big-title">${opt.title}</span>
                          <span class="rider-big-sub">${opt.subtitle}</span>
                        </button>
                      `;
                    })}
                  </div>
                `
              : nothing}

            ${step.type === 'text'
              ? html`
                  <label class="rider-free-wrap">
                    <span class="name-field-label">${step.placeholder || 'свободный ответ'}</span>
                    <textarea
                      class="rider-free-textarea"
                      rows="4"
                      .value=${String(this.answers[step.id] || '')}
                      @input=${(e) => this._setAnswer(step.id, e.target.value)}
                    ></textarea>
                  </label>
                `
              : nothing}
          </div>

          <div class="hint-actions">
            <button
              type="button"
              class="btn-primary home-cta-btn"
              ?disabled=${this.saving}
              @click=${this._goNext}
            >
              ${isLast ? 'сохранить' : 'далее'}
            </button>
            ${this.stepIndex > 0
              ? html`
                  <button type="button" class="btn-secondary home-cta-btn" @click=${this._goPrev}>
                    назад
                  </button>
                `
              : nothing}
          </div>
        </div>
      </div>
    `;
  }
}

customElements.define('istina-rider-flow', IstinaRiderFlow);
