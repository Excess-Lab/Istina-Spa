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
  getGlassTheme,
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

let themeSwitchTimer = 0;

export function applyClientTheme(mode = getSavedThemeMode(), { animate = false } = {}) {
  const safeMode = mode === 'light' || mode === 'dark' || mode === 'auto' ? mode : 'auto';
  currentThemeMode = safeMode;
  const isDark = resolveThemeDark(safeMode);
  if (typeof document !== 'undefined' && document.documentElement) {
    const root = document.documentElement;
    const prevTheme = root.dataset.theme;
    const nextTheme = isDark ? 'dark' : 'light';
    if (animate && prevTheme && prevTheme !== nextTheme) {
      root.classList.add('is-theme-switching');
      clearTimeout(themeSwitchTimer);
      themeSwitchTimer = window.setTimeout(() => {
        root.classList.remove('is-theme-switching');
      }, 540);
    }
    root.dataset.theme = nextTheme;
    root.dataset.themeMode = safeMode;
    const themeColorMeta = document.querySelector('meta[name="theme-color"]');
    if (themeColorMeta) {
      themeColorMeta.setAttribute('content', isDark ? '#0c0a09' : '#ffffff');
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
  return applyClientTheme(safeMode, { animate: true });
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
    const flatFrostBase = {
      material: 'regular',
      thickness: 0,
      strokeThickness: 0,
      depth: 0,
      refraction: 0.03,
      dynamicRefraction: 0,
      ior: 1.15,
      dispersion: 0,
      bloom: 0,
      lift: 0,
      reflection: 0,
      light: 0.05,
      glint: 0.04,
      rim: 0.04,
      envLight: 0.05,
      shadow: 0,
      magnify: 1,
      adaptation: 'off',
    };

    registerGlassTheme('istina-dock', {
      ...flatFrostBase,
      frost: 0.84,
      transparency: 0.16,
      tint: '#ffffff',
    });

    registerGlassTheme('istina-dock-dark', {
      ...flatFrostBase,
      frost: 0.86,
      transparency: 0.2,
      tint: '#231c1a',
    });

    registerGlassTheme('istina-espresso', {
      ...flatFrostBase,
      frost: 0.55,
      transparency: 0.12,
      tint: '#51332e',
    });

    registerGlassTheme('istina-loupe', {
      ...flatFrostBase,
      frost: 0.42,
      transparency: 0.28,
      tint: '#f3f1ef',
      rim: 0.06,
    });

    registerGlassTheme('istina-loupe-dark', {
      ...flatFrostBase,
      frost: 0.48,
      transparency: 0.24,
      tint: '#3c302c',
      rim: 0.06,
    });

    registerGlassTheme('istina-frost', {
      ...flatFrostBase,
      frost: 0.9,
      transparency: 0.14,
      tint: '#fcfaf8',
    });

    registerGlassTheme('istina-frost-dark', {
      ...flatFrostBase,
      frost: 0.9,
      transparency: 0.18,
      tint: '#1e1816',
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
      const nextLayer = getGlassTheme(options.theme);
      if (nextLayer && typeof existing.transitionTo === 'function') {
        existing._istinaTheme = options.theme;
        try {
          existing.transitionTo(nextLayer, { duration: 480, easing: 'ease' });
          return existing;
        } catch {
          // fallback to recreate below
        }
      }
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
    const { motion, clickEffect, ...rest } = options;
    const handle = attachGlass(el, {
      quality: 'medium',
      appear: false,
      motion: { jelly: 0, tempo: 'quick', ...(motion || {}) },
      ...(clickEffect ? { clickEffect } : {}),
      ...rest,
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
