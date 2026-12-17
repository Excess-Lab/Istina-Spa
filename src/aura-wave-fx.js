/*
  Живой Canvas + Radial-Lens эффект волны-искажения 1:1 по Swift-референсу
  DistortionWavesKit (f_06..f_11) в тёплой палитре Истины:
  - глубокий изогнутый купол волны (расходящееся радиальное кольцо сверху вниз),
    без резких границ и без просадок FPS (без тяжёлого ctx.filter);
  - синхронная изогнутая линза размытия (radial-gradient mask + backdrop-filter: blur(26px))
    и тонкий преломляющий гребень строго по дуге купола;
  - 120 тонких мерцающих искорок (звёздная пыль) внутри и за гребнем волны;
  - органичное переливающееся свечение по всему периметру экрана (как на f_09..f_11),
    мягко скользящее вдоль краёв и растворяющееся после прохода волны.
*/
import { LitElement, html } from 'lit';

export class IstinaAuraWave extends LitElement {
  static properties = {
    triggerKey: { type: Number },
    direction: { type: String },
  };

  constructor() {
    super();
    this.triggerKey = 0;
    this.direction = 'down';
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
    const rim = this.querySelector('.aura-wave-rim');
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

    const isReverse = this.direction === 'up';
    // Центр расходящегося купола: сверху (уведомление пришло) или снизу (прочитать всё — в обратную сторону)
    const cx = w * 0.5;
    const cy = isReverse ? h * 1.14 : -h * 0.14;
    const maskCenter = isReverse ? '50% 114%' : '50% -14%';
    const maxR = Math.hypot(w * 0.58, h * 1.18) + 220;
    const wipeCompleteDist = Math.hypot(w * 0.5, h * 1.14) + 24;
    let wipeDone = false;

    // 120 мелких звёздочек/искорок (как в f_07 / f_08)
    const sparkles = Array.from({ length: 120 }, () => {
      const x = Math.random() * w;
      const y = Math.random() * h;
      const dy = 0.12 + Math.random() * 0.28;
      return {
        x,
        y,
        r: 0.55 + Math.random() * 0.95,
        bright: Math.random() > 0.82,
        twinkle: Math.random() * Math.PI * 2,
        speed: 0.008 + Math.random() * 0.01,
        driftX: (Math.random() - 0.5) * 0.18,
        driftY: isReverse ? -dy : dy,
      };
    });

    // 12 органичных «облачков» свечения, скользящих по периметру экрана (как в f_09..f_11)
    const edgeColors = [
      [244, 202, 160], // тёплое шампанское золото
      [214, 138, 108], // розовая терракота
      [255, 248, 240], // жемчужный свет
      [164, 98, 78], // тёплая бронза
      [236, 180, 140], // карамель
      [112, 68, 58], // мягкий эспрессо
    ];
    const edgeBlobs = Array.from({ length: 12 }, (_, idx) => ({
      offset: idx / 12,
      speed: 0.09 + (idx % 3) * 0.032,
      size: 62 + (idx % 4) * 24,
      color: edgeColors[idx % edgeColors.length],
      phase: idx * 1.15,
    }));

    const perimeter = 2 * (w + h);
    const pointOnPerimeter = (u) => {
      const d = (((u % 1) + 1) % 1) * perimeter;
      if (d < w) return { x: d, y: 0 };
      if (d < w + h) return { x: w, y: d - w };
      if (d < 2 * w + h) return { x: w - (d - w - h), y: h };
      return { x: 0, y: h - (d - 2 * w - h) };
    };

    const waveDuration = 1750;
    const totalDuration = 2700;
    const start = performance.now();

    // Плавная S-кривая без рывков
    const easeWave = (t) => {
      const clamped = Math.max(0, Math.min(1, t));
      const smooth = clamped < 0.5
        ? 2 * clamped * clamped
        : 1 - Math.pow(-2 * clamped + 2, 2) / 2;
      const out = 1 - Math.pow(1 - clamped, 2.2);
      return smooth * 0.55 + out * 0.45;
    };

    const tick = (now) => {
      const elapsed = now - start;
      const totalP = Math.min(1, elapsed / totalDuration);
      const waveP = Math.min(1, elapsed / waveDuration);
      const R = easeWave(waveP) * maxR;

      // Плавная огибающая самой волны-купола
      const waveEnv =
        waveP < 0.12
          ? waveP / 0.12
          : waveP > 0.78
            ? Math.max(0, (1 - waveP) / 0.22)
            : 1;

      ctx.clearRect(0, 0, w, h);

      // 1. Синхронизируем изогнутую радиальную линзу размытия (backdrop-filter: blur(26px))
      if (lens) {
        if (waveEnv > 0.005) {
          const r0 = Math.max(0, Math.round(R - 195));
          const r1 = Math.max(0, Math.round(R - 68));
          const r2 = Math.max(0, Math.round(R + 18));
          const r3 = Math.max(1, Math.round(R + 128));
          const mask = `radial-gradient(circle at ${maskCenter}, transparent ${r0}px, rgba(0,0,0,0.92) ${r1}px, rgba(0,0,0,0.98) ${r2}px, transparent ${r3}px)`;
          lens.style.maskImage = mask;
          lens.style.webkitMaskImage = mask;
          lens.style.opacity = (waveEnv * 0.98).toFixed(3);
        } else {
          lens.style.opacity = '0';
        }
      }

      // 1б. При обратной волне (direction="up") стираем шторку уведомлений строго за фронтом купола
      if (isReverse && !wipeDone) {
        const wipeTarget = this.closest('.istina-viewport')?.querySelector('.top-notif-backdrop.is-wave-clearing');
        if (wipeTarget) {
          const wipeInner = Math.max(0, Math.round(R - 36));
          const wipeOuter = Math.max(1, Math.round(R + 30));
          const wipeMask = `radial-gradient(circle at ${maskCenter}, transparent ${wipeInner}px, rgba(0,0,0,1) ${wipeOuter}px)`;
          wipeTarget.style.maskImage = wipeMask;
          wipeTarget.style.webkitMaskImage = wipeMask;
          if (wipeInner >= wipeCompleteDist) {
            wipeDone = true;
            wipeTarget.style.opacity = '0';
            this.dispatchEvent(new CustomEvent('aura-wave-wipe-done', { bubbles: true, composed: true }));
          }
        }
      }

      // 2. Тонкий преломляющий гребень чуть впереди основного размытия
      if (rim) {
        if (waveEnv > 0.005) {
          const rr0 = Math.max(0, Math.round(R - 12));
          const rr1 = Math.max(0, Math.round(R + 22));
          const rr2 = Math.max(1, Math.round(R + 68));
          const rimMask = `radial-gradient(circle at ${maskCenter}, transparent ${rr0}px, rgba(0,0,0,0.9) ${rr1}px, transparent ${rr2}px)`;
          rim.style.maskImage = rimMask;
          rim.style.webkitMaskImage = rimMask;
          rim.style.opacity = (waveEnv * 0.85).toFixed(3);
        } else {
          rim.style.opacity = '0';
        }
      }

      // 3. Многослойный тёплый призматический купол волны (чистые радиальные градиенты, 120fps)
      if (waveEnv > 0.005 && R > 8) {
        const innerBand = Math.max(0, R - 210);
        const outerBand = R + 115;
        const domeGrad = ctx.createRadialGradient(cx, cy, innerBand, cx, cy, outerBand);
        const span = Math.max(1, outerBand - innerBand);
        const s = (rVal) => Math.max(0, Math.min(1, (rVal - innerBand) / span));

        domeGrad.addColorStop(0, 'rgba(81, 51, 46, 0)');
        // Мягкий шлейф позади гребня (глубокий тёплый эспрессо-терракота)
        domeGrad.addColorStop(s(R - 115), `rgba(116, 68, 56, ${(0.16 * waveEnv).toFixed(3)})`);
        // Тёплая розовая терракота / карамель
        domeGrad.addColorStop(s(R - 38), `rgba(210, 134, 102, ${(0.32 * waveEnv).toFixed(3)})`);
        // Тёплое шампанское золото
        domeGrad.addColorStop(s(R + 8), `rgba(244, 198, 154, ${(0.42 * waveEnv).toFixed(3)})`);
        // Светящийся жемчужно-белый гребень фронта волны
        domeGrad.addColorStop(s(R + 30), `rgba(255, 252, 246, ${(0.76 * waveEnv).toFixed(3)})`);
        // Лёгкий тёплый блик сразу перед гребнем
        domeGrad.addColorStop(s(R + 58), `rgba(232, 174, 134, ${(0.22 * waveEnv).toFixed(3)})`);
        domeGrad.addColorStop(1, 'rgba(232, 174, 134, 0)');

        ctx.fillStyle = domeGrad;
        ctx.fillRect(0, 0, w, h);
      }

      // 4. Звёздная пыль (120 мелких искорок строго внутри и за гребнем купола)
      if (waveEnv > 0.01) {
        ctx.save();
        for (let i = 0; i < sparkles.length; i += 1) {
          const sp = sparkles[i];
          const distFromCenter = Math.hypot(sp.x - cx, sp.y - cy);
          const delta = distFromCenter - R;
          // Искорки видны в зоне от -175px позади гребня до +40px впереди
          if (delta < -175 || delta > 40) continue;
          const norm = delta < 0 ? 1 - Math.abs(delta) / 175 : 1 - delta / 40;
          const prox = Math.pow(Math.max(0, norm), 1.6);
          const twinkle = 0.45 + 0.55 * Math.sin(elapsed * sp.speed + sp.twinkle);
          const alpha = prox * twinkle * waveEnv * (sp.bright ? 0.96 : 0.72);
          if (alpha < 0.03) continue;

          sp.x += sp.driftX;
          sp.y += sp.driftY;

          ctx.beginPath();
          ctx.arc(sp.x, sp.y, sp.r, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(255, 252, 246, ${alpha.toFixed(3)})`;
          ctx.fill();

          if (sp.bright && alpha > 0.35) {
            ctx.beginPath();
            ctx.arc(sp.x, sp.y, sp.r * 2.4, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(244, 206, 168, ${(alpha * 0.28).toFixed(3)})`;
            ctx.fill();
          }
        }
        ctx.restore();
      }

      // 5. Органичное переливающееся свечение по периметру рамки (1:1 по f_09..f_11)
      const edgeFadeIn = Math.min(1, Math.max(0, (totalP - 0.08) / 0.22));
      const edgeFadeOut = totalP > 0.68 ? Math.max(0, (1 - totalP) / 0.32) : 1;
      const edgeEnv = edgeFadeIn * (edgeFadeOut * edgeFadeOut);

      if (edgeEnv > 0.008) {
        ctx.save();
        for (let i = 0; i < edgeBlobs.length; i += 1) {
          const b = edgeBlobs[i];
          const u = b.offset + (elapsed / 1000) * b.speed;
          const pt = pointOnPerimeter(u);
          const rad = b.size;
          const [rCol, gCol, bCol] = b.color;

          const g = ctx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, rad);
          g.addColorStop(0, `rgba(${rCol}, ${gCol}, ${bCol}, ${(0.38 * edgeEnv).toFixed(3)})`);
          g.addColorStop(0.45, `rgba(${rCol}, ${gCol}, ${bCol}, ${(0.16 * edgeEnv).toFixed(3)})`);
          g.addColorStop(1, `rgba(${rCol}, ${gCol}, ${bCol}, 0)`);

          ctx.fillStyle = g;
          ctx.fillRect(
            Math.max(0, pt.x - rad),
            Math.max(0, pt.y - rad),
            rad * 2,
            rad * 2,
          );
        }

        // Тонкий мягкий шёлковый контур без резкой тени и мерцания
        const rimGrad = ctx.createLinearGradient(0, 0, w, h);
        rimGrad.addColorStop(0, `rgba(244, 202, 160, ${(0.32 * edgeEnv).toFixed(3)})`);
        rimGrad.addColorStop(0.35, `rgba(214, 138, 108, ${(0.26 * edgeEnv).toFixed(3)})`);
        rimGrad.addColorStop(0.7, `rgba(255, 248, 240, ${(0.38 * edgeEnv).toFixed(3)})`);
        rimGrad.addColorStop(1, `rgba(148, 88, 70, ${(0.24 * edgeEnv).toFixed(3)})`);
        ctx.strokeStyle = rimGrad;
        ctx.lineWidth = 2;
        ctx.strokeRect(1, 1, w - 2, h - 2);
        ctx.restore();
      }

      if (totalP < 1) {
        this._raf = requestAnimationFrame(tick);
      } else {
        ctx.clearRect(0, 0, w, h);
        if (lens) lens.style.opacity = '0';
        if (rim) rim.style.opacity = '0';
        if (isReverse && !wipeDone) {
          wipeDone = true;
          this.dispatchEvent(new CustomEvent('aura-wave-wipe-done', { bubbles: true, composed: true }));
        }
      }
    };

    this._raf = requestAnimationFrame(tick);
  }

  render() {
    return html`
      <div class="aura-wave-root" aria-hidden="true">
        <div class="aura-wave-lens"></div>
        <div class="aura-wave-rim"></div>
        <canvas class="aura-wave-canvas"></canvas>
      </div>
    `;
  }
}

customElements.define('istina-aura-wave', IstinaAuraWave);
