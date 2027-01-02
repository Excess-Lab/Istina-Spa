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
      frost: 0.32,
      refraction: 0.55,
      ior: 1.48,
      thickness: 16,
      depth: 10,
      dispersion: 0.14,
      transparency: 0.26,
      tint: '#ffffff',
      light: 0.36,
      glint: 0.5,
      rim: 0.3,
      envLight: 0.5,
      shadow: 0.08,
      adaptation: 'off',
    });

    registerGlassTheme('istina-espresso', {
      material: 'regular',
      frost: 0.16,
      refraction: 0.62,
      ior: 1.48,
      thickness: 18,
      depth: 12,
      dispersion: 0.12,
      transparency: 0.22,
      tint: '#51332e',
      light: 0.32,
      glint: 0.45,
      rim: 0.34,
      envLight: 0.45,
      shadow: 0.14,
      adaptation: 'off',
    });

    registerGlassTheme('istina-loupe', {
      material: 'clear',
      frost: 0.04,
      refraction: 0.85,
      ior: 1.5,
      thickness: 22,
      depth: 12,
      dispersion: 0.22,
      transparency: 0.58,
      tint: '#ffffff',
      light: 0.4,
      glint: 0.6,
      rim: 0.36,
      envLight: 0.55,
      shadow: 0.12,
      adaptation: 'off',
    });

    registerGlassTheme('istina-frost', {
      material: 'regular',
      frost: 0.28,
      refraction: 0.5,
      ior: 1.46,
      thickness: 16,
      depth: 10,
      dispersion: 0.14,
      transparency: 0.24,
      tint: '#faf7f4',
      light: 0.3,
      glint: 0.42,
      rim: 0.26,
      envLight: 0.45,
      shadow: 0.08,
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
      quality: 'auto',
      tempo: 'quick',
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
