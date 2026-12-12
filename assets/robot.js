// The BIOBUZZ robot, drawn from its Onshape CAD as points: framed on its own bounding box,
// painted back to front in depth buckets so nearer points sit over farther ones,
// and turned by dragging or by a slow idle.
(() => {
  const RAW = window.ROBOT_POINTS;
  const canvases = [...document.querySelectorAll('canvas[data-robot]')];
  if (!RAW || !canvases.length) return;

  // Point colours come from the theme's tokens, so the drawing matches the page.
  const css = getComputedStyle(document.documentElement);
  const token = (name) => css.getPropertyValue(name).trim();
  const COLS = [token('--color-ink'), token('--color-ink-2'), token('--color-muted'), token('--color-rule-2')];

  // Each record is 10 characters: x, z and y as three digits (0-999) each, then the part colour.
  const U = 30.2 / 999;
  const N = Math.floor(RAW.length / 10);
  const X = new Float32Array(N), Y = new Float32Array(N), Z = new Float32Array(N), P = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const o = i * 10;
    X[i] = +RAW.substr(o, 3) * U;
    Z[i] = +RAW.substr(o + 3, 3) * U;
    Y[i] = +RAW.substr(o + 6, 3) * U;
    P[i] = +RAW[o + 9];
  }

  // A CAD assembly carries parts that never touch the robot: a stray bracket, an outside face, a fastener.
  // Drawn as points they read as specks flying around it, so keep the largest connected body and drop the rest.
  const CELL = 0.5, FLOOR = 4;
  const cellOf = (v) => Math.floor(v / CELL);
  const keyOf = (i) => cellOf(X[i]) + ',' + cellOf(Y[i]) + ',' + cellOf(Z[i]);

  const inside = new Map();
  for (let i = 0; i < N; i++) {
    const k = keyOf(i);
    inside.set(k, (inside.get(k) || 0) + 1);
  }
  for (const [k, n] of inside) if (n < FLOOR) inside.delete(k);

  // Flood fill from one cell to the next, six neighbours at a time, and keep the largest group.
  const seen = new Set();
  let best = null;
  for (const from of inside.keys()) {
    if (seen.has(from)) continue;
    const group = [from];
    seen.add(from);
    for (let at = 0; at < group.length; at++) {
      const [a, b, c] = group[at].split(',').map(Number);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
        if (!dx && !dy && !dz) continue;
        const nk = (a + dx) + ',' + (b + dy) + ',' + (c + dz);
        if (inside.has(nk) && !seen.has(nk)) { seen.add(nk); group.push(nk); }
      }
    }
    if (!best || group.length > best.length) best = group;
  }
  const body = new Set(best);

  const keep = [];
  for (let i = 0; i < N; i++) if (body.has(keyOf(i))) keep.push(i);
  const M = keep.length;
  const KX = new Float32Array(M), KY = new Float32Array(M), KZ = new Float32Array(M), KP = new Uint8Array(M);
  for (let j = 0; j < M; j++) {
    const i = keep[j];
    KX[j] = X[i]; KY[j] = Y[i]; KZ[j] = Z[i]; KP[j] = P[i];
  }

  // Centre on the median point, then frame on the radius most of the robot sits inside.
  // A CAD assembly carries thin, far-off fragments, and framing on its bounding box would shrink the robot to fit them.
  const pct = (a, p) => { const s = Float32Array.from(a).sort(); return s[Math.floor((s.length - 1) * p)]; };
  const cx = pct(KX, 0.5), cy = pct(KY, 0.5), cz = pct(KZ, 0.5);
  for (let j = 0; j < M; j++) { KX[j] -= cx; KY[j] -= cy; KZ[j] -= cz; }
  const radial = new Float32Array(M);
  for (let j = 0; j < M; j++) radial[j] = Math.hypot(KX[j], KY[j], KZ[j]);
  const R = pct(radial, 0.94) * 1.02;

  const FOCAL = 3.4 * R;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const small = matchMedia('(max-width: 600px)').matches;
  const BUCKETS = 40;

  function mount(cv) {
    const ctx = cv.getContext('2d');
    let W = 0, H = 0, S = 1;
    let yaw = 0.62, pitch = 0.24, vy = 0, vp = 0;
    let drag = false, lx = 0, ly = 0, lastIn = 0, running = false, on = false, last = 0;

    const sx = new Float32Array(M), sy = new Float32Array(M), scale = new Float32Array(M);
    const bin = new Uint8Array(M);
    const counts = new Uint32Array(BUCKETS + 1);
    const slots = new Uint32Array(M);

    const draw = () => {
      const ca = Math.cos(yaw), sa = Math.sin(yaw), cb = Math.cos(pitch), sb = Math.sin(pitch);
      const CX = W * 0.5, CY = H * 0.5, step = small ? 2 : 1;

      // Project once into screen space, then bucket every point by its depth.
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < M; i++) {
        const x1 = KX[i] * ca - KZ[i] * sa, z1 = KX[i] * sa + KZ[i] * ca;
        const y1 = KY[i] * cb - z1 * sb;
        const z2 = KY[i] * sb + z1 * cb;
        const s = FOCAL / (FOCAL + z2);
        sx[i] = CX + x1 * S * s;
        sy[i] = CY - y1 * S * s;
        scale[i] = s;
        bin[i] = z2;
        if (z2 < lo) lo = z2;
        if (z2 > hi) hi = z2;
      }
      const span = (hi - lo) || 1;
      counts.fill(0);
      for (let i = 0; i < M; i++) {
        bin[i] = Math.min(BUCKETS - 1, ((bin[i] - lo) / span * BUCKETS) | 0);
        counts[bin[i]]++;
      }
      // Running offsets, then place each point in its bucket: far buckets first, so they paint first.
      let at = 0;
      for (let b = 0; b < BUCKETS; b++) { const c = counts[b]; counts[b] = at; at += c; }
      for (let i = 0; i < M; i++) slots[counts[bin[i]]++] = i;

      ctx.clearRect(0, 0, W, H);
      let cur = -1;
      for (let b = BUCKETS - 1; b >= 0; b--) {
        const from = b ? counts[b - 1] : 0, to = counts[b];
        const near = b / BUCKETS;
        ctx.globalAlpha = 0.22 + near * 0.62;
        for (let k = from; k < to; k += step) {
          const i = slots[k];
          if (KP[i] !== cur) { cur = KP[i]; ctx.fillStyle = COLS[cur]; }
          const size = (near > 0.5 ? 1.9 : 1.3) * scale[i];
          ctx.fillRect(sx[i] - size / 2, sy[i] - size / 2, size, size);
        }
      }
      ctx.globalAlpha = 1;
    };

    const size = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = cv.clientWidth; H = cv.clientHeight;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      S = Math.min(W, H) * 0.46 / R;
      draw();
    };
    new ResizeObserver(size).observe(cv);

    const loop = (now) => {
      if (!on || document.hidden) { running = false; return; }
      const dt = Math.min(60, now - (last || now)); last = now;
      const idle = !drag && now - lastIn > 1400 && !reduce;
      if (idle) yaw += dt / 1000 * 0.14;
      if (vy || vp) {
        yaw += vy;
        pitch = clamp(pitch + vp, -0.15, 0.75);
        vy *= 0.92; vp *= 0.88;
      }
      if (idle || vy || vp) draw();
      requestAnimationFrame(loop);
    };
    new IntersectionObserver((es) => {
      for (const e of es) on = e.isIntersecting;
      if (on && !running) { running = true; last = 0; requestAnimationFrame(loop); }
    }).observe(cv);

    cv.addEventListener('pointerdown', (e) => {
      drag = true; lx = e.clientX; ly = e.clientY;
      cv.setPointerCapture(e.pointerId); lastIn = performance.now();
    });
    cv.addEventListener('pointermove', (e) => {
      if (!drag) return;
      vy = (e.clientX - lx) * 0.006;
      vp = (e.clientY - ly) * 0.004;
      yaw += vy;
      pitch = clamp(pitch + vp, -0.15, 0.75);
      lx = e.clientX; ly = e.clientY; lastIn = performance.now();
      draw();
    });
    const release = () => { drag = false; lastIn = performance.now(); };
    cv.addEventListener('pointerup', release);
    cv.addEventListener('pointercancel', release);
  }

  canvases.forEach(mount);
})();
