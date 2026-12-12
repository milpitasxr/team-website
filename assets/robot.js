// The BIOBUZZ robot, rebuilt as solid geometry from its Onshape CAD point cloud.
// The sampled points form a hollow shell with holes, so they are voxelised, the
// shell is closed, its interior is flood-filled solid, and the exposed faces are
// drawn as shaded polygons. Drag to turn it; at rest it sways gently.
(() => {
  const RAW = window.ROBOT_POINTS;
  const canvases = [...document.querySelectorAll('canvas[data-robot]')];
  if (!RAW || !canvases.length) return;

  const css = getComputedStyle(document.documentElement);
  const token = (n) => css.getPropertyValue(n).trim();
  const COLS = [token('--color-ink'), token('--color-ink-2'), token('--color-muted'), token('--color-rule-2')];
  // Dark-mode tweak happens via tokens; nothing else needed here.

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

  // Voxelise at 0.5 units and keep the largest connected body: a CAD assembly
  // carries stray parts that never touch the robot.
  const CELL = 0.5, FLOOR = 4;
  const cellOf = (v) => Math.floor(v / CELL);
  const keyOf = (i) => cellOf(X[i]) + ',' + cellOf(Y[i]) + ',' + cellOf(Z[i]);
  const inside = new Map();
  for (let i = 0; i < N; i++) { const k = keyOf(i); inside.set(k, (inside.get(k) || 0) + 1); }
  for (const [k, n] of inside) if (n < FLOOR) inside.delete(k);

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
  const cells = [...best].map((k) => k.split(',').map(Number));

  // Dominant part colour per cell.
  const cellCol = new Map();
  for (let i = 0; i < N; i++) {
    const k = keyOf(i);
    if (!body.has(k)) continue;
    if (!cellCol.has(k)) cellCol.set(k, [0, 0, 0, 0]);
    cellCol.get(k)[P[i]]++;
  }
  const domCol = (k) => { const a = cellCol.get(k); if (!a) return 0; let m = 0; for (let c = 1; c < 4; c++) if (a[c] > a[m]) m = c; return m; };

  // --- Make it solid -------------------------------------------------------
  // Grid over the body with a two-cell margin, close small holes in the shell
  // (dilate, then erode), then flood-fill the exterior: every empty cell the
  // flood cannot reach is interior and becomes solid. Without this the shell
  // shows its inside through every gap, which reads as broken specks.
  let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const c of cells) for (let a = 0; a < 3; a++) { if (c[a] < mn[a]) mn[a] = c[a]; if (c[a] > mx[a]) mx[a] = c[a]; }
  const PAD = 2;
  const lo = mn.map((v) => v - PAD);
  const dim = mn.map((v, a) => mx[a] - v + 1 + PAD * 2);
  const [DX, DY, DZ] = dim;
  const at = (x, y, z) => (x * DY + y) * DZ + z;
  const inGrid = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < DX && y < DY && z < DZ;
  let occ = new Uint8Array(DX * DY * DZ);
  for (const [a, b, c] of cells) occ[at(a - lo[0], b - lo[1], c - lo[2])] = 1;

  const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  // Close small holes in the shell: dilate one step, then pull back any
  // dilated-only cell that is barely supported, keeping the original shell.
  const orig = occ;
  const dil = new Uint8Array(occ);
  for (let x = 0; x < DX; x++) for (let y = 0; y < DY; y++) for (let z = 0; z < DZ; z++) {
    if (!orig[at(x, y, z)]) continue;
    for (const [dx, dy, dz] of DIRS) { const nx = x + dx, ny = y + dy, nz = z + dz; if (inGrid(nx, ny, nz)) dil[at(nx, ny, nz)] = 1; }
  }
  occ = new Uint8Array(dil);
  for (let x = 1; x < DX - 1; x++) for (let y = 1; y < DY - 1; y++) for (let z = 1; z < DZ - 1; z++) {
    const i = at(x, y, z);
    if (!occ[i] || orig[i]) continue;
    let n = 0;
    for (const [dx, dy, dz] of DIRS) if (dil[at(x + dx, y + dy, z + dz)]) n++;
    if (n < 4) occ[i] = 0;
  }
  // Flood the exterior through empty cells.
  const exterior = new Uint8Array(DX * DY * DZ);
  {
    const stack = [0];
    exterior[0] = 1;
    while (stack.length) {
      const i = stack.pop();
      const z = i % DZ, y = Math.floor(i / DZ) % DY, x = Math.floor(i / (DY * DZ));
      for (const [dx, dy, dz] of DIRS) {
        const nx = x + dx, ny = y + dy, nz = z + dz;
        if (!inGrid(nx, ny, nz)) continue;
        const ni = at(nx, ny, nz);
        if (exterior[ni] || occ[ni]) continue;
        exterior[ni] = 1;
        stack.push(ni);
      }
    }
  }
  const solid = new Uint8Array(DX * DY * DZ);
  const solidCells = [];
  for (let x = 0; x < DX; x++) for (let y = 0; y < DY; y++) for (let z = 0; z < DZ; z++) {
    const i = at(x, y, z);
    if (occ[i] || !exterior[i]) {
      solid[i] = 1;
      solidCells.push([x + lo[0], y + lo[1], z + lo[2]]);
    }
  }

  // Centre on the middle of the solid's extremes.
  const midC = mn.map((v, a) => ((mn[a] + mx[a]) / 2 + 0.5) * CELL);
  const [cx, cy, cz] = midC;

  // Exposed faces only, each with its true outward normal (the direction of the
  // missing neighbour), so shading and back-face culling never depend on winding.
  const FACES = [
    { d: [1, 0, 0], v: [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]] },
    { d: [-1, 0, 0], v: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] },
    { d: [0, 1, 0], v: [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]] },
    { d: [0, -1, 0], v: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
    { d: [0, 0, 1], v: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
    { d: [0, 0, -1], v: [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]] },
  ];
  const quadCol = (a, b, c) => {
    const k = a + ',' + b + ',' + c;
    if (cellCol.has(k)) return domCol(k);
    for (const [dx, dy, dz] of DIRS) { const nk = (a + dx) + ',' + (b + dy) + ',' + (c + dz); if (cellCol.has(nk)) return domCol(nk); }
    return 0;
  };
  const tris = [];
  for (const [a, b, c] of solidCells) {
    const lx = a - lo[0], ly = b - lo[1], lz = c - lo[2];
    for (const f of FACES) {
      const nx = lx + f.d[0], ny = ly + f.d[1], nz = lz + f.d[2];
      if (inGrid(nx, ny, nz) && solid[at(nx, ny, nz)]) continue;
      const v = f.v.map(([ox, oy, oz]) => [(a + ox) * CELL - cx, (b + oy) * CELL - cy, (c + oz) * CELL - cz]);
      tris.push({ v, n: f.d, col: quadCol(a, b, c) });
    }
  }

  const clamp = (v, lo2, hi2) => Math.max(lo2, Math.min(hi2, v));
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const LIGHT = [-0.4, 0.72, 0.58];
  const LL = Math.hypot(...LIGHT);
  const BASE_YAW = 1.45;

  function mount(cv) {
    const ctx = cv.getContext('2d');
    let W = 0, H = 0;
    let yaw = BASE_YAW, pitch = 0.22, vy = 0, vp = 0;
    let drag = false, lx = 0, ly = 0, lastIn = 0, running = false, on = false, lastDraw = 0;
    let idleBase = null, idleT0 = 0;

    const draw = (now) => {
      if (now - lastDraw < 33) return;
      lastDraw = now;
      const ca = Math.cos(yaw), sa = Math.sin(yaw), cb = Math.cos(pitch), sb = Math.sin(pitch);
      const rotP = (p) => {
        const x1 = p[0] * ca - p[2] * sa, z1 = p[0] * sa + p[2] * ca;
        return [x1, p[1] * cb - z1 * sb, p[1] * sb + z1 * cb];
      };
      const rotN = rotP;

      const items = [];
      let mnx = Infinity, mxx = -Infinity, mny = Infinity, mxy = -Infinity;
      for (const t of tris) {
        const n = rotN(t.n);
        if (n[2] <= 0) continue; // facing away from the viewer
        const q = t.v.map(rotP);
        for (const p of q) {
          if (p[0] < mnx) mnx = p[0]; if (p[0] > mxx) mxx = p[0];
          if (p[1] < mny) mny = p[1]; if (p[1] > mxy) mxy = p[1];
        }
        const cen = (q[0][2] + q[1][2] + q[2][2] + q[3][2]) / 4;
        const light = clamp((n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]) / LL, 0, 1);
        items.push({ q, cen, light, col: t.col });
      }
      if (!items.length) return;
      const pad = 0.92;
      const fit = Math.min(W * pad / ((mxx - mnx) || 1), H * pad / ((mxy - mny) || 1));
      const OX = W / 2 - ((mnx + mxx) / 2) * fit;
      const OY = H / 2 + ((mny + mxy) / 2) * fit;
      items.sort((a, b) => a.cen - b.cen); // far (small z) first; larger z is nearer

      ctx.clearRect(0, 0, W, H);
      // Smooth the flat shading locally so coplanar cells read as one face:
      // quantise each light to a few steps, then ease every face toward its
      // bucket's mean — neighbours in the same bucket converge, a panel stays
      // flat-toned, but genuinely different orientations stay apart.
      const bucketSum = new Map(), bucketN = new Map();
      for (const it of items) {
        const b = Math.round(it.light * 5);
        bucketSum.set(b, (bucketSum.get(b) || 0) + it.light);
        bucketN.set(b, (bucketN.get(b) || 0) + 1);
      }
      for (const it of items) {
        const b = Math.round(it.light * 5);
        it.displayLight = it.light * 0.55 + (bucketSum.get(b) / bucketN.get(b)) * 0.45;
      }
      ctx.lineWidth = Math.max(1, fit * CELL * 0.1);
      for (const it of items) {
        // One ink family for every part; depth and form come from the light.
        // Near-opaque so overlapping edge faces cannot ghost through each other.
        ctx.globalAlpha = 0.86 + it.displayLight * 0.14;
        ctx.fillStyle = COLS[it.col];
        ctx.strokeStyle = COLS[it.col];
        ctx.beginPath();
        it.q.forEach((p, j) => {
          const x = OX + p[0] * fit, y = OY - p[1] * fit;
          if (j === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        });
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    };

    const size = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = cv.clientWidth; H = cv.clientHeight;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      lastDraw = 0;
      draw(performance.now());
    };
    new ResizeObserver(size).observe(cv);

    const loop = (now) => {
      if (!on || document.hidden) { running = false; return; }
      const idle = !drag && now - lastIn > 2500 && !reduce;
      if (idle) {
        if (idleBase === null) { idleBase = yaw; idleT0 = now; }
        yaw = idleBase + Math.sin((now - idleT0) * 0.00045) * 0.45;
        draw(now);
      } else {
        idleBase = null;
        if (vy || vp) {
          yaw += vy;
          pitch = clamp(pitch + vp, -0.15, 0.75);
          vy *= 0.92; vp *= 0.88;
          draw(now);
        }
      }
      requestAnimationFrame(loop);
    };
    new IntersectionObserver((es) => {
      for (const e of es) on = e.isIntersecting;
      if (on && !running) { running = true; requestAnimationFrame(loop); }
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
      draw(performance.now());
    });
    const release = () => { drag = false; lastIn = performance.now(); };
    cv.addEventListener('pointerup', release);
    cv.addEventListener('pointercancel', release);
  }

  canvases.forEach(mount);
})();
