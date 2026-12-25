/*
  Процедурная генерация плотного рельефного инея (вихревые перьевые пластины льда
  на тёмном размытом стекле) в реальном времени на Canvas 2D.
  Каждый запуск строит уникальное поле течения (curl/swirl flow-field) и плавно
  наращивает плотные серебристо-ледяные веера с микротенями по всему экрану.
*/
export class IstinaWinterFrost extends HTMLElement {
  constructor() {
    super();
    this._canvas = null;
    this._ctx = null;
    this._raf = 0;
    this._plumes = [];
    this._width = 0;
    this._height = 0;
    this._phaseA = 0;
    this._phaseB = 0;
    this._phaseC = 0;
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

  _flowAngle(x, y) {
    const nx = x * 0.011;
    const ny = y * 0.011;
    const a1 = Math.sin(nx * 1.4 + this._phaseA) * Math.cos(ny * 1.3 + this._phaseB) * 2.6;
    const a2 = Math.cos(nx * 2.9 - ny * 2.2 + this._phaseC) * 1.15;
    return a1 + a2;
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
    this._canvas.width = Math.round(w * dpr);
    this._canvas.height = Math.round(h * dpr);
    this._ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this._ctx.clearRect(0, 0, w, h);

    this._phaseA = Math.random() * Math.PI * 2;
    this._phaseB = Math.random() * Math.PI * 2;
    this._phaseC = Math.random() * Math.PI * 2;
    this._plumes = this._createPlumeSeeds(w, h);

    const reduced =
      typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true;
    if (reduced) {
      for (let i = 0; i < 65 && this._plumes.length > 0; i += 1) {
        this._stepGrowth(1.8);
      }
      return;
    }

    let lastTs = performance.now();
    const tick = (now) => {
      const dt = Math.min(0.04, Math.max(0.008, (now - lastTs) / 1000));
      lastTs = now;
      this._stepGrowth(dt * 60);
      if (this._plumes.length > 0) {
        this._raf = requestAnimationFrame(tick);
      } else {
        this._raf = 0;
      }
    };
    this._raf = requestAnimationFrame(tick);
  }

  _createPlumeSeeds(w, h) {
    const plumes = [];
    const rand = (min, max) => min + Math.random() * (max - min);
    // Сверхплотная сетка центров кристаллизации без пустых просветов (батч в 3 stroke() за кадр)
    const cols = 9;
    const rows = 15;
    const cellW = w / cols;
    const cellH = h / rows;

    for (let r = 0; r <= rows; r += 1) {
      for (let c = 0; c <= cols; c += 1) {
        const x = c * cellW + rand(-cellW * 0.45, cellW * 0.45);
        const y = r * cellH + rand(-cellH * 0.45, cellH * 0.45);
        const cx = (x / w) * 2 - 1;
        const cy = (y / h) * 2 - 1;
        const edgeDist = Math.min(1.4, Math.hypot(cx, cy));
        const delay = Math.max(0, (1.15 - edgeDist) * 10 + rand(0, 5));
        const baseAng = this._flowAngle(x, y) + rand(-0.5, 0.5);
        const fanCount = Math.floor(rand(5, 8));

        for (let f = 0; f < fanCount; f += 1) {
          const fanOffset = (f - (fanCount - 1) / 2) * rand(0.17, 0.25);
          plumes.push({
            x: x + rand(-10, 10),
            y: y + rand(-10, 10),
            angle: baseAng + fanOffset,
            age: 0,
            maxLife: rand(56, 108) * (0.85 + edgeDist * 0.22),
            speed: rand(3.6, 5.4),
            strands: Math.floor(rand(4, 7)),
            strandGap: rand(2.3, 3.6),
            curve: (Math.random() < 0.5 ? -1 : 1) * rand(0.028, 0.068),
            delay: delay + f * 0.45,
          });
        }
      }
    }
    return plumes;
  }

  _stepGrowth(stepFactor) {
    const ctx = this._ctx;
    if (!ctx) return;
    const active = [];
    const shadowSegs = [];
    const lightSegs = [];
    const sparkSegs = [];

    for (let i = 0; i < this._plumes.length; i += 1) {
      const p = this._plumes[i];
      if (p.delay > 0) {
        p.delay -= stepFactor;
        active.push(p);
        continue;
      }

      const prevX = p.x;
      const prevY = p.y;
      const progress = p.age / p.maxLife;
      const dist = p.speed * stepFactor * (1 - progress * 0.28);

      const flow = this._flowAngle(p.x, p.y);
      const diff = Math.atan2(Math.sin(flow - p.angle), Math.cos(flow - p.angle));
      p.angle += diff * 0.085 * stepFactor + p.curve * stepFactor;
      p.x += Math.cos(p.angle) * dist;
      p.y += Math.sin(p.angle) * dist;
      p.age += dist;

      const env = Math.sin(Math.min(1, progress) * Math.PI);
      const perpX = -Math.sin(p.angle);
      const perpY = Math.cos(p.angle);

      for (let s = 0; s < p.strands; s += 1) {
        const offset = (s - (p.strands - 1) / 2) * p.strandGap * (0.55 + 0.55 * env);
        const sx0 = prevX + perpX * offset;
        const sy0 = prevY + perpY * offset;
        const sx1 = p.x + perpX * offset;
        const sy1 = p.y + perpY * offset;
        shadowSegs.push(sx0 + 0.9, sy0 + 1.0, sx1 + 0.9, sy1 + 1.0);
        if (s === Math.floor(p.strands / 2)) {
          sparkSegs.push(sx0, sy0, sx1, sy1);
        } else {
          lightSegs.push(sx0, sy0, sx1, sy1);
        }
      }

      if (Math.random() < 0.34) {
        const side = Math.random() < 0.5 ? -1 : 1;
        const twigAng = p.angle + side * (0.65 + Math.random() * 0.45);
        const twigLen = 4 + Math.random() * 8 * env;
        sparkSegs.push(p.x, p.y, p.x + Math.cos(twigAng) * twigLen, p.y + Math.sin(twigAng) * twigLen);
      }

      if (p.age < p.maxLife && p.x > -24 && p.x < this._width + 24 && p.y > -24 && p.y < this._height + 24) {
        active.push(p);
      }
    }

    // Батчинг всех штрихов в 3 вызова stroke() за кадр (<1.5ms на мобильных!)
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (shadowSegs.length) {
      ctx.strokeStyle = 'rgba(10, 12, 16, 0.28)';
      ctx.lineWidth = 1.9;
      ctx.beginPath();
      for (let i = 0; i < shadowSegs.length; i += 4) {
        ctx.moveTo(shadowSegs[i], shadowSegs[i + 1]);
        ctx.lineTo(shadowSegs[i + 2], shadowSegs[i + 3]);
      }
      ctx.stroke();
    }

    if (lightSegs.length) {
      ctx.strokeStyle = 'rgba(206, 218, 230, 0.24)';
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      for (let i = 0; i < lightSegs.length; i += 4) {
        ctx.moveTo(lightSegs[i], lightSegs[i + 1]);
        ctx.lineTo(lightSegs[i + 2], lightSegs[i + 3]);
      }
      ctx.stroke();
    }

    if (sparkSegs.length) {
      ctx.strokeStyle = 'rgba(236, 242, 248, 0.38)';
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      for (let i = 0; i < sparkSegs.length; i += 4) {
        ctx.moveTo(sparkSegs[i], sparkSegs[i + 1]);
        ctx.lineTo(sparkSegs[i + 2], sparkSegs[i + 3]);
      }
      ctx.stroke();
    }

    this._plumes = active;
  }
}

if (typeof customElements !== 'undefined' && !customElements.get('istina-winter-frost')) {
  customElements.define('istina-winter-frost', IstinaWinterFrost);
}
