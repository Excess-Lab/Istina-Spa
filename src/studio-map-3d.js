/*
  Лёгкая интерактивная 2.5D-карта студии «Истина» на чистом Canvas 2D
  (без 1.13 МБ MapLibre и без WebGL-контекста — мгновенно открывается на
  любом iPhone и Android, не зависает и не конфликтует с зимним шейдером):
  - рендерит реальный квартал из /assets/studio-quarter.geojson (13 КБ)
  - изометрическая 2.5D-проекция с мягким облётом камеры, объёмными домами,
    тенями, дорогами, аквапарком «XXI век», бассейнами и деревьями
  - фирменный маркер «ИСТИНА» прямо над входом в студию
  - плавное перетаскивание пальцем / мышью с инерцией и возвратом в границы
*/
import { LitElement, html } from 'lit';

let quarterDataPromise = null;

export function preloadStudioMap3d() {
  if (!quarterDataPromise) {
    quarterDataPromise = fetch('/assets/studio-quarter.geojson')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data) quarterDataPromise = null;
        return data;
      })
      .catch(() => {
        quarterDataPromise = null;
        return null;
      });
  }
  return quarterDataPromise;
}

const EXTRUSION_STYLES = {
  'bldg-plinth': { top: '#dfd5cb', side: '#cfc2b5', stroke: 'rgba(130,112,96,0.22)' },
  'bldg-body-main': { top: '#f1eae3', side: '#ddd2c7', stroke: 'rgba(120,100,84,0.24)' },
  'bldg-body': { top: '#e7ddd3', side: '#d3c5b8', stroke: 'rgba(120,100,84,0.18)' },
  'bldg-roof': { top: '#d8cbbf', side: '#c6b6a7', stroke: 'rgba(110,92,76,0.16)' },
  'studio-volume': { top: '#6d4841', side: '#51332e', stroke: 'rgba(81,51,46,0.5)' },
  'studio-canopy': { top: '#865b53', side: '#51332e', stroke: 'rgba(81,51,46,0.4)' },
  'aqua-body': { top: '#e5e0db', side: '#d0c9c2', stroke: 'rgba(115,108,100,0.2)' },
  'aqua-glass': { top: '#c4dae3', side: '#9cb8c4', stroke: 'rgba(92,126,142,0.26)' },
  'aqua-roof': { top: '#8da5b5', side: '#728999', stroke: 'rgba(72,96,112,0.28)' },
  tree: { top: '#cdd4c8', side: '#b4beae', stroke: 'rgba(125,138,118,0.22)' },
};

export class IstinaStudioMap3d extends LitElement {
  static properties = {
    lat: { type: Number },
    lon: { type: Number },
    address: { type: String },
  };

  constructor() {
    super();
    this.lat = 48.7501298;
    this.lon = 44.7961445;
    this.address = 'ул. 40 лет Победы, 1, Волжский';
    this._quarterData = null;
    this._raf = 0;
    this._resizeObserver = null;
    this._panX = 0;
    this._panY = 0;
    this._velX = 0;
    this._velY = 0;
    this._dragging = false;
    this._userInteracted = false;
    this._lastPtrX = 0;
    this._lastPtrY = 0;
    this._startTime = 0;
    this._width = 320;
    this._height = 220;
    this._markerEl = null;
  }

  createRenderRoot() {
    return this;
  }

