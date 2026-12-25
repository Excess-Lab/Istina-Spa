/*
  Реалистичный иней на зимнем стекле через сверхлёгкий WebGL GLSL-шейдер
  (1 выборка бесшовной кристаллической карты высоты + органичный фронт
  промерзания 2.5 секунды от краёв окна к центру).
  Минимальная нагрузка на GPU, 0% CPU/GPU после завершения промерзания.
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
precision mediump float;
varying vec2 v_uv;
uniform sampler2D u_tex;
uniform vec2 u_res;
uniform float u_progress;
uniform vec2 u_offset;

void main() {
  vec2 aspect = vec2(u_res.x / min(u_res.x, u_res.y), u_res.y / min(u_res.x, u_res.y));
  vec2 p = v_uv * aspect;

  // Вращаем второй слой на 37°, чтобы полностью убрать симметрию и эффект «ковра»
  mat2 rot = mat2(0.7986, -0.6018, 0.6018, 0.7986);
  vec2 uv1 = p * 0.52 + u_offset;
  vec2 uv2 = (rot * p) * 0.88 - u_offset * 1.31 + vec2(0.37, 0.61);

  float c1 = texture2D(u_tex, uv1).r;
  float c2 = texture2D(u_tex, uv2).r;
  float crystal = clamp(c1 * 0.62 + c2 * 0.38, 0.0, 1.0);

  // Реальное окно: плотнее по краям и углам, мягче и спокойнее к центру (интерфейс и логотип дышат)
  vec2 centered = (v_uv - 0.5) * 2.0;
  float edge = smoothstep(0.18, 1.32, length(centered * vec2(1.04, 0.82)));
  float macro = texture2D(u_tex, (rot * p) * 0.24 + u_offset * 0.45).r;
  float patchDensity = smoothstep(0.22, 0.86, macro * 0.75 + edge * 0.45);
  float freezeField = edge * 0.64 + patchDensity * 0.42 + crystal * 0.24;

  // Плавный фронт промерзания: при u_progress=0 экран гарантированно чистый (alpha=0), затем наросты ползут от краёв
  float p01 = clamp(u_progress, 0.0, 1.0);
  float front = mix(2.05, -0.35, p01);
  float grow = smoothstep(front - 0.36, front + 0.30, freezeField) * smoothstep(0.0, 0.14, p01);

  // Фирменная тёплая палитра Истины (#51332e эспрессо + мягкий кремовый иней на гранях кристаллов)
  float ridge = smoothstep(0.32, 0.90, crystal);
  vec3 espressoDeep = vec3(0.14, 0.08, 0.07);
  vec3 espressoMid = vec3(0.32, 0.20, 0.18);
  vec3 frostIvory = vec3(0.84, 0.76, 0.72);

  vec3 col = mix(espressoDeep, espressoMid, ridge * 0.90);
  col = mix(col, frostIvory, pow(ridge, 2.5) * (0.32 + edge * 0.56));

  // Деликатные наросты по краям и углам, центр остаётся чистым и читаемым
  float edgeWeight = mix(0.24, 1.0, edge);
  float alpha = grow * clamp((0.10 + ridge * 0.42 * edgeWeight + edge * 0.26) * mix(0.68, 1.15, patchDensity), 0.0, 0.72);
  gl_FragColor = vec4(col, alpha);
}
`;

let sharedFrostImg = null;
let sharedFrostPromise = null;

function loadFrostTextureImage() {
  if (sharedFrostImg) return Promise.resolve(sharedFrostImg);
  if (sharedFrostPromise) return sharedFrostPromise;
  sharedFrostPromise = new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      sharedFrostImg = img;
      resolve(img);
    };
    img.onerror = () => {
      sharedFrostPromise = null;
      resolve(null);
    };
    img.src = '/winter-frost-map.webp';
  });
  return sharedFrostPromise;
}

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
  static get observedAttributes() {
    return ['data-closing'];
  }

  constructor() {
    super();
    this._canvas = null;
    this._gl = null;
    this._prog = null;
    this._tex = null;
    this._uRes = null;
    this._uProgress = null;
    this._uOffset = null;
    this._raf = 0;
    this._alive = false;
    this._progress = 0;
    this._offset = [Math.random(), Math.random()];
    this._onResize = () => this._resize();
  }

  attributeChangedCallback(name, _oldVal, newVal) {
    if (name === 'data-closing' && this._alive) {
      if (newVal === 'true') {
        clearTimeout(this._delayTimer);
        this._animateTo(0, 1400);
      } else if (newVal === 'false' && this._gl) {
        clearTimeout(this._delayTimer);
        this._animateTo(1, 1800);
      }
    }
  }

  connectedCallback() {
    this._alive = true;
    this._offset = [Math.random(), Math.random()];
    if (!this._canvas) {
      this._canvas = document.createElement('canvas');
      this._canvas.className = 'winter-frost-canvas-el';
      this._canvas.setAttribute('aria-hidden', 'true');
      this.appendChild(this._canvas);
    }
    this._initWebGL();
    window.addEventListener('resize', this._onResize);
  }

  disconnectedCallback() {
    this._alive = false;
    this._stop();
    window.removeEventListener('resize', this._onResize);
    if (this._gl) {
      try {
        if (this._tex) this._gl.deleteTexture(this._tex);
        if (this._prog) this._gl.deleteProgram(this._prog);
        this._gl.getExtension('WEBGL_lose_context')?.loseContext();
      } catch {
        // ignore WebGL cleanup errors
      }
      this._gl = null;
      this._prog = null;
      this._tex = null;
    }
  }

  _stop() {
    clearTimeout(this._delayTimer);
    if (this._raf) {
      cancelAnimationFrame(this._raf);
      this._raf = 0;
    }
  }

  async _initWebGL() {
    this._stop();
    const img = await loadFrostTextureImage();
    if (!this._alive || !img || !this._canvas) return;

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

    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, gl.LUMINANCE, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);
    this._tex = tex;

    this._uRes = gl.getUniformLocation(prog, 'u_res');
    this._uProgress = gl.getUniformLocation(prog, 'u_progress');
    this._uOffset = gl.getUniformLocation(prog, 'u_offset');

    this._resize();

    const reduced =
      typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true;
    if (reduced) {
      this._progress = 1;
      this._draw();
      return;
    }

    // Сначала мягко проявляется размытый эспрессо-фон (CSS 900ms), затем отдельно нарастают кристаллы (1.9с)
    this._progress = 0;
    this._draw();
    this._delayTimer = setTimeout(() => {
      if (this._alive) this._animateTo(1, 1900);
    }, 320);
  }

  _animateTo(target, durationMs) {
    this._stop();
    const startVal = this._progress;
    const startTs = performance.now();
    const tick = (now) => {
      if (!this._alive) return;
      const t = Math.min(1, Math.max(0, (now - startTs) / durationMs));
      // S-образная плавная кривая без рывка в начале и конце
      const smooth = t * t * t * (t * (t * 6 - 15) + 10);
      this._progress = startVal + (target - startVal) * smooth;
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
    const scale = Math.min(1.5, window.devicePixelRatio || 1);
    this._canvas.width = Math.round(w * scale);
    this._canvas.height = Math.round(h * scale);
    this._gl.viewport(0, 0, this._canvas.width, this._canvas.height);
    this._draw();
  }

  _draw() {
    const gl = this._gl;
    if (!gl || !this._prog || !this._tex) return;
    gl.useProgram(this._prog);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this._tex);
    gl.uniform2f(this._uRes, this._canvas.width, this._canvas.height);
    gl.uniform1f(this._uProgress, this._progress);
    gl.uniform2f(this._uOffset, this._offset[0], this._offset[1]);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}

if (typeof customElements !== 'undefined' && !customElements.get('istina-winter-frost')) {
  customElements.define('istina-winter-frost', IstinaWinterFrost);
}
