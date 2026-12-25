/*
  Процедурная генерация инея (дендритные кристаллы льда) в реальном времени на Canvas 2D.
  При открытии любой шторки в зимнем режиме (`seasonalEffect === 'snow'`)
  кристаллы плавно нарастают от краёв экрана к центру с перьевыми ответвлениями
  и мягким морозным ореолом. Каждый запуск уникален.
*/
export class IstinaWinterFrost extends HTMLElement {
  constructor() {
    super();
    this._canvas = null;
    this._ctx = null;
    this._raf = 0;
    this._branches = [];
    this._width = 0;
    this._height = 0;
    this._dpr = 1;
    this._onResize = () => this._setup();
  }

  connectedCallback() {
    if (!this._canvas) {
      this._canvas = document.createElement('canvas');
      this._canvas.className = 'winter-frost-canvas-el';
      this._canvas.setAttribute('aria-hidden', 'true');
      this.appendChild(this._canvas);
      this._ctx = this._canvas.getContext('2d');
    }
    this._setup();
    window.addEventListener('resize', this._onResize);
  }

  disconnectedCallback() {
    this._stop();
    window.removeEventListener('resize', this._onResize);
  }

  _stop() {
    if (this._raf) {
      cancelAnimationFrame(this._raf);
      this._raf = 0;
    }
  }

  _setup() {
    this._stop();
    if (!this._canvas || !this._ctx) return;
    const rect = this.getBoundingClientRect();
    const w = Math.max(320, Math.round(rect.width || window.innerWidth || 440));
    const h = Math.max(480, Math.round(rect.height || window.innerHeight || 956));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this._width = w;
    this._height = h;
    this._dpr = dpr;
    this._canvas.width = Math.round(w * dpr);
    this._canvas.height = Math.round(h * dpr);
    this._ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this._ctx.clearRect(0, 0, w, h);

    this._branches = this._createSeedBranches(w, h);

    const reduced =
      typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true;
    if (reduced) {
      // Мгновенный рендер готового инея без анимации для reduced-motion
      for (let i = 0; i < 90 && this._branches.length > 0; i += 1) {
        this._stepGrowth(1.6);
      }
      return;
    }

    let lastTs = performance.now();
    const tick = (now) => {
      const dt = Math.min(0.04, Math.max(0.008, (now - lastTs) / 1000));
      lastTs = now;
      this._stepGrowth(dt * 60);
      if (this._branches.length > 0) {
        this._raf = requestAnimationFrame(tick);
      } else {
        this._raf = 0;
      }
    };
    this._raf = requestAnimationFrame(tick);
  }

  _createSeedBranches(w, h) {
    const branches = [];
    const rand = (min, max) => min + Math.random() * (max - min);
    const pushSeed = (x, y, angle, life, width, depth = 3, delay = 0) => {
      branches.push({
        x,
        y,
        angle,
        life,
        maxLife: life,
        speed: rand(2.3, 3.8),
        width,
        depth,
        delay,
        age: 0,
        curve: rand(-0.018, 0.018),
        alpha: depth === 3 ? rand(0.55, 0.78) : rand(0.32, 0.54),
      });
    };

    // Верхний край (самые выразительные кристаллы над шторкой)
    for (let i = 0; i < 20; i += 1) {
      const x = rand(-10, w + 10);
      const y = rand(-8, 22);
      const angle = Math.PI / 2 + rand(-0.62, 0.62);
      pushSeed(x, y, angle, rand(58, 125), rand(1.4, 2.2), 3, rand(0, 12));
    }

    // Левый и правый края
    for (let i = 0; i < 18; i += 1) {
      const yL = rand(20, h * 0.85);
      pushSeed(rand(-8, 10), yL, rand(-0.55, 0.55), rand(48, 112), rand(1.3, 2.1), 3, rand(2, 16));
      const yR = rand(20, h * 0.85);
      pushSeed(w + rand(-10, 8), yR, Math.PI + rand(-0.55, 0.55), rand(48, 112), rand(1.3, 2.1), 3, rand(2, 16));
    }

    // Угловые вееры инея
    const corners = [
      [0, 0, Math.PI * 0.25],
      [w, 0, Math.PI * 0.75],
      [0, h * 0.72, -Math.PI * 0.15],
      [w, h * 0.72, Math.PI * 1.15],
    ];
    for (const [cx, cy, baseAng] of corners) {
      for (let k = -2; k <= 2; k += 1) {
        pushSeed(cx, cy, baseAng + k * 0.22 + rand(-0.06, 0.06), rand(70, 145), rand(1.5, 2.3), 3, rand(0, 8));
      }
    }

    return branches;
  }

