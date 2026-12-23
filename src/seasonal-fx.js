/*
  Лёгкий сезонный canvas-эффект поверх клиентского интерфейса (падающий снег / розовые лепестки).
  Управляется из админки через studioConfig.seasonalEffect ('none' | 'snow' | 'petals').
  Не перехватывает клики (pointer-events: none), уважает prefers-reduced-motion и
  полностью останавливает цикл анимации при выключении.
*/
import { LitElement, html } from 'lit';

const PETAL_COLORS = [
  'rgba(244, 184, 200, 0.86)',
  'rgba(248, 208, 219, 0.82)',
  'rgba(234, 170, 190, 0.84)',
  'rgba(250, 222, 230, 0.78)',
];

function createParticle(effect, width, height, randomY = false) {
  const depth = 0.45 + Math.random() * 0.75;
  if (effect === 'petals') {
    return {
      x: Math.random() * width,
      y: randomY ? Math.random() * height : -18 - Math.random() * 60,
      size: (5.5 + Math.random() * 5.5) * depth,
      vy: (0.45 + Math.random() * 0.65) * depth,
      vx: (-0.25 + Math.random() * 0.5) * depth,
      swayAmp: 0.45 + Math.random() * 0.85,
      swayPhase: Math.random() * Math.PI * 2,
      swaySpeed: 0.014 + Math.random() * 0.016,
      rot: Math.random() * Math.PI * 2,
      rotSpeed: (-0.02 + Math.random() * 0.04),
      flip: Math.random() * Math.PI * 2,
      flipSpeed: 0.02 + Math.random() * 0.03,
      color: PETAL_COLORS[Math.floor(Math.random() * PETAL_COLORS.length)],
      alpha: 0.55 + depth * 0.35,
    };
  }
  return {
    x: Math.random() * width,
    y: randomY ? Math.random() * height : -10 - Math.random() * 40,
    size: (1.7 + Math.random() * 2.8) * depth,
    vy: (0.4 + Math.random() * 0.85) * depth,
    vx: (-0.15 + Math.random() * 0.3) * depth,
    swayAmp: 0.3 + Math.random() * 0.55,
    swayPhase: Math.random() * Math.PI * 2,
    swaySpeed: 0.012 + Math.random() * 0.016,
    alpha: 0.5 + depth * 0.4,
  };
}

export class IstinaSeasonalFx extends LitElement {
  static properties = {
    effect: { type: String },
  };

  constructor() {
    super();
    this.effect = 'none';
    this._raf = 0;
    this._particles = [];
    this._canvas = null;
    this._ctx = null;
    this._width = 0;
    this._height = 0;
    this._onResize = () => this._resize();
  }

  createRenderRoot() {
    return this;
  }

  connectedCallback() {
    super.connectedCallback();
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', this._onResize);
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    if (typeof window !== 'undefined') {
      window.removeEventListener('resize', this._onResize);
    }
    this._stop();
  }

  updated(changed) {
    if (changed.has('effect')) {
      this._syncLoop();
    }
  }

  firstUpdated() {
    this._canvas = this.querySelector('canvas');
    this._ctx = this._canvas?.getContext?.('2d') || null;
    this._syncLoop();
  }

  _resize() {
    if (!this._canvas || typeof window === 'undefined') return;
    const rect = this._canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width || window.innerWidth));
    const h = Math.max(1, Math.round(rect.height || window.innerHeight));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this._width = w;
    this._height = h;
    this._canvas.width = Math.round(w * dpr);
    this._canvas.height = Math.round(h * dpr);
    if (this._ctx) {
      this._ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  _stop() {
    if (this._raf) {
      cancelAnimationFrame(this._raf);
      this._raf = 0;
    }
    this._particles = [];
    if (this._ctx && this._width && this._height) {
      this._ctx.clearRect(0, 0, this._width, this._height);
    }
  }

  _syncLoop() {
    this._stop();
    if (this.effect !== 'snow' && this.effect !== 'petals') return;
    if (typeof window === 'undefined') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return;
    if (!this._canvas || !this._ctx) return;

    this._resize();
    const count = this.effect === 'petals' ? 26 : 38;
    this._particles = Array.from({ length: count }, () =>
      createParticle(this.effect, this._width, this._height, true),
    );

    const tick = () => {
      this._drawFrame();
      this._raf = requestAnimationFrame(tick);
    };
    this._raf = requestAnimationFrame(tick);
  }

  _drawFrame() {
    const ctx = this._ctx;
    if (!ctx) return;
    const w = this._width;
    const h = this._height;
    ctx.clearRect(0, 0, w, h);

    for (let i = 0; i < this._particles.length; i += 1) {
      const p = this._particles[i];
      p.swayPhase += p.swaySpeed;
      p.x += p.vx + Math.sin(p.swayPhase) * p.swayAmp;
      p.y += p.vy;

      if (p.y > h + 24 || p.x < -30 || p.x > w + 30) {
        this._particles[i] = createParticle(this.effect, w, h, false);
        continue;
      }

      if (this.effect === 'petals') {
        p.rot += p.rotSpeed;
        p.flip += p.flipSpeed;
        const scaleY = 0.35 + Math.abs(Math.cos(p.flip)) * 0.65;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.scale(1, scaleY);
        ctx.globalAlpha = p.alpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.moveTo(0, -p.size);
        ctx.bezierCurveTo(p.size * 0.9, -p.size * 0.45, p.size * 0.75, p.size * 0.75, 0, p.size);
        ctx.bezierCurveTo(-p.size * 0.75, p.size * 0.75, -p.size * 0.9, -p.size * 0.45, 0, -p.size);
        ctx.fill();
        ctx.restore();
      } else {
        ctx.save();
        ctx.globalAlpha = p.alpha;
        const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size * 1.6);
        grad.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
        grad.addColorStop(0.55, 'rgba(246, 241, 238, 0.78)');
        grad.addColorStop(1, 'rgba(246, 241, 238, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 1.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(81, 51, 46, 0.12)';
        ctx.lineWidth = 0.6;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 0.85, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  render() {
    return html`<canvas class="istina-seasonal-canvas" aria-hidden="true"></canvas>`;
  }
}

customElements.define('istina-seasonal-fx', IstinaSeasonalFx);
