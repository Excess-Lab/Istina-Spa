/*
  Пространственная 3D Canvas-анимация для вводного экрана «Намекнуть» (60 FPS).
  Вдохновлена мягкой объёмной физикой из референса (10 слайд.mp4):
  глянцевые 3D-объекты в палитре Истины плавно вплывают из-за границ фрейма
  с пружинной инерцией, мягким разлётом лепестков и лёгким 3D-параллаксом.
*/

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

// Плавный Apple-подобный spring-out с минимальным естественным перелётом
function easeOutBackSoft(t) {
  const x = clamp(t, 0, 1);
  const c1 = 1.15;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

function easeOutQuint(t) {
  const x = clamp(t, 0, 1);
  return 1 - Math.pow(1 - x, 5);
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function drawGlossyCapsule(ctx, w, h, palette) {
  const r = h / 2;
  ctx.save();

  // Мягкая объёмная тень
  ctx.shadowColor = 'rgba(68, 40, 34, 0.24)';
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 16;

  const grad = ctx.createLinearGradient(-w * 0.45, -h * 0.55, w * 0.45, h * 0.6);
  grad.addColorStop(0, palette[0]);
  grad.addColorStop(0.45, palette[1]);
  grad.addColorStop(1, palette[2]);

  drawRoundedRect(ctx, -w / 2, -h / 2, w, h, r);
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.shadowColor = 'transparent';

  // Внутренний мягкий рефлекс снизу
  const rimGrad = ctx.createLinearGradient(0, h * 0.1, 0, h * 0.52);
  rimGrad.addColorStop(0, 'rgba(255, 245, 238, 0)');
  rimGrad.addColorStop(1, 'rgba(255, 235, 222, 0.28)');
  drawRoundedRect(ctx, -w / 2 + 2, -h / 2 + 2, w - 4, h - 4, r - 2);
  ctx.fillStyle = rimGrad;
  ctx.fill();

  // Верхний глянцевый блик (как на 3D-фигурах из референса)
  const spec = ctx.createRadialGradient(-w * 0.18, -h * 0.26, 2, -w * 0.12, -h * 0.22, w * 0.42);
  spec.addColorStop(0, 'rgba(255, 252, 248, 0.72)');
  spec.addColorStop(0.5, 'rgba(255, 246, 238, 0.18)');
  spec.addColorStop(1, 'rgba(255, 246, 238, 0)');
  drawRoundedRect(ctx, -w / 2, -h / 2, w, h, r);
  ctx.fillStyle = spec;
  ctx.fill();

  ctx.restore();
}

function drawGiftCard3D(ctx, w, h) {
  ctx.save();
  ctx.shadowColor = 'rgba(65, 38, 32, 0.30)';
  ctx.shadowBlur = 34;
  ctx.shadowOffsetY = 18;

  const grad = ctx.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
  grad.addColorStop(0, '#7c554c');
  grad.addColorStop(0.52, '#51332e');
  grad.addColorStop(1, '#341e1b');

  drawRoundedRect(ctx, -w / 2, -h / 2, w, h, 26);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.shadowColor = 'transparent';

  // Глянцевое свечение по верхнему левому углу
  const shine = ctx.createRadialGradient(-w * 0.25, -h * 0.35, 6, -w * 0.15, -h * 0.2, w * 0.78);
  shine.addColorStop(0, 'rgba(255, 248, 242, 0.38)');
  shine.addColorStop(0.55, 'rgba(255, 242, 234, 0.08)');
  shine.addColorStop(1, 'rgba(255, 242, 234, 0)');
  drawRoundedRect(ctx, -w / 2, -h / 2, w, h, 26);
  ctx.fillStyle = shine;
  ctx.fill();

  // Тонкий внутренний светлый контур
  drawRoundedRect(ctx, -w / 2 + 1, -h / 2 + 1, w - 2, h - 2, 25);
  ctx.strokeStyle = 'rgba(255, 246, 240, 0.32)';
  ctx.lineWidth = 1.25;
  ctx.stroke();

  // Шёлковая лента по правому краю карточки
  const rib = ctx.createLinearGradient(w * 0.18, -h / 2, w * 0.32, h / 2);
  rib.addColorStop(0, 'rgba(248, 239, 232, 0.92)');
  rib.addColorStop(0.5, 'rgba(229, 212, 200, 0.82)');
  rib.addColorStop(1, 'rgba(248, 239, 232, 0.92)');
  ctx.save();
  drawRoundedRect(ctx, -w / 2, -h / 2, w, h, 26);
  ctx.clip();
  ctx.fillStyle = rib;
  ctx.fillRect(w * 0.22, -h / 2, 16, h);
  ctx.restore();

  // Типографика бренда внутри карточки
  ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
  ctx.font = '700 13px "Martian Grotesk", sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('истина', -w / 2 + 18, -h / 2 + 18);

  ctx.fillStyle = 'rgba(255, 245, 238, 0.68)';
  ctx.font = '400 9px "Martian Mono", monospace';
  ctx.textBaseline = 'bottom';
  ctx.fillText('подарочный ритуал', -w / 2 + 18, h / 2 - 16);

  ctx.restore();
}

function drawGiftBox3D(ctx, size) {
  ctx.save();
  ctx.shadowColor = 'rgba(72, 42, 36, 0.28)';
  ctx.shadowBlur = 32;
  ctx.shadowOffsetY = 16;

  const grad = ctx.createRadialGradient(-size * 0.22, -size * 0.24, 8, 0, 0, size * 0.78);
  grad.addColorStop(0, '#c9a394');
  grad.addColorStop(0.45, '#865c52');
  grad.addColorStop(1, '#4c2f2a');

  drawRoundedRect(ctx, -size / 2, -size / 2, size, size, 30);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.shadowColor = 'transparent';

  ctx.save();
  drawRoundedRect(ctx, -size / 2, -size / 2, size, size, 30);
  ctx.clip();

  // Крестовая шёлковая лента
  const ribV = ctx.createLinearGradient(-10, 0, 10, 0);
  ribV.addColorStop(0, '#dfd0c5');
  ribV.addColorStop(0.5, '#fffaf6');
  ribV.addColorStop(1, '#cbb7aa');
  ctx.fillStyle = ribV;
  ctx.fillRect(-10, -size / 2, 20, size);

  const ribH = ctx.createLinearGradient(0, -10, 0, 10);
  ribH.addColorStop(0, '#fffaf6');
  ribH.addColorStop(1, '#d8c7bc');
  ctx.fillStyle = ribH;
  ctx.fillRect(-size / 2, -10, size, 20);

  // Мягкий верхний блик
  const gloss = ctx.createLinearGradient(0, -size / 2, 0, 0);
  gloss.addColorStop(0, 'rgba(255, 255, 255, 0.36)');
  gloss.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = gloss;
  ctx.fillRect(-size / 2, -size / 2, size, size * 0.45);
  ctx.restore();

  ctx.restore();
}

function drawSphere3D(ctx, r, palette) {
  ctx.save();
  ctx.shadowColor = 'rgba(72, 44, 38, 0.22)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 12;

  const grad = ctx.createRadialGradient(-r * 0.32, -r * 0.34, r * 0.08, 0, 0, r);
  grad.addColorStop(0, palette[0]);
  grad.addColorStop(0.52, palette[1]);
  grad.addColorStop(1, palette[2]);

  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.shadowColor = 'transparent';

  // Глянцевый блик
  const spec = ctx.createRadialGradient(-r * 0.32, -r * 0.35, 1, -r * 0.32, -r * 0.35, r * 0.46);
  spec.addColorStop(0, 'rgba(255, 253, 250, 0.82)');
  spec.addColorStop(1, 'rgba(255, 253, 250, 0)');
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = spec;
  ctx.fill();

  ctx.restore();
}

export function mountHintSpatialCanvas(canvas) {
  if (!canvas) return () => {};
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};

  let rafId = 0;
  let width = 380;
  let height = 320;
  let pointerX = 0;
  let pointerY = 0;
  let smoothX = 0;
  let smoothY = 0;
  const startTime = performance.now();

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    width = Math.max(260, rect.width || 380);
    height = Math.max(240, rect.height || 320);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  resize();

  const onPointerMove = (e) => {
    const rect = canvas.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    pointerX = clamp(((clientX - rect.left) / (rect.width || 1) - 0.5) * 2, -1, 1);
    pointerY = clamp(((clientY - rect.top) / (rect.height || 1) - 0.5) * 2, -1, 1);
  };

  window.addEventListener('resize', resize);
  window.addEventListener('pointermove', onPointerMove, { passive: true });

  // Сцена: 6 крупных объёмных 3D-объектов в разных слоях глубины (z: 0.4 .. 1.3)
  const objects = [
    {
      kind: 'sphere',
      z: 0.45,
      blur: 2.2,
      delay: 140,
      dur: 1250,
      fromX: -0.25,
      fromY: -0.25,
      toX: 0.22,
      toY: 0.2,
      fromRot: -0.5,
      toRot: -0.1,
      r: 34,
      palette: ['#fff9f4', '#e8d7cb', '#c2a797'],
    },
    {
      kind: 'capsule',
      z: 0.72,
      blur: 0.6,
      delay: 90,
      dur: 1180,
      fromX: -0.35,
      fromY: 0.15,
      toX: 0.04,
      toY: 0.34,
      fromRot: -0.55,
      toRot: -0.22,
      w: 132,
      h: 72,
      palette: ['#ffffff', '#efe5dd', '#cfbcae'],
    },
    {
      kind: 'card',
      z: 1.0,
      blur: 0,
      delay: 40,
      dur: 1120,
      fromX: 0.5,
      fromY: 1.28,
      toX: 0.47,
      toY: 0.49,
      fromRot: -0.28,
      toRot: -0.07,
      w: 196,
      h: 120,
    },
    {
      kind: 'box',
      z: 1.18,
      blur: 0,
      delay: 110,
      dur: 1200,
      fromX: 1.38,
      fromY: 0.08,
      toX: 0.94,
      toY: 0.32,
      fromRot: 0.52,
      toRot: 0.2,
      size: 116,
    },
    {
      kind: 'capsule',
      z: 1.24,
      blur: 0,
      delay: 150,
      dur: 1220,
      fromX: 1.32,
      fromY: 1.16,
      toX: 0.86,
      toY: 0.78,
      fromRot: -0.45,
      toRot: -0.18,
      w: 116,
      h: 64,
      palette: ['#f8e7dc', '#cc9f8c', '#7a5147'],
    },
    {
      kind: 'sphere',
      z: 1.32,
      blur: 0,
      delay: 130,
      dur: 1200,
      fromX: -0.22,
      fromY: 1.2,
      toX: 0.14,
      toY: 0.77,
      fromRot: 0.3,
      toRot: 0.08,
      r: 44,
      palette: ['#a78277', '#67463f', '#38221d'],
    },
  ];

  // Одноразовый мягкий разлёт частиц/лепестков (как в референсе 10 слайд.mp4)
  const petals = Array.from({ length: 18 }, (_, i) => {
    const angle = (i / 18) * Math.PI * 2 + (i % 3) * 0.22;
    const dist = 0.24 + (i % 5) * 0.075;
    return {
      angle,
      dist,
      delay: 180 + (i % 6) * 45,
      dur: 1350 + (i % 4) * 180,
      size: 5 + (i % 4) * 2.6,
      rotSpeed: (i % 2 === 0 ? 1 : -1) * (1.2 + (i % 3) * 0.5),
      color: i % 3 === 0 ? '#d8baa8' : i % 3 === 1 ? '#8a5f55' : '#efe3da',
      z: 0.55 + (i % 4) * 0.22,
    };
  });

  const renderFrame = (now) => {
    const elapsed = now - startTime;
    smoothX += (pointerX - smoothX) * 0.06;
    smoothY += (pointerY - smoothY) * 0.06;

    ctx.clearRect(0, 0, width, height);

    // Мягкое тёплое объёмное свечение в центре
    const glowProgress = easeOutQuint(elapsed / 950);
    const glow = ctx.createRadialGradient(
      width * 0.5 + smoothX * 10,
      height * 0.5 + smoothY * 8,
      10,
      width * 0.5,
      height * 0.5,
      Math.max(width, height) * 0.48 * (0.65 + 0.35 * glowProgress),
    );
    glow.addColorStop(0, `rgba(148, 102, 88, ${0.2 * glowProgress})`);
    glow.addColorStop(0.48, `rgba(218, 190, 174, ${0.12 * glowProgress})`);
    glow.addColorStop(1, 'rgba(249, 249, 249, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);

    // Лёгкий разлёт лепестков один раз при входе
    for (const p of petals) {
      const t = clamp((elapsed - p.delay) / p.dur, 0, 1);
      if (t <= 0) continue;
      const move = easeOutQuint(t);
      const px =
        width * 0.5 +
        Math.cos(p.angle) * width * p.dist * move +
        smoothX * 14 * p.z;
      const py =
        height * 0.5 +
        Math.sin(p.angle) * height * p.dist * move +
        smoothY * 10 * p.z;
      const alpha = t < 0.25 ? (t / 0.25) * 0.8 : 0.8 * (1 - (t - 0.25) * 0.52);

      ctx.save();
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.translate(px, py);
      ctx.rotate(p.angle + p.rotSpeed * move);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.ellipse(0, 0, p.size, p.size * 0.52, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 3D-объекты: одноразовый плавный въезд + лёгкое 3D-дыхание/параллакс
    for (const obj of objects) {
      const rawT = clamp((elapsed - obj.delay) / obj.dur, 0, 1);
      const eased = easeOutBackSoft(rawT);
      const opacity = clamp(rawT * 2.4, 0, 1);

      const x = (obj.fromX + (obj.toX - obj.fromX) * eased) * width + smoothX * 18 * obj.z;
      const y = (obj.fromY + (obj.toY - obj.fromY) * eased) * height + smoothY * 14 * obj.z;
      const rot = obj.fromRot + (obj.toRot - obj.fromRot) * eased + smoothX * 0.05 * obj.z;
      const scale = 0.72 + 0.28 * eased;

      ctx.save();
      ctx.globalAlpha = opacity;
      if (obj.blur > 0) {
        ctx.filter = `blur(${obj.blur}px)`;
      }
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.scale(scale, scale);

      if (obj.kind === 'capsule') {
        drawGlossyCapsule(ctx, obj.w, obj.h, obj.palette);
      } else if (obj.kind === 'card') {
        drawGiftCard3D(ctx, obj.w, obj.h);
      } else if (obj.kind === 'box') {
        drawGiftBox3D(ctx, obj.size);
      } else if (obj.kind === 'sphere') {
        drawSphere3D(ctx, obj.r, obj.palette);
      }
      ctx.restore();
    }

    rafId = requestAnimationFrame(renderFrame);
  };

  rafId = requestAnimationFrame(renderFrame);

  return () => {
    cancelAnimationFrame(rafId);
    window.removeEventListener('resize', resize);
    window.removeEventListener('pointermove', onPointerMove);
  };
}
