/*
  Интерактивная 3D-карта студии «Истина» на MapLibre GL JS (open-source, 0 ₽,
  без API-ключей и чужих логотипов) с реальным 3D-кварталом OpenStreetMap вокруг
  ул. 40 лет Победы, 1, Волжский (48.7501298, 44.7961445):
  - 1-й этаж студии Истина со стороны дороги (< половины здания) + логотип ИСТИНА
  - только 3 ближайших здания и реалистичный Аквапарк «XXI век» (без дальнего шума)
  - мягкий падающий снежок поверх карты и жёсткие границы камеры (maxBounds)
  - фоновая предзагрузка (preloadStudioMap3d) для быстрого открытия
*/
import { LitElement, html } from 'lit';

let mapLibrePromise = null;
let quarterDataPromise = null;

export function preloadStudioMap3d() {
  if (!quarterDataPromise) {
    quarterDataPromise = fetch('/assets/studio-quarter.geojson')
      .then((res) => (res.ok ? res.json() : null))
      .catch(() => null);
  }
  if (!mapLibrePromise) {
    mapLibrePromise = Promise.all([
      import('maplibre-gl'),
      import('maplibre-gl/dist/maplibre-gl.css'),
    ])
      .then(([ml]) => ml)
      .catch(() => null);
  }
  return Promise.all([mapLibrePromise, quarterDataPromise]);
}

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
    this._map = null;
    this._marker = null;
    this._orbitRaf = 0;
    this._snowRaf = 0;
    this._resizeObserver = null;
  }

  createRenderRoot() {
    return this;
  }

  firstUpdated() {
    this._initSnow();
    this._initMap();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    cancelAnimationFrame(this._orbitRaf);
    cancelAnimationFrame(this._snowRaf);
    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }
    if (this._marker) {
      this._marker.remove();
      this._marker = null;
    }
    if (this._map) {
      this._map.remove();
      this._map = null;
    }
  }

  _initSnow() {
    const canvas = this.querySelector('.studio-map-snow');
    if (!canvas) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const flakes = [];
    const count = 42;
    let width = 300;
    let height = 220;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      width = Math.max(1, Math.round(rect.width));
      height = Math.max(1, Math.round(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    for (let i = 0; i < count; i += 1) {
      flakes.push({
        x: Math.random() * width,
        y: Math.random() * height,
        r: 1.1 + Math.random() * 2.1,
        vy: 0.28 + Math.random() * 0.52,
        vx: -0.15 + Math.random() * 0.3,
        phase: Math.random() * Math.PI * 2,
        alpha: 0.35 + Math.random() * 0.5,
      });
    }

    let last = performance.now();
    const tick = (now) => {
      const dt = Math.min(40, now - last) / 16.67;
      last = now;
      const rect = canvas.getBoundingClientRect();
      if (Math.round(rect.width) !== width || Math.round(rect.height) !== height) {
        resize();
      }

      ctx.clearRect(0, 0, width, height);
      for (let i = 0; i < flakes.length; i += 1) {
        const f = flakes[i];
        f.phase += 0.018 * dt;
        f.x += (f.vx + Math.sin(f.phase) * 0.25) * dt;
        f.y += f.vy * dt;

        if (f.y > height + 6) {
          f.y = -6;
          f.x = Math.random() * width;
        }
        if (f.x < -6) f.x = width + 6;
        if (f.x > width + 6) f.x = -6;

        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 255, 255, ${f.alpha})`;
        ctx.fill();
      }

      this._snowRaf = requestAnimationFrame(tick);
    };
    this._snowRaf = requestAnimationFrame(tick);
  }

  async _initMap() {
    const container = this.querySelector('.studio-map-gl');
    if (!container || this._map) return;

    const [ml, quarterData] = await preloadStudioMap3d();
    if (!ml || !quarterData || !this.isConnected) return;

    try {
      const { Map: MapLibreMap, Marker } = ml;

      const center = Array.isArray(quarterData.center)
        ? quarterData.center
        : [this.lon, this.lat];
      const entrance = Array.isArray(quarterData.studioEntrance)
        ? quarterData.studioEntrance
        : center;
      const maxBounds = Array.isArray(quarterData.bounds)
        ? quarterData.bounds
        : [
            [this.lon - 0.0022, this.lat - 0.0016],
            [this.lon + 0.0036, this.lat + 0.0018],
          ];

      const map = new MapLibreMap({
        container,
        attributionControl: false,
        interactive: true,
        center,
        zoom: 16.55,
        minZoom: 15.8,
        maxZoom: 18.2,
        pitch: 56,
        minPitch: 32,
        maxPitch: 66,
        bearing: -32,
        maxBounds,
        style: {
          version: 8,
          light: {
            anchor: 'viewport',
            color: '#fff8f2',
            intensity: 0.52,
            position: [1.4, 200, 36],
          },
          sources: {
            quarter: {
              type: 'geojson',
              data: quarterData,
            },
          },
          layers: [
            {
              id: 'bg',
              type: 'background',
              paint: { 'background-color': '#f4eee8' },
            },
            {
              id: 'aquapark-ground',
              type: 'fill',
              source: 'quarter',
              filter: ['==', ['get', 'kind'], 'aquapark-ground'],
              paint: {
                'fill-color': '#ebe4dd',
                'fill-opacity': 0.92,
              },
            },
            {
              id: 'pools-rim',
              type: 'line',
              source: 'quarter',
              filter: ['==', ['get', 'kind'], 'pool'],
              paint: {
                'line-color': '#ffffff',
                'line-width': 2.2,
              },
            },
            {
              id: 'pools-water',
              type: 'fill',
              source: 'quarter',
              filter: ['==', ['get', 'kind'], 'pool'],
              paint: {
                'fill-color': '#bad6df',
                'fill-opacity': 0.92,
              },
            },
            {
              id: 'roads-major-casing',
              type: 'line',
              source: 'quarter',
              filter: ['==', ['get', 'kind'], 'road-major'],
              layout: { 'line-cap': 'round', 'line-join': 'round' },
              paint: {
                'line-color': '#dfd5cc',
                'line-width': ['interpolate', ['linear'], ['zoom'], 15, 10, 18, 26],
              },
            },
            {
              id: 'roads-major',
              type: 'line',
              source: 'quarter',
              filter: ['==', ['get', 'kind'], 'road-major'],
              layout: { 'line-cap': 'round', 'line-join': 'round' },
              paint: {
                'line-color': '#ffffff',
                'line-width': ['interpolate', ['linear'], ['zoom'], 15, 8, 18, 21],
              },
            },
            {
              id: 'roads-casing',
              type: 'line',
              source: 'quarter',
              filter: ['==', ['get', 'kind'], 'road'],
              layout: { 'line-cap': 'round', 'line-join': 'round' },
              paint: {
                'line-color': '#e2d9d0',
                'line-width': ['interpolate', ['linear'], ['zoom'], 15, 5.5, 18, 14],
              },
            },
            {
              id: 'roads',
              type: 'line',
              source: 'quarter',
              filter: ['==', ['get', 'kind'], 'road'],
              layout: { 'line-cap': 'round', 'line-join': 'round' },
              paint: {
                'line-color': '#fdfbf9',
                'line-width': ['interpolate', ['linear'], ['zoom'], 15, 4, 18, 11],
              },
            },
            {
              id: 'paths',
              type: 'line',
              source: 'quarter',
              filter: ['==', ['get', 'kind'], 'path'],
              layout: { 'line-cap': 'round', 'line-join': 'round' },
              paint: {
                'line-color': '#faf7f4',
                'line-width': ['interpolate', ['linear'], ['zoom'], 15, 1.5, 18, 4],
                'line-opacity': 0.9,
              },
            },
            // 1-й этаж жилых домов (цоколь)
            {
              id: 'bldg-plinth',
              type: 'fill-extrusion',
              source: 'quarter',
              filter: ['==', ['get', 'kind'], 'bldg-plinth'],
              paint: {
                'fill-extrusion-color': '#dad0c6',
                'fill-extrusion-base': 0,
                'fill-extrusion-height': ['coalesce', ['get', 'height'], 4.5],
                'fill-extrusion-opacity': 0.98,
                'fill-extrusion-vertical-gradient': true,
              },
            },
            // Основной объём жилых домов (дом №1 + 3 ближайших)
            {
              id: 'bldg-body',
              type: 'fill-extrusion',
              source: 'quarter',
              filter: ['==', ['get', 'kind'], 'bldg-body'],
              paint: {
                'fill-extrusion-color': [
                  'case',
                  ['boolean', ['get', 'isMain'], false],
                  '#ece4dc',
                  '#e4dad0',
                ],
                'fill-extrusion-base': ['coalesce', ['get', 'base'], 4.5],
                'fill-extrusion-height': ['coalesce', ['get', 'height'], 36],
                'fill-extrusion-opacity': 0.96,
                'fill-extrusion-vertical-gradient': true,
              },
            },
            // Парапет и техэтаж крыши
            {
              id: 'bldg-roof',
              type: 'fill-extrusion',
              source: 'quarter',
              filter: ['==', ['get', 'kind'], 'bldg-roof'],
              paint: {
                'fill-extrusion-color': '#d6c9bd',
                'fill-extrusion-base': ['coalesce', ['get', 'base'], 36],
                'fill-extrusion-height': ['coalesce', ['get', 'height'], 38.4],
                'fill-extrusion-opacity': 0.96,
              },
            },
            // Корпуса Аквапарка «XXI век»
            {
              id: 'aqua-body',
              type: 'fill-extrusion',
              source: 'quarter',
              filter: ['==', ['get', 'kind'], 'aqua-body'],
              paint: {
                'fill-extrusion-color': '#e2ddd8',
                'fill-extrusion-base': ['coalesce', ['get', 'base'], 0],
                'fill-extrusion-height': ['coalesce', ['get', 'height'], 9],
                'fill-extrusion-opacity': 0.96,
                'fill-extrusion-vertical-gradient': true,
              },
            },
            // Стеклянный купол/атриум главного корпуса аквапарка
            {
              id: 'aqua-glass',
              type: 'fill-extrusion',
              source: 'quarter',
              filter: ['==', ['get', 'kind'], 'aqua-glass'],
              paint: {
                'fill-extrusion-color': '#b8cfd9',
                'fill-extrusion-base': ['coalesce', ['get', 'base'], 9],
                'fill-extrusion-height': ['coalesce', ['get', 'height'], 13.5],
                'fill-extrusion-opacity': 0.92,
                'fill-extrusion-vertical-gradient': true,
              },
            },
            // Пирамидальная крыша гостиницы Аквапарка
            {
              id: 'aqua-roof',
              type: 'fill-extrusion',
              source: 'quarter',
              filter: ['==', ['get', 'kind'], 'aqua-roof'],
              paint: {
                'fill-extrusion-color': '#7f97a8',
                'fill-extrusion-base': ['coalesce', ['get', 'base'], 15],
                'fill-extrusion-height': ['coalesce', ['get', 'height'], 22],
                'fill-extrusion-opacity': 0.96,
                'fill-extrusion-vertical-gradient': true,
              },
            },
            // Студия «Истина»: 1-й этаж с нижней стороны (к дороге), < половины здания
            {
              id: 'studio-volume',
              type: 'fill-extrusion',
              source: 'quarter',
              filter: ['==', ['get', 'kind'], 'studio-volume'],
              paint: {
                'fill-extrusion-color': '#51332e',
                'fill-extrusion-base': 0,
                'fill-extrusion-height': ['coalesce', ['get', 'height'], 4.9],
                'fill-extrusion-opacity': 0.99,
                'fill-extrusion-vertical-gradient': true,
              },
            },
            // Входной козырёк студии Истина со стороны дороги
            {
              id: 'studio-canopy',
              type: 'fill-extrusion',
              source: 'quarter',
              filter: ['==', ['get', 'kind'], 'studio-canopy'],
              paint: {
                'fill-extrusion-color': '#704a43',
                'fill-extrusion-base': ['coalesce', ['get', 'base'], 3.4],
                'fill-extrusion-height': ['coalesce', ['get', 'height'], 4.1],
                'fill-extrusion-opacity': 0.99,
              },
            },
            // Мягкие 3D-деревья
            {
              id: 'trees',
              type: 'fill-extrusion',
              source: 'quarter',
              filter: ['==', ['get', 'kind'], 'tree'],
              paint: {
                'fill-extrusion-color': '#c7cec2',
                'fill-extrusion-base': ['coalesce', ['get', 'base'], 1.5],
                'fill-extrusion-height': ['coalesce', ['get', 'height'], 6.5],
                'fill-extrusion-opacity': 0.88,
                'fill-extrusion-vertical-gradient': true,
              },
            },
          ],
        },
      });

      this._map = map;

      // Фирменный логотип «ИСТИНА» прямо над входом в студию на 1 этаже
      const logoEl = document.createElement('div');
      logoEl.className = 'studio-map-logo-marker';
      logoEl.innerHTML = `
        <div class="studio-map-logo-pill">
          <img src="/assets/logo-istina.svg" alt="Истина" class="studio-map-logo-img" />
        </div>
        <span class="studio-map-logo-stem" aria-hidden="true"></span>
        <span class="studio-map-logo-dot" aria-hidden="true"></span>
      `;
      this._marker = new Marker({ element: logoEl, anchor: 'bottom' })
        .setLngLat(entrance)
        .addTo(map);

      if (typeof ResizeObserver !== 'undefined') {
        this._resizeObserver = new ResizeObserver(() => {
          this._map?.resize();
        });
        this._resizeObserver.observe(container);
      }

      // Мягкий медленный облёт камеры вокруг входа студии (останавливается при касании)
      let userTouched = false;
      map.on('mousedown', () => {
        userTouched = true;
      });
      map.on('touchstart', () => {
        userTouched = true;
      });
      map.on('load', () => {
        map.resize();
        const start = performance.now();
        const animate = (now) => {
          if (!this._map || userTouched) return;
          const t = (now - start) / 1000;
          map.setBearing(-32 + Math.sin(t * 0.22) * 14);
          this._orbitRaf = requestAnimationFrame(animate);
        };
        this._orbitRaf = requestAnimationFrame(animate);
      });
    } catch (err) {
      console.warn('[istina-studio-map-3d] MapLibre init failed:', err);
    }
  }

  render() {
    return html`
      <div class="studio-map-gl-wrap">
        <div class="studio-map-gl"></div>
        <canvas class="studio-map-snow" aria-hidden="true"></canvas>
      </div>
    `;
  }
}

customElements.define('istina-studio-map-3d', IstinaStudioMap3d);
