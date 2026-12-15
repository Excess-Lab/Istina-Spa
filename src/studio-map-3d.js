/*
  Интерактивная 3D-карта студии «Истина» на MapLibre GL JS (open-source, 0 ₽,
  без API-ключей и чужих логотипов) с реальным 3D-кварталом OpenStreetMap вокруг
  ул. 40 лет Победы, 1, Волжский (48.7501298, 44.7961445).
*/
import { LitElement, html } from 'lit';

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
    this._orbitRaf = 0;
    this._resizeObserver = null;
  }

  createRenderRoot() {
    return this;
  }

  firstUpdated() {
    this._initMap();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    cancelAnimationFrame(this._orbitRaf);
    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }
    if (this._map) {
      this._map.remove();
      this._map = null;
    }
  }

  async _initMap() {
    const container = this.querySelector('.studio-map-gl');
    if (!container || this._map) return;

    let quarterData = null;
    try {
      const res = await fetch('/assets/studio-quarter.geojson');
      if (res.ok) quarterData = await res.json();
    } catch {
      quarterData = null;
    }

    if (!quarterData) return;

    try {
      const [{ Map: MapLibreMap }] = await Promise.all([
        import('maplibre-gl'),
        import('maplibre-gl/dist/maplibre-gl.css'),
      ]);

      const center = Array.isArray(quarterData.center)
        ? quarterData.center
        : [this.lon, this.lat];

      const map = new MapLibreMap({
        container,
        attributionControl: false,
        interactive: true,
        center,
        zoom: 16.35,
        pitch: 58,
        bearing: -26,
        style: {
          version: 8,
          light: {
            anchor: 'viewport',
            color: '#fff7f0',
            intensity: 0.48,
            position: [1.5, 210, 38],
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
              paint: { 'background-color': '#f5efe9' },
            },
            {
              id: 'parks',
              type: 'fill',
              source: 'quarter',
              filter: ['==', ['get', 'kind'], 'park'],
              paint: {
                'fill-color': '#eae2da',
                'fill-opacity': 0.9,
              },
            },
            {
              id: 'roads-casing',
              type: 'line',
              source: 'quarter',
              filter: ['==', ['get', 'kind'], 'road'],
              layout: { 'line-cap': 'round', 'line-join': 'round' },
              paint: {
                'line-color': '#dfd5cc',
                'line-width': ['interpolate', ['linear'], ['zoom'], 15, 7, 18, 19],
              },
            },
            {
              id: 'roads',
              type: 'line',
              source: 'quarter',
              filter: ['==', ['get', 'kind'], 'road'],
              layout: { 'line-cap': 'round', 'line-join': 'round' },
              paint: {
                'line-color': '#ffffff',
                'line-width': ['interpolate', ['linear'], ['zoom'], 15, 5, 18, 15],
              },
            },
            {
              id: 'paths',
              type: 'line',
              source: 'quarter',
              filter: ['==', ['get', 'kind'], 'path'],
              layout: { 'line-cap': 'round', 'line-join': 'round' },
              paint: {
                'line-color': '#fcfaf8',
                'line-width': ['interpolate', ['linear'], ['zoom'], 15, 1.5, 18, 4.5],
                'line-opacity': 0.85,
              },
            },
            {
              id: 'buildings-3d',
              type: 'fill-extrusion',
              source: 'quarter',
              filter: ['==', ['get', 'kind'], 'building'],
              paint: {
                'fill-extrusion-color': [
                  'case',
                  ['boolean', ['get', 'isStudio'], false],
                  '#51332e',
                  '#e2d7ce',
                ],
                'fill-extrusion-height': ['coalesce', ['get', 'height'], 12],
                'fill-extrusion-base': 0,
                'fill-extrusion-opacity': 0.96,
                'fill-extrusion-vertical-gradient': true,
              },
            },
          ],
        },
      });

      this._map = map;

      if (typeof ResizeObserver !== 'undefined') {
        this._resizeObserver = new ResizeObserver(() => {
          this._map?.resize();
        });
        this._resizeObserver.observe(container);
      }

      // Мягкий медленный облёт камеры вокруг здания студии (останавливается при касании)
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
          map.setBearing(-26 + Math.sin(t * 0.24) * 18);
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
        <div class="address-map-pin" aria-hidden="true">
          <span class="address-map-pin-pulse"></span>
          <span class="address-map-pin-dot"></span>
        </div>
      </div>
    `;
  }
}

customElements.define('istina-studio-map-3d', IstinaStudioMap3d);
