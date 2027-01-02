/*
  Интеграция @edinstvo/glass v1.2.5 для Istina-Spa:
  - фирменные темы студии (istina-dock, istina-espresso, istina-loupe, istina-frost);
  - единый тег <istina-glass> / <istina-glass-group>;
  - безопасное подключение attachGlass() на существующие Lit-элементы с очисткой при размонтировании;
  - авто-качество (quality="auto") и синхронный CSS-fallback без мерцания на iPhone.
*/
import '@edinstvo/glass/glass.css';
import '@edinstvo/glass/define';
import {
  attachGlass,
  defineGlass,
  registerGlassTheme,
  setGlassQuality,
  setMotionTempo,
} from '@edinstvo/glass';

let initialized = false;
const attachedHandles = new WeakMap();

export function initIstinaGlass() {
  if (initialized || typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }
  initialized = true;

  try {
    registerGlassTheme('istina-dock', {
      material: 'regular',
      frost: 0.58,
      refraction: 0.42,
      ior: 1.46,
      thickness: 14,
      depth: 8,
      dispersion: 0.08,
      transparency: 0.14,
      tint: '#ffffff',
      light: 0.32,
      glint: 0.38,
      rim: 0.22,
      envLight: 0.15,
      shadow: 0,
      adaptation: 'off',
    });

    registerGlassTheme('istina-espresso', {
      material: 'regular',
      frost: 0.28,
      refraction: 0.48,
      ior: 1.46,
      thickness: 14,
      depth: 10,
      dispersion: 0.08,
      transparency: 0.16,
      tint: '#51332e',
      light: 0.28,
      glint: 0.38,
      rim: 0.28,
      envLight: 0.2,
      shadow: 0,
      adaptation: 'off',
    });

    registerGlassTheme('istina-loupe', {
      material: 'clear',
      frost: 0.06,
      refraction: 0.78,
      ior: 1.5,
      thickness: 18,
      depth: 10,
      dispersion: 0.18,
      transparency: 0.45,
      tint: '#ffffff',
      light: 0.38,
      glint: 0.52,
      rim: 0.32,
      envLight: 0.25,
      shadow: 0.06,
      adaptation: 'off',
    });

    registerGlassTheme('istina-frost', {
      material: 'regular',
      frost: 0.68,
      refraction: 0.46,
      ior: 1.46,
      thickness: 16,
      depth: 10,
      dispersion: 0.12,
      transparency: 0.18,
      tint: '#faf7f4',
      light: 0.32,
      glint: 0.42,
      rim: 0.24,
      envLight: 0.25,
      shadow: 0,
      adaptation: 'off',
    });

    defineGlass('istina-glass', {
      theme: 'istina-dock',
      variant: 'dock',
    });

    setGlassQuality('auto');
    setMotionTempo('quick');
  } catch {
    // Graceful degradation: если среда без WebGL/CustomElements, остаётся базовый CSS
  }
}

function ensureContentAboveGlassCanvas(el) {
  if (!el || !el.childNodes) return;
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === 3 && String(node.textContent || '').trim().length > 0) {
      const span = document.createElement('span');
      span.className = 'istina-glass-label';
      span.textContent = node.textContent;
      el.replaceChild(span, node);
    }
  }
}

export function enhanceGlassElement(el, options = {}) {
  if (!el || typeof window === 'undefined') return null;
  initIstinaGlass();
  const existing = attachedHandles.get(el);
  if (existing) return existing;
  try {
    ensureContentAboveGlassCanvas(el);
    el.classList.add('has-istina-glass');
    const handle = attachGlass(el, {
      quality: 'medium',
      tempo: 'quick',
      jelly: 0,
      appear: false,
      ...options,
    });
    attachedHandles.set(el, handle);
    return handle;
  } catch {
    return null;
  }
}

export function syncGlassGroup(root, bindings) {
  if (!root || typeof window === 'undefined') return;
  initIstinaGlass();
  for (const { selector, options } of bindings) {
    const nodes = root.querySelectorAll(selector);
    for (const node of nodes) {
      enhanceGlassElement(node, options);
    }
  }
}

export function triggerGlassEffect(el, opts = {}) {
  const handle = el ? attachedHandles.get(el) : null;
  if (handle && typeof handle.triggerEffect === 'function') {
    try {
      handle.triggerEffect(opts);
    } catch {
      // ignore
    }
  }
}

export function destroyGlassTree(root) {
  if (!root || typeof root.querySelectorAll !== 'function') return;
  const all = root.querySelectorAll('*');
  for (const el of all) {
    const handle = attachedHandles.get(el);
    if (handle) {
      try {
        handle.destroy?.();
      } catch {
        // ignore
      }
      attachedHandles.delete(el);
    }
  }
}

initIstinaGlass();
