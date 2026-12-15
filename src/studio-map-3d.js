/*
  Интерактивная 3D-карта студии «Истина» на MapLibre GL JS (open-source, 0 ₽,
  без API-ключей и чужих логотипов) с локальным 3D-кварталом вокруг
  ул. 40 лет Победы, 1, Волжский (48.7867, 44.7731).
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
      const { Map: MapLibreMap } = await import('maplibre-gl');
      const map = new MapLibreMap({
        container,
        attributionControl: false,
        interactive: true,
        center: [this.lon, this.lat],
        zoom: 16.9,
        pitch: 56,
        bearing: -24,
        style: {
          version: 8,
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
              paint: { 'background-color': '#f8f4f1' },
            },
            {
              id: 'roads',
              type: 'line',
              source: 'quarter',
              filter: ['==', ['get', 'kind'], 'road'],
              paint: {
                'line-color': '#ffffff',
                'line-width': ['interpolate', ['linear'], ['zoom'], 15, 4, 18, 14],
                'line-opacity': 0.92,
              },
            },
            {
              id: 'parks',
              type: 'fill',
              source: 'quarter',
              filter: ['==', ['get', 'kind'], 'park'],
              paint: {
                'fill-color': '#eee7e1',
                'fill-opacity': 0.85,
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
                  '#e7ddd6',
                ],
                'fill-extrusion-height': ['coalesce', ['get', 'height'], 14],
                'fill-extrusion-base': 0,
                'fill-extrusion-opacity': 0.96,
              },
            },
          ],
        },
      });

      this._map = map;

      // Мягкий медленный облёт камеры вокруг здания студии (останавливается при касании)
      let userTouched = false;
      map.on('mousedown', () => {
        userTouched = true;
      });
      map.on('touchstart', () => {
        userTouched = true;
      });
      map.on('load', () => {
        const start = performance.now();
        const animate = (now) => {
          if (!this._map || userTouched) return;
          const t = (now - start) / 1000;
          map.setBearing(-24 + Math.sin(t * 0.25) * 14);
          this._orbitRaf = requestAnimationFrame(animate);
        };
        this._orbitRaf = requestAnimationFrame(animate);
      });
    } catch {
      // Если WebGL недоступен в среде, остаётся спокойный CSS-фон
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
