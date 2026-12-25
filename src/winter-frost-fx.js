/*
  Фотореалистичный процедурный иней на WebGL GLSL (domain-warped ridged fBm +
  нормали рельефа и спекулярный ледяной свет). Кристаллы льда плавно
  промерзают по стеклу в реальном времени на GPU (60/120fps) при открытии
  любой шторки в зимнем режиме (`seasonalEffect === 'snow'`).
*/
const VERT_SRC = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAG_SRC = `
precision highp float;
varying vec2 v_uv;
uniform vec2 u_res;
uniform float u_progress;
uniform float u_seed;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

const mat2 ROT = mat2(0.80, -0.60, 0.60, 0.80);

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.52;
  for (int i = 0; i < 3; i++) {
    v += a * noise(p);
    p = ROT * p * 2.08 + vec2(13.7, 29.1);
    a *= 0.5;
  }
  return v;
}

float ridgedFbm(vec2 p) {
  float v = 0.0;
  float a = 0.56;
  float w = 1.0;
  for (int i = 0; i < 4; i++) {
    float n = 1.0 - abs(noise(p) * 2.0 - 1.0);
    n = n * n;
    n *= w;
    w = clamp(n * 1.75, 0.0, 1.0);
    v += n * a;
    p = ROT * p * 2.18 + vec2(7.3, 19.4);
    a *= 0.52;
  }
  return v;
}

float frostHeight(vec2 p) {
  vec2 q = vec2(fbm(p + vec2(u_seed, 1.4)), fbm(p + vec2(5.2, u_seed * 0.7)));
  vec2 r = vec2(
    fbm(p + 2.6 * q + vec2(1.7, 9.2)),
    fbm(p + 2.6 * q + vec2(8.3, 2.8))
  );
  float broad = ridgedFbm(p * 1.45 + 2.4 * r);
  float fine = ridgedFbm(p * 4.8 + 1.5 * q);
  return broad * 0.62 + fine * 0.38;
}

void main() {
  vec2 aspect = vec2(u_res.x / min(u_res.x, u_res.y), u_res.y / min(u_res.x, u_res.y));
  vec2 p = (v_uv - 0.5) * aspect * 3.1 + vec2(u_seed * 3.7, u_seed * 2.1);

  float h = frostHeight(p);
  // Рельефные нормали для реалистичного ледяного блика и глубины
  float eps = 0.014;
  float hx = frostHeight(p + vec2(eps, 0.0));
  float hy = frostHeight(p + vec2(0.0, eps));
  vec3 normal = normalize(vec3((h - hx) * 7.5, (h - hy) * 7.5, 0.42));

  vec3 lightDir1 = normalize(vec3(-0.45, 0.65, 0.62));
  vec3 lightDir2 = normalize(vec3(0.55, -0.35, 0.75));
  float diff = max(dot(normal, lightDir1), 0.0) * 0.72 + max(dot(normal, lightDir2), 0.0) * 0.28;
  float spec = pow(max(dot(reflect(-lightDir1, normal), vec3(0.0, 0.0, 1.0)), 0.0), 14.0);

  // Органическое промерзание от краёв к центру по мере роста u_progress (0 -> 1)
  vec2 centered = (v_uv - 0.5) * 2.0;
  float edge = clamp(length(centered * vec2(1.05, 0.86)), 0.0, 1.45);
  float growthNoise = fbm(p * 0.85 + vec2(2.4, 6.1));
  float freezeField = edge * 0.52 + growthNoise * 0.55 + h * 0.35;
  float front = mix(1.65, -0.15, clamp(u_progress, 0.0, 1.0));
  float mask = smoothstep(front - 0.22, front + 0.26, freezeField);

  // Глубокая тёмно-ледяная палитра + серебристо-белые гребни кристаллов
  float ridge = smoothstep(0.32, 0.86, h);
  vec3 deepIce = vec3(0.07, 0.085, 0.105);
  vec3 midFrost = vec3(0.34, 0.38, 0.43);
  vec3 brightCrystal = vec3(0.86, 0.90, 0.95);

  vec3 col = mix(deepIce, midFrost, ridge * 0.85 + diff * 0.28);
  col = mix(col, brightCrystal, pow(ridge, 2.2) * 0.75 + spec * 0.65);

  // Плотность покрытия: густой рельефный иней с мягким затемнением стекла
  float alpha = mask * clamp(0.46 + ridge * 0.38 + edge * 0.14, 0.0, 0.84);
  gl_FragColor = vec4(col, alpha);
}
`;

function compileShader(gl, type, source) {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, source);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

export class IstinaWinterFrost extends HTMLElement {
  constructor() {
    super();
    this._canvas = null;
    this._gl = null;
    this._prog = null;
    this._uRes = null;
    this._uProgress = null;
    this._uSeed = null;
    this._raf = 0;
    this._seed = Math.random() * 100;
    this._progress = 0;
    this._onResize = () => this._resize();
  }

  connectedCallback() {
    if (!this._canvas) {
      this._canvas = document.createElement('canvas');
      this._canvas.className = 'winter-frost-canvas-el';
      this._canvas.setAttribute('aria-hidden', 'true');
      this.appendChild(this._canvas);
    }
    this._seed = Math.random() * 100;
    this._initWebGL();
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

  _initWebGL() {
    this._stop();
    if (!this._canvas) return;
    const gl = this._canvas.getContext('webgl', { alpha: true, antialias: false, premultipliedAlpha: false });
    if (!gl) return;
    this._gl = gl;

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    if (!vs || !fs) return;
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;

    this._prog = prog;
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    this._uRes = gl.getUniformLocation(prog, 'u_res');
    this._uProgress = gl.getUniformLocation(prog, 'u_progress');
    this._uSeed = gl.getUniformLocation(prog, 'u_seed');

    this._resize();

    const reduced =
      typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true;
    if (reduced) {
      this._progress = 1;
      this._draw();
      return;
    }

    const startTs = performance.now();
    const durationMs = 950;
    const tick = (now) => {
      const t = Math.min(1, Math.max(0, (now - startTs) / durationMs));
      // Плавное экспоненциальное нарастание (ease-out)
      this._progress = 1 - Math.pow(1 - t, 3);
      this._draw();
      if (t < 1) {
        this._raf = requestAnimationFrame(tick);
      } else {
        this._raf = 0;
      }
    };
    this._raf = requestAnimationFrame(tick);
  }

  _resize() {
    if (!this._canvas || !this._gl) return;
    const rect = this.getBoundingClientRect();
    const w = Math.max(320, Math.round(rect.width || window.innerWidth || 440));
    const h = Math.max(480, Math.round(rect.height || window.innerHeight || 956));
    // Лёгкий масштаб 1.0x — минимальная нагрузка на GPU и 0% CPU после завершения анимации
    this._canvas.width = w;
    this._canvas.height = h;
    this._gl.viewport(0, 0, this._canvas.width, this._canvas.height);
    this._draw();
  }

  _draw() {
    const gl = this._gl;
    if (!gl || !this._prog) return;
    gl.useProgram(this._prog);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(this._uRes, this._canvas.width, this._canvas.height);
    gl.uniform1f(this._uProgress, this._progress);
    gl.uniform1f(this._uSeed, this._seed);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}

if (typeof customElements !== 'undefined' && !customElements.get('istina-winter-frost')) {
  customElements.define('istina-winter-frost', IstinaWinterFrost);
}
