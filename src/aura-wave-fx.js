/*
  Живой Canvas-эффект световой волны 1:1 по мотивам Swift DistortionWavesKit
  в тёплой палитре Истины (жемчуг, тёплое золото, терракота, глубокий шоколад):
  - плавная изогнутая дуга-фронт с 3-слойным тёплым хроматическим переливом,
    проходящая сверху вниз за ~2.2 сек;
  - синхронная локальная линза размытия (backdrop-filter: blur) строго в дуге
    без резких границ;
  - 65 мерцающих частиц-искорок, вспыхивающих в гребне волны;
  - живой переливающийся ореол по периметру рамки экрана.
*/
import { LitElement, html } from 'lit';

export class IstinaAuraWave extends LitElement {
  static properties = {
    triggerKey: { type: Number },
  };

  constructor() {
    super();
    this.triggerKey = 0;
    this._raf = 0;
  }

  createRenderRoot() {
    return this;
  }

  updated(changed) {
    if (changed.has('triggerKey')) {
      this._startAnimation();
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    cancelAnimationFrame(this._raf);
  }

  _startAnimation() {
    cancelAnimationFrame(this._raf);
    const canvas = this.querySelector('.aura-wave-canvas');
    const lens = this.querySelector('.aura-wave-lens');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 65 мелких звёздочек/искорок по всей площади экрана, вспыхивающих при проходе волны
    const sparkles = Array.from({ length: 65 }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      r: 0.7 + Math.random() * 1.5,
      twinkle: Math.random() * Math.PI * 2,
      driftX: (Math.random() - 0.5) * 0.35,
      driftY: 0.18 + Math.random() * 0.45,
    }));

    const duration = 2250;
    const start = performance.now();

