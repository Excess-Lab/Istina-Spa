/*
  Интеграция @edinstvo/glass v1.2.5 и управление темой Istina-Spa:
  - светлые и тёмные фирменные темы студии (istina-dock, istina-loupe, istina-frost, istina-espresso);
  - единый тег <istina-glass> / <edinstvo-glass-group merge>;
  - безопасное подключение attachGlass() на фиксированные элементы с очисткой при размонтировании;
  - управление темой приложения (auto / light / dark) с адаптацией оптики стекла и запотевания.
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

const THEME_STORAGE_KEY = 'istina_theme_mode';

let initialized = false;
let themeInitialized = false;
let currentThemeMode = 'auto';
const attachedHandles = new WeakMap();
const themeListeners = new Set();

export function getSavedThemeMode() {
  if (typeof window === 'undefined') return 'auto';
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'auto') return raw;
  } catch {
    // ignore storage errors
  }
  return 'auto';
}

export function resolveThemeDark(mode = currentThemeMode) {
  if (mode === 'dark') return true;
  if (mode === 'light') return false;
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }
  return false;
}

export function applyClientTheme(mode = getSavedThemeMode()) {
  const safeMode = mode === 'light' || mode === 'dark' || mode === 'auto' ? mode : 'auto';
  currentThemeMode = safeMode;
  const isDark = resolveThemeDark(safeMode);
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
    document.documentElement.dataset.themeMode = safeMode;
    const themeColorMeta = document.querySelector('meta[name="theme-color"]');
    if (themeColorMeta) {
      themeColorMeta.setAttribute('content', isDark ? '#14100f' : '#ffffff');
    }
  }
  for (const fn of themeListeners) {
    try {
      fn({ mode: safeMode, isDark });
    } catch {
      // ignore listener errors
    }
  }
  return { mode: safeMode, isDark };
}

export function setClientThemeMode(mode) {
  const safeMode = mode === 'light' || mode === 'dark' || mode === 'auto' ? mode : 'auto';
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, safeMode);
    } catch {
      // ignore storage errors
    }
  }
  return applyClientTheme(safeMode);
}

export function subscribeClientTheme(listener) {
  if (typeof listener !== 'function') return () => {};
  themeListeners.add(listener);
  return () => themeListeners.delete(listener);
}

export function initClientTheme() {
  if (themeInitialized || typeof window === 'undefined') {
    return applyClientTheme(currentThemeMode);
  }
  themeInitialized = true;
  const state = applyClientTheme(getSavedThemeMode());
  if (typeof window.matchMedia === 'function') {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      if (currentThemeMode === 'auto') {
        applyClientTheme('auto');
      }
    };
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
    } else if (typeof mq.addListener === 'function') {
      mq.addListener(onChange);
    }
  }
  return state;
}

export function initIstinaGlass() {
  if (initialized || typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }
  initialized = true;

  try {
    registerGlassTheme('istina-dock', {
      material: 'regular',
      frost: 0.62,
      refraction: 0.42,
      ior: 1.46,
      thickness: 14,
      depth: 8,
      dispersion: 0.08,
      transparency: 0.14,
      tint: '#ffffff',
      light: 0.34,
      glint: 0.38,
      rim: 0.22,
      envLight: 0.18,
      shadow: 0,
      adaptation: 'off',
    });

    registerGlassTheme('istina-dock-dark', {
      material: 'regular',
      frost: 0.66,
      refraction: 0.44,
      ior: 1.46,
      thickness: 14,
      depth: 8,
      dispersion: 0.08,
      transparency: 0.18,
      tint: '#231c1a',
      light: 0.26,
      glint: 0.32,
      rim: 0.24,
      envLight: 0.18,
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
      frost: 0.14,
      refraction: 0.72,
      ior: 1.48,
      thickness: 16,
      depth: 9,
      dispersion: 0.14,
      transparency: 0.38,
      tint: '#ffffff',
      light: 0.38,
      glint: 0.48,
      rim: 0.3,
      envLight: 0.24,
      shadow: 0.04,
      adaptation: 'off',
    });

    registerGlassTheme('istina-loupe-dark', {
      material: 'clear',
      frost: 0.18,
      refraction: 0.72,
      ior: 1.48,
      thickness: 16,
      depth: 9,
      dispersion: 0.14,
      transparency: 0.32,
      tint: '#3c302c',
      light: 0.34,
      glint: 0.44,
      rim: 0.28,
      envLight: 0.22,
      shadow: 0.06,
      adaptation: 'off',
    });

    registerGlassTheme('istina-frost', {
      material: 'regular',
      frost: 0.78,
      refraction: 0.34,
      ior: 1.45,
      thickness: 18,
      depth: 10,
      dispersion: 0.1,
      transparency: 0.16,
      tint: '#fcfaf8',
      light: 0.36,
      glint: 0.34,
      rim: 0.2,
      envLight: 0.22,
      shadow: 0,
      adaptation: 'off',
    });

    registerGlassTheme('istina-frost-dark', {
      material: 'regular',
      frost: 0.8,
      refraction: 0.34,
      ior: 1.45,
      thickness: 18,
      depth: 10,
      dispersion: 0.1,
      transparency: 0.2,
      tint: '#1e1816',
      light: 0.24,
      glint: 0.28,
      rim: 0.22,
      envLight: 0.18,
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
  if (existing) {
    if (options.theme && existing._istinaTheme !== options.theme) {
      try {
        existing.destroy?.();
      } catch {
        // ignore
      }
      attachedHandles.delete(el);
    } else {
      return existing;
    }
  }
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
    if (handle) {
      handle._istinaTheme = options.theme || '';
      attachedHandles.set(el, handle);
    }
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

initClientTheme();
initIstinaGlass();
