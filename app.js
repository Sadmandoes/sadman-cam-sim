/* Sadman Cam Sim — an in-browser camera simulator.
 * The scene is drawn procedurally with real optics:
 *   image size  = object size × focal length / distance (36 mm full-frame sensor)
 *   defocus     = thin-lens circle of confusion
 *   brightness  = scene EV vs. camera EV (aperture, shutter, ISO)
 */
(() => {
  'use strict';

  // ---------- constants ----------
  const W = 1080, H = 720, P = 128;            // output size + padding used for edge-safe blur
  const PW = W + 2 * P, PH = H + 2 * P;
  const PXMM = W / 36;                         // pixels per mm on a 36 mm wide sensor
  const CAM_H = 1.45;                          // camera height above ground (m)
  const DOG_SPEED = 5.5;                       // m/s
  const DOG_Z = 1.6;                           // dog runs this far behind the subject (m)
  const MAX_SIGMA = 40;

  const APERTURES = [1.4, 1.6, 1.8, 2, 2.2, 2.5, 2.8, 3.2, 3.5, 4, 4.5, 5, 5.6, 6.3, 7.1, 8, 9, 10, 11, 13, 14, 16, 18, 20, 22];
  const SHUTTER_DEN = [4000, 3200, 2500, 2000, 1600, 1250, 1000, 800, 640, 500, 400, 320, 250, 200, 160, 125, 100, 80, 60, 50, 40, 30, 25, 20, 15, 13, 10, 8, 6, 5, 4, 3, 2.5, 2, 1.6, 1.3];
  const SHUTTERS = SHUTTER_DEN.map(d => 1 / d).concat([1, 1.3, 1.6, 2, 2.5, 3.2, 4]);
  const ISOS = [100, 200, 400, 800, 1600, 3200, 6400, 12800];

  const LIGHTS = [
    { name: 'Bright sun', ev: 15, skyTop: '#2f7fd6', skyBot: '#bfe0f7', tint: [1, 1, 1], sun: true, shadow: 0.32, clouds: 4, cloudCol: '#ffffff', haze: '#cfe3ef' },
    { name: 'Hazy sun', ev: 14, skyTop: '#5d93c9', skyBot: '#dde7ee', tint: [1, 0.99, 0.97], sun: true, shadow: 0.2, clouds: 8, cloudCol: '#f4f6f8', haze: '#d9e3ea' },
    { name: 'Cloudy', ev: 13, skyTop: '#8ea3b6', skyBot: '#d3dade', tint: [0.94, 0.95, 0.98], shadow: 0.08, clouds: 16, cloudCol: '#e6e9ec', haze: '#c9d2d8' },
    { name: 'Heavy overcast', ev: 12, skyTop: '#7b848c', skyBot: '#b4bbc0', tint: [0.86, 0.88, 0.9], shadow: 0.04, clouds: 24, cloudCol: '#a9b0b6', haze: '#aab2b8' },
    { name: 'Golden hour', ev: 11, skyTop: '#5a6fb0', skyBot: '#ffc27a', tint: [1.08, 0.9, 0.7], sun: true, sunLow: true, shadow: 0.3, clouds: 6, cloudCol: '#ffd2a0', haze: '#f0c49a' },
    { name: 'Dusk', ev: 8, skyTop: '#1d2550', skyBot: '#c07a8a', tint: [0.62, 0.6, 0.78], shadow: 0, clouds: 4, cloudCol: '#8a6a86', lamps: true, haze: '#6e5d7d' },
    { name: 'Night', ev: 5, skyTop: '#05070f', skyBot: '#1a2440', tint: [0.34, 0.38, 0.55], shadow: 0, clouds: 3, cloudCol: '#2a3148', lamps: true, stars: true, haze: '#1f2740' },
  ];

  const TIPS = {
    light: ['Lighting', 'Light is the raw material of every photo. Bright sun lets you use a fast shutter, a small aperture and a low ISO all at once. As the light fades, something has to give: open the aperture, slow the shutter, or raise the ISO.'],
    dist: ['Distance', 'How far you stand from the girl with the balloon. Moving closer makes her bigger and blurs the background more. Step back and zoom in to keep her the same size, and watch the background grow and soften.'],
    focal: ['Focal length', 'Wide (18 mm) shows lots of the scene and keeps more of it sharp. Telephoto (200 mm) magnifies, flattens perspective and makes depth of field shallow. Long lenses also magnify every wobble of your hands.'],
    P: ['Program mode', 'The camera picks both aperture and shutter speed. You still choose the ISO, and you can brighten or darken its choice with exposure compensation.'],
    A: ['Aperture priority', 'You choose the f-stop to control depth of field, and the camera finds a matching shutter speed. A favourite for portraits and landscapes.'],
    S: ['Shutter priority', 'You choose the shutter speed to freeze or blur motion, and the camera finds the aperture. If it runs out of aperture, the value blinks: the photo will be too bright or too dark.'],
    M: ['Manual mode', 'You set everything. Use the light meter at the top: when the pointer sits on 0, the exposure is standard. Left is darker, right is brighter.'],
    iso: ['ISO', 'How much the sensor signal is amplified. Each doubling buys you one stop, so you can use a faster shutter or a smaller aperture. The price is noise (grain), strongest in the shadows. Use the lowest ISO the light allows.'],
    ap: ['Aperture', 'The opening inside the lens, in f-stops. Small numbers like f/1.4 are a wide opening: lots of light and a blurry background. Big numbers like f/22 are a tiny opening: less light and much more of the scene in focus.'],
    sh: ['Shutter speed', 'How long the sensor collects light. Fast speeds such as 1/1000 freeze the running dog. Slow speeds let in more light but turn motion into streaks, and slower than about 1/focal-length your hands blur the whole frame.'],
    ec: ['Exposure compensation', 'In P, A and S the meter aims for an average brightness. Dial plus to brighten or minus to darken what the camera chooses. Each step is a third of a stop.'],
    tripod: ['Tripod', 'Holds the camera perfectly still, so slow shutter speeds no longer blur the whole frame. It cannot stop the dog from moving: only a faster shutter does that.'],
    shutter: ['Shutter button', 'Take the photo (or press Space). Motion blur, camera shake and noise only appear in the finished picture, just as on a real camera.'],
    meter: ['Light meter', 'Shows how bright the photo will be compared with a standard exposure, in stops. Each small mark is a third of a stop. A blinking pointer means you are off the scale.'],
  };

  const CHALLENGES = [
    { id: 'manual', title: 'Nail it in Manual', desc: 'Shoot in M mode with the meter within ⅓ stop of 0.' },
    { id: 'freeze', title: 'Freeze the dog', desc: 'Catch the dog in frame with no visible motion blur.' },
    { id: 'pan', title: 'Show the speed', desc: 'Catch the dog as a long streak while everything else stays sharp.' },
    { id: 'bokeh', title: 'Melt the background', desc: 'Keep her sharp and turn the trees into a soft blur.' },
    { id: 'sharp', title: 'Everything in focus', desc: 'Get her and the distant trees both sharp.' },
    { id: 'night', title: 'Clean night shot', desc: 'At Night, a well-exposed photo at ISO 400 or lower with no shake.' },
  ];

  // ---------- helpers ----------
  const $ = id => document.getElementById(id);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const makeCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  function rng(seed) {
    return function () {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  const hexCache = {};
  function hex(h) {
    if (hexCache[h]) return hexCache[h];
    const n = parseInt(h.slice(1), 16);
    return (hexCache[h] = [(n >> 16) & 255, (n >> 8) & 255, n & 255]);
  }
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  function shutterLabel(t) {
    if (t >= 1) return `${t}"`;
    const d = 1 / t;
    return '1/' + (d < 3 ? Math.round(d * 10) / 10 : Math.round(d));
  }
  const fmtM = m => (m >= 30 ? Math.round(m) : m.toFixed(1)) + ' m';

  const FILTER_OK = (() => {
    if (/[?&]nofilter\b/.test(location.search)) return false;   // test the fallback blur (older Safari)
    const c = makeCanvas(4, 4).getContext('2d');
    if (!('filter' in c)) return false;
    c.filter = 'blur(2px)';
    return c.filter === 'blur(2px)';
  })();

  // ---------- world (fixed, seeded) ----------
  const WORLD = (() => {
    const r = rng(20240611);
    const trees = [];
    for (let X = -260; X < 260; X += 3 + r() * 5) trees.push({ X, z: 44 + r() * 14, h: 7 + r() * 9, r: 2.2 + r() * 2.2, tone: r() });
    const tufts = [];
    for (let i = 0; i < 2600; i++) {
      const z = -25 + 330 * Math.pow(r(), 1.7);
      const spread = 3 + (z + 25) * 0.6;
      const fr = r();
      tufts.push({ X: (r() * 2 - 1) * spread, z, h: 0.07 + r() * 0.17, lean: (r() - 0.5) * 0.1, tone: r(),
        flower: fr < 0.1 ? '#f4f1e8' : fr < 0.15 ? '#c98bd8' : fr < 0.2 ? '#f2c94c' : null });
    }
    const clouds = [];
    for (let i = 0; i < 24; i++) clouds.push({ ax: (r() * 2 - 1) * 1.3, ay: 0.04 + Math.pow(r(), 1.5) * 0.45, w: 0.06 + r() * 0.16, puffs: Array.from({ length: 6 }, () => [r() * 2 - 1, r(), 0.4 + r() * 0.5]) });
    const stars = [];
    for (let i = 0; i < 260; i++) stars.push({ ax: (r() * 2 - 1) * 1.5, ay: 0.02 + r() * 0.9, b: r() });
    const clumps = [
      { X: -0.62, d: 1.0, h: 1.12, seed: 11 }, { X: 0.72, d: 1.15, h: 1.18, seed: 22 },
      { X: -0.98, d: 1.4, h: 1.02, seed: 33 }, { X: 1.02, d: 1.28, h: 1.08, seed: 44 },
    ];
    return { trees, tufts, clouds, stars, clumps };
  })();

  // ---------- state ----------
  const state = { mode: 'A', light: 0, dist: 5, focal: 50, iso: 0, ap: 12, sh: 12, ec: 0, tripod: false };
  let LT = LIGHTS[0];

  function C(h, d = 0, a = 1) {
    let c = hex(h);
    if (d > 0) c = mix(c, hex(LT.haze), 1 - Math.exp(-d / 1800));
    c = c.map((v, i) => Math.round(Math.min(255, v * LT.tint[i])));
    return a < 1 ? `rgba(${c},${a})` : `rgb(${c})`;
  }

  // ---------- exposure ----------
  function snapIdx(arr, v) {
    let bi = 0, bd = Infinity;
    for (let i = 0; i < arr.length; i++) { const d = Math.abs(Math.log2(arr[i] / v)); if (d < bd) { bd = d; bi = i; } }
    return bi;
  }
  function solve() {
    const L = LIGHTS[state.light];
    const iso = ISOS[state.iso];
    const sceneEV = L.ev + Math.log2(iso / 100);
    const target = sceneEV - (state.mode === 'M' ? 0 : state.ec);
    let ai = state.ap, si = state.sh;
    if (state.mode === 'A') si = snapIdx(SHUTTERS, APERTURES[ai] ** 2 / 2 ** target);
    else if (state.mode === 'S') ai = snapIdx(APERTURES, Math.sqrt(SHUTTERS[si] * 2 ** target));
    else if (state.mode === 'P') {
      const t0 = Math.min(1 / 125, 1 / (1.5 * state.focal));
      let best = Infinity;
      APERTURES.forEach((N, i) => {
        const tReq = N * N / 2 ** target;
        const s = snapIdx(SHUTTERS, tReq);
        const res = Math.abs(Math.log2(SHUTTERS[s] / tReq));
        const cost = res * 6 + Math.max(0, Math.log2(SHUTTERS[s] / t0)) * 2 + Math.abs(Math.log2(N / 5.6)) * 1.2;
        if (cost < best) { best = cost; ai = i; si = s; }
      });
    }
    state.ap = ai; state.sh = si;
    const N = APERTURES[ai], t = SHUTTERS[si];
    const err = sceneEV - Math.log2(N * N / t);
    const off = state.mode !== 'M' && Math.abs(err - state.ec) > 0.34;
    return { N, t, ai, si, err, off, iso };
  }

  function makeCam() {
    const ex = solve();
    const f = state.focal, D = state.dist, N = ex.N;
    const s = D * 1000;
    const base = f * f / (N * (s - f));       // CoC (mm) for an object at infinity
    return {
      f, D, N, t: ex.t, iso: ex.iso, err: ex.err, off: ex.off,
      sc: d => f / d * PXMM,
      px: (X, d) => P + W / 2 + X * f / d * PXMM,
      py: (Y, d) => P + H / 2 - (Y - CAM_H) * f / d * PXMM,
      sigma: d => {
        const k = isFinite(d) ? Math.abs(d * 1000 - s) / (d * 1000) : 1;
        return Math.min(MAX_SIGMA, base * k * PXMM * 0.5);
      },
      halfX: d => (W / 2 + P) / (f / d * PXMM),
    };
  }

  // ---------- drawing primitives ----------
  function meters(ctx, cam, X, d) {
    const k = cam.sc(d);
    ctx.setTransform(k, 0, 0, -k, cam.px(X, d), cam.py(0, d));
  }
  function box(cam, X0, X1, Y0, Y1, d) {
    return [cam.px(X0, d), cam.py(Y1, d), cam.px(X1, d), cam.py(Y0, d)];
  }
  function visible(bb) { return bb[2] > 0 && bb[0] < PW && bb[3] > 0 && bb[1] < PH; }
  function ellipse(ctx, x, y, rx, ry, fill) { ctx.beginPath(); ctx.ellipse(x, y, Math.abs(rx), Math.abs(ry), 0, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill(); }

  // ---------- scene layers ----------
  function drawSky(ctx, cam) {
    const hy = P + H / 2, a = cam.f * PXMM;   // pixels per unit tangent
    const g = ctx.createLinearGradient(0, hy - 0.6 * a, 0, hy);
    g.addColorStop(0, LT.skyTop); g.addColorStop(1, LT.skyBot);
    ctx.fillStyle = LT.skyTop; ctx.fillRect(0, 0, PW, Math.max(0, hy - 0.6 * a));
    ctx.fillStyle = g; ctx.fillRect(0, Math.max(0, hy - 0.6 * a), PW, Math.max(0, hy - Math.max(0, hy - 0.6 * a)) + 1);
    ctx.fillStyle = C('#86a874', 3000); ctx.fillRect(0, hy, PW, PH - hy);

    if (LT.stars) {
      for (const s of WORLD.stars) {
        const x = P + W / 2 + s.ax * a, y = hy - s.ay * a;
        if (x < 0 || x > PW || y < 0 || y > hy) continue;
        ctx.fillStyle = `rgba(230,236,255,${0.35 + s.b * 0.6})`;
        ctx.fillRect(x, y, 1.6 + s.b, 1.6 + s.b);
      }
      const mx = P + W / 2 - 0.32 * a, my = hy - 0.33 * a, mr = Math.max(3, 0.009 * a);
      const mg = ctx.createRadialGradient(mx, my, 0, mx, my, mr * 6);
      mg.addColorStop(0, 'rgba(220,228,255,.35)'); mg.addColorStop(1, 'rgba(220,228,255,0)');
      ctx.fillStyle = mg; ctx.fillRect(mx - mr * 6, my - mr * 6, mr * 12, mr * 12);
      ellipse(ctx, mx, my, mr, mr, '#eef1ff');
    }
    if (LT.sun) {
      const sx = P + W / 2 + 0.26 * a, sy = hy - (LT.sunLow ? 0.05 : 0.42) * a;
      const gr = Math.max(40, 0.22 * a);
      const sg = ctx.createRadialGradient(sx, sy, 0, sx, sy, gr);
      const col = LT.sunLow ? '255,214,150' : '255,250,232';
      sg.addColorStop(0, `rgba(${col},0.95)`); sg.addColorStop(0.08, `rgba(${col},0.6)`); sg.addColorStop(1, `rgba(${col},0)`);
      ctx.fillStyle = sg; ctx.fillRect(sx - gr, sy - gr, gr * 2, gr * 2);
      ellipse(ctx, sx, sy, Math.max(4, 0.012 * a), Math.max(4, 0.012 * a), LT.sunLow ? '#fff0cf' : '#fffdf6');
    }
    for (let i = 0; i < LT.clouds; i++) {
      const c = WORLD.clouds[i];
      const cx = P + W / 2 + c.ax * a, cy = hy - c.ay * a, w = c.w * a, h = w * (0.25 + c.ay * 0.6);
      if (cx + w < 0 || cx - w > PW || cy + h < 0) continue;
      for (const [ox, oy, rr] of c.puffs) {
        ellipse(ctx, cx + ox * w * 0.7, cy - oy * h * 0.5 + h * 0.15, w * rr * 0.55, h * rr, LT.cloudCol);
      }
      ctx.globalAlpha = 0.18;
      ellipse(ctx, cx, cy + h * 0.35, w * 0.8, h * 0.35, '#5a6470');
      ctx.globalAlpha = 1;
    }
    return [0, 0, PW, PH];
  }

  function drawRidge(ctx, cam, d, base, amp, col, seed) {
    const R = cam.halfX(d) * 1.05;
    const yb = cam.py(0, d) + 6;
    let minY = yb;
    ctx.beginPath(); ctx.moveTo(cam.px(-R, d), yb);
    for (let i = 0; i <= 160; i++) {
      const X = -R + 2 * R * i / 160;
      const Y = base + amp * (0.5 * Math.sin(X / (d * 0.14) + seed) + 0.3 * Math.sin(X / (d * 0.055) + seed * 2.1) + 0.2 * Math.sin(X / (d * 0.02) + seed * 3.7));
      const y = cam.py(Y, d); minY = Math.min(minY, y);
      ctx.lineTo(cam.px(X, d), y);
    }
    ctx.lineTo(cam.px(R, d), yb); ctx.closePath();
    ctx.fillStyle = C(col, d); ctx.fill();
    return [0, minY, PW, yb];
  }

  function drawTree(ctx, cam, X, d, h, r, tone) {
    meters(ctx, cam, X, d);
    ctx.fillStyle = C('#5b4632', d);
    ctx.fillRect(-0.18 * h / 10, 0, 0.36 * h / 10, h * 0.45);
    const greens = ['#3d6a33', '#4a7a3a', '#335c2c', '#52823f'];
    const g = greens[Math.floor(tone * 4) % 4];
    ellipse(ctx, 0, h * 0.62, r, h * 0.3, C(g, d));
    ellipse(ctx, -r * 0.45, h * 0.52, r * 0.7, h * 0.2, C(g, d));
    ellipse(ctx, r * 0.45, h * 0.55, r * 0.7, h * 0.22, C(g, d));
    ellipse(ctx, r * 0.15, h * 0.8, r * 0.65, h * 0.17, C('#5f9149', d, 0.8));
  }

  function groundBand(ctx, cam, a, b) {
    const ya = isFinite(a) ? cam.py(0, a) : P + H / 2;
    const yb = cam.py(0, b);
    if (ya >= PH || yb <= 0) return null;
    const dm = isFinite(a) ? Math.sqrt(a * b) : b * 3;
    const t = clamp(Math.log(dm) / Math.log(300), 0, 1);
    const near = hex('#4e8a3c'), far = hex('#86a874');
    const c = mix(near, far, t).map(Math.round);
    const hx = '#' + c.map(v => v.toString(16).padStart(2, '0')).join('');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = C(hx, dm);
    const yEnd = Math.min(PH, yb + 70);
    ctx.fillRect(0, ya, PW, yEnd - ya);

    // dirt path: world z in [-30, 42] relative to the subject
    const D = cam.D;
    const pa = Math.min(isFinite(a) ? a : 4000, D + 42), pb = Math.max(b, D - 30, 0.3);
    if (pa > pb) {
      // extend the near edge along the path's perspective so the overlap hides seams
      let pn = pb;
      if (pb === b) {
        const yExt = Math.min(PH, cam.py(0, pb) + 70) - (P + H / 2);
        pn = Math.max(D - 30, 0.25, CAM_H * cam.f * PXMM / yExt);
      }
      ctx.beginPath();
      ctx.moveTo(cam.px(-0.6, pa), cam.py(0, pa)); ctx.lineTo(cam.px(0.6, pa), cam.py(0, pa));
      ctx.lineTo(cam.px(0.6, pn), cam.py(0, pn));
      ctx.lineTo(cam.px(-0.6, pn), cam.py(0, pn));
      ctx.closePath();
      ctx.fillStyle = C('#b99b6b', dm); ctx.fill();
    }
    // grass tufts and flowers
    for (const tf of WORLD.tufts) {
      const d = D + tf.z;
      if (d > a || d <= b || d < 0.3) continue;
      const k = cam.sc(d);
      const hpx = tf.h * k;
      if (hpx < 0.8) continue;
      const x = cam.px(tf.X, d), y = cam.py(0, d);
      if (x < -20 || x > PW + 20) continue;
      ctx.strokeStyle = C(tf.tone < 0.5 ? '#3f7a30' : '#6a9a4a', d);
      ctx.lineWidth = Math.max(0.6, 0.012 * k);
      ctx.beginPath();
      for (let j = -1; j <= 1; j++) { ctx.moveTo(x + j * 0.02 * k, y); ctx.lineTo(x + j * 0.04 * k + tf.lean * k, y - hpx * (1 - Math.abs(j) * 0.25)); }
      ctx.stroke();
      if (tf.flower) ellipse(ctx, x + tf.lean * k, y - hpx, Math.max(0.8, 0.025 * k), Math.max(0.8, 0.025 * k), C(tf.flower, d));
    }
    return [0, ya, PW, yEnd];
  }

  function drawLamp(ctx, cam, X, d) {
    const bb = box(cam, X - 1.2, X + 1.2, 0, 4.4, d);
    if (!visible(bb)) return null;
    meters(ctx, cam, X, d);
    ctx.fillStyle = C('#2d3036', d);
    ctx.fillRect(-0.05, 0, 0.1, 3.1);
    ctx.fillRect(-0.09, 0, 0.18, 0.35);
    ctx.fillRect(-0.03, 3.02, 0.4, 0.05);
    ctx.fillStyle = C('#3b3f46', d);
    ctx.beginPath(); ctx.moveTo(0.22, 3.0); ctx.lineTo(0.48, 3.0); ctx.lineTo(0.42, 2.9); ctx.lineTo(0.28, 2.9); ctx.fill();
    if (LT.lamps) {
      ellipse(ctx, 0.35, 2.88, 0.07, 0.035, '#fff3d6');
      const g = ctx.createRadialGradient(0.35, 2.85, 0, 0.35, 2.85, 1.1);
      g.addColorStop(0, 'rgba(255,214,150,0.75)'); g.addColorStop(0.25, 'rgba(255,190,110,0.25)'); g.addColorStop(1, 'rgba(255,170,90,0)');
      ctx.fillStyle = g; ctx.fillRect(-0.8, 1.75, 2.3, 2.3);
      ctx.save(); ctx.translate(0.35, 0); ctx.scale(1, 0.22);
      const pg = ctx.createRadialGradient(0, 0, 0, 0, 0, 1.3);
      pg.addColorStop(0, 'rgba(255,200,130,0.22)'); pg.addColorStop(1, 'rgba(255,200,130,0)');
      ctx.fillStyle = pg; ctx.fillRect(-1.3, -1.3, 2.6, 2.6);
      ctx.restore();
    }
    return bb;
  }

  function drawSubject(ctx, cam) {
    const d = cam.D;
    const bb = box(cam, -0.7, 0.75, -0.1, 2.5, d);
    if (!visible(bb)) return null;
    meters(ctx, cam, 0, d);
    // shadow on the ground
    if (LT.shadow > 0) ellipse(ctx, 0.35, 0, 0.55, 0.05, `rgba(10,20,10,${LT.shadow})`);
    const skin = C('#c98b62'), coat = C('#e8a33d'), coatDark = C('#c9852a'), jeans = C('#2c3e66');
    // legs + shoes
    ctx.fillStyle = jeans;
    ctx.fillRect(-0.13, 0.06, 0.1, 0.74);
    ctx.fillRect(0.03, 0.06, 0.1, 0.74);
    ellipse(ctx, -0.1, 0.04, 0.09, 0.045, C('#2a2423'));
    ellipse(ctx, 0.1, 0.04, 0.09, 0.045, C('#2a2423'));
    // coat
    ctx.fillStyle = coat;
    ctx.beginPath();
    ctx.moveTo(-0.24, 0.66); ctx.lineTo(0.24, 0.66); ctx.lineTo(0.2, 1.38);
    ctx.quadraticCurveTo(0, 1.46, -0.2, 1.38); ctx.closePath(); ctx.fill();
    ctx.fillStyle = coatDark; ctx.fillRect(-0.012, 0.68, 0.024, 0.7);
    ctx.fillStyle = C('#3a2a1c');
    for (const y of [0.85, 1.02, 1.19]) ellipse(ctx, 0.04, y, 0.012, 0.012, C('#6b4a24'));
    // left arm (down)
    ctx.lineCap = 'round'; ctx.lineWidth = 0.09; ctx.strokeStyle = coat;
    ctx.beginPath(); ctx.moveTo(-0.2, 1.33); ctx.quadraticCurveTo(-0.3, 1.05, -0.27, 0.82); ctx.stroke();
    ellipse(ctx, -0.27, 0.78, 0.045, 0.05, skin);
    // right arm (holding balloon string)
    ctx.beginPath(); ctx.moveTo(0.2, 1.33); ctx.quadraticCurveTo(0.34, 1.22, 0.36, 1.05); ctx.stroke();
    ellipse(ctx, 0.37, 1.01, 0.045, 0.05, skin);
    // scarf
    ctx.fillStyle = C('#b73a3a');
    ctx.fillRect(-0.12, 1.36, 0.24, 0.07);
    ctx.fillRect(0.04, 1.18, 0.06, 0.2);
    // head
    ctx.fillStyle = skin; ctx.fillRect(-0.035, 1.4, 0.07, 0.07);
    ellipse(ctx, 0, 1.56, 0.11, 0.125, skin);
    // hair
    ctx.fillStyle = C('#3a2418');
    ctx.beginPath(); ctx.ellipse(0, 1.6, 0.125, 0.11, 0, 0, Math.PI); ctx.fill();
    ellipse(ctx, -0.02, 1.71, 0.07, 0.05, C('#3a2418'));
    ctx.fillRect(-0.125, 1.46, 0.035, 0.14);
    ctx.fillRect(0.09, 1.46, 0.035, 0.14);
    // face
    ellipse(ctx, -0.038, 1.565, 0.011, 0.014, C('#24160f'));
    ellipse(ctx, 0.038, 1.565, 0.011, 0.014, C('#24160f'));
    ctx.strokeStyle = C('#7a3b2a'); ctx.lineWidth = 0.008;
    ctx.beginPath(); ctx.arc(0, 1.53, 0.03, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
    ellipse(ctx, -0.065, 1.525, 0.02, 0.012, C('#d97a6a', 0, 0.5));
    ellipse(ctx, 0.065, 1.525, 0.02, 0.012, C('#d97a6a', 0, 0.5));
    // balloon
    ctx.strokeStyle = C('#e9e3d8'); ctx.lineWidth = 0.006;
    ctx.beginPath(); ctx.moveTo(0.37, 1.02); ctx.quadraticCurveTo(0.5, 1.5, 0.46, 2.02); ctx.stroke();
    ellipse(ctx, 0.47, 2.2, 0.16, 0.2, C('#e03a3e'));
    ellipse(ctx, 0.42, 2.27, 0.04, 0.06, C('#ff9a9a', 0, 0.7));
    ctx.fillStyle = C('#b52a2e');
    ctx.beginPath(); ctx.moveTo(0.44, 2.0); ctx.lineTo(0.5, 2.0); ctx.lineTo(0.47, 2.03); ctx.fill();
    return bb;
  }

  function dogX(time, cam) {
    const dd = cam.D + DOG_Z;
    const L = cam.halfX(dd) + 1.2;
    const period = 2 * L + 6;
    return -L + ((time * DOG_SPEED) % period);
  }
  function drawDog(ctx, cam, X, time) {
    const d = cam.D + DOG_Z;
    const bb = box(cam, X - 0.75, X + 0.75, -0.05, 0.9, d);
    if (!visible(bb)) return null;
    meters(ctx, cam, X, d);
    const ph = time * 14;
    if (LT.shadow > 0) ellipse(ctx, 0.15, 0, 0.45, 0.04, `rgba(10,20,10,${LT.shadow})`);
    const fur = C('#b5743a'), furD = C('#8a5427'), white = C('#efe6d6');
    ctx.lineCap = 'round'; ctx.lineWidth = 0.06;
    const legs = [[-0.24, 0], [-0.16, Math.PI], [0.2, Math.PI * 0.5], [0.28, Math.PI * 1.5]];
    for (const [lx, o] of legs) {
      const sw = Math.sin(ph + o) * 0.5;
      ctx.strokeStyle = o > 2 ? furD : fur;
      ctx.beginPath(); ctx.moveTo(lx, 0.38);
      ctx.lineTo(lx + Math.sin(sw) * 0.18, 0.38 - Math.cos(sw) * 0.34); ctx.stroke();
    }
    // tail
    ctx.strokeStyle = fur; ctx.lineWidth = 0.05;
    ctx.beginPath(); ctx.moveTo(-0.33, 0.47); ctx.quadraticCurveTo(-0.5, 0.52 + Math.sin(ph * 1.3) * 0.05, -0.56, 0.66); ctx.stroke();
    // body
    const bob = Math.sin(ph * 2) * 0.015;
    ellipse(ctx, 0, 0.45 + bob, 0.36, 0.14, fur);
    ellipse(ctx, 0.16, 0.4 + bob, 0.16, 0.09, white);
    // head
    ellipse(ctx, 0.38, 0.6 + bob, 0.11, 0.1, fur);
    ellipse(ctx, 0.5, 0.57 + bob, 0.08, 0.05, white);
    ellipse(ctx, 0.575, 0.585 + bob, 0.022, 0.018, C('#1d1512'));
    ellipse(ctx, 0.41, 0.63 + bob, 0.014, 0.014, C('#1d1512'));
    ctx.fillStyle = furD;
    ctx.beginPath(); ctx.moveTo(0.3, 0.68 + bob); ctx.lineTo(0.38, 0.67 + bob); ctx.lineTo(0.28, 0.5 + bob); ctx.fill();
    ctx.fillStyle = C('#d65a5a');
    ellipse(ctx, 0.53, 0.5 + bob, 0.03, 0.02, C('#d65a5a'));
    return bb;
  }

  function drawClump(ctx, cam, c) {
    const bb = box(cam, c.X - 0.35, c.X + 0.35, 0, c.h + 0.1, c.d);
    if (!visible(bb)) return null;
    meters(ctx, cam, c.X, c.d);
    const r = rng(c.seed);
    ctx.lineCap = 'round';
    for (let i = 0; i < 22; i++) {
      const x0 = (r() - 0.5) * 0.3, hh = c.h * (0.55 + r() * 0.45), lean = (r() - 0.5) * 0.35;
      ctx.strokeStyle = C(r() < 0.5 ? '#3f7a30' : '#5d8f3f');
      ctx.lineWidth = 0.008 + r() * 0.006;
      ctx.beginPath(); ctx.moveTo(x0, 0); ctx.quadraticCurveTo(x0 + lean * 0.2, hh * 0.6, x0 + lean, hh); ctx.stroke();
    }
    const cols = [['#f7f4ec', '#f2c230'], ['#b77ad1', '#f5e2a0'], ['#f7f4ec', '#f2c230']];
    for (let i = 0; i < 3; i++) {
      const x = (r() - 0.5) * 0.4, y = c.h * (0.75 + r() * 0.25);
      ctx.strokeStyle = C('#4b8436'); ctx.lineWidth = 0.007;
      ctx.beginPath(); ctx.moveTo(x * 0.3, 0); ctx.quadraticCurveTo(x * 0.5, y * 0.5, x, y); ctx.stroke();
      const [pc, cc] = cols[(i + c.seed) % 3];
      for (let p = 0; p < 9; p++) {
        const ang = p / 9 * Math.PI * 2;
        ellipse(ctx, x + Math.cos(ang) * 0.035, y + Math.sin(ang) * 0.035, 0.026, 0.026, C(pc));
      }
      ellipse(ctx, x, y, 0.022, 0.022, C(cc));
    }
    return bb;
  }

  function buildLayers(cam) {
    const L = [];
    const D = cam.D;
    L.push({ d: Infinity, draw: drawSky });
    L.push({ d: 7000, draw: (c, k) => drawRidge(c, k, 7000, 380, 260, '#7d93a8', 1.3) });
    L.push({ d: 2600, draw: (c, k) => drawRidge(c, k, 2600, 120, 90, '#5f7d63', 4.2) });
    const edges = [Infinity, 800, 300, 150, 80, 50, 35, 25, 18, 13, 9.5, 7, 5.2, 3.9, 2.9, 2.2, 1.6, 1.15, 0.8, 0.5, 0.3];
    for (let i = 0; i < edges.length - 1; i++) {
      const a = edges[i], b = edges[i + 1];
      L.push({ d: isFinite(a) ? Math.sqrt(a * b) : b * 3, draw: (c, k) => groundBand(c, k, a, b) });
    }
    L.push({
      d: D + 50, draw: (ctx, cam) => {
        let minY = PH, any = false;
        for (const t of WORLD.trees) {
          const d = D + t.z;
          const x = cam.px(t.X, d), half = t.r * cam.sc(d) * 1.4;
          if (x + half < 0 || x - half > PW) continue;
          drawTree(ctx, cam, t.X, d, t.h, t.r, t.tone); any = true;
          minY = Math.min(minY, cam.py(t.h, d));
        }
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        return any ? [0, minY, PW, cam.py(0, D + 44) + 2] : null;
      },
    });
    for (const [X, z, h, r] of [[8, 16, 9, 3.2], [-11, 25, 11, 3.6]]) {
      L.push({ d: D + z, draw: (ctx, cam) => { const bb = box(cam, X - r * 1.4, X + r * 1.4, 0, h, D + z); if (!visible(bb)) return null; drawTree(ctx, cam, X, D + z, h, r, 0.3); return bb; } });
    }
    for (let k = 0; k <= 9; k++) {
      const z = -10 + 6 * k, d = D + z;
      if (d < 0.5) continue;
      L.push({ d, draw: (ctx, cam) => drawLamp(ctx, cam, -2.6, d) });
    }
    L.push({ d: D, draw: drawSubject });
    if (D > 1.7) for (const c of WORLD.clumps) L.push({ d: c.d, draw: (ctx, cam) => drawClump(ctx, cam, c) });
    return L.sort((a, b) => b.d - a.d);
  }

  // ---------- compositing ----------
  const scratch = makeCanvas(PW, PH), sctx = scratch.getContext('2d');
  const back = makeCanvas(PW, PH), bctx = back.getContext('2d');
  const front = makeCanvas(PW, PH), fctx = front.getContext('2d');
  const dogBuf = makeCanvas(PW, PH), dctx = dogBuf.getContext('2d', { willReadFrequently: true });
  const small = makeCanvas(8, 8), smctx = small.getContext('2d');

  function blurDraw(ctx, src, bb, sig, off = 0) {
    const m = Math.ceil(sig * 3) + 2;
    const x0 = Math.max(0, Math.floor(bb[0] - m)), y0 = Math.max(0, Math.floor(Math.min(bb[1], bb[3]) - m));
    const x1 = Math.min(PW, Math.ceil(bb[2] + m)), y1 = Math.min(PH, Math.ceil(Math.max(bb[1], bb[3]) + m));
    const w = x1 - x0, h = y1 - y0;
    if (w <= 0 || h <= 0) return;
    if (sig < 0.35) { ctx.drawImage(src, x0, y0, w, h, x0 - off, y0 - off, w, h); return; }
    if (FILTER_OK) {
      ctx.filter = `blur(${sig.toFixed(2)}px)`;
      ctx.drawImage(src, x0, y0, w, h, x0 - off, y0 - off, w, h);
      ctx.filter = 'none';
    } else {
      const k = Math.min(32, Math.max(1.5, sig / 1.1));
      const sw = Math.max(1, Math.round(w / k)), sh = Math.max(1, Math.round(h / k));
      if (small.width < sw || small.height < sh) { small.width = Math.max(small.width, sw); small.height = Math.max(small.height, sh); }
      smctx.clearRect(0, 0, small.width, small.height);
      smctx.imageSmoothingEnabled = true; smctx.imageSmoothingQuality = 'high';
      smctx.drawImage(src, x0, y0, w, h, 0, 0, sw, sh);
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(small, 0, 0, sw, sh, x0 - off, y0 - off, w, h);
    }
  }

  let cache = null;
  function rebuild() {
    LT = LIGHTS[state.light];
    const cam = makeCam();
    const layers = buildLayers(cam);
    const dogD = cam.D + DOG_Z;
    bctx.clearRect(0, 0, PW, PH); fctx.clearRect(0, 0, PW, PH);
    for (const L of layers) {
      sctx.setTransform(1, 0, 0, 1, 0, 0);
      sctx.clearRect(0, 0, PW, PH);
      sctx.save();
      const bb = L.draw(sctx, cam);
      sctx.restore();
      if (!bb) continue;
      blurDraw(L.d > dogD ? bctx : fctx, scratch, bb, cam.sigma(L.d));
    }
    cache = { cam };
    updateReadouts(cam);
  }

  function composeDog(ctx, cam, time, off) {
    dctx.setTransform(1, 0, 0, 1, 0, 0);
    dctx.clearRect(0, 0, PW, PH);
    dctx.save();
    const bb = drawDog(dctx, cam, dogX(time, cam), time);
    dctx.restore();
    if (bb) blurDraw(ctx, dogBuf, bb, cam.sigma(cam.D + DOG_Z), off);
  }

  // ---------- live view ----------
  const view = $('view'), vctx = view.getContext('2d');
  const photo = $('photo'), pctx = photo.getContext('2d');
  let dirty = true, reviewing = false, busy = false;

  function frame(now) {
    if (dirty) { rebuild(); dirty = false; }
    if (!reviewing && cache) {
      const cam = cache.cam, time = now / 1000;
      vctx.clearRect(0, 0, W, H);
      vctx.drawImage(back, -P, -P);
      composeDog(vctx, cam, time, P);
      vctx.drawImage(front, -P, -P);
    }
    requestAnimationFrame(frame);
  }

  // ---------- taking a photo ----------
  function motionDog(cam, time) {
    const dd = cam.D + DOG_Z, k = cam.sc(dd);
    const travel = DOG_SPEED * cam.t;
    const disp = travel * k;
    const n = clamp(Math.ceil(disp / 1.5), 1, 48);
    const X0 = dogX(time, cam);
    const bbA = box(cam, X0 - travel / 2 - 0.75, X0 + travel / 2 + 0.75, -0.05, 0.9, dd);
    const x0 = clamp(Math.floor(bbA[0]), 0, PW), x1 = clamp(Math.ceil(bbA[2]), 0, PW);
    const y0 = clamp(Math.floor(bbA[1]), 0, PH), y1 = clamp(Math.ceil(bbA[3]), 0, PH);
    const w = x1 - x0, h = y1 - y0;
    dctx.setTransform(1, 0, 0, 1, 0, 0);
    dctx.clearRect(0, 0, PW, PH);
    const info = { X0, disp, inFrame: false };
    const cx = cam.px(X0, dd) - P, cy = cam.py(0.45, dd) - P;
    info.inFrame = cx > -0.3 * k && cx < W + 0.3 * k && cy > 0 && cy < H + 0.2 * k;
    if (w <= 0 || h <= 0) return { bb: null, info };
    const acc = new Float32Array(w * h * 4);
    for (let i = 0; i < n; i++) {
      const f = n === 1 ? 0 : i / (n - 1) - 0.5;
      dctx.setTransform(1, 0, 0, 1, 0, 0);
      dctx.clearRect(x0, y0, w, h);
      dctx.save();
      drawDog(dctx, cam, X0 + travel * f, time + cam.t * f);
      dctx.restore();
      const px = dctx.getImageData(x0, y0, w, h).data;
      for (let p = 0; p < px.length; p += 4) {
        const al = px[p + 3];
        if (!al) continue;
        const a = al / 255;
        acc[p] += px[p] * a; acc[p + 1] += px[p + 1] * a; acc[p + 2] += px[p + 2] * a; acc[p + 3] += a;
      }
    }
    const out = dctx.createImageData(w, h), o = out.data;
    for (let p = 0; p < o.length; p += 4) {
      const A = acc[p + 3];
      if (A <= 0) continue;
      o[p] = acc[p] / A; o[p + 1] = acc[p + 1] / A; o[p + 2] = acc[p + 2] / A; o[p + 3] = A / n * 255;
    }
    dctx.setTransform(1, 0, 0, 1, 0, 0);
    dctx.clearRect(0, 0, PW, PH);
    dctx.putImageData(out, x0, y0);
    return { bb: [x0, y0, x1, y1], info };
  }

  function gauss(r) { return (r() + r() + r() + r() - 2) * 1.732; }

  function develop(cam, time, tripod) {
    const comp = makeCanvas(W, H), cctx = comp.getContext('2d', { willReadFrequently: true });
    cctx.drawImage(back, -P, -P);
    const { bb, info } = motionDog(cam, time);
    if (bb) blurDraw(cctx, dogBuf, bb, cam.sigma(cam.D + DOG_Z), P);
    cctx.drawImage(front, -P, -P);

    const img = cctx.getImageData(0, 0, W, H);
    let src = img.data;

    // camera shake
    const shake = tripod ? 0 : Math.max(0, 1.6 * cam.t * cam.f - 0.6);
    const shakePx = Math.min(90, shake);
    if (shakePx > 0.5) {
      const K = clamp(Math.ceil(shakePx), 3, 20);
      const r = rng(Math.floor(time * 1000));
      const p1 = r() * 6, p2 = r() * 6, fx = 0.6 + r(), fy = 0.5 + r();
      const offs = [];
      for (let i = 0; i < K; i++) {
        const u = i / (K - 1);
        offs.push([Math.round(Math.sin(u * Math.PI * fx + p1) * shakePx * 0.6), Math.round(Math.sin(u * Math.PI * fy + p2) * shakePx * 0.45)]);
      }
      const acc = new Float32Array(W * H * 3);
      for (const [ox, oy] of offs) {
        for (let y = 0; y < H; y++) {
          const sy = clamp(y + oy, 0, H - 1);
          const row = y * W, srow = sy * W;
          for (let x = 0; x < W; x++) {
            const sx = clamp(x + ox, 0, W - 1);
            const si = (srow + sx) * 4, di = (row + x) * 3;
            acc[di] += src[si]; acc[di + 1] += src[si + 1]; acc[di + 2] += src[si + 2];
          }
        }
      }
      for (let i = 0, j = 0; i < src.length; i += 4, j += 3) {
        src[i] = acc[j] / K; src[i + 1] = acc[j + 1] / K; src[i + 2] = acc[j + 2] / K;
      }
    }

    // exposure tone curve (linear light, gentle shoulder)
    const m = Math.pow(2, cam.err);
    const lut = new Uint8ClampedArray(256);
    for (let i = 0; i < 256; i++) {
      let x = Math.pow(i / 255, 2.2) * m;
      if (x > 0.8) x = 0.8 + 0.2 * (1 - Math.exp(-(x - 0.8) / 0.2));
      lut[i] = Math.round(Math.pow(x, 1 / 2.2) * 255);
    }
    // ISO noise
    const sigma = 0.9 * Math.pow(cam.iso / 100, 0.62);
    const r = rng(Math.floor(time * 7919));
    const hist = new Uint32Array(256);
    const clip = new Uint8Array(W * H);
    for (let i = 0, k = 0; i < src.length; i += 4, k++) {
      let R = lut[src[i]], G = lut[src[i + 1]], B = lut[src[i + 2]];
      const lum = (0.3 * R + 0.59 * G + 0.11 * B) / 255;
      const s = sigma * (1.35 - lum * 0.75);
      const n = gauss(r) * s;
      const ch = s * 0.45;
      R += n + gauss(r) * ch; G += n + gauss(r) * ch * 0.7; B += n + gauss(r) * ch;
      src[i] = R; src[i + 1] = G; src[i + 2] = B;
      const L = Math.round(clamp(0.3 * src[i] + 0.59 * src[i + 1] + 0.11 * src[i + 2], 0, 255));
      hist[L]++;
      if (src[i] >= 253 && src[i + 1] >= 253 && src[i + 2] >= 253) clip[k] = 1;
    }
    const out = makeCanvas(W, H);
    out.getContext('2d').putImageData(img, 0, 0);

    const dd = cam.D + DOG_Z;
    const subjX = cam.px(0, cam.D) - P, subjY = cam.py(1.5, cam.D) - P;
    return {
      canvas: out, hist, clip,
      meta: {
        f: cam.f, N: cam.N, t: cam.t, iso: cam.iso, D: cam.D, err: cam.err, tripod, mode: state.mode, light: state.light,
        shake: shakePx, dogBlur: info.disp, dogIn: info.inFrame,
        subjIn: subjX > 0 && subjX < W && subjY > 0 && subjY < H,
        bgBlur: cam.sigma(cam.D + 50) * 2, safeT: 1.5 / (DOG_SPEED * cam.sc(dd)),
      },
    };
  }

  // ---------- audio ----------
  let actx = null;
  function click(delay = 0, vol = 0.5) {
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      const len = 0.03, buf = actx.createBuffer(1, actx.sampleRate * len, actx.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < ch.length; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / ch.length, 3);
      const src = actx.createBufferSource(); src.buffer = buf;
      const g = actx.createGain(); g.gain.value = vol;
      const bp = actx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2400; bp.Q.value = 0.8;
      src.connect(bp).connect(g).connect(actx.destination);
      src.start(actx.currentTime + delay);
    } catch (e) { /* audio is optional */ }
  }

  const shots = [];
  let current = -1;

  function takePhoto() {
    if (busy) return;
    busy = true;
    $('shutterBtn').disabled = true; $('fabShutter').disabled = true;
    if (navigator.vibrate) navigator.vibrate(12);
    if (dirty) { rebuild(); dirty = false; }
    const cam = cache.cam, time = performance.now() / 1000, tripod = state.tripod;
    const blackMs = clamp(cam.t * 1000, 60, 1500);
    click(0, 0.55); click(blackMs / 1000, 0.4);
    $('blackout').classList.add('on');
    setTimeout(() => {
      const shot = develop(cam, time, tripod);
      shot.thumb = shot.canvas.toDataURL('image/jpeg', 0.6);
      shots.unshift(shot);
      if (shots.length > 12) shots.pop();
      showShot(0);
      renderStrip();
      evaluateChallenges(shot.meta);
      $('blackout').classList.remove('on');
      busy = false;
      $('shutterBtn').disabled = false; $('fabShutter').disabled = false;
    }, blackMs);
  }

  function showShot(i) {
    const s = shots[i];
    if (!s) return;
    current = i; reviewing = true;
    pctx.drawImage(s.canvas, 0, 0);
    view.hidden = true; photo.hidden = false;
    view.style.filter = '';
    $('af').hidden = true;
    $('badge').textContent = 'REVIEW'; $('badge').classList.add('review');
    $('reviewBar').hidden = false;
    const m = s.meta;
    $('reviewMeta').innerHTML = `<b>${m.mode}</b> · ${shutterLabel(m.t)} · f/${m.N} · ISO ${m.iso} · ${Math.round(m.f)} mm${m.tripod ? ' · tripod' : ''}<br>${LIGHTS[m.light].name}, ${fmtM(m.D)} away`;
    drawHist(s.hist);
    drawClip(s);
    renderNotes(m);
    renderStrip();
  }
  function backToLive() {
    reviewing = false; current = -1;
    view.hidden = false; photo.hidden = true; $('clipMask').hidden = true;
    $('reviewBar').hidden = true;
    $('badge').textContent = 'LIVE'; $('badge').classList.remove('review');
    renderStrip();
    dirty = true;
  }
  function drawHist(hist) {
    const c = $('histo'), x = c.getContext('2d');
    x.clearRect(0, 0, 256, 80);
    let max = 0;
    for (let i = 1; i < 255; i++) max = Math.max(max, hist[i]);
    max = Math.max(max, 1);
    x.fillStyle = 'rgba(255,255,255,.75)';
    for (let i = 0; i < 256; i++) {
      const h = Math.min(80, hist[i] / max * 76);
      x.fillRect(i, 80 - h, 1, h);
    }
    if (hist[255] > W * H * 0.01) { x.fillStyle = '#ff7a6b'; x.fillRect(252, 0, 4, 80); }
    if (hist[0] > W * H * 0.01) { x.fillStyle = '#8ab8ff'; x.fillRect(0, 0, 4, 80); }
  }
  function drawClip(s) {
    const c = $('clipMask'), x = c.getContext('2d');
    const id = x.createImageData(W, H);
    for (let k = 0; k < s.clip.length; k++) if (s.clip[k]) { const i = k * 4; id.data[i] = 255; id.data[i + 1] = 40; id.data[i + 2] = 60; id.data[i + 3] = 200; }
    x.putImageData(id, 0, 0);
    c.hidden = !$('blinkies').checked;
  }

  function renderNotes(m) {
    const notes = [];
    const e = m.err;
    if (e > 1) notes.push(['bad', `Overexposed by ${e.toFixed(1)} stops: the highlights are blown out. Use a faster shutter, a smaller aperture (bigger f-number) or a lower ISO.`]);
    else if (e > 0.4) notes.push(['warn', `A little bright (+${e.toFixed(1)} stops).`]);
    else if (e < -1) notes.push(['bad', `Underexposed by ${(-e).toFixed(1)} stops. Let in more light: slower shutter, wider aperture (smaller f-number) or higher ISO.`]);
    else if (e < -0.4) notes.push(['warn', `A little dark (${e.toFixed(1)} stops).`]);
    else notes.push(['good', 'Exposure is spot on.']);

    if (m.shake > 2.5) notes.push(['bad', `Camera shake blurred the whole frame. At ${Math.round(m.f)} mm, hand-hold at 1/${Math.round(m.f)} or faster, raise the ISO, or switch the tripod on.`]);
    else if (m.shake > 0.9) notes.push(['warn', 'Slightly soft from camera shake. A touch faster shutter or the tripod would fix it.']);

    if (!m.dogIn) notes.push(['info', 'The dog was not in the frame. Time your shot as it runs past.']);
    else if (m.dogBlur < 1.5) notes.push(['good', 'The dog is frozen mid-stride.']);
    else if (m.dogBlur < 10) notes.push(['warn', `The dog is a little blurred. To freeze it, try ${shutterLabel(SHUTTERS[snapIdx(SHUTTERS, m.safeT)])} or faster.`]);
    else notes.push(['info', `The dog became a ${Math.round(m.dogBlur)} px streak. Great for showing speed; for a frozen dog try ${shutterLabel(SHUTTERS[snapIdx(SHUTTERS, m.safeT)])} or faster.`]);

    if (!m.subjIn) notes.push(['info', 'The girl with the balloon is out of the frame. Zoom out or step back.']);
    else if (m.bgBlur > 10) notes.push(['good', 'The background has melted into a soft blur, so she really stands out.']);
    else if (m.bgBlur < 1.2) notes.push(['info', 'The background is sharp. To blur it, use a smaller f-number, zoom in or get closer.']);

    if (m.iso >= 3200) notes.push(['warn', `ISO ${m.iso} adds visible grain. Use it only when the light leaves no other choice.`]);

    notes.unshift(['shot', `<b>${m.mode}</b> · ${shutterLabel(m.t)} · f/${m.N} · ISO ${m.iso} · ${Math.round(m.f)} mm${m.tripod ? ' · tripod' : ''} · ${LIGHTS[m.light].name}`]);
    $('notes').innerHTML = '<ul>' + notes.map(([c, t]) => `<li class="${c}">${t}</li>`).join('') + '</ul>';
  }

  function renderStrip() {
    $('filmstrip').innerHTML = shots.map((s, i) => `<button type="button" data-i="${i}" class="${i === current ? 'active' : ''}" aria-label="Photo ${shots.length - i}"><img src="${s.thumb}" alt=""></button>`).join('');
  }

  // ---------- challenges ----------
  const KEY = 'sadman-cam-sim-challenges';
  let done = {};
  try { done = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { done = {}; }
  function renderChallenges() {
    $('challenges').innerHTML = CHALLENGES.map(c => `<li class="${done[c.id] ? 'done' : ''}"><b>${c.title}</b><span>${c.desc}</span></li>`).join('');
    $('chScore').textContent = `${CHALLENGES.filter(c => done[c.id]).length} / ${CHALLENGES.length}`;
  }
  function evaluateChallenges(m) {
    const okExp = Math.abs(m.err) <= 0.5, noShake = m.shake <= 0.9;
    const hit = {
      manual: m.mode === 'M' && Math.abs(m.err) <= 0.34,
      freeze: m.dogIn && m.dogBlur < 1.5 && okExp && noShake,
      pan: m.dogIn && m.dogBlur > 40 && okExp && noShake,
      bokeh: m.subjIn && m.bgBlur > 14 && okExp && noShake,
      sharp: m.subjIn && m.bgBlur < 1.2 && okExp && noShake,
      night: m.light === 6 && m.iso <= 400 && okExp && noShake,
    };
    let changed = false;
    for (const k in hit) if (hit[k] && !done[k]) { done[k] = true; changed = true; }
    if (changed) { try { localStorage.setItem(KEY, JSON.stringify(done)); } catch (e) { /* ignore */ } renderChallenges(); }
  }

  // ---------- controls ----------
  const DIST_MIN = 1.5, DIST_MAX = 25, F_MIN = 18, F_MAX = 200;
  const logTo = (v, a, b) => a * Math.pow(b / a, v / 1000);
  const toLog = (x, a, b) => Math.round(Math.log(x / a) / Math.log(b / a) * 1000);
  const inputs = { light: $('inLight'), dist: $('inDist'), focal: $('inFocal'), iso: $('inIso'), ap: $('inAp'), sh: $('inSh'), ec: $('inEc') };

  function setFill(el) {
    const p = (el.value - el.min) / (el.max - el.min) * 100;
    el.style.setProperty('--fill', p + '%');
  }

  function updateReadouts(cam) {
    $('roMode').textContent = state.mode;
    $('roShutter').textContent = shutterLabel(cam.t);
    $('roAperture').textContent = 'f/' + cam.N;
    $('roIso').textContent = ISOS[state.iso];
    $('roShutter').parentElement.classList.toggle('blink', cam.off && state.mode === 'A');
    $('roAperture').parentElement.classList.toggle('blink', cam.off && state.mode === 'S');
    const blinkBoth = cam.off && state.mode === 'P';
    if (blinkBoth) { $('roShutter').parentElement.classList.add('blink'); $('roAperture').parentElement.classList.add('blink'); }

    $('outLight').textContent = LIGHTS[state.light].name;
    $('outDist').textContent = fmtM(state.dist);
    $('outFocal').textContent = Math.round(state.focal) + ' mm';
    $('outIso').textContent = ISOS[state.iso];
    $('outAp').textContent = 'f/' + cam.N;
    $('outSh').textContent = shutterLabel(cam.t);
    $('outEc').textContent = state.ec === 0 ? '0' : (state.ec > 0 ? '+' : '−') + fmtEc(Math.abs(state.ec));
    inputs.ap.value = state.ap; inputs.sh.value = state.sh;

    const lockAp = state.mode === 'P' || state.mode === 'S';
    const lockSh = state.mode === 'P' || state.mode === 'A';
    inputs.ap.disabled = lockAp; inputs.sh.disabled = lockSh; inputs.ec.disabled = state.mode === 'M';
    inputs.ap.closest('.ctl').classList.toggle('locked', lockAp);
    inputs.sh.closest('.ctl').classList.toggle('locked', lockSh);
    Object.values(inputs).forEach(setFill);
    document.querySelectorAll('.modes button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.mode === state.mode)));

    // meter: shows exposure relative to standard
    const e = cam.err;
    const needle = $('meterNeedle');
    needle.style.left = `calc(6px + (100% - 12px) * ${(clamp(e, -3, 3) + 3) / 6})`;
    needle.classList.toggle('out', Math.abs(e) > 3);

    // status bar
    const f = cam.f, s = cam.D * 1000, Hf = f * f / (cam.N * 0.03) + f;
    const near = s * (Hf - f) / (Hf + s - 2 * f) / 1000;
    const far = Hf > s ? s * (Hf - f) / (Hf - s) / 1000 : Infinity;
    $('stLens').textContent = `${Math.round(f)} mm · focus ${fmtM(cam.D)}`;
    $('stDof').textContent = `Sharp from ${fmtM(near)} to ${isFinite(far) && far < 5000 ? fmtM(far) : '∞'}`;
    const safe = 1 / f, st = $('stHand');
    if (state.tripod) { st.textContent = 'On tripod: no camera shake'; st.className = 'ok'; }
    else { st.textContent = `Safe handheld: ${shutterLabel(SHUTTERS[snapIdx(SHUTTERS, safe)])} or faster`; st.className = cam.t > safe * 1.3 ? 'warn' : 'ok'; }

    // AF point on her face; exposure preview on the live view
    const ax = (cam.px(0, cam.D) - P) / W, ay = (cam.py(1.55, cam.D) - P) / H;
    const af = $('af');
    af.hidden = reviewing || ax < 0 || ax > 1 || ay < 0 || ay > 1;
    af.style.left = ax * 100 + '%'; af.style.top = ay * 100 + '%';
    view.style.filter = `brightness(${clamp(Math.pow(2, e / 2.2), 0.05, 8).toFixed(3)})`;
  }
  function fmtEc(v) {
    const whole = Math.floor(v + 1e-6), frac = Math.round((v - whole) * 3);
    return (whole ? whole : '') + (frac === 1 ? '⅓' : frac === 2 ? '⅔' : '') || '0';
  }

  function onInput() {
    state.light = +inputs.light.value;
    state.dist = logTo(+inputs.dist.value, DIST_MIN, DIST_MAX);
    state.focal = logTo(+inputs.focal.value, F_MIN, F_MAX);
    state.iso = +inputs.iso.value;
    state.ap = +inputs.ap.value;
    state.sh = +inputs.sh.value;
    state.ec = +inputs.ec.value / 3;
    state.tripod = $('inTripod').checked;
    if (reviewing) backToLive();
    dirty = true;
  }

  function showTip(key) {
    const t = TIPS[key];
    if (!t) return;
    $('tipTitle').textContent = t[0];
    $('tipBody').textContent = t[1];
  }

  function init() {
    inputs.dist.value = toLog(state.dist, DIST_MIN, DIST_MAX);
    inputs.focal.value = toLog(state.focal, F_MIN, F_MAX);
    inputs.ap.value = state.ap; inputs.sh.value = state.sh;
    inputs.iso.value = state.iso; inputs.light.value = state.light; inputs.ec.value = 0;

    Object.values(inputs).forEach(el => el.addEventListener('input', onInput));
    $('inTripod').addEventListener('change', onInput);
    document.querySelectorAll('.modes button').forEach(b => b.addEventListener('click', () => {
      state.mode = b.dataset.mode; showTip(state.mode);
      if (reviewing) backToLive();
      dirty = true;
    }));
    document.querySelectorAll('[data-tip]').forEach(el => {
      const k = () => showTip(el.dataset.tip);
      el.addEventListener('pointerenter', k);
      el.addEventListener('focusin', k);
      el.addEventListener('input', k);
    });
    $('shutterBtn').addEventListener('click', takePhoto);
    $('fabShutter').addEventListener('click', takePhoto);
    $('liveBtn').addEventListener('click', backToLive);
    $('blinkies').addEventListener('change', () => { $('clipMask').hidden = !$('blinkies').checked || !reviewing; });
    $('dlBtn').addEventListener('click', () => {
      const s = shots[current]; if (!s) return;
      const name = `sadman-cam-sim-${Date.now()}.jpg`;
      s.canvas.toBlob(async blob => {
        if (!blob) return;
        // phones: open the share sheet so the photo can go straight to the gallery
        const file = typeof File === 'function' ? new File([blob], name, { type: 'image/jpeg' }) : null;
        if (file && navigator.canShare && navigator.canShare({ files: [file] }) && matchMedia('(pointer: coarse)').matches) {
          try { await navigator.share({ files: [file], title: 'Sadman Cam Sim photo' }); return; }
          catch (e) { if (e && e.name === 'AbortError') return; }
        }
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = name;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
      }, 'image/jpeg', 0.92);
    });
    $('filmstrip').addEventListener('click', e => {
      const b = e.target.closest('button[data-i]');
      if (b) showShot(+b.dataset.i);
    });
    $('howBtn').addEventListener('click', () => $('howDlg').showModal());
    $('resetCh').addEventListener('click', () => { done = {}; try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ } renderChallenges(); });
    document.addEventListener('keydown', e => {
      if (e.target.closest && e.target.closest('dialog')) return;
      if (e.code === 'Space' && !e.target.matches('button, input[type=checkbox]')) { e.preventDefault(); takePhoto(); }
      else if (e.key === 'Escape' && reviewing) backToLive();
    });

    // meter ticks: every third of a stop from -3 to +3
    const ticks = $('meterTicks');
    for (let i = 0; i <= 18; i++) {
      const el = document.createElement('i');
      el.style.left = `calc(6px + (100% - 12px) * ${i / 18})`;
      el.style.height = i % 3 === 0 ? '12px' : '6px';
      ticks.appendChild(el);
    }
    showTip('light');
    renderChallenges();
    requestAnimationFrame(frame);
  }

  init();
})();