    const drawArc = (yCenter, thickness, colorStops, curveAmp, phase) => {
      ctx.save();
      ctx.beginPath();
      const steps = 28;
      // Верхняя дуга гребня (выгнутая вниз, как на f_07/f_08 в Swift-референсе)
      for (let i = 0; i <= steps; i += 1) {
        const t = i / steps;
        const x = -20 + t * (w + 40);
        const arch = Math.sin(t * Math.PI) * curveAmp;
        const ripple = Math.sin(t * Math.PI * 3 + phase) * 5;
        const y = yCenter - thickness * 0.45 + arch + ripple;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      // Нижняя дуга
      for (let i = steps; i >= 0; i -= 1) {
        const t = i / steps;
        const x = -20 + t * (w + 40);
        const arch = Math.sin(t * Math.PI) * (curveAmp * 0.65);
        const y = yCenter + thickness * 0.55 + arch;
        ctx.lineTo(x, y);
      }
      ctx.closePath();

      const grad = ctx.createLinearGradient(0, yCenter - thickness * 0.6, 0, yCenter + thickness * 0.75);
      for (const [stop, col] of colorStops) {
        grad.addColorStop(stop, col);
      }
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.restore();
    };

    const tick = (now) => {
      const elapsed = now - start;
      const p = Math.min(1, elapsed / duration);
      // Плавная iOS-кривая хода волны сверху вниз
      const eased = 1 - Math.pow(1 - p, 2.35);
      const frontY = -h * 0.22 + eased * (h * 1.48);

      // Общая огибающая прозрачности волны
      const envelope =
        p < 0.14 ? p / 0.14 : p > 0.76 ? Math.max(0, (1 - p) / 0.24) : 1;

      ctx.clearRect(0, 0, w, h);

      // 1. Синхронизируем локальную линзу размытия (backdrop-filter) строго по центру дуги
      if (lens) {
        lens.style.opacity = String((envelope * 0.96).toFixed(3));
        lens.style.transform = `translate3d(0, ${Math.round(frontY - 125)}px, 0)`;
      }

      // 2. Трёхслойная тёплая призматическая дуга (эффект хроматического расщепления в цветах Истины)
      ctx.save();
      ctx.globalAlpha = envelope;
      ctx.filter = 'blur(18px)';

      // Слой A: глубокий шоколад / терракота (чуть выше фронта)
      drawArc(
        frontY - 16,
        150,
        [
          [0, 'rgba(81, 51, 46, 0)'],
          [0.35, 'rgba(138, 80, 66, 0.36)'],
          [0.62, 'rgba(81, 51, 46, 0.22)'],
          [1, 'rgba(81, 51, 46, 0)'],
        ],
        48,
        p * 5,
      );

      // Слой B: тёплое розовое золото / карамель (центр фронта)
      drawArc(
        frontY + 4,
        125,
        [
          [0, 'rgba(232, 174, 138, 0)'],
          [0.42, 'rgba(236, 184, 146, 0.56)'],
          [0.68, 'rgba(196, 126, 98, 0.34)'],
          [1, 'rgba(196, 126, 98, 0)'],
        ],
        54,
        p * 6 + 1.1,
      );

      // Слой C: яркий жемчужно-кремовый блик на самом гребне волны
      ctx.filter = 'blur(10px)';
      drawArc(
        frontY + 18,
        54,
        [
          [0, 'rgba(255, 250, 244, 0)'],
          [0.48, 'rgba(255, 248, 240, 0.78)'],
          [1, 'rgba(255, 250, 244, 0)'],
        ],
        58,
        p * 7 + 2.2,
      );
      ctx.restore();

      // 3. Живые мерцающие звёздочки/искорки внутри и сразу за гребнем волны
      ctx.save();
      for (let i = 0; i < sparkles.length; i += 1) {
        const s = sparkles[i];
        const dist = Math.abs(s.y - frontY);
        if (dist > 180) continue;
        const proximity = Math.max(0, 1 - dist / 180);
        const twinkle = 0.55 + 0.45 * Math.sin(elapsed * 0.012 + s.twinkle);
        const alpha = proximity * proximity * twinkle * envelope * 0.95;
        if (alpha < 0.03) continue;

        s.x += s.driftX;
        s.y += s.driftY;

        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 250, 244, ${alpha.toFixed(3)})`;
        ctx.fill();
      }
      ctx.restore();

      // 4. Живое многоцветное свечение по периметру рамки (как на f_09 / f_10 в Swift-референсе)
      const edgeEnv = p < 0.2 ? p / 0.2 : p > 0.7 ? Math.max(0, (1 - p) / 0.3) : 1;
      if (edgeEnv > 0.01) {
        ctx.save();
        ctx.globalAlpha = edgeEnv * 0.72;
        ctx.lineWidth = 10;
        ctx.filter = 'blur(7px)';

        // Левый край — перелив тёплого золота и терракоты
        const leftGrad = ctx.createLinearGradient(0, frontY - 220, 0, frontY + 260);
        leftGrad.addColorStop(0, 'rgba(242, 206, 172, 0)');
        leftGrad.addColorStop(0.38, 'rgba(232, 182, 144, 0.9)');
        leftGrad.addColorStop(0.66, 'rgba(154, 96, 78, 0.85)');
        leftGrad.addColorStop(1, 'rgba(81, 51, 46, 0)');
        ctx.strokeStyle = leftGrad;
        ctx.beginPath();
        ctx.moveTo(2, 0);
        ctx.lineTo(2, h);
        ctx.stroke();

        // Правый край — перелив карамели и жемчуга
        const rightGrad = ctx.createLinearGradient(0, frontY - 240, 0, frontY + 240);
        rightGrad.addColorStop(0, 'rgba(255, 244, 232, 0)');
        rightGrad.addColorStop(0.4, 'rgba(182, 118, 94, 0.85)');
        rightGrad.addColorStop(0.7, 'rgba(244, 204, 168, 0.9)');
        rightGrad.addColorStop(1, 'rgba(81, 51, 46, 0)');
        ctx.strokeStyle = rightGrad;
        ctx.beginPath();
        ctx.moveTo(w - 2, 0);
        ctx.lineTo(w - 2, h);
        ctx.stroke();

        // Верхний и нижний край
        const topGrad = ctx.createLinearGradient(0, 0, w, 0);
        topGrad.addColorStop(0, 'rgba(232, 182, 144, 0.65)');
        topGrad.addColorStop(0.5, 'rgba(255, 248, 240, 0.9)');
        topGrad.addColorStop(1, 'rgba(154, 96, 78, 0.65)');
        ctx.strokeStyle = topGrad;
        ctx.beginPath();
        ctx.moveTo(0, 2);
        ctx.lineTo(w, 2);
        ctx.stroke();

        ctx.restore();
      }

      if (p < 1) {
        this._raf = requestAnimationFrame(tick);
      } else {
        ctx.clearRect(0, 0, w, h);
        if (lens) lens.style.opacity = '0';
      }
    };

    this._raf = requestAnimationFrame(tick);
  }

  render() {
    return html`
      <div class="aura-wave-root" aria-hidden="true">
        <div class="aura-wave-lens"></div>
        <canvas class="aura-wave-canvas"></canvas>
      </div>
    `;
  }
}

customElements.define('istina-aura-wave', IstinaAuraWave);
