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
import { destroyGlassTree, syncGlassGroup } from './core/istina-glass.js';

export const FALLBACK_RIDER_TEMPLATE = Object.freeze([
  {
    id: 'intensity',
    type: 'slider',
    title: 'какая сила\nмассажа?',
    leftLabel: 'мягко',
    rightLabel: 'глубоко',
    options: ['очень мягко', 'мягко', 'средняя', 'умеренная', 'глубокая'],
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
    fontScale: { type: Number },
    previewOnly: { type: Boolean },
  };

  constructor() {
    super();
    this.steps = FALLBACK_RIDER_TEMPLATE;
    this.stepIndex = 0;
    this.answers = {};
    this.saving = false;
    this.shakeError = false;
    this.fontScale = 100;
    this._sliderDragging = false;
    this._sliderDragStepId = null;
    this._sliderActiveStep = null;
    this._sliderLivePct = null;
    this._sliderRect = null;
    this._sliderHitEl = null;
    this._sliderThumbEl = null;
    this._sliderFillEl = null;
    this._sliderReadoutEl = null;
    this._sliderLastIdx = null;
    this._readoutSwapCount = 0;
    this._readoutDir = 1;
    this._stepDir = 1;
    this._boundSliderMove = (ev) => this._onGlobalSliderMove(ev);
    this._boundSliderEnd = (ev) => this._onGlobalSliderEnd(ev);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this._detachGlobalSliderListeners();
    destroyGlassTree(this);
  }

  updated(changedProperties) {
    super.updated(changedProperties);
    syncGlassGroup(this, [
      {
        selector: '.rider-slider-thumb',
        options: {
          theme: 'istina-loupe',
          magnify: 1.22,
          pull: 0.25,
          press: 0.14,
          reactive: 'pointer',
          reactiveStrength: 0.6,
        },
      },
      {
        selector: '.rider-pill-choice, .rider-card-choice',
        options: {
          theme: 'istina-dock',
          variant: 'card',
          clickEffect: 'ripple',
          effectDuration: 520,
          press: 0.1,
        },
      },
      {
        selector: '.rider-flow-screen .btn-primary',
        options: {
          theme: 'istina-espresso',
          variant: 'button',
          clickEffect: 'ripple',
          effectDuration: 550,
          press: 0.1,
          jelly: 0.14,
        },
      },
    ]);
  }

  createRenderRoot() {
    return this;
  }

  _setAnswer(key, value) {
    triggerStepHaptic();
    this.answers = { ...this.answers, [key]: value };
  }

  _isSingleChoice(step) {
    return step?.selectionMode === 'single' || (step?.type === 'single' && step?.selectionMode !== 'multi');
  }

  _toggleChoice(step, option) {
    triggerStepHaptic();
    const key = step.id;
    if (this._isSingleChoice(step)) {
      const current = this.answers[key];
      const next = current === option ? '' : option;
      this.answers = { ...this.answers, [key]: next };
      return;
    }
    const raw = this.answers[key];
    const current = Array.isArray(raw) ? raw : raw ? [raw] : [];
    const next = current.includes(option)
      ? current.filter((item) => item !== option)
      : [...current, option];
    this.answers = { ...this.answers, [key]: next };
  }

  _isChoiceActive(step, option) {
    const val = this.answers[step.id];
    if (this._isSingleChoice(step)) {
      return Array.isArray(val) ? val[0] === option : val === option;
    }
    if (Array.isArray(val)) return val.includes(option);
    return val === option;
  }

  _getSliderOptions(step) {
    const raw = Array.isArray(step?.options) ? step.options.map((v) => String(v || '').trim()).filter(Boolean) : [];
    if (raw.length >= 2) return raw;
    const merged = [];
    const pushUnique = (val) => {
      const clean = String(val || '').trim();
      if (clean && !merged.includes(clean)) merged.push(clean);
    };
    pushUnique(step?.leftLabel);
    raw.forEach(pushUnique);
    pushUnique(step?.rightLabel);
    return merged.length >= 2 ? merged : raw;
  }

  _getSliderState(step) {
    const options = this._getSliderOptions(step);
    const maxIdx = Math.max(0, options.length - 1);
    const hasAnswer = this.answers[step.id] !== undefined && this.answers[step.id] !== null && this.answers[step.id] !== '';
    const fallbackIdx =
      step?.defaultValue !== undefined && Number.isFinite(Number(step.defaultValue))
        ? Math.round(Number(step.defaultValue))
        : Math.floor(maxIdx / 2);
    const rawIdx = hasAnswer && Number.isFinite(Number(this.answers[step.id])) ? Math.round(Number(this.answers[step.id])) : fallbackIdx;
    const clampedIdx = Math.max(0, Math.min(maxIdx, rawIdx));
    const snapPct = maxIdx > 0 ? (clampedIdx / maxIdx) * 100 : 50;
    const isDragging = this._sliderDragging && this._sliderDragStepId === step.id;
    const pct = isDragging && this._sliderLivePct !== null ? this._sliderLivePct : snapPct;
    const label = options[clampedIdx] ?? '';
    return { options, maxIdx, clampedIdx, pct, isDragging, label };
  }

  _applySliderDom(pct) {
    if (this._sliderThumbEl) {
      this._sliderThumbEl.style.left = `${pct.toFixed(3)}%`;
    }
    if (this._sliderFillEl) {
      this._sliderFillEl.style.width = `${pct.toFixed(3)}%`;
    }
  }

  _updateSliderFromPointer(step, clientX) {
    const rect = this._sliderRect;
    if (!rect || !rect.width) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const pct = ratio * 100;
    this._sliderLivePct = pct;
    // Прямой DOM-апдейт без ререндера Lit на каждый pointermove (120Hz плавность)
    this._applySliderDom(pct);

    const options = this._getSliderOptions(step);
    const maxIdx = Math.max(0, options.length - 1);
    const nextIdx = maxIdx > 0 ? Math.round(ratio * maxIdx) : 0;
    if (nextIdx !== this._sliderLastIdx || this.answers[step.id] === undefined) {
      const prevIdx = typeof this._sliderLastIdx === 'number' ? this._sliderLastIdx : nextIdx;
      this._readoutDir = nextIdx >= prevIdx ? 1 : -1;
      this._sliderLastIdx = nextIdx;
      this._readoutSwapCount += 1;
      if (this._sliderReadoutEl) {
        this._sliderReadoutEl.textContent = options[nextIdx] ?? '';
        const swapA = this._readoutSwapCount % 2 === 0;
        const dir = this._readoutDir >= 0 ? 'right' : 'left';
        this._sliderReadoutEl.classList.remove('is-swap-right-a', 'is-swap-right-b', 'is-swap-left-a', 'is-swap-left-b');
        this._sliderReadoutEl.classList.add(`is-swap-${dir}-${swapA ? 'a' : 'b'}`);
      }
      this._setAnswer(step.id, nextIdx);
    }
  }

  _attachGlobalSliderListeners() {
    if (typeof window === 'undefined') return;
    window.addEventListener('touchmove', this._boundSliderMove, { passive: false });
    window.addEventListener('touchend', this._boundSliderEnd);
    window.addEventListener('touchcancel', this._boundSliderEnd);
    window.addEventListener('mousemove', this._boundSliderMove);
    window.addEventListener('mouseup', this._boundSliderEnd);
  }

  _detachGlobalSliderListeners() {
    if (typeof window === 'undefined') return;
    window.removeEventListener('touchmove', this._boundSliderMove);
    window.removeEventListener('touchend', this._boundSliderEnd);
    window.removeEventListener('touchcancel', this._boundSliderEnd);
    window.removeEventListener('mousemove', this._boundSliderMove);
    window.removeEventListener('mouseup', this._boundSliderEnd);
  }

  _startSliderDrag(step, hitEl, clientX) {
    const railEl = hitEl?.querySelector('.rider-slider-rail');
    if (!railEl) return;
    this._sliderDragging = true;
    this._sliderDragStepId = step.id;
    this._sliderActiveStep = step;
    this._sliderRect = railEl.getBoundingClientRect();
    this._sliderHitEl = hitEl;
    this._sliderThumbEl = railEl.querySelector('.rider-slider-thumb');
    this._sliderFillEl = railEl.querySelector('.rider-slider-fill');
    this._sliderReadoutEl = hitEl.closest('.rider-slider-wrap')?.querySelector('.rider-slider-readout') || null;
    this._sliderLastIdx = this._getSliderState(step).clampedIdx;
    hitEl.classList.add('is-dragging');
    this._attachGlobalSliderListeners();
    this._updateSliderFromPointer(step, clientX);
  }

  _onSliderTouchStart(step, event) {
    event.stopPropagation();
    if (event.cancelable) event.preventDefault();
    const touch = event.touches?.[0];
    if (!touch) return;
    this._startSliderDrag(step, event.currentTarget, touch.clientX);
  }

  _onSliderMouseDown(step, event) {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.preventDefault();
    this._startSliderDrag(step, event.currentTarget, event.clientX);
  }

  _onGlobalSliderMove(event) {
    if (!this._sliderDragging || !this._sliderActiveStep) return;
    const isTouch = event.type === 'touchmove';
    if (isTouch && event.cancelable) event.preventDefault();
    const clientX = isTouch ? event.touches?.[0]?.clientX : event.clientX;
    if (typeof clientX !== 'number') return;
    this._updateSliderFromPointer(this._sliderActiveStep, clientX);
  }

  _onGlobalSliderEnd() {
    if (!this._sliderDragging) return;
    const step = this._sliderActiveStep;
    this._detachGlobalSliderListeners();
    if (this._sliderHitEl) {
      this._sliderHitEl.classList.remove('is-dragging');
    }
    this._sliderDragging = false;
    this._sliderDragStepId = null;
    this._sliderActiveStep = null;
    this._sliderLivePct = null;
    this._sliderRect = null;
    this._sliderHitEl = null;
    if (step) {
      const snapPct = this._getSliderState(step).pct;
      this._applySliderDom(snapPct);
    }
    this._sliderThumbEl = null;
    this._sliderFillEl = null;
    this._sliderReadoutEl = null;
    this.requestUpdate();
  }

  _onSliderKeyDown(step, event) {
    const { maxIdx, clampedIdx } = this._getSliderState(step);
    if (maxIdx <= 0) return;
    let next = clampedIdx;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') next = Math.max(0, clampedIdx - 1);
    else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') next = Math.min(maxIdx, clampedIdx + 1);
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = maxIdx;
    else return;
    event.preventDefault();
    if (next !== clampedIdx) {
      this._readoutDir = next > clampedIdx ? 1 : -1;
      this._readoutSwapCount += 1;
      this._setAnswer(step.id, next);
    }
  }

  _isStepAnswered(step) {
    if (!step) return true;
    if (step.required !== true) return true;
    const val = this.answers[step.id];
    if (step.type === 'multi' || step.type === 'single') {
      if (Array.isArray(val)) return val.length > 0;
      return Boolean(String(val || '').trim());
    }
    if (step.type === 'cards') return Boolean(val);
    if (step.type === 'text') return String(val || '').trim().length > 0;
    return true;
  }

  _goPrev() {
    if (this.stepIndex <= 0) return;
    triggerStepHaptic();
    this.shakeError = false;
    this._stepDir = -1;
    this._readoutSwapCount = 0;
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
      this._stepDir = 1;
      this._readoutSwapCount = 0;
      this.stepIndex += 1;
      return;
    }
    this.saving = true;
    if (this.previewOnly) {
      this.dispatchEvent(
        new CustomEvent('istina:rider-saved', {
          bubbles: true,
          detail: { answers: this.answers },
        }),
      );
      this.saving = false;
      return;
    }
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
          new CustomEvent('istina:toast', {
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
        new CustomEvent('istina:toast', {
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
    if (event.type?.startsWith('pointer') && event.pointerType === 'touch') return;
    if (event.target.closest('input, textarea, button, .rider-slider-track-hit')) return;
    const el = event.currentTarget;
    if (el.scrollTop > 2) return;
    const pt = event.touches ? event.touches[0] : event;
    if (!pt) return;
    this._swipeEl = el;
    this._swipeStartY = pt.clientY;
    this._swipeStartX = pt.clientX;
    this._swipeStartTime = performance.now();
    this._swipeDy = 0;
    this._swipeLockedDown = false;
    this._swiping = true;
    el.style.transition = 'none';
  }

  _onSwipeMove(event) {
    if (event.type?.startsWith('pointer') && event.pointerType === 'touch') return;
    if (!this._swiping || !this._swipeEl) return;
    const pt = event.touches ? event.touches[0] : event;
    if (!pt) return;
    const dy = pt.clientY - this._swipeStartY;
    const dx = pt.clientX - this._swipeStartX;
    if (!this._swipeLockedDown && dy < -8) {
      this._swiping = false;
      this._swipeEl.style.transform = '';
      return;
    }
    if (!this._swipeLockedDown && dy > 6 && Math.abs(dy) > Math.abs(dx)) {
      this._swipeLockedDown = true;
    }
    if (this._swipeLockedDown) {
      if (event.cancelable) event.preventDefault();
      const clampedDy = dy >= 0 ? dy : dy * 0.16;
      this._swipeDy = clampedDy;
      this._swipeEl.style.transform = `translate3d(0, ${clampedDy.toFixed(1)}px, 0)`;
    }
  }

  _onSwipeEnd() {
    if (!this._swiping || !this._swipeEl) return;
    const el = this._swipeEl;
    const dy = this._swipeDy || 0;
    const dt = Math.max(1, performance.now() - (this._swipeStartTime || 0));
    const velocity = dy / dt;
    const wasDown = this._swipeLockedDown;
    this._swiping = false;
    this._swipeLockedDown = false;
    this._swipeEl = null;
    if (wasDown && (dy > 76 || (dy > 28 && velocity > 0.38))) {
      el.style.transition = 'transform 280ms cubic-bezier(0.22, 1, 0.36, 1)';
      el.style.transform = 'translate3d(0, 100%, 0)';
      setTimeout(() => this._close(), 240);
      return;
    }
    el.style.transition = 'transform 340ms cubic-bezier(0.22, 1, 0.36, 1)';
    el.style.transform = '';
  }

  _formatRiderText(text) {
    // Неразрывные пробелы после коротких предлогов, чтобы не висели в конце строки
    return String(text || '').replace(/(^|[\s\n])(в|на|и|с|к|о|у|по|за|из|от|до|не|ли|либо|или)\s+/gi, '$1$2\u00A0');
  }

  _computeDynamicTitlePx(rawTitle) {
    const clean = String(rawTitle || '').trim();
    const words = clean.split(/[\s\n]+/).filter(Boolean);
    const longestWord = Math.max(0, ...words.map((w) => w.length));
    const totalLen = clean.replace(/\s+/g, ' ').length;
    // Подбираем базовый размер так, чтобы длинные слова не рвались и переносов было минимум
    const byWord = longestWord > 0 ? Math.min(26, Math.max(14, Math.floor(265 / longestWord))) : 25;
    const byLen = totalLen > 42 ? 17 : totalLen > 30 ? 19 : totalLen > 22 ? 22 : 25;
    return Math.min(byWord, byLen);
  }

  render() {
    const list = this.steps?.length ? this.steps : FALLBACK_RIDER_TEMPLATE;
    const step = list[Math.min(this.stepIndex, list.length - 1)];
    const isLast = this.stepIndex >= list.length - 1;
    const scaleNum = Math.max(75, Math.min(125, Number(this.fontScale) || 100));
    const baseTitlePx = this._computeDynamicTitlePx(step.title);
    const scaledTitlePx = Math.max(13, Math.round((baseTitlePx * scaleNum) / 100));
    const formattedTitle = this._formatRiderText(step.title);

    return html`
      <div
        class="hint-overlay-screen rider-flow-screen"
        style="--rider-scale: ${(scaleNum / 100).toFixed(2)}; --rider-title-px: ${scaledTitlePx}px;"
        @touchstart=${this._onSwipeStart}
        @touchmove=${this._onSwipeMove}
        @touchend=${this._onSwipeEnd}
        @pointerdown=${this._onSwipeStart}
        @pointermove=${this._onSwipeMove}
        @pointerup=${this._onSwipeEnd}
      >
        <div class="sheet-handle hint-handle" @click=${this._close}></div>

        <div
          class="rider-step-body ${this._stepDir >= 0 ? 'is-dir-next' : 'is-dir-prev'} ${this.stepIndex % 2 === 0 ? 'is-step-a' : 'is-step-b'}"
        >
          <h2 class="rider-question-title">
            ${formattedTitle.split('\n').map((line, i) => (i > 0 ? html`<br />${line}` : line))}
          </h2>

          <div class="rider-control-center ${this.shakeError ? 'is-shake' : ''}">
            ${step.type === 'slider'
              ? (() => {
                  const s = this._getSliderState(step);
                  const dir = this._readoutDir >= 0 ? 'right' : 'left';
                  const swapCls =
                    this._readoutSwapCount > 0 ? `is-swap-${dir}-${this._readoutSwapCount % 2 === 0 ? 'a' : 'b'}` : '';
                  return html`
                    <div class="rider-slider-wrap">
                      <div class="rider-slider-readout ${swapCls}">${s.label}</div>
                      <div
                        class="rider-slider-track-hit ${s.isDragging ? 'is-dragging' : ''}"
                        role="slider"
                        tabindex="0"
                        aria-label=${step.title || 'ползунок'}
                        aria-valuemin="0"
                        aria-valuemax=${String(s.maxIdx)}
                        aria-valuenow=${String(s.clampedIdx)}
                        aria-valuetext=${s.label}
                        @touchstart=${(e) => this._onSliderTouchStart(step, e)}
                        @mousedown=${(e) => this._onSliderMouseDown(step, e)}
                        @keydown=${(e) => this._onSliderKeyDown(step, e)}
                      >
                        <div class="rider-slider-rail">
                          <div class="rider-slider-rail-clip">
                            <div class="rider-slider-fill" style="width: ${s.pct}%"></div>
                          </div>
                          <div class="rider-slider-thumb" style="left: ${s.pct}%"></div>
                        </div>
                      </div>
                      <div class="rider-slider-ends">
                        <span>${step.leftLabel || s.options[0] || ''}</span>
                        <span>${step.rightLabel || s.options[s.options.length - 1] || ''}</span>
                      </div>
                    </div>
                  `;
                })()
              : nothing}

            ${step.type === 'multi' || step.type === 'single'
              ? (() => {
                  const isSingle = this._isSingleChoice(step);
                  return html`
                    <div class="rider-choice-mode-hint">
                      ${isSingle ? 'выберите один вариант' : 'можно выбрать несколько'}
                    </div>
                    <div class="rider-pills-col" role=${isSingle ? 'radiogroup' : 'group'}>
                      ${(step.options || []).map((opt, idx) => {
                        const active = this._isChoiceActive(step, opt);
                        return html`
                          <button
                            type="button"
                            role=${isSingle ? 'radio' : 'checkbox'}
                            aria-checked=${active ? 'true' : 'false'}
                            class="rider-pill-choice ${isSingle ? 'is-single' : 'is-multi'} ${active ? 'is-selected' : ''}"
                            style="--item-i: ${idx}"
                            @click=${() => this._toggleChoice(step, opt)}
                          >
                            <span class="rider-pill-label">${opt}</span>
                          </button>
                        `;
                      })}
                    </div>
                  `;
                })()
              : nothing}

            ${step.type === 'cards'
              ? html`
                  <div class="rider-cards-col">
                    ${(step.options || []).map((opt, idx) => {
                      const active = this.answers[step.id] === opt.id;
                      return html`
                        <button
                          type="button"
                          class="rider-big-card ${active ? 'is-selected' : ''}"
                          style="--item-i: ${idx}"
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
