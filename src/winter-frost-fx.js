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
  vec2 uv1 = v_uv * aspect * 1.18 + u_offset;
  vec2 uv2 = v_uv * aspect * 2.15 - u_offset * 1.37 + vec2(0.31, 0.67);

  // Два смещённых слоя кристаллического рельефа — каждый запуск уникален и без повторов
  float c1 = texture2D(u_tex, uv1).r;
  float c2 = texture2D(u_tex, uv2).r;
  float crystal = clamp(c1 * 0.72 + c2 * 0.36, 0.0, 1.0);

  // Макро-маска промерзания: сначала промерзают края окна, затем плавно затягивает центр
  vec2 centered = (v_uv - 0.5) * 2.0;
  float edge = clamp(length(centered * vec2(1.04, 0.88)), 0.0, 1.45);
  float macro = texture2D(u_tex, v_uv * aspect * 0.42 + u_offset * 0.5).r;
  float freezeField = edge * 0.54 + crystal * 0.52 + macro * 0.34;

  // Плавный фронт промерзания (2.5s ease-out)
  float front = mix(1.58, -0.18, clamp(u_progress, 0.0, 1.0));
  float grow = smoothstep(front - 0.24, front + 0.28, freezeField);

  // Реалистичный тёмно-серебристый иней как на зимнем окне
  float ridge = smoothstep(0.22, 0.92, crystal);
  vec3 darkGlass = vec3(0.06, 0.07, 0.085);
  vec3 frostMid = vec3(0.30, 0.33, 0.37);
  vec3 frostBright = vec3(0.84, 0.88, 0.92);

  vec3 col = mix(darkGlass, frostMid, ridge);
  col = mix(col, frostBright, pow(ridge, 2.3) * 0.88);

  // Прозрачное морозное стекло: сквозь него чётко виден размытый интерфейс
  float alpha = grow * clamp(0.05 + ridge * 0.40 + edge * 0.14, 0.0, 0.56);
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
    img.onerror = () => resolve(null);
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
    if (name === 'data-closing' && newVal === 'true' && this._alive) {
      this._animateTo(0, 520);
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
  }

  _stop() {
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

    // Плавное 2.5-секундное промерзание стекла как на настоящем окне
    this._animateTo(1, 2500);
  }

  _animateTo(target, durationMs) {
    this._stop();
    const startVal = this._progress;
    const startTs = performance.now();
    const tick = (now) => {
      if (!this._alive) return;
      const t = Math.min(1, Math.max(0, (now - startTs) / durationMs));
      const eased = target > startVal ? 1 - Math.pow(1 - t, 2.4) : t * t * (3 - 2 * t);
      this._progress = startVal + (target - startVal) * eased;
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