  _stepGrowth(stepFactor) {
    const ctx = this._ctx;
    if (!ctx) return;
    const nextBranches = [];
    const maxTotal = 520;

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (let i = 0; i < this._branches.length; i += 1) {
      const b = this._branches[i];
      if (b.delay > 0) {
        b.delay -= stepFactor;
        nextBranches.push(b);
        continue;
      }

      const prevX = b.x;
      const prevY = b.y;
      const progress = b.age / b.maxLife;
      const dist = b.speed * stepFactor * (1 - progress * 0.35);

      b.angle += b.curve * stepFactor + (Math.random() - 0.5) * 0.045;
      b.x += Math.cos(b.angle) * dist;
      b.y += Math.sin(b.angle) * dist;
      b.age += dist;

      const fade = Math.max(0, 1 - progress);
      const curWidth = Math.max(0.45, b.width * (0.32 + 0.68 * fade));

      // Мягкая ледяная дымка вокруг растущей ветки
      if (b.depth >= 2 && Math.random() < 0.35) {
        const mistR = curWidth * (b.depth === 3 ? 7.5 : 4.5);
        const grad = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, mistR);
        grad.addColorStop(0, `rgba(240, 249, 255, ${(b.alpha * fade * 0.14).toFixed(3)})`);
        grad.addColorStop(1, 'rgba(218, 238, 255, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(b.x, b.y, mistR, 0, Math.PI * 2);
        ctx.fill();
      }

      // Внешний голубоватый ореол кристалла
      ctx.strokeStyle = `rgba(210, 234, 255, ${(b.alpha * fade * 0.45).toFixed(3)})`;
      ctx.lineWidth = curWidth * 2.1;
      ctx.beginPath();
      ctx.moveTo(prevX, prevY);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();

      // Яркая белая игла кристалла
      ctx.strokeStyle = `rgba(255, 255, 255, ${(b.alpha * fade * 0.92).toFixed(3)})`;
      ctx.lineWidth = curWidth;
      ctx.beginPath();
      ctx.moveTo(prevX, prevY);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();

      // Дендритные ответвления-перья под углом 42°–62°
      if (
        b.depth > 1 &&
        progress > 0.12 &&
        progress < 0.88 &&
        nextBranches.length < maxTotal &&
        Math.random() < (b.depth === 3 ? 0.24 : 0.16)
      ) {
        const sides = Math.random() < 0.55 ? [-1, 1] : [Math.random() < 0.5 ? -1 : 1];
        for (const side of sides) {
          if (nextBranches.length >= maxTotal) break;
          const subLife = (b.maxLife - b.age) * (0.42 + Math.random() * 0.36);
          if (subLife > 10) {
            nextBranches.push({
              x: b.x,
              y: b.y,
              angle: b.angle + side * (0.72 + Math.random() * 0.34),
              life: subLife,
              maxLife: subLife,
              speed: b.speed * (0.78 + Math.random() * 0.16),
              width: Math.max(0.55, curWidth * 0.68),
              depth: b.depth - 1,
              delay: 0,
              age: 0,
              curve: side * (0.006 + Math.random() * 0.012),
              alpha: b.alpha * 0.84,
            });
          }
        }
      }

      if (b.age < b.maxLife && b.x > -30 && b.x < this._width + 30 && b.y > -30 && b.y < this._height + 30) {
        nextBranches.push(b);
      }
    }

    this._branches = nextBranches;
  }
}

if (typeof customElements !== 'undefined' && !customElements.get('istina-winter-frost')) {
  customElements.define('istina-winter-frost', IstinaWinterFrost);
}
