// The BIOBUZZ robot, drawn from its Onshape CAD as points. Drag to turn it; nothing moves on its own.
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
  let X = new Float32Array(N), Y = new Float32Array(N), Z = new Float32Array(N), P = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const o = i * 10;
    X[i] = +RAW.substr(o, 3) * U;
    Z[i] = +RAW.substr(o + 3, 3) * U;
    Y[i] = +RAW.substr(o + 6, 3) * U;
    P[i] = +RAW[o + 9];
  }

  // Centre the model on its median point, then size it by the 98th percentile radius so stray points do not shrink it.
  const median = (a) => { const s = Float32Array.from(a).sort(); return s[s.length >> 1]; };
  const cx = median(X), cy = median(Y), cz = median(Z);
  for (let i = 0; i < N; i++) { X[i] -= cx; Y[i] -= cy; Z[i] -= cz; }
  const sample = new Float32Array(Math.ceil(N / 4));
  for (let i = 0, k = 0; i < N; i += 4, k++) sample[k] = Math.hypot(X[i], Y[i], Z[i]);
  sample.sort();
  const R = sample[Math.floor(sample.length * 0.98)];

  // Sort by colour so each run of points sets its fill once.
  const order = Uint32Array.from({ length: N }, (_, i) => i).sort((a, b) => P[a] - P[b]);
  const pick = (A) => { const o = new Float32Array(N); for (let k = 0; k < N; k++) o[k] = A[order[k]]; return o; };
  X = pick(X); Y = pick(Y); Z = pick(Z);
  { const q = new Uint8Array(N); for (let k = 0; k < N; k++) q[k] = P[order[k]]; P = q; }

  const D = 3.2 * R;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const small = window.matchMedia('(max-width: 600px)').matches;

  function mount(cv) {
    const ctx = cv.getContext('2d');
    let W = 0, H = 0, S = 1, dpr = 1;
    let yaw = 0.7, pitch = 0.32, drag = false, lx = 0, ly = 0;

    const draw = () => {
      const ca = Math.cos(yaw), sa = Math.sin(yaw), cb = Math.cos(pitch), sb = Math.sin(pitch);
      const CX = W * 0.5, CY = H * 0.5, st = small ? 2 : 1;
      ctx.clearRect(0, 0, W, H);
      let cur = -1;
      for (let i = 0; i < N; i += st) {
        const x1 = X[i] * ca - Z[i] * sa, z1 = X[i] * sa + Z[i] * ca;
        const y1 = Y[i] * cb - z1 * sb, z2 = Y[i] * sb + z1 * cb;
        const k = D / (D + z2);
        if (P[i] !== cur) { cur = P[i]; ctx.fillStyle = COLS[cur]; }
        ctx.globalAlpha = clamp(0.9 - z2 / (D * 1.2), 0.25, 1);
        const sz = 1.6 * k;
        ctx.fillRect(CX + x1 * S * k - sz / 2, CY - y1 * S * k - sz / 2, sz, sz);
      }
      ctx.globalAlpha = 1;
    };

    const size = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = cv.clientWidth; H = cv.clientHeight;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      S = Math.min(W, H) * 0.44 / R;
      draw();
    };
    new ResizeObserver(size).observe(cv);

    cv.addEventListener('pointerdown', (e) => { drag = true; lx = e.clientX; ly = e.clientY; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener('pointermove', (e) => {
      if (!drag) return;
      yaw += (e.clientX - lx) * 0.008;
      pitch = clamp(pitch + (e.clientY - ly) * 0.005, -0.2, 0.9);
      lx = e.clientX; ly = e.clientY;
      draw();
    });
    const release = () => { drag = false; };
    cv.addEventListener('pointerup', release);
    cv.addEventListener('pointercancel', release);
  }

  canvases.forEach(mount);
})();