  firstUpdated() {
    this._initCanvasMap();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    cancelAnimationFrame(this._raf);
    this._raf = 0;
    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }
    this._unbindPointer?.();
  }

  async _initCanvasMap() {
    const canvas = this.querySelector('.studio-map-canvas');
    const wrap = this.querySelector('.studio-map-gl-wrap');
    this._markerEl = this.querySelector('.studio-map-logo-marker');
    if (!canvas || !wrap) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      this._width = Math.max(1, Math.round(rect.width));
      this._height = Math.max(1, Math.round(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(this._width * dpr);
      canvas.height = Math.round(this._height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    if (typeof ResizeObserver !== 'undefined') {
      this._resizeObserver = new ResizeObserver(() => resize());
      this._resizeObserver.observe(wrap);
    }

    // Интерактивное перетаскивание пальцем / мышью (не даём всплывать в swipe-to-close шторки)
    const onPointerDown = (e) => {
      e.stopPropagation();
      this._dragging = true;
      this._userInteracted = true;
      this._velX = 0;
      this._velY = 0;
      this._lastPtrX = e.clientX;
      this._lastPtrY = e.clientY;
      wrap.setPointerCapture?.(e.pointerId);
    };
    const onPointerMove = (e) => {
      if (!this._dragging) return;
      e.stopPropagation();
      const dx = e.clientX - this._lastPtrX;
      const dy = e.clientY - this._lastPtrY;
      this._lastPtrX = e.clientX;
      this._lastPtrY = e.clientY;
      this._panX = Math.max(-110, Math.min(110, this._panX + dx));
      this._panY = Math.max(-80, Math.min(80, this._panY + dy));
      this._velX = dx;
      this._velY = dy;
    };
    const onPointerUp = (e) => {
      if (this._dragging) e?.stopPropagation?.();
      this._dragging = false;
    };
    const stopTouchBubble = (e) => {
      e.stopPropagation();
    };

    wrap.addEventListener('pointerdown', onPointerDown);
    wrap.addEventListener('pointermove', onPointerMove);
    wrap.addEventListener('pointerup', onPointerUp);
    wrap.addEventListener('pointercancel', onPointerUp);
    wrap.addEventListener('touchstart', stopTouchBubble, { passive: true });
    wrap.addEventListener('touchmove', stopTouchBubble, { passive: true });
    this._unbindPointer = () => {
      wrap.removeEventListener('pointerdown', onPointerDown);
      wrap.removeEventListener('pointermove', onPointerMove);
      wrap.removeEventListener('pointerup', onPointerUp);
      wrap.removeEventListener('pointercancel', onPointerUp);
      wrap.removeEventListener('touchstart', stopTouchBubble);
      wrap.removeEventListener('touchmove', stopTouchBubble);
    };

    const data = await preloadStudioMap3d();
    if (!this.isConnected || !data) return;
    this._quarterData = this._prepareScene(data);
    this._startTime = performance.now();

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const renderLoop = (now) => {
      if (!this.isConnected) return;
      if (!this._dragging && (Math.abs(this._velX) > 0.08 || Math.abs(this._velY) > 0.08)) {
        this._panX = Math.max(-110, Math.min(110, this._panX + this._velX));
        this._panY = Math.max(-80, Math.min(80, this._panY + this._velY));
        this._velX *= 0.9;
        this._velY *= 0.9;
      }

      const elapsed = (now - this._startTime) / 1000;
      const swayAngle = reducedMotion || this._userInteracted
        ? -0.46
        : -0.46 + Math.sin(elapsed * 0.24) * 0.12;

      this._drawScene(ctx, swayAngle, elapsed);
      this._raf = requestAnimationFrame(renderLoop);
    };
    this._raf = requestAnimationFrame(renderLoop);
  }

  _prepareScene(data) {
    const center = Array.isArray(data.center) ? data.center : [this.lon, this.lat];
    const entrance = Array.isArray(data.studioEntrance) ? data.studioEntrance : center;
    const cosLat = Math.cos((center[1] * Math.PI) / 180);
    const metersPerDegLat = 111320;
    const metersPerDegLon = 111320 * cosLat;

    const toMeters = ([lon, lat]) => [
      (lon - center[0]) * metersPerDegLon,
      (lat - center[1]) * metersPerDegLat,
    ];

    const grounds = [];
    const pools = [];
    const roads = [];
    const extrusions = [];

    for (const feature of data.features || []) {
      const props = feature.properties || {};
      const kind = props.kind || '';
      const geom = feature.geometry || {};

      if (geom.type === 'LineString') {
        roads.push({ kind, pts: geom.coordinates.map(toMeters) });
      } else if (geom.type === 'Polygon' && Array.isArray(geom.coordinates?.[0])) {
        const ring = geom.coordinates[0].map(toMeters);
        if (kind === 'aquapark-ground') {
          grounds.push({ ring });
        } else if (kind === 'pool') {
          pools.push({ ring });
        } else {
          let cx = 0;
          let cy = 0;
          for (let i = 0; i < ring.length; i += 1) {
            cx += ring[i][0];
            cy += ring[i][1];
          }
          cx /= Math.max(1, ring.length);
          cy /= Math.max(1, ring.length);

          const styleKey = kind === 'bldg-body' && props.isMain ? 'bldg-body-main' : kind;
          const style = EXTRUSION_STYLES[styleKey] || EXTRUSION_STYLES['bldg-body'];
          extrusions.push({
            kind,
            ring,
            cx,
            cy,
            base: Number(props.base || 0),
            height: Number(props.height || 6),
            style,
          });
        }
      }
    }

    return {
      entrance: toMeters(entrance),
      grounds,
      pools,
      roads,
      extrusions,
    };
  }

  _drawScene(ctx, angleRad, elapsed) {
    const scene = this._quarterData;
    if (!scene) return;

    const w = this._width;
    const h = this._height;
    const scale = Math.min(w, h) / 175;
    const tilt = 0.62; // Изометрическое сжатие по Y
    const zScale = scale * 0.56; // Масштаб высоты зданий
    const cosA = Math.cos(angleRad);
    const sinA = Math.sin(angleRad);
    const ox = w * 0.44 + this._panX;
    const oy = h * 0.56 + this._panY;

    const project = (mx, my, mz = 0) => {
      const rx = mx * cosA - my * sinA;
      const ry = mx * sinA + my * cosA;
      return [ox + rx * scale, oy - ry * scale * tilt - mz * zScale, ry];
    };

    // Тёплый фон квартала
    ctx.fillStyle = '#f4eee8';
    ctx.fillRect(0, 0, w, h);

    // Мягкий радиальный свет вокруг студии
    const glow = ctx.createRadialGradient(ox, oy, 10, ox, oy, Math.max(w, h) * 0.65);
    glow.addColorStop(0, 'rgba(255, 252, 248, 0.72)');
    glow.addColorStop(1, 'rgba(235, 226, 217, 0.35)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    // Территория аквапарка
    for (const g of scene.grounds) {
      this._tracePolygon(ctx, g.ring, project, 0);
      ctx.fillStyle = '#ebe4dd';
      ctx.fill();
    }

    // Бассейны аквапарка
    for (const p of scene.pools) {
      this._tracePolygon(ctx, p.ring, project, 0);
      ctx.fillStyle = '#bad6df';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    // Дороги и тропинки
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const road of scene.roads) {
      if (road.pts.length < 2) continue;
      ctx.beginPath();
      for (let i = 0; i < road.pts.length; i += 1) {
        const [px, py] = project(road.pts[i][0], road.pts[i][1], 0);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      if (road.kind === 'road-major') {
        ctx.strokeStyle = '#dfd5cc';
        ctx.lineWidth = 13;
        ctx.stroke();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 10;
        ctx.stroke();
      } else if (road.kind === 'road') {
        ctx.strokeStyle = '#e2d9d0';
        ctx.lineWidth = 7;
        ctx.stroke();
        ctx.strokeStyle = '#fdfbf9';
        ctx.lineWidth = 5;
        ctx.stroke();
      } else {
        ctx.strokeStyle = '#faf7f4';
        ctx.lineWidth = 2.4;
        ctx.stroke();
      }
    }

    // Сортировка 2.5D-зданий по глубине (дальние -> ближние, нижние -> верхние)
    const sorted = scene.extrusions
      .map((item) => {
        const depth = item.cx * sinA + item.cy * cosA;
        return { item, depth };
      })
      .sort((a, b) => {
        if (Math.abs(a.depth - b.depth) > 3) return b.depth - a.depth;
        return a.item.base - b.item.base;
      });

    for (const { item } of sorted) {
      const ring = item.ring;
      const basePts = ring.map(([x, y]) => project(x, y, item.base));
      const topPts = ring.map(([x, y]) => project(x, y, item.height));

      // Мягкая тень на земле от основания
      if (item.base < 1 && item.kind !== 'tree') {
        ctx.save();
        ctx.beginPath();
        for (let i = 0; i < basePts.length; i += 1) {
          const sx = basePts[i][0] + 6;
          const sy = basePts[i][1] + 5;
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.closePath();
        ctx.fillStyle = 'rgba(81, 51, 46, 0.07)';
        ctx.fill();
        ctx.restore();
      }

      // Боковые стены
      ctx.fillStyle = item.style.side;
      ctx.strokeStyle = item.style.stroke;
      ctx.lineWidth = 0.7;
      for (let i = 0; i < ring.length - 1; i += 1) {
        const b1 = basePts[i];
        const b2 = basePts[i + 1];
        const t1 = topPts[i];
        const t2 = topPts[i + 1];
        ctx.beginPath();
        ctx.moveTo(b1[0], b1[1]);
        ctx.lineTo(b2[0], b2[1]);
        ctx.lineTo(t2[0], t2[1]);
        ctx.lineTo(t1[0], t1[1]);
        ctx.closePath();
        ctx.fill();
      }

      // Крыша
      ctx.beginPath();
      for (let i = 0; i < topPts.length; i += 1) {
        if (i === 0) ctx.moveTo(topPts[i][0], topPts[i][1]);
        else ctx.lineTo(topPts[i][0], topPts[i][1]);
      }
      ctx.closePath();
      ctx.fillStyle = item.style.top;
      ctx.fill();
      ctx.stroke();
    }

    // Пульсирующая точка у входа в студию
    const [ex, ey] = project(scene.entrance[0], scene.entrance[1], 5.2);
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 2.4);
    ctx.beginPath();
    ctx.arc(ex, ey, 7 + pulse * 6, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(81, 51, 46, ${(0.22 - pulse * 0.14).toFixed(3)})`;
    ctx.fill();

    // Позиционируем фирменный маркер «ИСТИНА» прямо над входом
    if (this._markerEl) {
      this._markerEl.style.transform = `translate3d(${ex.toFixed(1)}px, ${ey.toFixed(1)}px, 0) translate(-50%, -100%)`;
      this._markerEl.style.opacity = '1';
    }
  }

  _tracePolygon(ctx, ring, project, z) {
    ctx.beginPath();
    for (let i = 0; i < ring.length; i += 1) {
      const [px, py] = project(ring[i][0], ring[i][1], z);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }

  render() {
    return html`
      <div class="studio-map-gl-wrap" style="touch-action: none; cursor: grab;">
        <canvas class="studio-map-canvas" style="width: 100%; height: 100%; display: block;"></canvas>
        <div
          class="studio-map-logo-marker"
          style="position: absolute; top: 0; left: 0; opacity: 0; transition: opacity 320ms ease; pointer-events: none; z-index: 4;"
        >
          <div class="studio-map-logo-pill">
            <img src="/assets/logo-istina.svg" alt="Истина" class="studio-map-logo-img" />
          </div>
          <span class="studio-map-logo-stem" aria-hidden="true"></span>
          <span class="studio-map-logo-dot" aria-hidden="true"></span>
        </div>
      </div>
    `;
  }
}

customElements.define('istina-studio-map-3d', IstinaStudioMap3d);
