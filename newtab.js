"use strict";

/* =========================================================================
   Pixel Menagerie New Tab
   Animals are procedural shapes sampled onto a coarse cell grid. Solid parts
   become tinted square cells, wispy parts (tentacles, antennae, trails)
   become monospace glyphs.
   ========================================================================= */

// ---------- small math helpers ----------

const TAU = Math.PI * 2;
const sq = (x) => x * x;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];
const ell = (u, v, cu, cv, ru, rv) => sq((u - cu) / ru) + sq((v - cv) / rv);
const angleDiff = (a, b) => {
  let d = (a - b) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
};

function hash2(i, j, s) {
  let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(s, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function vnoise(x, y, s) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const sx = xf * xf * (3 - 2 * xf);
  const sy = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, s);
  const b = hash2(xi + 1, yi, s);
  const c = hash2(xi, yi + 1, s);
  const d = hash2(xi + 1, yi + 1, s);
  return lerp(lerp(a, b, sx), lerp(c, d, sx), sy);
}

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

// inside a segment whose thickness tapers from r0 (at a) to r1 (at b)?
function inTaper(px, py, ax, ay, bx, by, r0, r1) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t)) < lerp(r0, r1, t);
}

// ---------- sampler output (reused to avoid allocations) ----------

const out = { r: 0, g: 0, b: 0, a: 1, ch: null, shine: 0 };

function hit(c, a = 1, shine = 0, k = 1) {
  out.r = c[0] * k;
  out.g = c[1] * k;
  out.b = c[2] * k;
  out.a = a;
  out.ch = null;
  out.shine = shine;
  return true;
}

function glyph(chars, c, a = 1, k = 1) {
  out.r = c[0] * k;
  out.g = c[1] * k;
  out.b = c[2] * k;
  out.a = a;
  out.ch = chars;
  out.shine = 0;
  return true;
}

const mix = (c1, c2, t) => [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];
const WHITE = [240, 244, 255];

// fire, from a dull red edge to a white-hot core (h in 0..1)
const FIRE_STOPS = [
  [0, [70, 16, 10]],
  [0.3, [178, 38, 14]],
  [0.55, [244, 104, 24]],
  [0.75, [255, 178, 52]],
  [0.9, [255, 228, 128]],
  [1, [255, 250, 222]],
];
const fireRGB = [0, 0, 0];
function fireColor(h) {
  h = clamp(h, 0, 1);
  let n = 1;
  while (n < FIRE_STOPS.length - 1 && h > FIRE_STOPS[n][0]) n++;
  const [h0, c0] = FIRE_STOPS[n - 1];
  const [h1, c1] = FIRE_STOPS[n];
  const t = (h - h0) / (h1 - h0);
  fireRGB[0] = lerp(c0[0], c1[0], t);
  fireRGB[1] = lerp(c0[1], c1[1], t);
  fireRGB[2] = lerp(c0[2], c1[2], t);
  return fireRGB;
}

// Dragon wing, seen from above: an arm bone runs from the shoulder out to the
// wrist, three finger bones fan out from the wrist, and the membrane between
// them has a scalloped trailing edge. The membrane is tested in polar
// coordinates around the wrist: each pair of neighbouring points below bounds
// one sector. The last sector reaches back to the body, so it has no scallop.
const DRAGON_WING = (() => {
  const W = [11.2, 9.5];
  const pts = [
    [5, 19.2], // wing tip
    [-0.5, 16],
    [-3.2, 11],
    [1.5, 2.4], // hip
    [8.3, 2.4], // shoulder
  ];
  return {
    W,
    th: pts.map(([u, w]) => {
      const a = Math.atan2(w - W[1], u - W[0]);
      return a < 0 ? a + TAU : a;
    }),
    len: pts.map(([u, w]) => Math.hypot(u - W[0], w - W[1])),
    scallop: [0.3, 0.3, 0.24, 0],
  };
})();

// dragon hide: a row of spines down the back, mottled scales everywhere else.
// `c` is the distance from the spine.
function dragonSkin(u, v, c, e, k) {
  const P = e.pal;
  if (c < 0.42) {
    const s = (u + 40) / 1.4;
    if (s - Math.floor(s) < 0.5) return hit(P.ridge, 1, 0, k);
  }
  const n = vnoise(u * 1.2 + 9, v * 1.2, e.seed);
  return hit(n > 0.7 ? P.dark : c < 1 ? P.back : P.body, 1, 0, k * (0.9 + 0.2 * n));
}

// Parrots, from the side: u points forward and v down.
const PARROT_FEET = 5; // from the middle of a sitting parrot to its feet

// the head around (0, 0): a round skull, bare white skin around the eye, and the big hooked beak
function parrotHead(x, y, e) {
  const P = e.pal;
  if (ell(x, y, 4.1, 1.9, 0.85, 1.6) < 1) return hit(mix(P.beak, [30, 26, 28], 0.6)); // the hook
  if (x > 1.7 && ell(x, y, 2.1, 0.3, 2.6, 2.1) < 1) return y > 1.3 ? hit([36, 32, 36]) : hit(P.beak, 1, 0.1, y < -0.6 ? 1.05 : 0.95);
  if (Math.hypot(x - 0.8, y + 0.4) < 0.62) return hit(e.blink ? [150, 140, 134] : [14, 12, 16]);
  if (ell(x, y, 1.1, 0.2, 1.6, 1.75) < 1) return hit(P.face);
  if (ell(x, y, 0, 0, 2.8, 2.6) < 1) return hit(P.body, 1, 0.1, y < -1 ? 1.08 : 0.95);
  return false;
}

// `t` goes from the shoulder (0) to the tip (1) of a wing, `q` from its front to its back edge
function parrotFeather(P, t, q, k) {
  if (t > 0.56 || q > 0.8) return hit(P.flight, 1, 0.1, k * (((t * 9 + q * 5) | 0) & 1 ? 0.84 : 1.05));
  return hit(t > 0.34 ? P.band : P.body, 1, 0.1, k);
}

function parrotWing(u, v, e, at, k) {
  // the wing tip goes up and down; half way it points at us, and looks short
  const lift = e.wing;
  const tip = lift < 0 ? -5 - 9 * -lift : 5 + 5.5 * lift;
  const t = (v - at[1]) / tip;
  if (t < 0 || t > 1) return false;
  const back = 2.6 + 2.6 * Math.abs(lift);
  const front = at[0] + 3.4 - back * t * t - 2.2 * sq(t) * t;
  const rear = at[0] - 3.6 - back * 1.25 * t + (t > 0.7 ? sq((t - 0.7) * 3.3) * 3.6 : 0);
  if (u >= front || u <= rear) return false;
  const q = (front - u) / (front - rear);
  if (q > 0.88 && ((t * 11) | 0) & 1) return false; // the ends of the feathers
  return parrotFeather(e.pal, t, q, k);
}

function parrotTail(u, v, P, len, r0) {
  // (0, 0) is where it starts, u runs along it
  if (u < 0 || u > len) return false;
  const w = lerp(r0, 0.4, u / len);
  if (Math.abs(v) > w) return false;
  return hit(v > w * 0.25 ? P.under : P.tail, 1, 0, 1 - 0.15 * (u / len));
}

function parrotFlying(u, v, e) {
  const P = e.pal;
  if (parrotWing(u, v, e, [1.6, -0.6], 1)) return true;
  if (parrotHead(u - 7.4, v + 0.9, e)) return true;
  const d = ell(u, v, 1.4, 0.2, 6.4, 2.7);
  if (d < 1) return hit(v > 0.9 ? P.belly : P.body, 1, 0.1, 0.9 + 0.2 * vnoise(u * 0.8 + 9, v * 0.8 + 9, e.seed));
  if (parrotTail(-u - 3.6, v - 0.9 - (-u - 3.6) * 0.07, P, 13, 1.7)) return true;
  return parrotWing(u - 1.8, v, e, [1.6, -0.6], 0.6); // the far wing, in the shade
}

function parrotSitting(u, v, e) {
  const P = e.pal;
  if (parrotHead(u - 1.9, v + 6.6 - (e.nod || 0), e)) return true;
  // along the body, which leans back: s goes down it, w towards the belly
  const s = (v + 1.2) * 0.93 - u * 0.36;
  const w = u * 0.93 + (v + 1.2) * 0.36;
  const wing = ell(s, w, 1.4, -1.0, 6.2, 1.75);
  if (wing < 1) return parrotFeather(P, clamp((s + 4.4) / 11, 0, 1), 0.4, w < -1.6 ? 0.85 : 1);
  if (v > 3.4 && v < 5.2 && (Math.abs(u - 0.5) < 0.55 || Math.abs(u + 1.1) < 0.55)) return hit([96, 88, 84]); // feet
  if (ell(s, w, 0, 0.2, 6, 2.9) < 1) return hit(w > 0.9 ? P.belly : P.body, 1, 0.1, 0.9 + 0.2 * vnoise(u * 0.8 + 9, v * 0.8 + 9, e.seed));
  return parrotTail(s - 4.6, -(w + 0.5), P, 11 * (e.tail ?? 1) + 1, 1.5);
}

/* =========================================================================
   Animals
   Each sampler works in sprite units: +u points the way the animal faces,
   v is lateral. `prep` runs once per frame per animal.
   ========================================================================= */

const ANIMALS = [
  {
    id: "butterflies",
    label: "Butterfly",
    background: "meadow",
    swatch: [50, 135, 255],
    icon: { angle: -90, phase: 0 }, // menu icon: facing up, wings wide open
    radius: 10,
    count: 14,
    speed: 5.2,
    turn: 3.2,
    phaseRate: 9,
    mode: "flow",
    hoverShy: true,
    forages: true, // comes down on the flowers of the meadow
    hint: "Tap to scatter the butterflies",
    direction: 30,
    spread: 0.3,
    trail: { chars: ".'`·", color: [90, 150, 255], life: 1.1, at: [[-4, 0]] },
    variants: [
      { wing: [50, 135, 255], inner: [24, 64, 170], edge: [12, 22, 56] },
      { wing: [92, 176, 255], inner: [38, 92, 200], edge: [16, 30, 70] },
      { wing: [42, 96, 236], inner: [20, 46, 140], edge: [10, 15, 46] },
    ],
    prep(e, sway, t) {
      const c = 0.5 + 0.5 * Math.cos(e.phase);
      e.f = 0.14 + 0.86 * Math.pow(c, 0.75);
      // on a flower, the wings close over the body and open again slowly, to warm up
      if (e.rest) e.f = lerp(e.f, 0.14 + 0.7 * sq(0.5 + 0.5 * Math.sin(t * 1.5 + e.seed)), e.rest);
    },
    wobble(e, t) {
      return 0.55 * Math.sin(t * 1.7 + e.seed * 5) + 0.25 * Math.sin(t * 3.3 + e.seed);
    },
    sample(u, v, e) {
      const av = Math.abs(v);
      const P = e.pal;
      // the proboscis, uncoiled to drink, and grains of pollen on the head and body
      if (e.sip && av < 0.5 && u > 5.9 && u < 5.9 + 2.6 * e.sip) return hit([26, 20, 26]);
      if (e.pollen && av < 1.5 && u > -4 && u < 6.2 && hash2(Math.floor(u * 1.1), Math.floor(v * 1.1), e.seed) < 0.42 * e.pollen) return hit(POLLEN);
      if (ell(u, v, 5.0, 0, 1.15, 1.0) < 1) return hit([30, 40, 72]);
      if (av < 0.7 && u > -5.2 && u < 4.4) return hit([38, 50, 88]);
      if (u > 5.8 && u < 9.3) {
        const cv = 0.45 + (u - 5.8) * 0.5;
        if (Math.abs(av - cv) < 0.5) return glyph(u > 8.4 ? "o" : ".", [150, 180, 240], 0.9);
      }
      if (av < 0.6) return false;
      const w = (av - 0.6) / e.f;
      const d1 = sq((u - 0.8 - 0.42 * w) / 3.7) + sq((w - 4.4) / 4.7);
      const d2 = sq((u + 3.1 + 0.15 * w) / 3.1) + sq((w - 3.3) / 3.7);
      const d = Math.min(d1, d2);
      if (d >= 1) return false;
      const shade = 0.58 + 0.42 * e.f;
      if (d > 0.7) {
        if (vnoise(u * 1.1 + 3, w * 1.1, e.seed) > 0.7) return hit(WHITE, 1, 0, shade);
        return hit(P.edge, 1, 0, shade);
      }
      const c = w < 1.3 ? P.inner : mix(P.inner, P.wing, clamp((w - 1.3) / 2.4, 0, 1));
      return hit(c, 1, 0.35, shade);
    },
  },
  {
    id: "koi",
    label: "Koi",
    background: "pond",
    swatch: [244, 196, 44],
    icon: { angle: 0, phase: 2.2, sway: 0.6, variant: 0 }, // red-and-white koi swimming right
    radius: 13,
    count: 12,
    speed: 4.4,
    turn: 1.1,
    phaseRate: 5,
    mode: "wander",
    feeds: true,
    hint: "Click the water to feed the koi",
    retarget: [2.5, 6],
    direction: 0,
    spread: 0.9,
    trail: { chars: "~-~=", color: [150, 175, 210], life: 1.8, at: [[-10, 0]] },
    variants: [
      { base: [236, 232, 226], patch: [214, 48, 36], thr: 0.5 },
      { base: [236, 232, 226], patch: [205, 45, 35], thr: 0.55, dark: [30, 30, 34] },
      { base: [244, 196, 44], patch: [250, 150, 30], thr: 0.72 },
      { base: [240, 118, 38], patch: [255, 172, 72], thr: 0.68 },
      { base: [214, 220, 228], patch: [176, 186, 202], thr: 0.6 },
    ],
    prep(e, sway) {
      e.amp = 1.3 * (0.35 + sway);
    },
    sample(u, v, e) {
      if (u < -12.6 || u > 8.4) return false;
      const P = e.pal;
      const tw = clamp((8 - u) / 20, 0, 1);
      const vv = v - e.amp * Math.sin(e.phase - u * 0.34) * tw * tw * 1.6;
      const av = Math.abs(vv);
      let hw = 0;
      if (u > 3.6) hw = 3.0 * Math.sqrt(Math.max(0, 1 - sq((u - 3.6) / 4.7)));
      else if (u > -8) hw = 0.75 + 2.25 * Math.pow((u + 8) / 11.6, 1.25);
      if (av < hw) {
        if (u > 5.5 && u < 6.9 && av > hw - 1.15 && av < hw - 0.2) return hit([22, 22, 26]);
        const n = vnoise(u * 0.3 + e.seed * 7, vv * 0.42, e.seed);
        let c = n > P.thr ? P.patch : P.base;
        if (P.dark && vnoise(u * 0.45, vv * 0.5 + 9, e.seed + 3) > 0.68) c = P.dark;
        const k = hw - av < 0.65 ? 0.78 : av < 0.5 ? 1.05 : 1;
        return hit(c, 1, 0.2, k);
      }
      const fin = mix(P.base, WHITE, 0.25);
      if (u > 0.2 && u < 3.4 && ell(u + (av - hw) * 0.45, av, 1.6, hw + 1.1, 1.3, 1.3) < 1) return hit(fin, 0.55);
      if (u <= -7.4) {
        const t = -7.4 - u;
        const fw = 0.55 + t * 0.72;
        if (av < fw && !(t > 3.7 && av < (t - 3.7) * 1.1)) return hit(fin, 0.62);
      }
      return false;
    },
  },
  {
    id: "jellyfish",
    label: "Jellyfish",
    background: "seabed",
    swatch: [232, 56, 182],
    icon: { angle: -90, phase: 0 }, // bell up, tentacles hanging
    scale: 1.35,
    radius: 17,
    count: 9,
    speed: 3.2,
    turn: 0.6,
    phaseRate: 2.6,
    mode: "flow",
    rippleChars: "°",
    hint: "Tap to make the jellyfish pulse away",
    onScare(e) {
      // start a fresh contraction right away
      e.phase = Math.floor(e.phase / TAU) * TAU + TAU + 0.1;
    },
    direction: 0,
    spread: 0.12,
    trail: { chars: "°.o", color: [220, 120, 210], life: 1.4, at: [[-15, -2], [-15, 2]] },
    variants: [
      { bell: [232, 56, 182], core: [255, 172, 230], arm: [240, 112, 202] },
      { bell: [168, 78, 240], core: [226, 182, 255], arm: [190, 122, 250] },
      { bell: [255, 96, 142], core: [255, 192, 208], arm: [255, 132, 172] },
    ],
    prep(e) {
      const c = Math.pow(Math.max(0, Math.sin(e.phase)), 2);
      e.c = c;
      e.Rw = 5.4 * (1 - 0.2 * c);
      e.H = 4.6 * (1 + 0.18 * c);
      e.speedMod = 0.35 + 1.4 * c;
    },
    wobble(e, t) {
      return 0.18 * Math.sin(t * 0.4 + e.seed * 3);
    },
    sample(u, v, e) {
      const av = Math.abs(v);
      const P = e.pal;
      if (u >= -0.5) {
        const d = sq(Math.max(u, 0) / e.H) + sq(v / e.Rw);
        if (d < 1) {
          if (u < 0 && ((Math.floor((v + 40) * 0.8) & 1) === 1)) return false;
          const glow = 1 + 0.35 * e.c;
          if (d < 0.32) return hit(P.core, 0.95, 0.2, glow);
          if (d > 0.78) return hit(P.bell, 0.95, 0, 0.72 * glow);
          return hit(P.bell, 0.95, 0.15, glow);
        }
        return false;
      }
      const depth = -u;
      if (depth > 16) return false;
      const armW = 1.5 + 0.5 * Math.sin(e.phase * 0.8 + depth * 0.6);
      if (depth < 8.5 && av < armW * (1 - depth / 12)) return glyph("$§%&", P.arm, 0.95 - depth * 0.05);
      const pull = 1 - 0.12 * e.c;
      for (let k = -4.3; k <= 4.4; k += 2.15) {
        if (Math.abs(k) < 1) continue;
        const cx = k * pull + 0.9 * Math.sin(e.phase * 0.7 + depth * 0.42 + k) * (depth / 12);
        if (Math.abs(v - cx) < 0.6) return glyph("()|:", P.arm, 0.85 * (1 - depth / 16), 0.8);
      }
      return false;
    },
  },
  {
    id: "dragonflies",
    label: "Dragonfly",
    background: "pond",
    swatch: [50, 220, 120],
    icon: { angle: -90, phase: 0 }, // head up, wings spread
    radius: 13,
    count: 11,
    speed: 8,
    turn: 4,
    phaseRate: 38,
    mode: "wander",
    hoverShy: true,
    hint: "Tap to send the dragonflies darting",
    retarget: [0.8, 2.6],
    direction: 60,
    spread: 0.55,
    trail: { chars: ".·", color: [120, 230, 170], life: 0.9, at: [[-12, 0]] },
    variants: [
      { body: [50, 220, 120], band: [24, 118, 90], eye: [30, 150, 110] },
      { body: [56, 200, 150], band: [20, 96, 80], eye: [24, 130, 100] },
      { body: [62, 170, 255], band: [24, 70, 150], eye: [40, 110, 200] },
    ],
    prep(e, sway, t) {
      e.beat = 0.8 + 0.2 * Math.cos(e.phase);
      const dart = 0.5 + 0.5 * Math.sin(t * 1.3 + e.seed * 9);
      e.speedMod = 0.12 + 1.7 * dart * dart;
    },
    sample(u, v, e) {
      const av = Math.abs(v);
      const P = e.pal;
      if (ell(u, v, 2.6, 0, 1.0, 1.5) < 1) return av > 0.5 ? hit(P.eye) : hit(P.body, 1, 0, 0.8);
      if (ell(u, v, 0.4, 0, 1.9, 1.15) < 1) return hit(P.body, 1, 0.2, 0.9);
      if (u < -1 && u > -12.5 && av < (u > -3 ? 0.62 : 0.5)) {
        return hit(((-u * 0.75) | 0) & 1 ? P.band : P.body, 1, 0.15);
      }
      if (av > 0.6) {
        const w = (av - 0.6) / e.beat;
        for (let k = 0; k < 2; k++) {
          const base = k ? -0.3 : 1.1;
          const tilt = k ? -0.12 : 0.22;
          const len = k ? 5.8 : 6.4;
          const perp = u - base - tilt * w;
          const d = sq((w - len * 0.5 - 0.2) / (len * 0.55)) + sq(perp / 1.15);
          if (d < 1) {
            if (w > len * 0.86 && Math.abs(perp) < 0.6) return hit([70, 84, 98], 0.9);
            return hit([196, 232, 255], d > 0.6 ? 0.55 : 0.38);
          }
        }
      }
      return false;
    },
  },
  {
    id: "frogs",
    label: "Frog",
    background: "pond",
    swatch: [104, 184, 76],
    icon: { angle: -90, phase: 0.1 }, // head up, legs tucked in
    radius: 11,
    count: 10,
    speed: 3.4,
    turn: 2,
    phaseRate: 3.2,
    mode: "wander",
    rippleChars: "o°",
    hint: "Tap to make the frogs leap",
    onScare(e) {
      // kick off a leap immediately
      e.phase = Math.floor(e.phase / TAU) * TAU + TAU + 0.05;
    },
    retarget: [2, 5],
    direction: 0,
    spread: 1,
    trail: { chars: "o°.", color: [120, 190, 150], life: 1.5, at: [[-6, 0]] },
    variants: [
      { skin: [104, 184, 76], spot: [52, 110, 40], eye: [196, 224, 112] },
      { skin: [150, 170, 70], spot: [82, 96, 36], eye: [214, 214, 120] },
      { skin: [72, 170, 130], spot: [30, 100, 80], eye: [170, 226, 160] },
    ],
    prep(e) {
      const s = Math.max(0, Math.sin(e.phase));
      e.ext = 0.5 + 0.5 * Math.sin(e.phase - 0.5);
      e.speedMod = 0.08 + 2.6 * s * s * s;
    },
    sample(u, v, e) {
      const av = Math.abs(v);
      const P = e.pal;
      if (ell(u, av, 3.1, 1.85, 1.0, 1.0) < 1) {
        if (ell(u, av, 3.25, 2.0, 0.48, 0.48) < 1) return hit([16, 22, 16]);
        return hit(P.eye);
      }
      const rv = 3.0 * (1 - 0.28 * Math.max(0, (u - 0.4) / 4.6));
      if (ell(u, v, 0.4, 0, 4.6, rv) < 1) {
        if (vnoise(u * 0.55 + 4, v * 0.55, e.seed) > 0.68) return hit(P.spot);
        return hit(P.skin, 1, 0.15, av < 0.6 ? 1.08 : 1);
      }
      const x = e.ext;
      const kx = lerp(-1.2, -5.2, x);
      const ky = lerp(4.8, 3.4, x);
      const fx = lerp(-4.4, -9.8, x);
      const fy = lerp(4.6, 2.9, x);
      if (segDist(u, av, -2.6, 2.0, kx, ky) < 0.95 || segDist(u, av, kx, ky, fx, fy) < 0.7) return hit(P.skin, 1, 0, 0.84);
      if (ell(u, av, fx - 0.6, fy, 1.3, 1.1) < 1) return hit(P.skin, 0.9, 0, 0.72);
      const hx = lerp(3.8, 3.2, x);
      const hy = lerp(4.2, 4.4, x);
      if (segDist(u, av, 2.0, 2.3, hx, hy) < 0.55) return hit(P.skin, 1, 0, 0.84);
      return false;
    },
  },
  {
    id: "cranes",
    label: "Crane",
    background: "sky",
    swatch: [214, 220, 238],
    icon: { angle: -90, phase: 1.4 }, // flying up, wings half spread (fully open hides the neck)
    scale: 1.15,
    radius: 15,
    count: 8,
    speed: 5.5,
    turn: 0.5,
    phaseRate: 3.4,
    mode: "flow",
    hint: "Tap to turn the flock",
    direction: 315,
    spread: 0.12,
    trail: { chars: "'`.", color: [190, 200, 225], life: 1.0, at: [[-9, 0]] },
    variants: [
      { white: [226, 230, 240], black: [44, 46, 54], feather: [78, 82, 96], crown: [222, 42, 42] },
      { white: [214, 220, 238], black: [50, 54, 62], feather: [88, 92, 106], crown: [210, 52, 52] },
      { white: [172, 180, 196], black: [64, 68, 78], feather: [98, 104, 120], crown: [200, 56, 56] },
    ],
    prep(e) {
      e.f = 0.55 + 0.45 * Math.cos(e.phase);
      e.span = 3.5 + 9.5 * e.f;
    },
    wobble(e, t) {
      return 0.08 * Math.sin(t * 0.5 + e.seed * 2);
    },
    sample(u, v, e) {
      const av = Math.abs(v);
      const P = e.pal;
      if (u > 9.0 && u < 10.8 && av < 0.34) return hit([196, 186, 136]);
      if (ell(u, v, 8.3, 0, 0.95, 0.78) < 1) return u > 8.3 && av < 0.42 ? hit(P.crown) : hit(P.black);
      if (u > 2.3 && u <= 8.3 && av < 0.5) return hit(u > 4.6 ? P.black : P.white);
      if (ell(u, v, -1, 0, 3.8, 1.45) < 1) return hit(P.white, 1, 0.1);
      if (u < -4.4 && u > -6.0 && av < 0.9) return hit(P.black);
      if (u <= -5.6 && u > -10.5 && Math.abs(av - 0.45) < 0.32) return glyph(":|", [130, 130, 136], 0.8);
      if (av >= 1.1 && av < 1.1 + e.span) {
        const w = av - 1.1;
        const s = w / e.span;
        const uf = 1.5 - 1.7 * s - (s > 0.82 ? sq((s - 0.82) * 9) * 0.5 : 0);
        const ub = -2.5 - 1.0 * s + (s > 0.74 ? sq((s - 0.74) * 6.5) : 0);
        if (u < uf && u > ub) {
          if (u - ub < 0.55 && ((w * 1.4) | 0) & 1) return false;
          const shade = 0.72 + 0.28 * e.f;
          if (s > 0.84 || (s < 0.74 && u - ub < (uf - ub) * 0.4)) return hit(P.feather, 1, 0, shade);
          return hit(P.white, 1, 0.1, shade);
        }
      }
      return false;
    },
  },
  {
    id: "crabs",
    label: "Crab",
    background: "beach",
    swatch: [204, 82, 52],
    icon: { angle: -90, phase: 0, state: { open: 0.8 } }, // claws up and open
    scale: 1.2,
    radius: 11,
    count: 10,
    speed: 2.8,
    turn: 2,
    phaseRate: 14,
    mode: "wander",
    hoverShy: true,
    rippleChars: ":.",
    hint: "Tap near the crabs to startle them",
    retarget: [2, 6],
    direction: 90,
    spread: 1,
    facing: Math.PI / 2,
    trail: { chars: ":.;", color: [200, 160, 120], life: 1.6, at: [[0, -5], [0, 5]] },
    variants: [
      { shell: [204, 82, 52], dark: [120, 40, 26], claw: [226, 110, 70] },
      { shell: [226, 124, 48], dark: [140, 64, 26], claw: [240, 150, 80] },
      { shell: [170, 56, 50], dark: [96, 28, 26], claw: [200, 84, 70] },
    ],
    prep(e, sway, t) {
      const walk = 0.5 + 0.5 * Math.sin(t * 0.7 + e.seed * 11);
      e.walk = e.scared > 0 ? 1 : walk > 0.3 ? walk : 0;
      e.speedMod = 1.3 * e.walk;
      e.phaseMod = e.walk;
      e.open = 0.5 + 0.5 * Math.sin(t * 1.7 + e.seed * 4);
    },
    sample(u, v, e) {
      const av = Math.abs(v);
      const P = e.pal;
      const d = ell(u, v, 0, 0, 3.0, 5.0);
      if (d < 1 && u < 3.0) {
        if (vnoise(u * 0.7, v * 0.7 + 5, e.seed) > 0.72) return hit(P.dark);
        if (d > 0.75) return hit(mix(P.shell, P.dark, 0.45));
        return hit(P.shell, 1, 0.15, u > 1 && av < 2 ? 1.15 : 1);
      }
      if (u >= 3.0 && u < 4.4 && Math.abs(av - 1.3) < 0.4) return u > 3.8 ? hit([20, 20, 20]) : hit(P.dark);
      if (segDist(u, av, 2.2, 3.0, 4.2, 4.0) < 0.7) return hit(P.claw, 1, 0, 0.9);
      if (ell(u, av, 5.6, 4.1, 1.9, 1.5) < 1) {
        if (u > 5.9 && Math.abs(av - 4.1) < 0.5 * e.open) return false;
        return hit(P.claw, 1, 0.2);
      }
      const side = v > 0 ? 0 : Math.PI;
      for (let i = 0; i < 4; i++) {
        const ub = 1.0 - i * 1.2;
        const ab = 4.5 - Math.abs(i - 1.5) * 0.2;
        const jig = 0.6 * Math.sin(e.phase + i * 1.9 + side);
        const ku = ub * 1.3 + 0.3 + jig * 0.5;
        const ut = ub * 1.85 - 0.6 + jig;
        if (segDist(u, av, ub, ab, ku, 7.3) < 0.5) return hit(P.shell, 1, 0, 0.85);
        if (segDist(u, av, ku, 7.3, ut, 9.8) < 0.45) return hit(P.dark, 1, 0, 1.15);
      }
      return false;
    },
  },
  {
    id: "turtles",
    label: "Turtle",
    background: "seabed",
    swatch: [196, 140, 64],
    icon: { angle: -90, phase: 0.3 }, // head up, front flippers spread
    scale: 1.25,
    radius: 10,
    count: 7,
    speed: 2.6,
    turn: 0.9,
    phaseRate: 2.4,
    mode: "wander",
    rippleChars: "o°",
    hint: "Tap to make the turtles paddle away",
    retarget: [3, 8],
    direction: 0,
    spread: 0.8,
    trail: { chars: "o°.", color: [150, 196, 220], life: 1.6, at: [[-6, -1], [-6, 1]] },
    variants: [
      { shell: [196, 140, 64], seam: [104, 66, 30], rim: [222, 176, 104], skin: [146, 150, 116] },
      { shell: [118, 150, 80], seam: [56, 78, 38], rim: [156, 182, 110], skin: [150, 166, 128] },
      { shell: [170, 96, 56], seam: [92, 48, 28], rim: [204, 134, 88], skin: [158, 144, 116] },
    ],
    prep(e) {
      // the flippers sweep back on the power stroke, then the turtle glides
      e.stroke = Math.sin(e.phase);
      e.speedMod = 0.45 + 0.85 * Math.max(0, Math.cos(e.phase));
    },
    sample(u, v, e) {
      const av = Math.abs(v);
      const P = e.pal;
      const d = ell(u, v, -0.2, 0, 4.6, 3.6);
      if (d < 1) {
        if (d > 0.8) return hit(P.rim, 1, 0, 0.92);
        let seam;
        if (av < 1.35) {
          // a row of plates along the spine
          const s = (u + 20.6) / 2.2;
          seam = s - Math.floor(s) < 0.24 || av > 1.05;
        } else {
          seam = Math.abs(u - 1.0) < 0.3 || Math.abs(u + 1.5) < 0.3;
        }
        if (seam) return hit(P.seam);
        return hit(P.shell, 1, 0.12, 0.85 + 0.3 * vnoise(u * 0.8 + 3, v * 0.8, e.seed));
      }
      // scaly skin: darker flecks on the head and flippers
      const skin = (k) => hit(vnoise(u * 1.5 + 7, v * 1.5, e.seed) > 0.64 ? mix(P.skin, [30, 32, 26], 0.45) : P.skin, 1, 0, k);
      if (ell(u, v, 5.3, 0, 1.5, 1.15) < 1) {
        if (u > 5.6 && Math.abs(av - 0.62) < 0.28) return hit([24, 26, 22]);
        return skin(1);
      }
      if (u > 3.6 && u < 4.4 && av < 0.8) return hit(P.skin, 1, 0, 0.8);
      // front flippers: broad paddles; the angle is measured from straight ahead
      const a = 1.85 + 0.45 * e.stroke;
      if (inTaper(u, av, 2.2, 2.6, 2.2 + Math.cos(a) * 5.0, 2.6 + Math.sin(a) * 5.0, 1.3, 0.5)) return skin(0.92);
      const b = 2.5 + 0.25 * e.stroke;
      if (inTaper(u, av, -3.4, 2.0, -3.4 + Math.cos(b) * 2.4, 2.0 + Math.sin(b) * 2.4, 0.8, 0.4)) return skin(0.84);
      if (u < -4.6 && u > -5.6 && av < 0.35) return hit(P.skin, 1, 0, 0.8);
      return false;
    },
  },
  {
    id: "fireflies",
    label: "Firefly",
    background: "glade",
    swatch: [222, 240, 96],
    icon: { angle: -90, phase: 0, state: { glow: 0.7, flap: 0.7 } }, // lit up, wings open
    radius: 7,
    count: 24,
    speed: 2.2,
    turn: 2.4,
    phaseRate: 1.4, // one blink per cycle
    mode: "wander",
    rippleChars: "*+·",
    hint: "Tap to make the fireflies flash",
    onScare(e) {
      // skip ahead to the start of a blink
      e.phase = Math.floor(e.phase / TAU) * TAU + TAU + 0.3;
    },
    retarget: [1, 3.5],
    direction: 0,
    spread: 1,
    trail: { chars: ".·", color: [200, 226, 110], life: 1.1, at: [[-3, 0]] },
    variants: [
      { light: [222, 240, 96], body: [58, 46, 34], head: [214, 120, 70] },
      { light: [255, 214, 90], body: [62, 48, 36], head: [220, 110, 80] },
      { light: [150, 250, 130], body: [50, 46, 36], head: [200, 120, 80] },
    ],
    prep(e, sway, t) {
      // a short glow at the start of each cycle, dark the rest of the time
      const p = (e.phase / TAU) % 1;
      e.glow = p < 0.4 ? Math.sin((p / 0.4) * Math.PI) : 0;
      e.flap = 0.55 + 0.45 * Math.sin(t * 46 + e.seed);
      e.speedMod = 0.7 + 0.3 * Math.sin(t * 0.9 + e.seed * 3);
    },
    sample(u, v, e) {
      const av = Math.abs(v);
      const P = e.pal;
      const g = e.glow;
      if (ell(u, v, -1.7, 0, 1.35, 0.95) < 1) return hit(mix([64, 70, 40], P.light, 0.2 + 0.8 * g), 1, 0.3 * g, 1 + 0.5 * g);
      if (ell(u, v, 0.4, 0, 1.6, 0.95) < 1) return hit(P.body);
      if (ell(u, v, 2.1, 0, 0.75, 0.8) < 1) return hit(P.head);
      if (u > 2.8 && u < 3.9 && Math.abs(av - (0.3 + (u - 2.8) * 0.6)) < 0.25) return glyph("'`", [150, 130, 110], 0.7);
      if (g > 0.05) {
        // a soft halo of light around the lantern, then sparks of text
        const r = Math.hypot(u + 1.7, v);
        if (r < 1.2 + 1.6 * g) return hit(P.light, 0.3 * g, 0, 1.1);
        const reach = 2 + 3.2 * g;
        if (r < reach) return glyph("*+·", P.light, (1 - r / reach) * g);
      }
      if (ell(u, av, 0.5, 0.7 + 1.1 * e.flap, 1.3, 0.3 + 1.0 * e.flap) < 1) return hit([150, 160, 185], 0.22);
      return false;
    },
  },
  {
    id: "dragons",
    label: "Dragon",
    background: "forest",
    swatch: [214, 66, 48],
    icon: { angle: -90, phase: 0, state: { iconFire: 1, iconTail: 0.45 } }, // wings spread, a little flame, short tail
    radius: 21,
    scale: 1.05,
    count: 3,
    bokehCount: 1, // one huge blurred dragon in front is plenty
    speed: 6,
    turn: 0.45,
    phaseRate: 3, // slow, heavy wing beats
    mode: "wander",
    rippleChars: "*+·",
    hint: "Tap a dragon to make it breathe fire",
    sceneHints: { forest: "Tap a dragon to set the forest on fire", seabed: "Tap a dragon to make it blow bubbles" },
    onScare(e, x, y) {
      e.scared = 0; // dragons don't flee
      if (e.bokeh || e.leaving || !touchesSprite(e, x, y)) return;
      // a tap mid-breath keeps the fire going instead of restarting it
      e.igniteLeft = e.fire > 0 ? Math.min(3, (e.igniteLeft || 0) + 1) : 2; // trees this breath may set alight
      e.fire = e.fire > 0 ? Math.max(e.fire, FIRE_TIME - 0.15) : FIRE_TIME;
      e.snort = 0;
      e.retargetAt = simTime + FIRE_TIME + rand(0.5, 1.5); // hold course while breathing
    },
    retarget: [4, 9],
    direction: 0,
    spread: 1,
    trail: { chars: "°·.", color: [170, 120, 100], life: 1.4, at: [[-17, 0]] },
    variants: [
      { body: [214, 66, 48], back: [176, 46, 36], dark: [132, 32, 28], ridge: [250, 186, 90], wing: [204, 74, 60], wingIn: [142, 40, 42], bone: [96, 24, 22], horn: [240, 226, 192], eye: [255, 226, 110] },
      { body: [58, 176, 112], back: [38, 136, 88], dark: [24, 94, 62], ridge: [222, 232, 140], wing: [62, 160, 120], wingIn: [30, 100, 80], bone: [16, 58, 44], horn: [236, 232, 196], eye: [255, 184, 70] },
      { body: [122, 98, 196], back: [92, 72, 160], dark: [60, 46, 116], ridge: [196, 170, 255], wing: [110, 88, 184], wingIn: [64, 50, 124], bone: [34, 26, 72], horn: [226, 218, 240], eye: [255, 136, 80] },
    ],
    prep(e, sway, t) {
      const c = 0.5 + 0.5 * Math.cos(e.phase);
      e.f = 0.42 + 0.58 * Math.pow(c, 0.45); // wing span seen from above; open most of the time
      e.tw = t * 1.6 + e.seed * 0.37; // tail wave
      e.amp = 0.7 + 2.2 * sway;
      // the downstroke pushes, the upstroke glides
      e.speedMod = 0.85 + 0.25 * Math.sin(e.phase);
      if (e.fire > 0) {
        e.speedMod *= 0.5;
        e.phaseMod = 1.4;
      }
    },
    update(e, dt, t) {
      e.wet = underwater(); // under water, bubbles instead of fire
      // fire breath, started by a tap
      if (e.fire > 0) {
        e.fire = Math.max(0, e.fire - dt);
        e.fireAmt = Math.min(1, (FIRE_TIME - e.fire) / 0.15) * Math.min(1, e.fire / 0.4);
        if (e.wet) {
          e.emit = (e.emit || 0) + dt * 24 * e.fireAmt;
          for (; e.emit >= 1; e.emit--) spawnFlame(e, 4, 20.4, rand(-0.3, 0.3), BUBBLE_BREATH);
          e.emitEmber = (e.emitEmber || 0) + dt * 30 * e.fireAmt;
          for (; e.emitEmber >= 1; e.emitEmber--) spawnFlame(e, 4, 20.6, 0, BUBBLE_FIZZ);
        } else {
          e.emit = (e.emit || 0) + dt * 150 * e.fireAmt;
          for (; e.emit >= 1; e.emit--) spawnFlame(e, 0, 20.6, rand(-0.3, 0.3), BREATH);
          e.emitEmber = (e.emitEmber || 0) + dt * 34 * e.fireAmt;
          for (; e.emitEmber >= 1; e.emitEmber--) spawnFlame(e, 1, 20.8, 0, BREATH_EMBER);
        }
      } else {
        e.fireAmt = 0;
      }
      // now and then, a snort of sparks from the nostrils
      e.ember = Math.max(0, (e.ember || 0) - dt * 1.5);
      if (e.nextSnort === undefined) e.nextSnort = t + rand(1, 5);
      if (t >= e.nextSnort) {
        e.nextSnort = t + rand(3.5, 9);
        if (!(e.fire > 0) && !e.leaving && e.fade > 0.8) e.snort = rand(0.35, 0.7);
      }
      if (e.snort > 0) {
        e.snort -= dt;
        if (!e.wet) e.ember = 1;
        e.emitSnort = (e.emitSnort || 0) + dt * (e.wet ? 16 : 44);
        for (; e.emitSnort >= 1; e.emitSnort--) {
          const side = Math.random() < 0.5 ? -0.5 : 0.5;
          if (e.wet) {
            spawnFlame(e, 4, 20.2, side, SNORT_BUBBLE);
            continue;
          }
          spawnFlame(e, 1, 20.2, side, SNORT_EMBER);
          if (Math.random() < 0.35) spawnFlame(e, 0, 20.2, side, SNORT_PUFF);
        }
      }
    },
    sample(u, v, e) {
      const av = Math.abs(v);
      if (av > 19.5 || u < -20.5) return false;
      const P = e.pal;
      if (u > 14) {
        const hot = e.wet ? 0 : e.fireAmt || 0; // no glowing snout under water
        if (ell(u, v, 18.7, 0, 1.6, 1.1) < 1 || ell(u, v, 16.6, 0, 2.5, 1.85) < 1) {
          if (Math.abs(u - 17) < 0.55 && Math.abs(av - 1.15) < 0.42) return hit(P.eye, 1, 0, 1.1);
          if (Math.abs(u - 19.7) < 0.42 && Math.abs(av - 0.5) < 0.3) {
            const glow = Math.max(e.ember || 0, hot);
            return hit(mix([30, 16, 14], [255, 150, 50], glow), 1, 0, 1 + 0.4 * glow);
          }
          if (hot > 0 && u > 19.4) return hit(mix(P.body, [255, 190, 80], hot), 1, 0, 1.1);
          return dragonSkin(u, v, av, e, 1);
        }
        // the menu icon has no particles, so it draws a small flame instead
        if (e.iconFire && u > 20 && u < 20 + 9 * e.iconFire) {
          const t = (u - 20) / (9 * e.iconFire);
          const w = 0.5 + 2.8 * t * e.iconFire;
          if (av < w) return hit(fireColor(1 - 0.7 * t - 0.3 * (av / w)), 1);
        }
      }
      // horns sweep back from the brow
      if (u > 12 && u < 17 && av < 3.6 && inTaper(u, av, 16, 1.3, 12.6, 3.2, 0.7, 0.24)) return hit(P.horn);
      if (u > 8.5 && av < 1.6 && inTaper(u, v, 14.8, 0, 9.7, 0, 1.0, 1.5)) return dragonSkin(u, v, av, e, 0.96); // neck
      if (ell(u, v, 6.1, 0, 5.4, 2.7) < 1) return dragonSkin(u, v, av, e, 1); // body
      if (inTaper(u, av, 9.5, 1.6, 11.3, 3.0, 0.6, 0.32)) return hit(P.back, 1, 0, 0.85); // forelegs
      if (inTaper(u, av, 2.6, 2.0, -0.4, 3.7, 0.8, 0.4)) return hit(P.back, 1, 0, 0.85); // hind legs
      // the menu icon can shorten the tail, so the wings get more room
      const tu = e.iconTail ? 1.6 - (1.6 - u) / e.iconTail : u;
      if (tu < 1.8 && av < e.amp + 1.8) {
        // a long tail that waves from side to side, ending in a spade
        const t = clamp((1.6 - tu) / 18.4, 0, 1);
        const cv = e.amp * Math.pow(t, 1.3) * Math.sin(e.tw - t * 3.6);
        const dv = Math.abs(v - cv);
        if (tu > -16.8 && dv < lerp(1.7, 0.55, t)) return dragonSkin(u, v, dv, e, 0.94);
        if (Math.abs(tu + 17.9) / 2 + dv / 1.4 < 1) return hit(P.ridge, 1, 0, 0.9);
      }
      if (av < 1.2 || u < -4 || u > 13.2) return false;

      // wings: flapping squeezes them sideways, as seen from above
      const w = av <= 2.2 ? av : 2.2 + (av - 2.2) / e.f;
      if (w > 19.5) return false;
      const shade = 0.55 + 0.45 * e.f;
      const D = DRAGON_WING;
      const [wu, ww] = D.W;
      // the arm and the outer finger form the leading edge
      if (inTaper(u, w, 8.3, 2.4, wu, ww, 0.9, 0.65)) return hit(P.back, 1, 0, shade);
      if (inTaper(u, w, wu, ww, 12.6, 10.1, 0.5, 0.2)) return hit(P.horn, 1, 0, shade); // thumb claw
      if (inTaper(u, w, wu, ww, 5, 19.2, 0.65, 0.2)) return hit(P.back, 1, 0, shade);
      if (inTaper(u, w, wu, ww, -0.5, 16, 0.5, 0.18)) return hit(P.bone, 1, 0, shade);
      if (inTaper(u, w, wu, ww, -3.2, 11, 0.48, 0.18)) return hit(P.bone, 1, 0, shade);
      const du = u - wu;
      const dw = w - ww;
      let th = Math.atan2(dw, du);
      if (th < 0) th += TAU;
      const T = D.th;
      if (th < T[0] || th > T[T.length - 1]) return false;
      let n = 0;
      while (th > T[n + 1]) n++;
      const s = (th - T[n]) / (T[n + 1] - T[n]);
      const edge = lerp(D.len[n], D.len[n + 1], s) * (1 - D.scallop[n] * Math.sin(Math.PI * s));
      const q = Math.hypot(du, dw) / edge;
      if (q >= 1) return false;
      if (q > 0.93) return hit(P.bone, 1, 0, shade * 1.1);
      const c = mix(P.wingIn, P.wing, clamp(q * 1.2 - 0.1, 0, 1));
      return hit(c, 0.95, 0, shade * (0.92 + 0.16 * vnoise(u * 0.6, w * 0.6, e.seed + 7)));
    },
  },
  {
    id: "schools",
    label: "Fish school",
    background: "seabed",
    swatch: [90, 190, 255],
    icon: { angle: 0, phase: 2.2, sway: 0.6 }, // a little fish swimming right
    radius: 13, // the koi's shape, drawn small
    scale: 0.42,
    count: 36,
    speed: 15,
    turn: 2.6,
    phaseRate: 9,
    mode: "wander",
    school: true,
    bokehCount: 1,
    hint: "Move the mouse near a school of fish",
    retarget: [3, 7],
    direction: 0,
    spread: 1,
    trail: { chars: "·.", color: [140, 180, 220], life: 0.9, at: [[-11, 0]] },
    // one palette per school, in the koi's format: a body colour with patches
    variants: [
      { base: [96, 196, 255], patch: [40, 80, 170], thr: 0.6 },
      { base: [210, 218, 230], patch: [120, 134, 160], thr: 0.62 },
      { base: [255, 206, 72], patch: [226, 140, 34], thr: 0.6 },
      { base: [255, 128, 76], patch: [200, 60, 42], thr: 0.6 },
      { base: [140, 232, 156], patch: [48, 140, 96], thr: 0.62 },
    ],
    init(e, opts) {
      e.orbit = rand(0, TAU);
      e.ring = Math.random();
      if (opts.bokeh) return;
      // join the school with the fewest fish, next to its members
      const n = clamp(Math.round(desiredCount(this) / 7), 2, 5);
      const size = new Array(n).fill(0);
      const mate = [];
      for (const o of entities) {
        if (o.A !== this || o.leaving || o.bokeh || o.school >= n) continue;
        size[o.school]++;
        mate[o.school] = o;
      }
      e.school = size.indexOf(Math.min(...size));
      e.pal = this.variants[e.school % this.variants.length];
      // a school swims at one depth, rather near the surface, so its fish look alike
      const m = mate[e.school];
      e.z = m ? clamp(m.z + rand(-0.05, 0.05), 0, 1) : rand(0.7, 1);
      if (m && !opts.x) {
        e.x = m.x + rand(-6, 6) * R.cell;
        e.y = m.y + rand(-6, 6) * R.cell;
        e.heading = m.heading + rand(-0.3, 0.3);
      }
    },
    onScare(e) {
      // a click scatters the school, and it keeps away from the mouse a moment
      const S = schoolState(this, e.school);
      S.followUntil = 0;
      S.calmUntil = simTime + 1.6;
    },
    prep(e, sway) {
      ANIMAL_BY_ID.koi.prep(e, sway);
    },
    sample(u, v, e) {
      return ANIMAL_BY_ID.koi.sample(u, v, e);
    },
  },
  {
    id: "parrots",
    label: "Parrot",
    background: "jungle",
    swatch: [218, 48, 44],
    icon: { angle: 0, phase: 0, state: { perch: 1, tail: 0.25, flip: 1 } }, // sitting, with a short tail
    scale: 1.1,
    radius: 19,
    count: 7,
    bokehCount: 1,
    speed: 7,
    turn: 1.3,
    phaseRate: 7.5,
    mode: "flow",
    profile: true, // drawn from the side: it never flies on its back
    roosts: true, // sits on the branches of the tropical forest
    hint: "Tap to ruffle the parrots' feathers",
    direction: 90,
    spread: 0.25,
    trail: { chars: "'`,", color: [230, 170, 90], life: 1.0, at: [[-15, 2]] },
    // macaws: `body` also covers the shoulders, then come a band and the long feathers
    variants: [
      { body: [218, 48, 44], belly: [186, 36, 38], band: [246, 196, 56], flight: [44, 104, 214], tail: [206, 42, 44], under: [52, 96, 200], face: [240, 234, 224], beak: [232, 220, 196] },
      { body: [36, 124, 222], belly: [246, 184, 48], band: [40, 150, 200], flight: [28, 70, 170], tail: [44, 124, 214], under: [240, 180, 50], face: [238, 236, 226], beak: [58, 54, 60] },
      { body: [74, 176, 72], belly: [104, 194, 84], band: [226, 62, 52], flight: [36, 108, 206], tail: [212, 66, 54], under: [60, 130, 210], face: [236, 226, 208], beak: [226, 190, 112] },
    ],
    init(e, opts) {
      if (!opts.bokeh) e.z = lerp(0.4, 1, e.z);
      e.flip = 1;
      e.mirror = Math.random() < 0.5; // half of them fly the other way
      if (e.mirror) e.heading = e.target = Math.PI - e.heading;
    },
    prep(e, sway, t) {
      const c = Math.cos(e.heading);
      if (!e.perch && Math.abs(c) > 0.15) e.flip = c > 0 ? 1 : -1;
      // a few wing beats, then a glide with the wings held a little up
      const glide = e.scared > 0 ? 0 : clamp(Math.sin(t * 0.8 + e.seed) * 3 - 1.2, 0, 1);
      const beat = Math.sin(e.phase);
      e.wing = lerp(Math.sign(beat) * Math.pow(Math.abs(beat), 0.6), -0.6, glide);
      // sitting, it looks around, nods and blinks
      const look = vnoise(t * 0.9, e.seed, 3);
      e.nod = look > 0.62 ? 0.9 * Math.sin(t * 7) : 0;
      e.blink = (t * 0.35 + e.seed * 0.37) % 1 < 0.05;
    },
    wobble(e, t) {
      return 0.25 * Math.sin(t * 0.7 + e.seed * 3);
    },
    onScare(e) {
      // a few feathers come loose and float off
      if (e.bokeh || e.leaving) return;
      for (let n = 0; n < 4; n++) {
        const a = rand(0, TAU);
        const sp = rand(3, 9) * R.cell;
        addParticle(2, e.x, e.y, Math.cos(a) * sp, Math.sin(a) * sp, rand(1.4, 2.6), 0.3, pick("'`,~"), { col: pick([e.pal.body, e.pal.band, e.pal.flight]), a: 2.2 });
      }
    },
    sample(u, v, e) {
      return e.perch ? parrotSitting(u, v * e.flip, e) : parrotFlying(u, v * e.flip, e);
    },
  },
];

// the shared state of each school of an animal with `school: true`
function schoolState(A, id) {
  A.schools ||= [];
  return (A.schools[id] ||= { target: rand(0, TAU), retargetAt: 0, followUntil: 0, calmUntil: 0 });
}

const ANIMAL_BY_ID = Object.fromEntries(ANIMALS.map((a) => [a.id, a]));

/* =========================================================================
   Settings
   ========================================================================= */

const STORAGE_KEY = "asciiNewtab.v1";

function defaultTune() {
  return Object.fromEntries(ANIMALS.map((a) => [a.id, { direction: a.direction, spread: a.spread }]));
}

const DEFAULTS = {
  animal: "butterflies",
  name: "",
  clock24: false,
  shortcuts: true,
  suggest: true, // suggestions under the search bar (see search.js)
  density: 1,
  speed: 1,
  size: 1,
  depth: 0.6,
  sway: 0.5,
  cell: 9,
  trails: true,
  bokeh: true,
  random: false,
  reach: 220,
  scare: 1,
  tune: defaultTune(),
  backgrounds: {}, // animal id → background id picked by the user; the others have their own (see ANIMALS)
  stocks: DEFAULT_STOCKS, // [{ symbol, name }], the stocks of the Widgets menu (see widgets.js)
  widgets: [], // ids of the widgets shown around the search bar (see widgets.js)
  widgetPos: {}, // widget id → its place: column and height (see widgets.js)
  weatherPlace: null, // { name, country, lat, lon } for the weather widget
};

let settings = structuredClone(DEFAULTS);

// Firefox exposes the promise-based `browser` namespace to extension pages.
// When newtab.html is opened as a plain file there is no API at all, and the
// page falls back to localStorage, Google search and no top sites.
const ext = globalThis.browser ?? globalThis.chrome ?? null;
const hasExtStorage = !!(ext && ext.storage && ext.storage.sync);

async function loadSettings() {
  let saved = null;
  try {
    if (hasExtStorage) {
      const res = await ext.storage.sync.get(STORAGE_KEY);
      saved = res[STORAGE_KEY] || null;
    } else {
      saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    }
  } catch {
    saved = null;
  }
  settings = sanitizeSettings(saved);
}

// Stored settings can come from older versions, another device or a corrupted
// sync entry, so every field is type-checked and clamped before use.
function sanitizeSettings(raw) {
  const s = structuredClone(DEFAULTS);
  if (!raw || typeof raw !== "object") return s;
  const ranges = Object.fromEntries(CONTROLS.filter((c) => c.type === "range").map((c) => [c.key, c]));
  const num = (v, c, fallback) => (typeof v === "number" && Number.isFinite(v) ? clamp(v, c.min, c.max) : fallback);

  for (const key of Object.keys(DEFAULTS)) {
    if (key === "tune" || !(key in raw)) continue;
    const v = raw[key];
    const def = DEFAULTS[key];
    if (typeof def === "boolean") s[key] = typeof v === "boolean" ? v : def;
    else if (typeof def === "number") s[key] = ranges[key] ? num(v, ranges[key], def) : typeof v === "number" && Number.isFinite(v) ? v : def;
    else if (typeof def === "string") s[key] = typeof v === "string" ? v : def;
  }
  s.name = s.name.slice(0, 40);
  s.backgrounds = orderBackgrounds(raw.backgrounds);
  s.stocks = cleanStocks(raw.stocks);
  s.widgets = orderWidgets(raw.widgets, s.stocks);
  s.widgetPos = cleanWidgetPos(raw.widgetPos, s.widgets);
  s.weatherPlace = cleanPlace(raw.weatherPlace);
  if (!ANIMAL_BY_ID[s.animal]) s.animal = DEFAULTS.animal;

  const tune = raw.tune && typeof raw.tune === "object" ? raw.tune : {};
  for (const A of ANIMALS) {
    const t = tune[A.id] && typeof tune[A.id] === "object" ? tune[A.id] : {};
    s.tune[A.id] = {
      direction: num(t.direction, ranges.direction, A.direction),
      spread: num(t.spread, ranges.spread, A.spread),
    };
  }
  return s;
}

let saveTimer = 0;
function saveSettings() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      if (hasExtStorage) ext.storage.sync.set({ [STORAGE_KEY]: settings }).catch(() => {});
      else localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      /* storage is best effort */
    }
  }, 250);
}

/* =========================================================================
   Renderer
   ========================================================================= */

const world = document.getElementById("world"); // ASCII glyphs, full size
const bokehCanvas = document.getElementById("bokeh"); // one pixel per cell
const ctx = world.getContext("2d");

const BG = [13, 16, 22];
const BG_PACKED = (255 << 24) | (BG[2] << 16) | (BG[1] << 8) | BG[0];
const GRID_LINE = "rgba(5, 6, 9, 0.94)";

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

const R = {
  dpr: 1,
  W: 0,
  H: 0,
  cell: 9,
  cols: 0,
  rows: 0,
  line: 1,
  lo: document.getElementById("pixels"),
  loCtx: null,
  img: null,
  buf: null,
  blo: bokehCanvas,
  bloCtx: null,
  bimg: null,
  bbuf: null,
  vig: null, // vignette: brightness of each cell, out of 256
  occ: null,
  tLife: null,
  tChar: null,
  tCol: null,
  heat: null,
  smoke: null,
  font: "",
};
R.loCtx = R.lo.getContext("2d", { alpha: false });
R.bloCtx = R.blo.getContext("2d");
R.bb = [0, 0, 0, 0]; // cells covered by out-of-focus animals this frame
R.grid = document.createElement("canvas");
R.bokehDrawn = true; // so the first frame decides whether the layer shows

function resize() {
  R.dpr = window.devicePixelRatio || 1;
  R.W = Math.round(window.innerWidth * R.dpr);
  R.H = Math.round(window.innerHeight * R.dpr);
  R.cell = Math.max(4, Math.round(settings.cell * R.dpr));
  R.line = Math.max(1, Math.round(R.dpr));
  R.cols = Math.ceil(R.W / R.cell) + 1;
  R.rows = Math.ceil(R.H / R.cell) + 1;

  world.width = R.W;
  world.height = R.H;
  R.lo.width = R.blo.width = R.cols;
  R.lo.height = R.blo.height = R.rows;
  // CSS size: whole device pixels per cell, so the enlarged cells stay crisp
  world.style.width = `${R.W / R.dpr}px`;
  world.style.height = `${R.H / R.dpr}px`;
  for (const c of [R.lo, R.blo]) {
    c.style.width = `${(R.cols * R.cell) / R.dpr}px`;
    c.style.height = `${(R.rows * R.cell) / R.dpr}px`;
  }
  R.img = R.loCtx.createImageData(R.cols, R.rows);
  R.buf = new Uint32Array(R.img.data.buffer);
  R.bimg = R.bloCtx.createImageData(R.cols, R.rows);
  R.bbuf = new Uint32Array(R.bimg.data.buffer);
  R.bplanes = new Float32Array(R.cols * R.rows * 4);
  R.btemp = new Float32Array(R.cols * R.rows * 4);

  const n = R.cols * R.rows;
  R.occ = new Int16Array(n);
  R.tLife = new Float32Array(n);
  R.tChar = new Uint8Array(n);
  R.tCol = new Uint8Array(n * 3);
  R.heat = new Float32Array(n);
  R.smoke = new Float32Array(n);
  applyBackground();

  R.font = `600 ${Math.round(R.cell * 1.02)}px "Geist Mono", ui-monospace, monospace`;
  computeVignette();
  // the grid lines, drawn once: each frame starts from a copy of them
  R.grid.width = R.W;
  R.grid.height = R.H;
  const gg = R.grid.getContext("2d");
  gg.fillStyle = GRID_LINE;
  for (let i = 0; i <= R.cols; i++) gg.fillRect(i * R.cell, 0, R.line, R.H);
  for (let j = 0; j <= R.rows; j++) gg.fillRect(0, j * R.cell, R.W, R.line);
}

// The vignette darkens the cells themselves: as a layer of its own over the
// whole page, Firefox had to blend it in again on every frame.
function computeVignette() {
  const c = document.createElement("canvas");
  c.width = R.cols;
  c.height = R.rows;
  const g = c.getContext("2d", { willReadFrequently: true });
  // the same gradient as before, drawn at one pixel per cell (pixel centres are cell centres)
  const s = 1 / R.cell;
  const rg = g.createRadialGradient((R.W / 2) * s, R.H * 0.45 * s, Math.min(R.W, R.H) * 0.2 * s, (R.W / 2) * s, R.H * 0.5 * s, Math.hypot(R.W, R.H) * 0.62 * s);
  rg.addColorStop(0, "rgba(0,0,0,0)");
  rg.addColorStop(1, "rgba(0,0,0,0.55)");
  g.fillStyle = rg;
  g.fillRect(0, 0, R.cols, R.rows);
  const d = g.getImageData(0, 0, R.cols, R.rows).data;
  R.vig = new Uint16Array(R.cols * R.rows);
  for (let n = 0; n < R.vig.length; n++) R.vig[n] = 256 - d[n * 4 + 3];
}

function applyVignette(buf) {
  const vig = R.vig;
  for (let n = 0; n < buf.length; n++) {
    const m = vig[n];
    if (m >= 256) continue;
    const p = buf[n];
    buf[n] = 0xff000000 | (((((p >>> 16) & 255) * m) >> 8) << 16) | (((((p >>> 8) & 255) * m) >> 8) << 8) | (((p & 255) * m) >> 8);
  }
}

// Out-of-focus foreground animals are drawn one pixel per cell; blurring that
// small image here (two 3-cell box blurs each way, on premultiplied colours)
// and letting the compositor enlarge it smoothly costs far less than a CSS
// blur over the whole page.
function blurBokeh(i0, i1, j0, j1) {
  const cols = R.cols;
  const src = R.bbuf;
  const P = R.bplanes; // r, g, b, a planes, cols * rows each
  const T = R.btemp;
  const n = cols * R.rows;
  // the outermost cells stay empty: they are the zero border of the sums
  const rows = R.rows;
  for (let i = 0; i < cols; i++) src[i] = src[(rows - 1) * cols + i] = 0;
  for (let j = 0; j < rows; j++) src[j * cols] = src[j * cols + cols - 1] = 0;
  i0 = Math.max(1, i0 - 3);
  i1 = Math.min(cols - 2, i1 + 3);
  j0 = Math.max(1, j0 - 3);
  j1 = Math.min(rows - 2, j1 + 3);
  if (i0 > i1 || j0 > j1) return;
  // a one-cell border of zeros around the area, so the sums need no checks
  for (let j = j0 - 1; j <= j1 + 1; j++) {
    for (let i = i0 - 1; i <= i1 + 1; i++) {
      const k = j * cols + i;
      const p = src[k];
      const a = (p >>> 24) * (0.6 / 255); // the layer's opacity, baked in
      const inside = i >= i0 && i <= i1 && j >= j0 && j <= j1 ? 1 : 0;
      P[k] = (p & 255) * a * inside;
      P[n + k] = ((p >>> 8) & 255) * a * inside;
      P[2 * n + k] = ((p >>> 16) & 255) * a * inside;
      P[3 * n + k] = a * inside;
      T[k] = T[n + k] = T[2 * n + k] = T[3 * n + k] = 0;
    }
  }
  const third = 1 / 3;
  for (let pass = 0; pass < 2; pass++) {
    for (let c = 0; c < 4 * n; c += n) {
      for (let j = j0; j <= j1; j++) {
        const row = c + j * cols;
        for (let i = i0; i <= i1; i++) T[row + i] = (P[row + i - 1] + P[row + i] + P[row + i + 1]) * third;
      }
      for (let j = j0; j <= j1; j++) {
        const row = c + j * cols;
        for (let i = i0; i <= i1; i++) P[row + i] = (T[row + i - cols] + T[row + i] + T[row + i + cols]) * third;
      }
    }
  }
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const k = j * cols + i;
      const a = P[3 * n + k];
      if (a < 0.004) {
        src[k] = 0;
        continue;
      }
      const inv = 1 / a;
      const r = Math.min(255, P[k] * inv) | 0;
      const g = Math.min(255, P[n + k] * inv) | 0;
      const b = Math.min(255, P[2 * n + k] * inv) | 0;
      src[k] = (((a * 255) | 0) << 24) | (b << 16) | (g << 8) | r;
    }
  }
}

/* ---------- entities ---------- */

let entities = [];
let bokehs = [];
let seedCounter = 1;
let simTime = 0;
let current = DEFAULTS.animal; // the animal shown in this tab (can differ from the saved pick in random mode)
const pointer = { x: -1e9, y: -1e9, active: false };
const foods = []; // koi pellets: { x, y, vx, vy, age, life, tint }
const ripples = []; // tap feedback: { x, y, age, dur, maxR, chars, color }

function scaleFor(e) {
  const far = 1 - settings.depth * 0.62;
  return settings.size * (e.A.scale || 1) * lerp(far, 1.12, e.z) * (e.bokeh ? 1.7 : 1) * (e.alt === undefined ? 1 : lerp(0.8, 1, e.alt)); // smaller when it comes down
}

// Where the front of the drawing points. Animals drawn from the side only tilt a
// little: `flip` turns them to face left (see their sampler).
function spriteAngle(e) {
  if (!e.A.profile) return e.heading + (e.A.facing || 0);
  const level = e.flip < 0 ? Math.PI : 0;
  return e.perch ? level : level + clamp(angleDiff(e.heading, level), -0.35, 0.35);
}

function makeEntity(A, opts = {}) {
  const tune = settings.tune[A.id];
  const dirRad = ((tune.direction - 90) * Math.PI) / 180;
  const e = {
    A,
    x: opts.x ?? rand(0, R.W),
    y: opts.y ?? rand(0, R.H),
    z: opts.z ?? Math.pow(Math.random(), 0.85),
    seed: (seedCounter++ * 2654435761) >>> 16,
    pal: pick(A.variants),
    phase: rand(0, TAU),
    rateMul: rand(0.85, 1.15),
    speedMul: rand(0.75, 1.25),
    baseOff: rand(-1, 1),
    heading: 0,
    target: 0,
    retargetAt: 0,
    fade: opts.fade ?? 0,
    leaving: false,
    bokeh: !!opts.bokeh,
    speedMod: 1,
    phaseMod: 1,
    lastTrail: -1,
    trailFlip: 0,
    scared: 0,
    scareX: 0,
    scareY: 0,
  };
  e.heading = e.target = dirRad + (A.mode === "flow" ? e.baseOff * Math.PI * tune.spread * 0.35 : rand(-1, 1) * Math.PI * tune.spread);
  if (A.init) A.init(e, opts);
  return e;
}

function desiredCount(A) {
  const area = (window.innerWidth * window.innerHeight) / (1440 * 900);
  return Math.max(1, Math.round(A.count * settings.density * clamp(area, 0.35, 2.2)));
}

function syncPopulation(initial = false) {
  const A = ANIMAL_BY_ID[current];
  const live = entities.filter((e) => !e.leaving && e.A === A);
  const want = desiredCount(A);
  if (live.length < want) {
    for (let i = live.length; i < want; i++) entities.push(makeEntity(A, { fade: initial ? 1 : 0 }));
  } else if (live.length > want) {
    live.slice(want).forEach((e) => (e.leaving = true));
  }
  const bWant = settings.bokeh && !reducedMotion.matches ? (A.bokehCount ?? 2) : 0;
  bokehs = bokehs.filter((b) => b.A === A || b.fade > 0);
  bokehs.forEach((b) => {
    if (b.A !== A) b.leaving = true;
  });
  const liveB = bokehs.filter((b) => !b.leaving);
  for (let i = liveB.length; i < bWant; i++) bokehs.push(makeEntity(A, { bokeh: true, z: 1, fade: initial ? 1 : 0 }));
  liveB.slice(bWant).forEach((b) => (b.leaving = true));
}

function showAnimal(id) {
  if (!ANIMAL_BY_ID[id] || id === current) return false;
  current = id;
  applyBackground();
  entities.forEach((e) => (e.leaving = true));
  bokehs.forEach((b) => (b.leaving = true));
  foods.length = 0;
  syncPopulation();
  showHint();
  return true;
}

function switchAnimal(id) {
  showAnimal(id); // may already be on screen in random mode: picking it still counts
  settings.animal = id;
  rememberShown(id);
  saveSettings();
}

/* ---------- taps: feeding and startling ---------- */

function tapReach() {
  return settings.reach * R.dpr;
}

function addRipple(x, y, opts = {}) {
  ripples.push({ x, y, age: 0, dur: opts.dur ?? 0.9, maxR: opts.maxR ?? 6, chars: opts.chars ?? "·", color: opts.color ?? [200, 210, 230] });
  if (ripples.length > 24) ripples.shift();
}

function tap(x, y) {
  const A = ANIMAL_BY_ID[current];
  const pale = mix(A.swatch, WHITE, 0.55);
  hideHint();

  if (A.feeds) {
    const n = 6 + ((Math.random() * 4) | 0);
    for (let i = 0; i < n; i++) {
      const a = rand(0, TAU);
      const r = Math.sqrt(Math.random()) * 4.5 * R.cell; // spread out, so the koi don't all pile onto one spot
      const s = rand(0.6, 2.2) * R.cell;
      foods.push({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, vx: Math.cos(a) * s, vy: Math.sin(a) * s, age: 0, life: rand(14, 18), tint: rand(0.85, 1.12) });
    }
    while (foods.length > 80) foods.shift();
    addRipple(x, y, { dur: 1.3, maxR: 7, chars: "~", color: [150, 185, 220] });
    return;
  }

  const reach = tapReach();
  for (const e of entities) {
    if (e.leaving) continue;
    const dx = e.x - x;
    const dy = e.y - y;
    const d = Math.hypot(dx, dy) || 1;
    const lim = reach + A.radius * scaleFor(e) * R.cell;
    if (d > lim) continue;
    const s = 0.45 + 0.55 * (1 - d / lim);
    e.scared = Math.max(e.scared, s);
    e.scareX = dx / d;
    e.scareY = dy / d;
    if (A.onScare) A.onScare(e, x, y);
  }
  addRipple(x, y, { dur: 0.75, maxR: Math.max(4, (reach / R.cell) * 0.45), chars: A.rippleChars || "·", color: pale });
}

// Is the tap point on the animal's drawn shape, or within `slack` pixels of it?
function touchesSprite(e, x, y, slack = Math.max(3 * R.cell, tapReach() * 0.2)) {
  const k = scaleFor(e);
  const ang = spriteAngle(e);
  const cs = Math.cos(ang) / k;
  const sn = Math.sin(ang) / k;
  for (let ring = 0; ring <= 2; ring++) {
    const r = (ring * slack) / 2;
    const n = ring ? 8 : 1;
    for (let q = 0; q < n; q++) {
      const dx = (x + Math.cos((q / n) * TAU) * r - e.x) / R.cell;
      const dy = (y + Math.sin((q / n) * TAU) * r - e.y) / R.cell;
      if (e.A.sample(dx * cs + dy * sn, -dx * sn + dy * cs, e) && out.a > 0.2) return true;
    }
  }
  return false;
}

/* ---------- dragon fire ---------- */

// Fire is made of free particles in screen space, so a burst of flame hangs in
// the air while the dragon flies on. kind 0 = flame (summed into a heat field
// and drawn as cells), 1 = ember, 2 = smoke (both drawn as glyphs), 3 = smoke
// puff from a burning tree (summed into a haze under the animals), 4 = bubble
// (under water the dragons blow bubbles instead of fire).
const flames = [];
const FIRE_TIME = 1.8; // seconds of fire per tap
const BREATH = { spread: 0.3, speed: [44, 60], life: [0.6, 0.9], drag: 0.3, r0: 0.9, r1: 4.6, heat: 1, wobble: 26, ignite: true };
const BREATH_EMBER = { spread: 0.55, speed: [40, 72], life: [0.45, 1.1], drag: 0.45, chars: "*+'`·" };
const SNORT_EMBER = { spread: 0.8, speed: [8, 22], life: [0.5, 1.1], drag: 0.4, chars: "*+·'" };
const SNORT_PUFF = { spread: 0.35, speed: [10, 16], life: [0.25, 0.45], drag: 0.3, r0: 0.5, r1: 2, heat: 1 };
// bubbles: `size` is the radius (in cells) a bubble grows to before it pops
const BUBBLE_BREATH = { spread: 0.5, speed: [16, 50], life: [1, 2], drag: 0.3, r0: 0.3, size: [0.5, 2.4], wobble: 10, chars: "o" };
const BUBBLE_FIZZ = { spread: 0.7, speed: [20, 56], life: [0.5, 1.1], drag: 0.25, r0: 0.2, size: [0.2, 0.7], wobble: 12, chars: "o" };
const SNORT_BUBBLE = { spread: 0.7, speed: [6, 14], life: [0.6, 1.2], drag: 0.3, r0: 0.25, size: [0.35, 0.9], wobble: 6, chars: "o" };
const BUBBLE_RIM = [170, 222, 246];
const BUBBLE_FILL = [110, 170, 214];
const BUBBLE_HI = [236, 250, 255];
const SMOKE_CHARS = "°~.";
const SMOKE = [124, 112, 104];

// launch a particle from sprite point (u, v), heading the way the animal faces
function spawnFlame(e, kind, u, v, o) {
  const k = scaleFor(e);
  const ang = spriteAngle(e);
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  const dir = ang + (Math.random() + Math.random() - 1) * o.spread;
  const sp = rand(o.speed[0], o.speed[1]) * k * R.cell;
  flames.push({
    kind,
    x: e.x + (u * c - v * s) * k * R.cell,
    y: e.y + (u * s + v * c) * k * R.cell,
    vx: Math.cos(dir) * sp + (e.vx || 0),
    vy: Math.sin(dir) * sp + (e.vy || 0),
    age: 0,
    life: rand(o.life[0], o.life[1]),
    drag: o.drag,
    r0: (o.r0 || 0) * k,
    r1: (o.size ? lerp(o.size[0], o.size[1], Math.random() ** 2) : (o.r1 || 0) * rand(0.8, 1.2)) * k, // mostly small bubbles
    heat: o.heat ?? 1,
    wob: (o.wobble || 0) * k * R.cell,
    b: lerp(0.65, 1, e.z),
    ch: kind ? pick(o.chars) : "",
    seed: (Math.random() * 65536) | 0,
    owner: o.ignite ? e : null, // the dragon whose breath this is, to set trees alight
  });
}

// a free particle with no dragon behind it (smoke and embers from burning trees)
function addParticle(kind, x, y, vx, vy, life, drag, ch, extra) {
  flames.push(Object.assign({ kind, x, y, vx, vy, age: 0, life, drag, r0: 0, r1: 0, heat: 0, wob: 0, b: 1, ch, seed: (Math.random() * 65536) | 0, owner: null }, extra));
}

function stepFlames(dt) {
  for (let n = flames.length - 1; n >= 0; n--) {
    const p = flames[n];
    p.age += dt;
    if (p.age >= p.life) {
      if (p.kind === 0 && Math.random() < 0.12) {
        // a flame leaves a wisp of smoke behind
        p.kind = 2;
        p.age = 0;
        p.life = rand(0.7, 1.5);
        p.vx *= 0.4;
        p.vy *= 0.4;
        p.drag = 0.5;
        p.ch = pick(SMOKE_CHARS);
      } else {
        if (p.kind === 4) popBubble(p);
        flames[n] = flames[flames.length - 1];
        flames.pop();
        continue;
      }
    }
    const d = Math.pow(p.drag, dt);
    p.vx *= d;
    p.vy *= d;
    if (p.wob) {
      // flames churn sideways as they slow down
      p.vx += (Math.random() - 0.5) * p.wob * dt * 6;
      p.vy += (Math.random() - 0.5) * p.wob * dt * 6;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    // where the breath comes down on the forest, a tree or two catches fire
    if (p.owner && p.owner.igniteLeft > 0 && p.kind === 0 && p.age > p.life * 0.55 && scene && scene.treeAt) {
      const i = Math.floor(p.x / R.cell);
      const j = Math.floor(p.y / R.cell);
      if (i >= 0 && j >= 0 && i < R.cols && j < R.rows) {
        const k = scene.treeAt[j * scene.cols + i];
        if (k >= 0 && scene.trees[k].state === 0) {
          p.owner.igniteLeft--;
          igniteTree(scene, scene.trees[k], i + 0.5, j + 0.5, 0);
        }
      }
    }
  }
  if (flames.length > 900) flames.splice(0, flames.length - 900);
}

// a bubble bursts into a few specks of spray
function popBubble(p) {
  if (p.r1 < 0.7) return;
  const n = 3 + ((p.seed & 3) >> 1);
  for (let m = 0; m < n; m++) {
    const a = (m / n) * TAU + p.seed;
    const sp = rand(4, 9) * R.cell;
    addParticle(2, p.x + Math.cos(a) * p.r1 * R.cell, p.y + Math.sin(a) * p.r1 * R.cell, Math.cos(a) * sp, Math.sin(a) * sp, rand(0.2, 0.35), 0.2, pick("·'`"), { col: BUBBLE_HI, a: 2.2, b: p.b });
  }
}

function underwater() {
  const B = BACKGROUND_BY_ID[backgroundFor(current)];
  return !!(B && B.underwater);
}

/* ---------- backgrounds ---------- */

// A background is painted once on the same cell grid as the animals and
// copied under them every frame. Each animal comes with one, and remembers
// the one picked instead.
// Some are alive: dragon fire burns the forest down to ash, `layers` of clouds or
// mist drift over the scene, and `live` paints what moves on each frame.

function mulberry32(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const packRGB = (c, k = 1) => (255 << 24) | (clamp((c[2] * k) | 0, 0, 255) << 16) | (clamp((c[1] * k) | 0, 0, 255) << 8) | clamp((c[0] * k) | 0, 0, 255);

function mixPacked(p, c, t) {
  const r = lerp(p & 255, c[0], t);
  const g = lerp((p >>> 8) & 255, c[1], t);
  const b = lerp((p >>> 16) & 255, c[2], t);
  return (255 << 24) | ((b | 0) << 16) | ((g | 0) << 8) | (r | 0);
}

// visit the cells within `rad` of (cx, cy), with their offset from it
function eachCell(cols, rows, cx, cy, rad, fn) {
  const i0 = Math.max(0, Math.floor(cx - rad));
  const i1 = Math.min(cols - 1, Math.ceil(cx + rad));
  const j0 = Math.max(0, Math.floor(cy - rad));
  const j1 = Math.min(rows - 1, Math.ceil(cy + rad));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) fn(i, j, j * cols + i, i + 0.5 - cx, j + 0.5 - cy);
}

// scatter round things without letting them overlap too much
function scatter(rnd, cols, rows, want, rMin, rMax, gap, keep) {
  const out = [];
  for (let tries = 0; tries < want * 8 && out.length < want; tries++) {
    const r = lerp(rMin, rMax, Math.pow(rnd(), 1.4));
    const x = rnd() * cols;
    const y = rnd() * rows;
    if (keep && !keep(x, y)) continue;
    let ok = true;
    for (const o of out) {
      if (Math.hypot(o.x - x, o.y - y) < (o.r + r) * gap) {
        ok = false;
        break;
      }
    }
    if (ok) out.push({ x, y, r, rot: rnd() * TAU, seed: (rnd() * 65536) | 0, pick: rnd() });
  }
  return out;
}

/* forest */

const LEAF = [
  [34, 62, 30],
  [44, 72, 32],
  [30, 60, 42],
  [50, 68, 28],
];
const PINE = [
  [20, 48, 40],
  [24, 54, 44],
];

// a tree seen from above, lit from the top left; null outside its crown
function crownColor(t, dx, dy) {
  const d = Math.hypot(dx, dy);
  if (d > t.r * 1.2) return null;
  const a = Math.atan2(dy, dx);
  const light = clamp(0.5 - (dx + dy) / (2.8 * t.r), 0, 1);
  let k;
  if (t.kind === 1) {
    // a conifer: eight branch tips around rings of needles
    const edge = t.r * (0.68 + 0.32 * Math.pow(Math.abs(Math.cos(a * 4 + t.rot)), 1.6));
    if (d >= edge) return null;
    k = 0.72 + 0.4 * light;
    if (((d / t.r) * 3.2) % 1 < 0.28) k *= 0.78;
    if (d < 0.7) k *= 1.2;
  } else {
    // a broadleaf: a lumpy dome of leaf clumps
    const edge = t.r * (0.86 + 0.08 * Math.sin(a * 5 + t.rot) + 0.16 * (vnoise(Math.cos(a) * 1.8 + 5, Math.sin(a) * 1.8 + 5, t.seed) - 0.5));
    if (d >= edge) return null;
    k = 0.66 + 0.42 * light + 0.3 * (vnoise(dx * 0.75 + 31, dy * 0.75 + 17, t.seed) - 0.5);
    if (d > edge - 0.7) k *= 0.82;
  }
  return [t.col[0] * k, t.col[1] * k, t.col[2] * k];
}

function paintForest(cols, rows, seed) {
  const rnd = mulberry32(seed);
  const n = cols * rows;
  const base = new Uint32Array(n);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const m = vnoise(i * 0.16, j * 0.16, seed) * 0.65 + vnoise(i * 0.55, j * 0.55, seed + 1) * 0.35;
      let c = mix([15, 20, 14], [30, 33, 19], m);
      if (hash2(i, j, seed + 2) > 0.94) c = mix(c, [52, 42, 24], 0.55); // fallen leaves
      base[j * cols + i] = packRGB(c);
    }
  }
  const clearing = (x, y) => vnoise(x * 0.045, y * 0.045, seed + 3) > 0.3;
  const trees = scatter(rnd, cols, rows, Math.max(4, Math.round(n / 55)), 2.4, 5.4, 0.72, clearing);
  for (const t of trees) {
    t.kind = t.pick < 0.35 ? 1 : 0;
    t.col = t.kind ? PINE[t.seed % PINE.length] : LEAF[t.seed % LEAF.length];
    t.state = 0; // 0 standing, 1 burning, 2 ash
    t.near = [];
  }
  trees.sort((a, b) => b.r - a.r); // small trees on top, in the gaps
  const treeAt = new Int16Array(n).fill(-1);
  // shadows fall to the bottom right, under every crown
  for (const t of trees) {
    const sh = t.r * 0.3;
    eachCell(cols, rows, t.x + sh, t.y + sh, t.r, (i, j, idx, dx, dy) => {
      if (Math.hypot(dx, dy) < t.r * 0.95) base[idx] = mixPacked(base[idx], [4, 6, 5], 0.45);
    });
  }
  trees.forEach((t, k) => {
    t.index = k;
    eachCell(cols, rows, t.x, t.y, t.r * 1.2, (i, j, idx, dx, dy) => {
      const c = crownColor(t, dx, dy);
      if (!c) return;
      base[idx] = packRGB(c);
      treeAt[idx] = k;
    });
  });
  for (const t of trees) for (const o of trees) if (o !== t && Math.hypot(o.x - t.x, o.y - t.y) < t.r + o.r + 1.2) t.near.push(o);
  return { base, orig: base.slice(), trees, treeAt, scorch: new Float32Array(n), active: new Set(), pending: [] };
}

// burning, in cells and seconds
const FIRE_BAND = 3; // depth of crown alight at once behind the fire front
const EMBER_TIME = 4; // how long burnt leaves keep glowing
const SCORCH = [12, 11, 10];
const SCORCH_PAD = 1.8; // scorched ground around a burnt tree
const TREE_SMOKE = [150, 144, 136];
const HAZE = [104, 101, 96];
let sceneTime = 0;

function igniteTree(sc, t, x, y, gen) {
  t.state = 1;
  t.ignAt = sceneTime;
  t.ix = x;
  t.iy = y;
  t.speed = rand(0.9, 1.3);
  t.reach = Math.hypot(t.x - x, t.y - y) + t.r * 1.2 + 0.5;
  sc.active.add(t);
  if (gen > 0) return;
  // the fire may catch a few of the trees touching this one, but they don't pass it on
  for (const o of t.near) {
    if (o.state !== 0 || Math.random() > 0.3) continue;
    const d = Math.hypot(t.x - o.x, t.y - o.y) || 1;
    sc.pending.push({ t: o, at: sceneTime + rand(1.5, 4.5), x: o.x + ((t.x - o.x) / d) * o.r * 0.8, y: o.y + ((t.y - o.y) / d) * o.r * 0.8 });
  }
}

const ashRGB = [0, 0, 0];
function ashColor(t, i, j) {
  const dx = i + 0.5 - t.x;
  const dy = j + 0.5 - t.y;
  let k = lerp(22, 52, vnoise(i * 0.7, j * 0.7, t.seed + 5));
  // charred branches radiate from the trunk
  if (Math.abs(Math.sin(Math.atan2(dy, dx) * 3 + t.rot)) < 0.14 && dx * dx + dy * dy > 0.4) k *= 0.55;
  if (hash2(i, j, t.seed + 9) > 0.88) k = 80; // pale ash
  ashRGB[0] = k * 1.04;
  ashRGB[1] = k;
  ashRGB[2] = k * 0.94;
  return ashRGB;
}

// A fire front spreads across the crown from where it caught: leaves flare
// up, glow for a while, then stay as ash; the ground around gets scorched.
// With `final`, the burnt-out tree is painted for good into the background.
function paintTree(sc, t, buf, final) {
  const cols = sc.cols;
  const width = final ? sc.cols : R.cols; // of `buf`: the page may show only a part of the scene
  const height = final ? sc.rows : R.rows;
  const front = final ? Infinity : (sceneTime - t.ignAt) * t.speed;
  const burnt = final ? 1 : clamp(front / t.reach, 0, 1);
  const tick = (sceneTime * 10) | 0;
  const pad = t.r * 1.2 + SCORCH_PAD;
  const i0 = Math.max(0, Math.floor(t.x - pad));
  const i1 = Math.min(width - 1, Math.ceil(t.x + pad));
  const j0 = Math.max(0, Math.floor(t.y - pad));
  const j1 = Math.min(height - 1, Math.ceil(t.y + pad));
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const idx = j * cols + i;
      const at = j * width + i;
      const owner = sc.treeAt[idx];
      if (owner === t.index) {
        const local = front - Math.hypot(i + 0.5 - t.ix, j + 0.5 - t.iy);
        if (local < -0.9) continue; // not reached yet
        if (local < 0) {
          buf[at] = mixPacked(buf[at], [255, 120, 40], 0.35 * (1 + local / 0.9)); // leaves about to catch
          continue;
        }
        if (local < FIRE_BAND) {
          const heat = 1 - local / FIRE_BAND;
          const f = hash2(i, j, tick);
          buf[at] = packRGB(fireColor(0.32 + 0.6 * heat * (0.7 + 0.3 * f)));
          if (f < 0.28 && heat > 0.15) {
            const c = fireColor(0.75 + 0.25 * heat);
            bgGlyphs.push(i, j, c[0], c[1], c[2], 0.9, "^*'^"[(f * 14) | 0]);
          }
          continue;
        }
        const ash = ashColor(t, i, j);
        const ember = final ? 0 : Math.max(0, 1 - (local - FIRE_BAND) / t.speed / EMBER_TIME);
        buf[at] = ember > 0 && hash2(i, j, t.seed + 3) < 0.4 ? packRGB(mix(ash, [214, 72, 24], ember * (0.55 + 0.45 * hash2(i, j, tick + 1)))) : packRGB(ash);
      } else if (owner === -1) {
        const d = Math.hypot(i + 0.5 - t.x, j + 0.5 - t.y);
        const v = Math.max(sc.scorch[idx], burnt * clamp((t.r + SCORCH_PAD - d) / SCORCH_PAD, 0, 1) * 0.75);
        if (final) sc.scorch[idx] = v;
        if (v > 0) buf[at] = mixPacked(sc.orig[idx], SCORCH, v);
      }
    }
  }
}

// somewhere on the burning part of the crown, in cells
function firePoint(t, front) {
  const a = rand(0, TAU);
  const r = Math.max(0, front - rand(0, FIRE_BAND));
  let x = t.ix + Math.cos(a) * r;
  let y = t.iy + Math.sin(a) * r;
  const d = Math.hypot(x - t.x, y - t.y);
  if (d > t.r) {
    x = t.x + ((x - t.x) * t.r) / d;
    y = t.y + ((y - t.y) * t.r) / d;
  }
  return [x, y];
}

function stepScene(dt) {
  sceneTime += dt;
  const sc = scene;
  if (!sc || !sc.trees) return;
  for (let k = sc.pending.length - 1; k >= 0; k--) {
    const p = sc.pending[k];
    if (sceneTime < p.at) continue;
    sc.pending.splice(k, 1);
    if (p.t.state === 0) igniteTree(sc, p.t, p.x, p.y, 1);
  }
  const cell = R.cell;
  for (const t of sc.active) {
    const el = sceneTime - t.ignAt;
    const front = el * t.speed;
    const burning = front < t.reach + FIRE_BAND;
    if (!burning && el > (t.reach + FIRE_BAND) / t.speed + EMBER_TIME) {
      paintTree(sc, t, sc.base, true);
      t.state = 2;
      sc.active.delete(t);
      continue;
    }
    // smoke drifts off the fire, then a little from the smouldering ash:
    // soft grey puffs, with a few ASCII wisps on top
    t.smoke = (t.smoke || 0) + dt * (burning ? 3 + t.r * 1.2 : 1.4);
    for (; t.smoke >= 1; t.smoke--) {
      const [x, y] = burning ? firePoint(t, front) : [t.x + rand(-0.6, 0.6) * t.r, t.y + rand(-0.6, 0.6) * t.r];
      const vx = rand(0.3, 1.3) * cell;
      const vy = rand(-2.7, -1.6) * cell;
      addParticle(3, x * cell, y * cell, vx, vy, rand(3, 5), 0.9, "", { r0: 0.8, r1: rand(2.6, 4), heat: burning ? 0.42 : 0.28 });
      if (Math.random() < 0.4) addParticle(2, x * cell, y * cell, vx * 1.2, vy * 1.2, rand(2.2, 3.8), 0.8, pick(SMOKE_CHARS), { col: TREE_SMOKE, a: burning ? 1.4 : 1 });
    }
    if (!burning) continue;
    t.sparks = (t.sparks || 0) + dt * 4;
    for (; t.sparks >= 1; t.sparks--) {
      const [x, y] = firePoint(t, front);
      addParticle(1, x * cell, y * cell, rand(-1.5, 1.5) * cell, rand(-3, -0.5) * cell, rand(0.5, 1.1), 0.5, pick("*+'·"));
    }
  }
}

/* meadow */

const FLOWERS = [
  [150, 74, 104],
  [156, 140, 62],
  [138, 138, 128],
  [104, 84, 150],
  [160, 96, 60],
];

function paintMeadow(cols, rows, seed) {
  const rnd = mulberry32(seed);
  const n = cols * rows;
  const base = new Uint32Array(n);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      let c = mix([16, 28, 15], [38, 52, 23], vnoise(i * 0.07, j * 0.07, seed) * 0.6 + vnoise(i * 0.3, j * 0.3, seed + 1) * 0.4);
      const h = hash2(i, j, seed + 2);
      if (h > 0.82) c = mix(c, [56, 70, 32], 0.4); // blades catching the light
      else if (h < 0.1) c = mix(c, [10, 18, 10], 0.45);
      base[j * cols + i] = packRGB(c);
    }
  }
  // patches of wild flowers, and a few loose ones
  for (const p of scatter(rnd, cols, rows, Math.max(2, Math.round(n / 320)), 2.5, 6.5, 0.9)) {
    const col = FLOWERS[p.seed % FLOWERS.length];
    const dens = lerp(0.14, 0.26, p.pick);
    eachCell(cols, rows, p.x, p.y, p.r * 1.2, (i, j, idx, dx, dy) => {
      const d = Math.hypot(dx, dy) / (p.r * (0.8 + 0.4 * vnoise(i * 0.3, j * 0.3, p.seed)));
      if (d < 1 && hash2(i, j, p.seed) < dens * (1 - d * 0.7)) base[idx] = packRGB(col, 0.5 + 0.2 * hash2(i, j, p.seed + 1));
    });
  }
  for (let k = Math.round(n / 220); k > 0; k--) base[(rnd() * n) | 0] = packRGB(FLOWERS[(rnd() * FLOWERS.length) | 0], 0.65);
  // round bushes
  for (const b of scatter(rnd, cols, rows, Math.round(n / 900), 1.4, 2.6, 1.5)) {
    eachCell(cols, rows, b.x, b.y, b.r, (i, j, idx, dx, dy) => {
      if (Math.hypot(dx, dy) < b.r) base[idx] = packRGB([30, 54, 26], 0.75 + 0.45 * clamp(0.5 - (dx + dy) / (2.8 * b.r), 0, 1));
    });
  }
  return { base, flowers: plantFlowers(rnd, cols, rows), live: drawFlowers };
}

/* the flowers of the meadow, and the butterflies on them */

const BLOOMS = [
  { petal: [206, 206, 198], heart: [226, 178, 56], n: 8, core: 0.38 }, // daisy
  { petal: [190, 88, 138], heart: [198, 104, 42], n: 10, core: 0.44 }, // coneflower
  { petal: [98, 112, 212], heart: [58, 50, 128], n: 7, core: 0.32 }, // cornflower
  { petal: [218, 168, 50], heart: [130, 70, 32], n: 6, core: 0.36 }, // tickseed
];
const POLLEN = [255, 216, 92];
const SEEDHEAD = [112, 88, 58];
// seconds from pollination: petals start to fall, seeds are ripe, seeds fly off
const WILT_AT = 9;
const SEED_AT = 14;
const SOW_AT = 22;
const GROW_TIME = 8; // from a sprout to an open flower

function plantFlowers(rnd, cols, rows) {
  const n = cols * rows;
  // a kind of flower grows in patches
  const patches = scatter(rnd, cols, rows, Math.max(3, Math.round(n / 1100)), 1, 2, 5);
  return scatter(rnd, cols, rows, Math.round(n / 360), 3.1, 4.5, 1.35).map((f) => {
    let near = null;
    for (const p of patches) if (!near || Math.hypot(p.x - f.x, p.y - f.y) < Math.hypot(near.x - f.x, near.y - f.y)) near = p;
    return { x: f.x, y: f.y, r: f.r, rot: f.rot, seed: f.seed, kind: near ? patches.indexOf(near) % BLOOMS.length : 0, born: -GROW_TIME, nectarAt: 0, pollinated: 0, guest: null };
  });
}

// Once pollinated, a flower loses its petals, makes seeds, and they grow a new
// flower of the same kind a little further.
function sowFlower(sc, f) {
  for (let q = 0; q < 6; q++) {
    addParticle(2, f.x * R.cell, f.y * R.cell, rand(1, 6) * R.cell, rand(-4, 2) * R.cell, rand(1.6, 3), 0.5, pick("'`*·"), { col: [214, 210, 190], a: 2 });
  }
  for (let tries = 0; tries < 12; tries++) {
    const a = rand(0, TAU);
    const d = rand(6, 15);
    const x = f.x + Math.cos(a) * d;
    const y = f.y + Math.sin(a) * d;
    if (x < 4 || y < 4 || x > R.cols - 4 || y > R.rows - 4) continue;
    if (sc.flowers.some((o) => o !== f && Math.hypot(o.x - x, o.y - y) < (o.r + f.r) * 1.3)) continue;
    f.x = x;
    f.y = y;
    break;
  }
  f.rot = rand(0, TAU);
  f.born = simTime;
  f.pollinated = 0;
  f.nectarAt = 0;
}

function drawFlowers(sc, buf) {
  const cols = R.cols;
  for (const f of sc.flowers) {
    const age = f.pollinated ? simTime - f.pollinated : 0;
    if (age > SOW_AT) sowFlower(sc, f);
    if (f.x > cols + 5 || f.y > R.rows + 5) continue;
    const B = BLOOMS[f.kind];
    const grown = clamp((simTime - f.born) / GROW_TIME, 0, 1);
    const wilt = clamp((age - WILT_AT) / (SEED_AT - WILT_AT), 0, 1);
    const r = f.r * (0.25 + 0.75 * grown) * (1 - 0.55 * wilt);
    const petal = wilt ? mix(B.petal, SEEDHEAD, wilt) : grown < 0.5 ? mix([62, 104, 48], B.petal, grown * 2) : B.petal; // a bud is green
    const heart = age ? mix(B.heart, SEEDHEAD, wilt) : B.heart;
    const x = f.x + 0.3 * Math.sin(simTime * 0.9 + f.x * 0.2); // the breeze
    const y = f.y;
    if (wilt > 0 && wilt < 1 && Math.random() < 0.03) addParticle(2, x * R.cell, y * R.cell, rand(-3, 3) * R.cell, rand(0, 4) * R.cell, rand(0.8, 1.6), 0.3, pick("',`"), { col: B.petal, a: 2 });
    eachCell(cols, R.rows, x, y, f.r + 1.6, (i, j, idx, dx, dy) => {
      const d = Math.hypot(dx, dy);
      const a = Math.atan2(dy, dx) + f.rot;
      const edge = r * (0.76 + 0.24 * Math.cos(a * B.n));
      if (d < r * B.core || d < 0.6) {
        // grains of pollen on the heart, until a butterfly has taken them
        const dust = !wilt && grown === 1 && hash2(i, j, f.seed) < (simTime >= f.nectarAt ? 0.45 : 0.12);
        buf[idx] = dust ? packRGB(POLLEN, 0.86) : packRGB(heart, 0.8);
      } else if (d < edge) {
        buf[idx] = packRGB(petal, 0.6 + 0.32 * clamp(0.5 - (dx + dy) / (2.4 * r), 0, 1) + 0.1 * (d / r));
      } else if (Math.hypot(dx - 0.9, dy - 0.9) < r) {
        buf[idx] = mixPacked(buf[idx], [5, 9, 6], 0.45); // its shadow
      } else if (d < f.r + 1.3 && Math.cos(a * 3) > 0.72) {
        buf[idx] = packRGB([46, 78, 38], 0.8); // leaves
      }
    });
  }
  // The shadow of a butterfly meets it as it comes down.
  for (const e of entities) {
    if (!e.A.forages) continue;
    const k = scaleFor(e);
    const drop = 1 + 8 * (e.alt ?? 1);
    const c = Math.cos(e.heading);
    const s = Math.sin(e.heading);
    const long = 4.6 * k;
    const wide = (1 + 8 * e.f) * k;
    eachCell(cols, R.rows, e.x / R.cell + drop * 0.6, e.y / R.cell + drop, Math.max(long, wide), (i, j, idx, dx, dy) => {
      if (sq((dx * c + dy * s) / long) + sq((dy * c - dx * s) / wide) < 1) buf[idx] = mixPacked(buf[idx], [3, 6, 4], 0.38 * e.fade);
    });
  }
}

const freeFlower = (f, e) => !f.guest || f.guest === e || f.guest.leaving || !f.guest.visit || f.guest.visit.f !== f;

// A flower to visit: open, with nectar, close by, and not under a widget or the search
// bar. Butterflies mostly keep to one kind of flower, about 85 visits out of 100.
function chooseFlower(e, t) {
  const x = e.x / R.cell;
  const y = e.y / R.cell;
  const loyal = e.lastKind !== undefined && Math.random() < 0.85;
  const near = [];
  for (const f of scene.flowers) {
    if (f.x < 5 || f.y < 5 || f.x > R.cols - 6 || f.y > R.rows - 6) continue;
    if (t < f.nectarAt || t - f.born < GROW_TIME || (f.pollinated && t - f.pollinated > 1) || !freeFlower(f, e)) continue;
    if (loyal && f.kind !== e.lastKind) continue;
    const d = Math.hypot(f.x - x, f.y - y);
    if (d > 48 || (pointer.active && Math.hypot(f.x * R.cell - pointer.x, f.y * R.cell - pointer.y) < 150 * R.dpr)) continue;
    const ahead = Math.cos(angleDiff(Math.atan2(f.y - y, f.x - x), e.heading));
    near.push({ f, cost: d * (1.4 - 0.4 * ahead) });
  }
  near.sort((a, b) => a.cost - b.cost);
  for (const { f } of near.slice(0, 4)) {
    const over = document.elementFromPoint((f.x * R.cell) / R.dpr, (f.y * R.cell) / R.dpr);
    if (!over || over === document.body || over === document.documentElement) return f;
  }
  return null;
}

// How a butterfly feeds: it flutters down to a flower, sits on it, uncoils its proboscis
// to drink, and gets dusted with pollen, which it carries to the next flower. Returns
// the pull towards the flower, "sit" while it is on one, or null when it just flies.
function forage(e, t, dt, k, scare) {
  const V = e.visit;
  const gone = V && (V.scene !== scene || scare > 0 || (pointer.active && Math.hypot(e.x - pointer.x, e.y - pointer.y) < 80 * R.dpr));
  const leave = (wait) => {
    e.visit = null;
    e.nextVisit = t + wait;
  };
  if (gone) leave(rand(3, 7));
  e.nextVisit ??= t + rand(0.5, 9);
  if (!e.visit && t >= e.nextVisit) {
    const f = scene && scene.flowers ? chooseFlower(e, t) : null;
    if (f) {
      e.visit = { f, scene, since: t, sat: 0 };
      f.guest = e;
    } else e.nextVisit = t + rand(1, 3);
  }

  // up in the air, or down on the flower
  const ease = (from, to, rate) => from + clamp(to - from, -rate * dt, rate * dt);
  const v = e.visit;
  const ch = Math.cos(e.heading);
  const sh = Math.sin(e.heading);
  const nose = 5.6 * k; // from the middle of the butterfly to the end of its proboscis, in cells
  const fx = v ? v.f.x - e.x / R.cell - ch * nose : 0;
  const fy = v ? v.f.y - e.y / R.cell - sh * nose : 0;
  const d = Math.hypot(fx, fy);
  e.alt = ease(e.alt ?? 1, !v ? 1 : v.sat ? 0 : clamp(d / 16, 0.12, 1), 0.9);
  e.rest = ease(e.rest ?? 0, v && v.sat ? 1 : 0, 2.2);
  e.sip = ease(e.sip ?? 0, v && v.sat && t > v.sat + 0.5 && t < v.until - 0.5 ? 1 : 0, 1.8);

  // grains fall off along the way
  if (!v || !v.sat) {
    if (e.pollen > 0) {
      e.pollen = Math.max(0, e.pollen - dt * 0.035);
      if (Math.random() < dt * 2.2 * e.pollen) addParticle(2, e.x, e.y, rand(-1, 1) * R.cell, rand(1, 3) * R.cell, rand(0.9, 1.7), 0.6, pick("·.'"), { col: POLLEN, a: 2.2 });
    }
    if (!v) return null;
  }

  if (!v.sat) {
    if (t - v.since > 16) {
      leave(rand(2, 5)); // never got there
      return null;
    }
    if (d < 1.3 && e.alt < 0.35) {
      v.sat = t;
      v.until = t + rand(4, 7.5);
      v.dust = 0;
    } else {
      // an uneven, fluttering line, steadier close to the flower
      const flutter = 0.75 * Math.sin(t * 2.6 + e.seed) * clamp((d - 4) / 14, 0, 1);
      const a = Math.atan2(v.f.y - e.y / R.cell, v.f.x - e.x / R.cell) + flutter;
      return { x: Math.cos(a), y: Math.sin(a), boost: clamp(d / 5, 0.45, 2.3), turn: 2.6 };
    }
  }

  // on the flower
  e.x += fx * R.cell * Math.min(1, dt * 4);
  e.y += fy * R.cell * Math.min(1, dt * 4);
  e.heading += 0.12 * Math.sin(t * 0.8 + e.seed) * dt;
  e.vx = e.vy = 0;
  e.sx = ch;
  e.sy = sh;
  e.boost = 0.6;
  const f = v.f;
  if (e.sip > 0.5) {
    if (e.pollen > 0.05 && e.lastKind === f.kind && !f.pollinated && f !== e.lastFlower) {
      // pollen from another flower of the same kind: this one will make seeds
      f.pollinated = t;
      addRipple(f.x * R.cell, f.y * R.cell, { dur: 1.3, maxR: 5, chars: "*·", color: POLLEN });
    }
    v.dust += dt * 5;
    for (; v.dust >= 1; v.dust--) {
      const a = rand(0, TAU);
      const sp = rand(1.5, 5) * R.cell;
      addParticle(2, f.x * R.cell + Math.cos(a) * R.cell, f.y * R.cell + Math.sin(a) * R.cell, Math.cos(a) * sp, Math.sin(a) * sp - R.cell, rand(0.8, 1.8), 0.25, pick("··.*'"), { col: POLLEN, a: 2.4 });
    }
    v.fed = true;
  }
  if (t >= v.until) {
    if (v.fed) {
      e.pollen = 1;
      e.lastKind = f.kind;
      e.lastFlower = f;
      f.nectarAt = t + rand(15, 30); // time to make nectar again
    }
    leave(Math.random() < 0.65 ? rand(1, 2.5) : rand(7, 16)); // often a few flowers in a row
  }
  return "sit";
}

/* pond */

function paintPond(cols, rows, seed) {
  const rnd = mulberry32(seed);
  const n = cols * rows;
  const base = new Uint32Array(n);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      let c = mix([9, 20, 30], [16, 33, 44], vnoise(i * 0.06, j * 0.06, seed));
      // long faint ripples
      if (Math.sin(i * 0.35 + j * 0.12 + vnoise(i * 0.08, j * 0.08, seed + 1) * 7) > 0.93) c = mix(c, [30, 52, 62], 0.5);
      base[j * cols + i] = packRGB(c);
    }
  }
  // lily pads drift in loose groups; some carry a flower
  const group = (x, y) => vnoise(x * 0.05, y * 0.05, seed + 2) > 0.42;
  for (const p of scatter(rnd, cols, rows, Math.max(3, Math.round(n / 95)), 1.4, 3.3, 0.95, group)) {
    eachCell(cols, rows, p.x, p.y, p.r, (i, j, idx, dx, dy) => {
      const d = Math.hypot(dx, dy);
      if (d >= p.r) return;
      const off = Math.abs(angleDiff(Math.atan2(dy, dx), p.rot));
      if (off < 0.38 && d > 0.3) return; // the notch
      let k = 0.75 + 0.4 * clamp(0.5 - (dx + dy) / (2.8 * p.r), 0, 1);
      if (d > p.r - 0.6) k *= 0.8;
      if (Math.abs(Math.PI - off) * d < 0.4) k *= 1.18; // the vein opposite the notch
      base[idx] = packRGB(p.seed % 2 ? [38, 72, 38] : [52, 84, 42], k);
    });
    if (p.pick < 0.2 && p.r > 2) {
      const fx = Math.floor(p.x - Math.cos(p.rot) * 0.6);
      const fy = Math.floor(p.y - Math.sin(p.rot) * 0.6);
      for (const [a, b] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const i = fx + a;
        const j = fy + b;
        if (i >= 0 && j >= 0 && i < cols && j < rows) base[j * cols + i] = packRGB(a || b ? [176, 104, 136] : [196, 170, 80]);
      }
    }
  }
  return { base };
}

/* seabed */

function paintSeabed(cols, rows, seed) {
  const rnd = mulberry32(seed);
  const n = cols * rows;
  const base = new Uint32Array(n);
  const deep = [10, 26, 40];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      let c = mix([30, 32, 30], [46, 44, 36], vnoise(i * 0.08, j * 0.08, seed));
      // ripples in the sand
      const s = Math.sin(i * 0.6 + j * 0.3 + vnoise(i * 0.05, j * 0.05, seed + 1) * 8);
      if (s > 0.55) c = mix(c, [58, 56, 46], 0.35);
      else if (s < -0.6) c = mix(c, [20, 22, 22], 0.3);
      base[j * cols + i] = packRGB(mix(c, deep, 0.3));
    }
  }
  // rocks, some with a little moss
  for (const r of scatter(rnd, cols, rows, Math.max(1, Math.round(n / 520)), 1.5, 4.5, 1.3)) {
    eachCell(cols, rows, r.x + r.r * 0.25, r.y + r.r * 0.25, r.r, (i, j, idx, dx, dy) => {
      if (Math.hypot(dx, dy) < r.r * 0.95) base[idx] = mixPacked(base[idx], [6, 12, 18], 0.45);
    });
    eachCell(cols, rows, r.x, r.y, r.r * 1.2, (i, j, idx, dx, dy) => {
      const d = Math.hypot(dx, dy);
      if (d >= r.r * (0.85 + 0.22 * vnoise(i * 0.5, j * 0.5, r.seed))) return;
      let c = mix([42, 48, 56], [66, 72, 78], clamp(0.5 - (dx + dy) / (2.6 * r.r), 0, 1));
      if (vnoise(i * 0.6, j * 0.6, r.seed + 1) > 0.66) c = mix(c, [40, 66, 50], 0.6);
      base[idx] = packRGB(mix(c, deep, 0.2));
    });
  }
  // tufts of weed: short strands fanning out from a holdfast
  for (const w of scatter(rnd, cols, rows, Math.round(n / 300), 1.5, 3.5, 1.2)) {
    for (let s = 0, m = 5 + (w.seed % 3); s < m; s++) {
      const a = w.rot + (s / m) * TAU + rnd() * 0.4;
      const len = w.r * (0.6 + 0.5 * rnd());
      for (let q = 0; q <= len; q += 0.5) {
        const i = Math.floor(w.x + Math.cos(a + Math.sin(q * 1.3) * 0.3) * q);
        const j = Math.floor(w.y + Math.sin(a + Math.sin(q * 1.3) * 0.3) * q);
        if (i >= 0 && j >= 0 && i < cols && j < rows) base[j * cols + i] = packRGB([30, 72, 52], 1 - (q / len) * 0.35);
      }
    }
  }
  // shells and the odd starfish
  for (let k = Math.round(n / 260); k > 0; k--) base[(rnd() * n) | 0] = packRGB([118, 108, 94], 0.8 + 0.3 * rnd());
  for (const st of scatter(rnd, cols, rows, Math.round(n / 1600), 1.6, 2.2, 3)) {
    eachCell(cols, rows, st.x, st.y, st.r, (i, j, idx, dx, dy) => {
      const d = Math.hypot(dx, dy);
      const arm = Math.abs(angleDiff(Math.atan2(dy, dx) * 5, st.rot * 5)) / 5; // angle to the nearest arm
      if (d < st.r && arm * d < 0.55 * (1 - (d / st.r) * 0.6) + 0.2) base[idx] = packRGB([150, 78, 48], 0.85);
    });
  }
  return { base };
}

/* drifting clouds and mist */

// vnoise that repeats every `per` steps across, so a layer can scroll for ever
function tileNoise(x, y, per, s) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const sx = xf * xf * (3 - 2 * xf);
  const sy = yf * yf * (3 - 2 * yf);
  const x0 = xi % per;
  const x1 = (xi + 1) % per;
  return lerp(lerp(hash2(x0, yi, s), hash2(x1, yi, s), sx), lerp(hash2(x0, yi + 1, s), hash2(x1, yi + 1, s), sx), sy);
}

// A layer of clouds as wide as the scene, which wraps around. `size` is the width of
// a cloud in cells, `from` and `to` the density where it starts and where it is full.
function cloudLayer(cols, rows, seed, { size, flat, from, to, alpha, speed, dark, light }) {
  const n = cols * rows;
  const per = Math.max(2, Math.round(cols / size));
  const sx = per / cols;
  const sy = flat / size;
  const density = new Float32Array(n);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      density[j * cols + i] =
        tileNoise(i * sx, j * sy, per, seed) * 0.56 + tileNoise(i * sx * 2, j * sy * 2, per * 2, seed + 1) * 0.27 + tileNoise(i * sx * 5, j * sy * 5, per * 5, seed + 2) * 0.17;
    }
  }
  const layer = { a: new Uint8Array(n), r: new Uint8Array(n), g: new Uint8Array(n), b: new Uint8Array(n), speed };
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const at = j * cols + i;
      const d = density[at];
      const q = clamp((d - from) / (to - from), 0, 1);
      if (!q) continue;
      // lit from the top left: bright where the cloud rises away from the light
      const before = density[Math.max(0, j - 1) * cols + ((i + cols - 1) % cols)];
      const after = density[Math.min(rows - 1, j + 1) * cols + ((i + 1) % cols)];
      const c = mix(dark, light, clamp(0.45 + (after - before) * 3.2 + (d - to) * 1.4, 0, 1));
      layer.a[at] = q * q * (3 - 2 * q) * alpha;
      layer.r[at] = c[0];
      layer.g[at] = c[1];
      layer.b[at] = c[2];
    }
  }
  return layer;
}

// Paint the layers over `sc.still`, moved along by the wind. Between two cells a cloud
// fades from one to the next, so ten times a second is enough.
function driftLayers(sc, cols, rows) {
  if (sc.driftAt !== undefined && Math.abs(simTime - sc.driftAt) < 0.1) return;
  sc.driftAt = simTime;
  const w = sc.width;
  for (let j = 0; j < rows; j++) {
    const row = j * w;
    for (let i = 0; i < cols; i++) sc.base[row + i] = sc.still[row + i];
  }
  for (const L of sc.layers) {
    const off = (simTime * L.speed) % w;
    const whole = Math.floor(off);
    const f = off - whole;
    for (let j = 0; j < rows; j++) {
      const row = j * w;
      for (let i = 0; i < cols; i++) {
        let m = i - whole;
        if (m < 0) m += w;
        const n0 = row + m;
        const n1 = m ? n0 - 1 : row + w - 1;
        const a0 = L.a[n0] * (1 - f);
        const a1 = L.a[n1] * f;
        const a = a0 + a1;
        if (a < 2) continue;
        const p = sc.base[row + i];
        const k = 255 - a;
        const r = ((p & 255) * k + L.r[n0] * a0 + L.r[n1] * a1) / 255;
        const g = (((p >>> 8) & 255) * k + L.g[n0] * a0 + L.g[n1] * a1) / 255;
        const b = (((p >>> 16) & 255) * k + L.b[n0] * a0 + L.b[n1] * a1) / 255;
        sc.base[row + i] = 0xff000000 | (b << 16) | (g << 8) | r;
      }
    }
  }
}

function withLayers(base, cols, rows, layers, rest) {
  const sc = { base, still: base.slice(), width: cols, layers, ...rest };
  driftLayers(sc, cols, rows);
  return sc;
}

/* sky */

function paintSky(cols, rows, seed) {
  const base = new Uint32Array(cols * rows);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) base[j * cols + i] = packRGB(mix([14, 43, 98], [29, 76, 140], vnoise(i * 0.03, j * 0.05, seed) * 0.8 + hash2(i, j, seed) * 0.2));
  }
  return withLayers(base, cols, rows, [
    cloudLayer(cols, rows, seed + 10, { size: 30, flat: 1.9, from: 0.5, to: 0.72, alpha: 120, speed: 0.8, dark: [42, 80, 136], light: [84, 122, 172] }),
    cloudLayer(cols, rows, seed + 20, { size: 38, flat: 1.7, from: 0.545, to: 0.645, alpha: 228, speed: 2.2, dark: [72, 104, 154], light: [150, 172, 204] }),
  ]);
}

/* starry night */

const STAR_COLORS = [
  [226, 234, 255],
  [190, 210, 255],
  [255, 232, 196],
];

function paintNight(cols, rows, seed) {
  const rnd = mulberry32(seed);
  const n = cols * rows;
  const base = new Uint32Array(n);
  const slope = lerp(0.35, 0.6, rnd()) * (rnd() < 0.5 ? -1 : 1);
  const still = []; // faint stars, painted for good
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      let c = mix([7, 9, 20], [13, 17, 36], vnoise(i * 0.04, j * 0.04, seed));
      // the Milky Way: a ragged band across the sky, with dark lanes and more stars
      const off = (j - rows * 0.5 - (i - cols * 0.5) * slope) / (rows * 0.24) + (vnoise(i * 0.05, j * 0.05, seed + 1) - 0.5) * 1.3;
      const band = Math.exp(-off * off * 2.4) * (0.35 + 0.9 * vnoise(i * 0.12, j * 0.12, seed + 2));
      c = mix(c, vnoise(i * 0.06, j * 0.06, seed + 3) > 0.5 ? [58, 52, 92] : [40, 58, 98], clamp(band * 0.75, 0, 0.8));
      if (hash2(i, j, seed + 4) > 0.985 - band * 0.05) c = mix(c, [168, 180, 214], 0.25 + 0.4 * hash2(i, j, seed + 5));
      base[j * cols + i] = packRGB(c);
    }
  }
  // the moon, with its seas and craters
  const moon = { x: cols * 0.77, y: rows * 0.19, r: Math.min(7, cols * 0.2) };
  eachCell(cols, rows, moon.x, moon.y, moon.r * 2.6, (i, j, idx, dx, dy) => {
    const d = Math.hypot(dx, dy) / moon.r;
    if (d >= 1) {
      base[idx] = mixPacked(base[idx], [120, 134, 176], 0.32 * sq(clamp((2.6 - d) / 1.6, 0, 1)));
      return;
    }
    const k = 0.62 + 0.3 * clamp(0.5 - (dx + dy) / (2.6 * moon.r), 0, 1) - (vnoise(i * 0.42, j * 0.42, seed + 6) > 0.6 ? 0.16 : 0) - (d > 0.88 ? 0.1 : 0);
    base[idx] = packRGB([212, 214, 208], k);
  });
  const stars = [];
  for (let k = Math.round(n / 170); k > 0; k--) {
    const i = (rnd() * cols) | 0;
    const j = (rnd() * rows) | 0;
    if (Math.hypot(i - moon.x, j - moon.y) < moon.r * 1.5) continue;
    stars.push({ i, j, col: pick(STAR_COLORS), size: Math.pow(rnd(), 3), phase: rnd() * TAU, rate: lerp(0.6, 2.6, rnd()) });
  }
  return { base, stars, live: twinkle, shot: null, shotAt: simTime + rand(3, 8) };
}

// stars that flicker, and a shooting star now and then
function twinkle(sc, buf) {
  for (const s of sc.stars) {
    if (s.i >= R.cols || s.j >= R.rows) continue;
    const k = 0.5 + 0.5 * Math.sin(simTime * s.rate + s.phase);
    const at = s.j * R.cols + s.i;
    buf[at] = mixPacked(buf[at], s.col, (0.25 + 0.6 * s.size) * (0.35 + 0.65 * k));
    if (s.size > 0.72) bgGlyphs.push(s.i, s.j - 1, ...s.col, 0.5 * k, "'", s.i, s.j + 1, ...s.col, 0.5 * k, ".", s.i - 1, s.j, ...s.col, 0.5 * k, "-", s.i + 1, s.j, ...s.col, 0.5 * k, "-");
  }
  if (!sc.shot && simTime > sc.shotAt) {
    const a = rand(0.35, 0.75);
    const dir = Math.random() < 0.5 ? 1 : -1;
    sc.shot = { x: R.cols * (dir > 0 ? rand(0.05, 0.55) : rand(0.45, 0.95)), y: rand(0, R.rows * 0.35), dx: Math.cos(a) * dir, dy: Math.sin(a), at: simTime };
  }
  if (!sc.shot) return;
  const age = simTime - sc.shot.at;
  if (age > 1.1) {
    sc.shot = null;
    sc.shotAt = simTime + rand(7, 20);
    return;
  }
  const head = age * 58;
  const bright = Math.min(1, age * 8) * clamp((1.1 - age) / 0.4, 0, 1);
  for (let q = 0; q < 16; q++) {
    const i = Math.floor(sc.shot.x + sc.shot.dx * (head - q));
    const j = Math.floor(sc.shot.y + sc.shot.dy * (head - q));
    if (i < 0 || j < 0 || i >= R.cols || j >= R.rows) continue;
    const at = j * R.cols + i;
    buf[at] = mixPacked(buf[at], [236, 242, 255], bright * sq(1 - q / 16));
  }
}

/* night glade */

const GLOWS = [
  [84, 226, 206],
  [120, 190, 255],
  [190, 140, 250],
];

function paintGlade(cols, rows, seed) {
  const rnd = mulberry32(seed);
  const n = cols * rows;
  const base = new Uint32Array(n);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      let c = mix([8, 17, 20], [17, 34, 32], vnoise(i * 0.08, j * 0.08, seed) * 0.6 + vnoise(i * 0.35, j * 0.35, seed + 1) * 0.4);
      // pools of moonlight on the grass
      const moon = clamp((vnoise(i * 0.045, j * 0.06, seed + 2) - 0.56) * 4, 0, 1);
      c = mix(c, [44, 70, 74], moon * 0.55);
      const h = hash2(i, j, seed + 3);
      if (h > 0.84) c = mix(c, [58, 92, 84], 0.2 + 0.25 * moon); // blades of grass
      else if (h < 0.1) c = mix(c, [5, 10, 12], 0.5);
      base[j * cols + i] = packRGB(c);
    }
  }
  // dark trees stand around the glade
  const edge = (x, y) => vnoise(x * 0.045, y * 0.045, seed + 4) > 0.56;
  const trees = scatter(rnd, cols, rows, Math.round(n / 110), 2.6, 5.6, 0.74, edge);
  for (const t of trees) {
    t.kind = t.pick < 0.4 ? 1 : 0;
    t.col = t.kind ? [14, 36, 40] : [20, 44, 40];
    eachCell(cols, rows, t.x + t.r * 0.3, t.y + t.r * 0.3, t.r, (i, j, idx, dx, dy) => {
      if (Math.hypot(dx, dy) < t.r * 0.95) base[idx] = mixPacked(base[idx], [2, 5, 8], 0.5);
    });
  }
  for (const t of trees) {
    eachCell(cols, rows, t.x, t.y, t.r * 1.2, (i, j, idx, dx, dy) => {
      const c = crownColor(t, dx, dy);
      if (c) base[idx] = packRGB(c);
    });
  }
  // rings and clumps of glowing mushrooms
  const caps = [];
  for (const m of scatter(rnd, cols, rows, Math.max(1, Math.round(n / 850)), 1.5, 3.4, 2, (x, y) => !edge(x, y))) {
    const glow = GLOWS[m.seed % GLOWS.length];
    for (let k = 0, want = 3 + (m.seed % 4); k < want; k++) {
      const a = m.rot + (k / want) * TAU + rnd() * 0.5;
      const i = Math.floor(m.x + Math.cos(a) * m.r);
      const j = Math.floor(m.y + Math.sin(a) * m.r);
      if (i < 0 || j < 0 || i >= cols || j >= rows) continue;
      base[j * cols + i] = packRGB(glow, 0.62);
      caps.push({ i, j, glow, phase: m.rot + k * 0.5 });
    }
  }
  return withLayers(
    base,
    cols,
    rows,
    [cloudLayer(cols, rows, seed + 30, { size: 46, flat: 2.6, from: 0.46, to: 0.78, alpha: 105, speed: 1.1, dark: [70, 98, 108], light: [104, 134, 142] })],
    { caps, live: glowCaps },
  );
}

// the mushrooms breathe light onto the grass around them
function glowCaps(sc, buf) {
  for (const m of sc.caps) {
    const k = 0.55 + 0.45 * Math.sin(simTime * 1.1 + m.phase);
    for (let dj = -2; dj <= 2; dj++) {
      for (let di = -2; di <= 2; di++) {
        const i = m.i + di;
        const j = m.j + dj;
        const d = Math.hypot(di, dj);
        if (d > 2.4 || i < 0 || j < 0 || i >= R.cols || j >= R.rows) continue;
        const at = j * R.cols + i;
        buf[at] = mixPacked(buf[at], m.glow, d ? 0.2 * k * (1 - d / 2.6) : 0.35 + 0.5 * k);
      }
    }
  }
}

/* beach */

const SURF = 17; // how far the strongest waves run up the sand, in cells
const WAVE_TIME = 7.5; // seconds between two waves
const WAVE_GAP = 25; // cells between them out at sea
const DRY_TIME = 13; // seconds for wet sand to dry
const FOAM_TIME = 4.5; // seconds for the foam left on the sand to pop

function paintBeach(cols, rows, seed) {
  foamNet ||= makeFoamNet();
  const rnd = mulberry32(seed);
  const n = cols * rows;
  const base = new Uint32Array(n);
  // where the sea ends between two waves, for each column
  const shore = new Float32Array(cols);
  for (let i = 0; i < cols; i++) shore[i] = rows * 0.17 + (vnoise(i * 0.025, 1, seed) - 0.5) * rows * 0.14 + vnoise(i * 0.12, 5, seed) * 2;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      let c = mix([58, 50, 37], [80, 70, 51], vnoise(i * 0.07, j * 0.07, seed + 1) * 0.6 + vnoise(i * 0.4, j * 0.4, seed + 2) * 0.4);
      const s = Math.sin(j * 0.55 + i * 0.14 + vnoise(i * 0.05, j * 0.05, seed + 3) * 7); // ridges left by the wind
      if (s > 0.7 && j > shore[i] + SURF) c = mix(c, [96, 85, 63], 0.3);
      if (hash2(i, j, seed + 4) > 0.97) c = mix(c, [112, 101, 79], 0.5);
      base[j * cols + i] = packRGB(c);
    }
  }
  const dry = (x, y) => y > shore[clamp(x | 0, 0, cols - 1)] + SURF + 4;
  // pebbles and shells, many of them where the highest waves drop them
  for (let k = Math.round(n / 120); k > 0; k--) {
    const i = (rnd() * cols) | 0;
    const j = k % 3 ? (rnd() * rows) | 0 : Math.round(shore[i] + SURF + 2 + rnd() * rnd() * 7);
    if (j > shore[i] + SURF && j < rows) base[j * cols + i] = packRGB(rnd() < 0.5 ? [136, 122, 104] : [88, 84, 80], 0.75 + 0.35 * rnd());
  }
  // strands of seaweed on that line
  for (let k = Math.round(cols / 16); k > 0; k--) {
    let x = rnd() * cols;
    let y = shore[Math.min(cols - 1, x | 0)] + SURF + 2 + rnd() * 4;
    for (let q = 4 + rnd() * 6; q > 0; q--) {
      if (x >= 0 && y >= 0 && x < cols && y < rows) base[(y | 0) * cols + (x | 0)] = packRGB([44, 54, 32], 0.8 + 0.4 * rnd());
      x += rnd() * 1.6 - 0.3;
      y += rnd() * 1.6 - 0.8;
    }
  }
  for (const st of scatter(rnd, cols, rows, Math.round(n / 1500), 1.6, 2.2, 3, dry)) {
    eachCell(cols, rows, st.x, st.y, st.r, (i, j, idx, dx, dy) => {
      const d = Math.hypot(dx, dy);
      const arm = Math.abs(angleDiff(Math.atan2(dy, dx) * 5, st.rot * 5)) / 5;
      if (d < st.r && arm * d < 0.55 * (1 - (d / st.r) * 0.6) + 0.2) base[idx] = packRGB([160, 84, 52], 0.9);
    });
  }
  // how wet each cell is, and how much foam lies on it: the waves keep them up to date
  const wet = new Float32Array(n);
  const foam = new Float32Array(n);
  const icon = base.slice();
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      const past = j - shore[i];
      if (past < SURF * 0.8) wet[j * cols + i] = 0.9 - 0.7 * clamp(past / (SURF * 0.8), 0, 1);
      // the menu shows the beach between two waves
      if (past < 0) icon[j * cols + i] = past < -10 ? SEA[1] : SEA[2];
      else if (past < 4) icon[j * cols + i] = packRGB([160, 172, 172]);
      else if (past < 16) icon[j * cols + i] = packRGB([44, 39, 32]);
    }
  }
  return { base, icon, shore, wet, foam, seed, width: cols, waveAt: simTime, live: rollWaves };
}

// Cartoon foam is a net of white rings. The net is made once, as a square that tiles:
// for each point, how far it is from the line between the two nearest ring centres.
const NET = 128; // cells, a power of two
const RING = 8; // average width of a ring, in cells
let foamNet = null;

function makeFoamNet() {
  const n = NET / RING;
  const net = new Float32Array(NET * NET);
  for (let y = 0; y < NET; y++) {
    for (let x = 0; x < NET; x++) {
      const cx = Math.floor(x / RING);
      const cy = Math.floor(y / RING);
      let a = 9;
      let b = 9;
      for (let q = -1; q <= 1; q++) {
        for (let p = -1; p <= 1; p++) {
          const wx = (cx + p + n) % n;
          const wy = (cy + q + n) % n;
          const d = Math.hypot(cx + p + 0.15 + 0.7 * hash2(wx, wy, 41) - x / RING, cy + q + 0.15 + 0.7 * hash2(wx, wy, 42) - y / RING);
          if (d < a) {
            b = a;
            a = d;
          } else if (d < b) b = d;
        }
      }
      net[y * NET + x] = b - a;
    }
  }
  return net;
}

function foamAt(x, y) {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const fx = x - i;
  const fy = y - j;
  const i0 = i & (NET - 1);
  const i1 = (i + 1) & (NET - 1);
  const j0 = (j & (NET - 1)) * NET;
  const j1 = ((j + 1) & (NET - 1)) * NET;
  return lerp(lerp(foamNet[j0 + i0], foamNet[j0 + i1], fx), lerp(foamNet[j1 + i0], foamNet[j1 + i1], fx), fy);
}

const FOAM = packRGB([216, 230, 230]);
const SEA = [packRGB([9, 46, 88]), packRGB([13, 68, 114]), packRGB([24, 100, 136])]; // from the deep to the shallows
const SWELL = packRGB([48, 134, 160]);
const WET_SAND = [30, 27, 24];
const WATER = [40, 130, 150];

// The waves come in one after the other, drawn like a cartoon: flat colours and clean
// white foam. Out at sea each one is a line that thickens and breaks near the shore; then
// its water runs up the sand behind a round-edged band of foam, slows down, and slides
// back, leaving a net of foam that thins out and dark wet sand that dries little by little.
function rollWaves(sc, buf) {
  const t = simTime;
  const dt = clamp(t - sc.waveAt, 0, 0.3);
  sc.waveAt = t;
  const w = sc.width;
  const drying = dt / DRY_TIME;
  const popping = dt / FOAM_TIME;
  for (let i = 0; i < R.cols; i++) {
    const shore = sc.shore[i];
    const beat = t / WAVE_TIME - vnoise(i * 0.018, 3, sc.seed) * 0.5 + 100; // it doesn't reach the whole beach at once
    const wave = Math.floor(beat);
    const q = beat - wave;
    // each wave has its own strength, and an uneven front
    const force = 0.35 + 0.65 * clamp(0.65 * hash2(wave, 7, sc.seed) + 0.6 * vnoise(i * 0.045, wave * 3.7, sc.seed + 9), 0, 1);
    const rising = q < 0.3;
    const x = rising ? 1 - q / 0.3 : (q - 0.3) / 0.7;
    const run = rising ? 1 - x * x : 1 - x * x * (3 - 2 * x);
    // the edge of the water is made of round lobes
    const along = i * 0.24 + 2.4 * vnoise(i * 0.05, 8, sc.seed);
    const line = shore + SURF * force * run + 0.8 * Math.abs(Math.sin(along)) + 2.2 * Math.abs(Math.sin(along * 0.8 + wave * 1.7)) * Math.min(1, run * 2);
    const fresh = rising ? Math.min(1, q * 9) : clamp(1 - (q - 0.3) * 1.9, 0, 1); // 1 while the wave is at its strongest
    const band = 1.1 + (1.5 + 1.2 * Math.abs(Math.sin(along * 1.3 + 2))) * fresh;
    // a thinner line of foam follows it, further and further behind, with gaps
    const second = vnoise(i * 0.1, wave * 5.3, sc.seed + 6) > 0.36 ? 0.75 * clamp(Math.min(q * 9 - 0.6, (0.8 - q) * 6), 0, 1) : 0;
    const behind = band + 2.2 + 5 * q + 1.3 * Math.sin(along * 0.9 + wave * 2.1);
    const end = Math.min(R.rows - 1, Math.ceil(shore + SURF + 4));
    for (let j = 0; j <= end; j++) {
      const at = j * R.cols + i;
      const idx = j * w + i;
      if (j > line) {
        // the sand: dark while wet, in flat steps as it dries
        const wet = (sc.wet[idx] = Math.max(0, sc.wet[idx] - drying));
        const left = (sc.foam[idx] = Math.max(0, sc.foam[idx] - popping));
        if (left > vnoise(i * 0.17, j * 0.2, sc.seed + 5) && foamAt(i * 0.8, j * 1.1) < 0.14) buf[at] = FOAM;
        else if (wet > 0) {
          buf[at] = mixPacked(buf[at], WET_SAND, wet > 0.6 ? 0.8 : wet > 0.3 ? 0.55 : 0.28);
          if (wet > 0.88) buf[at] = mixPacked(buf[at], WATER, 0.3); // a film of water still shines
        }
        continue;
      }
      const depth = line - j; // from the edge of the water
      sc.wet[idx] = 1;
      sc.foam[idx] = depth < band ? 0.4 + 0.6 * run : 0.45 * run;

      // the foam: the band at the edge, the line behind it, and a net that breaks up into
      // curls further out
      let white = depth < band || Math.abs(depth - behind) < second;
      if (!white && depth < 20 && vnoise(i * 0.13, depth * 0.17 - t * 0.08 + 60, sc.seed + 8) < (1.15 - depth / 18) * (0.35 + 0.65 * fresh)) {
        const sway = 1.2 * Math.sin(depth * 0.3 + t * 0.9) + 0.8 * Math.sin(i * 0.21 - t * 0.7);
        white = foamAt(i * 0.8 + sway, depth * 1.1 + 40 - t * 0.5) < 0.15;
      }
      let c;
      if (j < shore) {
        const far = shore - j + 1.6 * Math.sin(i * 0.09 + t * 0.4);
        c = SEA[far > 17 ? 0 : far > 7 ? 1 : 2];
        for (let m = -1; m < 3 && !white; m++) {
          // the wave that has just broken (-1) shrinks while its water runs up the sand
          const fade = m < 0 ? 1 - q / 0.2 : 1;
          if (fade <= 0) continue;
          const away = m < 0 ? 0 : m + 1 - q; // 0 when it breaks
          const off = shore - WAVE_GAP * away + 1.6 * Math.sin(i * 0.09 + (wave + m) * 2.1) - j;
          const near = clamp(1 - away * 0.75, 0, 1);
          // a few dashes out at sea, a thick band of foam near the shore
          const curl = near > 0.4 ? (near - 0.4) * 5 * (0.65 + 0.35 * Math.abs(Math.sin(along * 1.1 + wave + m))) : 0;
          const dash = vnoise(i * 0.08, (wave + m) * 4.1, sc.seed + 7) > 0.5 ? 0.9 : 0;
          const thick = Math.max(curl, dash) * fade;
          if (off >= 0 && off < thick) white = true;
          else if (off >= 0 && off < thick + (1 + 2.6 * near) * fade) c = SWELL;
          else if (off < 0 && off > -1.6 * fade) c = SEA[0]; // its shadow on the water in front
        }
      } else {
        // a thin sheet of water over the sand
        c = mixPacked(mixPacked(buf[at], WET_SAND, 0.7), WATER, depth > 7 ? 0.9 : 0.76);
      }
      buf[at] = white ? FOAM : c;
    }
  }
  drawCurls(sc, buf);
}

// On the open sea, small curved strokes of foam open up, drift, and close again.
function drawCurls(sc, buf) {
  const put = (x, y) => {
    const i = Math.floor(x);
    const j = Math.floor(y);
    if (i >= 0 && j >= 0 && i < R.cols && j < R.rows && j < sc.shore[i] - 6) buf[j * R.cols + i] = FOAM;
  };
  for (let gy = 0; gy < 5; gy++) {
    for (let gx = 0; gx * 30 < R.cols; gx++) {
      const beat = simTime / 5.5 + hash2(gx, gy, 51);
      const turn = Math.floor(beat);
      const p = beat - turn;
      if (hash2(gx, gy, turn) > 0.7) continue; // none here this time
      const x = (gx + hash2(gx, gy, turn + 1)) * 30 + p * 3;
      const y = (gy + hash2(gx, gy, turn + 2)) * 9 + p * 2;
      const open = Math.sin(p * Math.PI) * (4 + 4 * hash2(gx, gy, turn + 3));
      for (let u = -open; u <= open; u++) put(x + u, y + 0.055 * u * u);
      for (let u = -open * 0.5; u <= open * 0.4; u++) put(x + 2 + u, y + 3 + 0.08 * u * u);
    }
  }
}

/* tropical forest, seen from the side: trunks and branches where parrots can perch */

function paintJungle(cols, rows, seed) {
  const rnd = mulberry32(seed);
  const n = cols * rows;
  const base = new Uint32Array(n);
  const fall = new Uint8Array(n); // cells where the waterfall shows
  const set = (x, y, c, k = 1) => {
    const i = Math.floor(x);
    const j = Math.floor(y);
    if (i < 0 || j < 0 || i >= cols || j >= rows) return;
    base[j * cols + i] = packRGB(c, k);
    fall[j * cols + i] = 0;
  };
  // the depths of the forest, hazy and lighter towards the top
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const m = vnoise(i * 0.06, j * 0.05, seed) * 0.6 + vnoise(i * 0.22, j * 0.2, seed + 1) * 0.4;
      base[j * cols + i] = packRGB(mix(mix([9, 25, 22], [22, 52, 40], m), [58, 96, 80], 0.42 * clamp(1 - j / (rows * 0.75), 0, 1) * vnoise(i * 0.035, j * 0.02, seed + 2)));
    }
  }
  // far trunks, almost lost in the haze
  for (let x = rnd() * 9; x < cols; x += 7 + rnd() * 16) {
    const w = 1 + rnd() * 2.4;
    for (let j = 0; j < rows; j++) for (let q = 0; q < w; q++) set(x + q + Math.sin(j * 0.03 + x) * 1.5, j, [15, 35, 31], 0.85 + 0.3 * hash2(q, j >> 1, seed));
  }
  // a waterfall in a gap between the trees
  const fx = cols * lerp(0.6, 0.72, rnd());
  const fw = Math.max(3, Math.min(6, cols * 0.05));
  for (let j = 0; j < rows; j++) {
    const half = fw * (0.8 + 0.35 * (j / rows)) + vnoise(j * 0.12, 2, seed + 3) * 1.6;
    for (let i = Math.max(0, Math.floor(fx - half - 2)); i <= Math.min(cols - 1, fx + half + 2); i++) {
      const inside = Math.abs(i + 0.5 - fx) < half;
      base[j * cols + i] = inside ? packRGB([64, 104, 112]) : packRGB([28, 38, 38], 0.8 + 0.4 * hash2(i, j, seed + 4));
      fall[j * cols + i] = inside ? 1 : 0;
    }
  }

  // a leaf from (x, y), bent down by its weight, with a pale vein
  const leaf = (x, y, a, len, wide, col) => {
    for (let q = 0; q <= len; q += 0.5) {
      const s = q / len;
      const bend = a + s * 0.7 * Math.cos(a);
      x += Math.cos(bend) * 0.5;
      y += Math.sin(bend) * 0.5;
      const w = wide * Math.sin(Math.PI * Math.pow(s, 0.7)) + 0.3;
      for (let p = -w; p <= w; p += 0.5) set(x - Math.sin(bend) * p, y + Math.cos(bend) * p, col, (Math.abs(p) < 0.4 ? 1.3 : p < 0 ? 1.06 : 0.82) * (1 - 0.2 * s));
    }
  };
  // a palm frond: a curved rib with leaflets hanging on both sides
  const frond = (x, y, a, len, col) => {
    for (let q = 0; q <= len; q += 0.5) {
      const s = q / len;
      const bend = a + s * s * 1.5 * Math.sign(Math.cos(a) || 1);
      x += Math.cos(bend) * 0.5;
      y += Math.sin(bend) * 0.5;
      if ((q * 2) % 3 < 1) {
        for (const side of [-1, 1]) {
          const la = bend + side * 1.05;
          const ll = 5.5 * Math.sin(Math.PI * Math.min(1, s * 0.85 + 0.12));
          for (let p = 0; p < ll; p += 0.6) set(x + Math.cos(la) * p, y + Math.sin(la) * p + p * p * 0.05, col, (side < 0 ? 1.08 : 0.82) * (1 - p / ll / 4));
        }
      }
      set(x, y, col, 1.35);
    }
  };
  const GREENS = [
    [32, 84, 44],
    [44, 98, 42],
    [24, 74, 56],
    [62, 104, 40],
  ];
  const green = () => GREENS[(rnd() * GREENS.length) | 0];
  for (const c of scatter(rnd, cols, rows, Math.round(n / 420), 3, 6, 1.1, (x) => Math.abs(x - fx) > fw + 7)) {
    for (let q = 0; q < 5; q++) leaf(c.x, c.y, c.rot + q * 1.26, c.r * 1.5, 1.5, mix(green(), [16, 40, 34], 0.62));
  }

  // big trees, and branches on both sides
  const perches = [];
  const spots = [];
  for (let x = cols * lerp(0.03, 0.1, rnd()); x < cols; x += lerp(46, 64, rnd())) if (Math.abs(x - fx) > fw + 9) spots.push(x);
  for (const tx of spots) {
    const wide = lerp(2.4, 3.8, rnd());
    const lean = lerp(-3, 3, rnd());
    const trunkX = (y) => tx + lean * Math.sin((y / rows) * 2.4);
    for (let y = 0; y < rows; y++) {
      const w = wide * (1 + 0.25 * Math.pow(y / rows, 3));
      for (let p = -w; p <= w; p += 0.8) {
        const bark = vnoise((p + 20) * 0.9, y * 0.16, seed + (tx | 0));
        set(trunkX(y) + p, y, bark > 0.66 ? [52, 74, 42] : [74, 57, 42], (0.62 + 0.4 * bark) * (p < 0 ? 1.05 : 0.78));
      }
    }
    let side = rnd() < 0.5 ? -1 : 1;
    for (let y = rows * lerp(0.16, 0.24, rnd()); y < rows * 0.95; y += lerp(13, 21, rnd())) {
      side = -side;
      const len = lerp(20, 34, rnd());
      const rise = lerp(-0.16, 0.05, rnd());
      let bx = trunkX(y) + side * wide * 0.6;
      let by = y;
      for (let q = 0; q < len; q += 0.5) {
        const s = q / len;
        bx += side * 0.5;
        by += rise * 0.5 + 0.05 * Math.sin(q * 0.45 + tx);
        const th = lerp(1.5, 0.6, s);
        for (let p = -th; p <= th; p += 0.5) set(bx, by + p, [92, 70, 48], p < 0 ? 1.05 : 0.68);
        if (q > 6 && q < len - 3 && q % 13 === 0) perches.push({ x: bx, y: by - th, guest: null });
        // leaves and orchids hang below it, so a parrot on it stays in view
        if (q > 3 && rnd() < 0.13) leaf(bx, by + th, side > 0 ? lerp(0.5, 1.3, rnd()) : lerp(1.85, 2.6, rnd()), lerp(4, 7, rnd()), lerp(0.8, 1.7, rnd()), green());
        if (q > 5 && rnd() < 0.035) {
          const col = [[206, 72, 116], [226, 122, 52], [196, 104, 208]][(rnd() * 3) | 0];
          for (const [a, b] of [[0, 1], [1, 2], [-1, 2], [0, 3], [0, 2]]) set(bx + a, by + th + b, b === 2 && !a ? [240, 206, 96] : col, 0.85);
        }
      }
      for (let q = 0; q < 4; q++) leaf(bx, by, (side > 0 ? 0 : Math.PI) + lerp(-0.7, 0.9, q / 3) * side, lerp(6, 9, rnd()), 1.7, green());
      // a liana with small leaves
      if (rnd() < 0.6) {
        const lx = trunkX(y) + side * len * lerp(0.4, 0.8, rnd());
        for (let q = 2, L = lerp(8, 24, rnd()); q < L; q++) {
          set(lx + Math.sin(q * 0.25) * 1.1, by + q, [40, 76, 36]);
          if (q % 3 === 0) set(lx + Math.sin(q * 0.25) * 1.1 + (q % 2 ? 1 : -1), by + q, [66, 118, 50]);
        }
      }
    }
  }
  // palms reach in from the top, and big leaves grow at the bottom
  for (let x = rnd() * 18; x < cols; x += lerp(26, 48, rnd())) {
    if (Math.abs(x - fx) < fw + 6) continue;
    for (let q = 0, m = 3 + ((rnd() * 2) | 0); q < m; q++) frond(x, -3, lerp(0.25, Math.PI - 0.25, (q + rnd() * 0.6) / m), lerp(15, 24, rnd()), green());
  }
  for (let x = 0; x < cols; x += lerp(7, 13, rnd())) {
    for (let q = 0; q < 3; q++) leaf(x, rows + 1, -Math.PI / 2 + lerp(-0.9, 0.9, rnd()), lerp(8, 17, rnd()), lerp(1.8, 3.2, rnd()), green());
  }
  return withLayers(
    base,
    cols,
    rows,
    [cloudLayer(cols, rows, seed + 40, { size: 60, flat: 2.2, from: 0.5, to: 0.85, alpha: 58, speed: 0.7, dark: [84, 122, 108], light: [120, 158, 140] })],
    { fall, perches, fallFrom: Math.max(0, Math.floor(fx - fw * 1.3 - 3)), fallTo: Math.min(cols - 1, Math.ceil(fx + fw * 1.3 + 3)), live: pourWater },
  );
}

// streaks of water run down the waterfall
function pourWater(sc, buf) {
  const t = simTime;
  for (let i = sc.fallFrom; i <= Math.min(sc.fallTo, R.cols - 1); i++) {
    const speed = 17 + 8 * hash2(i, 1, 5);
    for (let j = 0; j < R.rows; j++) {
      if (!sc.fall[j * sc.width + i]) continue;
      const s = vnoise(i * 0.9, (j - t * speed) * 0.16, 21);
      const k = clamp((s - 0.35) * 1.9, 0, 1);
      buf[j * R.cols + i] = packRGB(mix([44, 84, 96], [176, 206, 208], k * 0.85));
    }
  }
}

// A parrot flies to a branch now and then and sits there a while. Returns the pull
// towards the branch, "sit" while it is on it, or null when it just flies.
function roost(e, t, dt, k, scare) {
  const V = e.visit;
  const leave = (wait) => {
    if (e.perch) e.heading = e.target = e.flip > 0 ? -0.35 : Math.PI + 0.35; // takes off upwards
    e.visit = null;
    e.perch = 0;
    e.nextVisit = t + wait;
  };
  if (V && (V.scene !== scene || scare > 0 || (!V.sat && t - V.since > 18) || (V.sat && t > V.until))) leave(scare > 0 ? rand(4, 8) : rand(6, 18));
  e.nextVisit ??= t + rand(0, 9);
  if (!e.visit) {
    if (t < e.nextVisit) return null;
    e.nextVisit = t + rand(1, 3);
    let best = null;
    let cost = Infinity;
    for (const p of (scene && scene.perches) || []) {
      if (p.x < 7 || p.x > R.cols - 8 || p.y < 16 || p.y > R.rows - 8) continue;
      const g = p.guest;
      if (g && g !== e && !g.leaving && g.visit && g.visit.p === p) continue;
      const d = Math.hypot(p.x - e.x / R.cell, p.y - e.y / R.cell);
      const c = d * rand(0.6, 1.5);
      if (d < 14 || d > 100 || c > cost) continue;
      const over = document.elementFromPoint((p.x * R.cell) / R.dpr, ((p.y - 5) * R.cell) / R.dpr);
      if (over && over !== document.body && over !== document.documentElement) continue; // behind a widget
      best = p;
      cost = c;
    }
    if (!best) return null;
    e.visit = { p: best, scene, since: t, sat: 0, until: 0 };
    best.guest = e;
  }
  const v = e.visit;
  // its feet go on the branch
  const dx = v.p.x - e.x / R.cell;
  const dy = v.p.y - PARROT_FEET * k - e.y / R.cell;
  const d = Math.hypot(dx, dy);
  if (!v.sat) {
    if (d > 1.6) return { x: dx / d, y: dy / d, boost: clamp(d / 9, 0.4, 1.7), turn: 3.2 };
    v.sat = t;
    v.until = t + rand(9, 22);
    e.perch = 1;
  }
  e.x += dx * R.cell * Math.min(1, dt * 8);
  e.y += dy * R.cell * Math.min(1, dt * 8);
  e.vx = e.vy = 0;
  e.sx = e.flip;
  e.sy = 0;
  e.boost = 0.7;
  return "sit";
}

const BACKGROUNDS = [
  { id: "none", label: "No background" },
  { id: "forest", label: "Forest", paint: paintForest, iconSeed: 3 },
  { id: "jungle", label: "Tropical", paint: paintJungle, iconSeed: 12, iconStep: 4 },
  { id: "meadow", label: "Meadow", paint: paintMeadow, iconSeed: 5 },
  { id: "glade", label: "Night glade", paint: paintGlade, iconSeed: 8, iconStep: 2 },
  { id: "pond", label: "Pond", paint: paintPond, iconSeed: 2 },
  { id: "seabed", label: "Seabed", paint: paintSeabed, iconSeed: 4, underwater: true },
  { id: "beach", label: "Beach", paint: paintBeach, iconSeed: 6, iconStep: 4 },
  { id: "sky", label: "Sky", paint: paintSky, iconSeed: 7, iconStep: 5 },
  { id: "night", label: "Starry night", paint: paintNight, iconSeed: 9, iconStep: 3 },
];
const BACKGROUND_BY_ID = Object.fromEntries(BACKGROUNDS.map((b) => [b.id, b]));

let scene = null; // the background on screen, or null for the plain dark one
const sceneCache = {}; // one painted scene per background, so burnt trees stay burnt
const bgGlyphs = []; // i, j, r, g, b, alpha, char

const backgroundFor = (animalId) => settings.backgrounds[animalId] || ANIMAL_BY_ID[animalId].background;

// keep only known animals and backgrounds, in a stable key order
function orderBackgrounds(raw) {
  const out = {};
  if (!raw || typeof raw !== "object") return out;
  for (const A of ANIMALS) {
    const b = raw[A.id];
    if (typeof b === "string" && BACKGROUND_BY_ID[b]) out[A.id] = b;
  }
  return out;
}

function applyBackground() {
  const B = BACKGROUND_BY_ID[backgroundFor(current)];
  if (!B || !B.paint || !R.cols) {
    scene = null;
    return;
  }
  let sc = sceneCache[B.id];
  if (!sc || sc.cols < R.cols || sc.rows < R.rows) {
    // as big as the screen, so that resizing the window only shows more or less of it
    const cols = Math.max(R.cols, Math.ceil((screen.width * R.dpr) / R.cell) + 1);
    const rows = Math.max(R.rows, Math.ceil((screen.height * R.dpr) / R.cell) + 1);
    sc = B.paint(cols, rows, (Math.random() * 2147483647) | 0);
    sc.id = B.id;
    sc.cols = cols;
    sc.rows = rows;
    sceneCache[B.id] = sc;
  }
  scene = sc;
  if (sc.layers) sc.driftAt = undefined; // the window may show more of it than before
}

function setBackground(id) {
  if (!BACKGROUND_BY_ID[id]) return;
  settings.backgrounds = orderBackgrounds({ ...settings.backgrounds, [current]: id });
  applyBackground();
  saveSettings();
  showHint();
}

function paintScene(buf) {
  bgGlyphs.length = 0;
  if (!scene) {
    buf.fill(BG_PACKED);
    return;
  }
  if (scene.layers) driftLayers(scene, R.cols, R.rows);
  for (let j = 0; j < R.rows; j++) buf.set(scene.base.subarray(j * scene.cols, j * scene.cols + R.cols), j * R.cols);
  if (scene.active) for (const t of scene.active) paintTree(scene, t, buf, false);
  if (scene.live) scene.live(scene, buf);
  drawHaze(buf);
}

// smoke from burning trees, as a grey haze that drifts over the forest
function drawHaze(buf) {
  const cols = R.cols;
  const cell = R.cell;
  let i0 = Infinity;
  let i1 = -Infinity;
  let j0 = Infinity;
  let j1 = -Infinity;
  for (const p of flames) {
    if (p.kind !== 3) continue;
    const r = lerp(p.r0, p.r1, p.age / p.life) + 1;
    i0 = Math.min(i0, Math.floor(p.x / cell - r));
    i1 = Math.max(i1, Math.ceil(p.x / cell + r));
    j0 = Math.min(j0, Math.floor(p.y / cell - r));
    j1 = Math.max(j1, Math.ceil(p.y / cell + r));
  }
  i0 = Math.max(0, i0);
  i1 = Math.min(cols - 1, i1);
  j0 = Math.max(0, j0);
  j1 = Math.min(R.rows - 1, j1);
  if (i0 > i1 || j0 > j1) return;
  const sm = R.smoke;
  for (let j = j0; j <= j1; j++) sm.fill(0, j * cols + i0, j * cols + i1 + 1);
  for (const p of flames) {
    if (p.kind !== 3) continue;
    const q = p.age / p.life;
    const r = Math.max(0.5, lerp(p.r0, p.r1, Math.sqrt(q)));
    const h = p.heat * (1 - q) * Math.min(1, q * 5);
    const ci = p.x / cell;
    const cj = p.y / cell;
    const inv = 1 / (r * r);
    for (let j = Math.max(j0, Math.floor(cj - r)), jb = Math.min(j1, Math.ceil(cj + r)); j <= jb; j++) {
      const dy = j + 0.5 - cj;
      for (let i = Math.max(i0, Math.floor(ci - r)), ib = Math.min(i1, Math.ceil(ci + r)); i <= ib; i++) {
        const dx = i + 0.5 - ci;
        const d2 = (dx * dx + dy * dy) * inv;
        if (d2 < 1) sm[j * cols + i] += h * (1 - d2);
      }
    }
  }
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const idx = j * cols + i;
      const d = sm[idx];
      if (d > 0.02) buf[idx] = mixPacked(buf[idx], HAZE, Math.min(0.6, d) * (0.85 + 0.3 * vnoise(i * 0.5, j * 0.5 + sceneTime * 0.8, 7)));
    }
  }
}

/* ---------- simulation ---------- */

function step(dt) {
  const motion = reducedMotion.matches ? 0.3 : 1;
  const sp = settings.speed * motion;
  simTime += dt * motion;
  const t = simTime;
  const all = entities.concat(bokehs);
  const reachPx = tapReach();

  // pellets drift apart a little, then sit and slowly dissolve
  for (const f of foods) {
    f.age += dt;
    f.x += f.vx * dt;
    f.y += f.vy * dt;
    f.vx *= Math.pow(0.12, dt);
    f.vy *= Math.pow(0.12, dt);
  }
  for (let i = foods.length - 1; i >= 0; i--) if (foods[i].age > foods[i].life || foods[i].eaten) foods.splice(i, 1);

  for (const r of ripples) r.age += dt;
  while (ripples.length && ripples[0].age > ripples[0].dur) ripples.shift();
  stepFlames(dt);
  stepScene(dt);

  // pellets some koi is already after, so the others look elsewhere
  const claims = []; // [koi, x, y], taken now: a koi may eat its pellet during the loop
  for (const e of entities) if (e.food && !e.leaving) claims.push([e, e.food.x, e.food.y]);

  for (const e of all) {
    const A = e.A;
    const tune = settings.tune[A.id];
    let dirRad = ((tune.direction - 90) * Math.PI) / 180;
    if (e.mirror) dirRad = Math.PI - dirRad;

    e.fade = e.leaving ? Math.max(0, e.fade - dt / 0.6) : Math.min(1, e.fade + dt / 0.9);
    if (e.scared > 0) e.scared = Math.max(0, e.scared - dt / 1.4);
    const scare = e.scared * settings.scare;

    e.speedMod = 1;
    e.phaseMod = 1;
    A.prep(e, settings.sway, t);
    if (scare > 0) {
      e.speedMod = Math.max(e.speedMod, 0.9);
      e.phaseMod = Math.max(e.phaseMod, 1) * (1 + scare * 1.6);
    }
    e.phase += dt * A.phaseRate * e.rateMul * e.phaseMod * (0.55 + 0.45 * sp);

    // where does it want to go?
    if (A.mode === "flow") {
      e.target = dirRad + e.baseOff * Math.PI * tune.spread * 0.35 + (A.wobble ? A.wobble(e, t) * (0.4 + settings.sway * 1.2) : 0);
    } else if (t >= e.retargetAt) {
      e.target = dirRad + rand(-1, 1) * Math.PI * tune.spread;
      e.retargetAt = t + rand(A.retarget[0], A.retarget[1]);
    }

    let dx = Math.cos(e.target);
    let dy = Math.sin(e.target);
    const k = scaleFor(e);
    const reach = A.radius * k * R.cell;
    let boost = 1;
    let turnMul = 1;
    let crowd = 1.6;

    // koi: pick a pellet in range and swim for it
    if (A.feeds && foods.length && !e.bokeh && !e.leaving && t >= (e.fullUntil || 0)) {
      const ch = Math.cos(e.heading);
      const sh = Math.sin(e.heading);
      const body = 6.5 * k * R.cell; // from the middle of the fish to its mouth
      const hx = e.x + ch * body;
      const hy = e.y + sh * body;
      // close koi rush in; koi further out notice more slowly and drift over
      const sense = reachPx * 2.6;
      // stick to the pellet already chosen, so a koi in a cluster of pellets
      // doesn't switch target (and direction) every frame; and prefer pellets
      // no other koi is after, so they spread out instead of piling up
      const keep = e.food && !e.food.eaten && foods.includes(e.food) ? e.food : null;
      let best = null;
      let bestD = sense;
      const near = 3 * R.cell;
      for (const f of foods) {
        if (f.eaten || (f === e.skipFood && t < e.skipUntil)) continue;
        let taken = false;
        for (const [o, cx, cy] of claims) if (o !== e && Math.abs(cx - f.x) < near && Math.abs(cy - f.y) < near) taken = true;
        const d = Math.hypot(f.x - hx, f.y - hy) * (f === keep ? 0.6 : taken ? 2.2 : 1);
        if (d < bestD) {
          bestD = d;
          best = f;
        }
      }
      e.food = best;
      if (best) {
        bestD = Math.hypot(best.x - hx, best.y - hy);
        // where the pellet is, seen from the fish: along its body and to the side
        const rx = best.x - e.x;
        const ry = best.y - e.y;
        const ahead = rx * ch + ry * sh;
        const side = Math.abs(ry * ch - rx * sh);
        const mouth = (1.6 * k + 1) * R.cell;
        if (best.age > 0.25 && t >= (e.nextBite || 0) && (bestD < mouth || (ahead > body * 0.45 && ahead < body * 1.25 && side < mouth))) {
          // a gulp: the pellet is at the mouth, or just under the head
          best.eaten = true;
          e.food = null;
          // gulp and glide on for a moment, then come back: koi don't hover
          e.fullUntil = t + rand(0.7, 1.5);
          e.nextBite = e.fullUntil;
          e.target = e.heading + rand(-0.4, 0.4);
          e.retargetAt = e.fullUntil;
          addRipple(best.x, best.y, { dur: 0.7, maxR: 2.5, chars: "°", color: [170, 200, 230] });
        } else if (Math.hypot(rx, ry) < body * 0.95 && ahead < body * 0.3) {
          // beside or under the body: turning on the spot would only spin the
          // fish around it, so swim on and come back for it in a curve
          e.skipFood = best;
          e.skipUntil = t + rand(0.9, 1.5);
          e.food = null;
        } else {
          const close = clamp(1 - bestD / reachPx, 0, 1);
          const far = bestD > reachPx;
          const fx = (best.x - hx) / (bestD || 1);
          const fy = (best.y - hy) / (bestD || 1);
          const pull = far ? 2.2 : 2.4 + 2.6 * close;
          dx += fx * pull;
          dy += fy * pull;
          boost = far ? 3.2 : 3.2 + 1.6 * close; // keeps gliding forward, never stalls over the food
          turnMul = far ? 2 : 2.2 + 1.2 * close;
          crowd = far ? 1 : 1.1; // room for each other around the food
        }
      }
    }

    // schooling fish: swim with their school, and follow the mouse when it passes by
    if (A.school && !e.bokeh && !e.leaving) {
      const S = schoolState(A, e.school);
      if (t >= S.retargetAt) {
        S.target = dirRad + rand(-1, 1) * Math.PI * tune.spread;
        S.retargetAt = t + rand(A.retarget[0], A.retarget[1]);
      }
      dx = Math.cos(S.target);
      dy = Math.sin(S.target);
      const L = 21 * k * R.cell; // one body length
      const near = 5 * L; // far enough for a straggler to find its way back
      const gap = 0.85 * L; // about a body length apart, so each fish stays readable
      let n = 0;
      let cx = 0;
      let cy = 0;
      let ax = 0;
      let ay = 0;
      for (const o of entities) {
        if (o === e || o.A !== A || o.leaving || o.bokeh) continue;
        const ox = o.x - e.x;
        const oy = o.y - e.y;
        const d = Math.hypot(ox, oy);
        if (d > near) continue;
        if (o.school !== e.school) {
          // other schools: keep out of their way, so the colours don't mix
          if (d > 0 && d < gap * 1.6) {
            const w = (1 - d / (gap * 1.6)) * 2;
            dx -= (ox / d) * w;
            dy -= (oy / d) * w;
          }
          continue;
        }
        n++;
        cx += ox;
        cy += oy;
        ax += Math.cos(o.heading);
        ay += Math.sin(o.heading);
        if (d > 0 && d < gap) {
          const w = (1 - d / gap) * 3;
          dx -= (ox / d) * w;
          dy -= (oy / d) * w;
        }
      }
      if (n) {
        const cl = Math.hypot(cx, cy) || 1;
        const pullIn = 0.8 * Math.min(1, cl / n / (near * 0.35));
        dx += (cx / cl) * pullIn;
        dy += (cy / cl) * pullIn;
        const al = Math.hypot(ax, ay) || 1;
        dx += (ax / al) * 1.1;
        dy += (ay / al) * 1.1;
      }
      // notice the mouse passing close by; once following, keep track of it further out
      const sense = (t < S.followUntil ? 220 : 110) * R.dpr + reach;
      if (pointer.active && t >= S.calmUntil && Math.hypot(pointer.x - e.x, pointer.y - e.y) < sense) S.followUntil = t + 2.5;
      if (pointer.active && t < S.followUntil) {
        // gather round the mouse, each fish on its own slowly turning ring
        e.orbit += dt * (0.5 + 0.5 * e.ring);
        const ring = (1 + 1.2 * e.ring) * L;
        // (kept on screen: with the mouse at an edge, the ring would cross it and split the school)
        const tx = clamp(pointer.x + Math.cos(e.orbit) * ring, L, R.W - L) - e.x;
        const ty = clamp(pointer.y + Math.sin(e.orbit) * ring, L, R.H - L) - e.y;
        const d = Math.hypot(tx, ty) || 1;
        // a strong pull from afar, a light one once there, so they don't pile up
        const w = 1.6 + 2.6 * clamp(d / (2 * L), 0, 1);
        dx += (tx / d) * w;
        dy += (ty / d) * w;
        boost = 1 + 4.5 * clamp(d / (4 * L), 0, 1); // dart after it, slow down once there
        turnMul = 2.2;
      }
      crowd = 0;
    }

    if ((A.forages || A.roosts) && !e.bokeh && !e.leaving) {
      const visit = A.forages ? forage(e, t, dt, k, scare) : roost(e, t, dt, k, scare);
      if (visit === "sit") continue;
      if (visit) {
        ({ x: dx, y: dy, boost } = visit);
        turnMul = visit.turn;
        crowd = 0;
      }
    }

    if (!e.bokeh && crowd > 0) {
      for (const o of entities) {
        if (o === e || o.leaving || Math.abs(o.z - e.z) > 0.35) continue;
        const ox = e.x - o.x;
        const oy = e.y - o.y;
        const d = Math.hypot(ox, oy);
        const lim = (reach + o.A.radius * scaleFor(o) * R.cell) * 0.75;
        if (d > 0 && d < lim) {
          const w = (1 - d / lim) * crowd;
          dx += (ox / d) * w;
          dy += (oy / d) * w;
        }
      }
    }

    if (scare > 0 && !e.bokeh) {
      dx += e.scareX * 7 * scare;
      dy += e.scareY * 7 * scare;
      boost *= 1 + 2.2 * scare;
      turnMul *= 1 + 4 * scare;
    }

    if (A.hoverShy && pointer.active && !e.bokeh) {
      const px = e.x - pointer.x;
      const py = e.y - pointer.y;
      const d = Math.hypot(px, py);
      const lim = reach + 70 * R.dpr;
      if (d > 0 && d < lim) {
        const w = (1 - d / lim) * 2.5;
        dx += (px / d) * w;
        dy += (py / d) * w;
        boost *= 1 + (1 - d / lim) * 0.9;
        turnMul *= 1.8;
      }
    }

    // smooth the pulls over a few frames: when food, neighbours and the
    // head point tug in turn, the raw direction flips from frame to frame
    const kS = 1 - Math.exp(-dt * 5);
    const len = Math.hypot(dx, dy) || 1;
    e.sx = e.sx === undefined ? dx / len : lerp(e.sx, dx / len, kS);
    e.sy = e.sy === undefined ? dy / len : lerp(e.sy, dy / len, kS);
    const desired = Math.atan2(e.sy, e.sx);
    const turn = A.turn * turnMul * dt;
    // turn in proportion to the angle left, so animals settle on a heading
    // instead of swinging past it every frame (fish circling a pellet shook)
    e.heading += clamp(angleDiff(desired, e.heading) * Math.min(1, 6 * dt), -turn, turn);

    const parallax = e.bokeh ? 0.55 : 0.55 + 0.45 * e.z;
    // ease into a new speed (chasing food, gliding off after a gulp) instead of jumping
    e.boost = e.boost === undefined ? boost : lerp(e.boost, boost, 1 - Math.exp(-dt * 4));
    const v = A.speed * e.speedMul * e.speedMod * sp * parallax * e.boost * R.cell * k * 0.6;
    e.vx = Math.cos(e.heading) * v;
    e.vy = Math.sin(e.heading) * v;
    e.x += e.vx * dt;
    e.y += e.vy * dt;

    // wrap around, re-entering at a fresh spot along the far edge
    // (a school keeps its line, so it comes back in one piece)
    const m = reach + 4 * R.cell;
    const keep = A.school && !e.bokeh;
    if (e.x < -m) {
      e.x = R.W + m;
      if (!keep) e.y = rand(0, R.H);
    } else if (e.x > R.W + m) {
      e.x = -m;
      if (!keep) e.y = rand(0, R.H);
    }
    if (e.y < -m) {
      e.y = R.H + m;
      if (!keep) e.x = rand(0, R.W);
    } else if (e.y > R.H + m) {
      e.y = -m;
      if (!keep) e.x = rand(0, R.W);
    }

    if (A.update && !e.bokeh) A.update(e, dt, t);
  }

  entities = entities.filter((e) => !(e.leaving && e.fade <= 0));
  bokehs = bokehs.filter((e) => !(e.leaving && e.fade <= 0));
}

/* ---------- drawing ---------- */

const glyphs = [];

function rasterize(e, order, buf, transparentBg) {
  const A = e.A;
  const k = scaleFor(e);
  const cx = e.x / R.cell;
  const cy = e.y / R.cell;
  const rad = A.radius * k;
  const i0 = Math.max(0, Math.floor(cx - rad));
  const i1 = Math.min(R.cols - 1, Math.ceil(cx + rad));
  const j0 = Math.max(0, Math.floor(cy - rad));
  const j1 = Math.min(R.rows - 1, Math.ceil(cy + rad));
  if (i0 > i1 || j0 > j1) return;

  const ang = spriteAngle(e);
  const cs = Math.cos(ang) / k;
  const sn = Math.sin(ang) / k;
  const bright = e.bokeh ? 1 : lerp(0.38, 1, e.z);
  const fade = e.fade;
  const tick = (simTime * 5) | 0;
  const cols = R.cols;
  const occ = R.occ;

  // An animal's drawing fits a box (in its own units) usually far smaller
  // than the square of its radius: only cells inside that box are sampled.
  // The box is learnt from full scans, which each entity still does on its
  // first frames and then one frame in 16, so a pose that reaches further
  // (wings, a claw) widens it.
  e.scan = (e.scan ?? e.seed & 15) + 1;
  const box = A.box;
  const full = !box || e.scan < 24 || (e.scan & 15) === 0;
  let hu0 = Infinity;
  let hu1 = -Infinity;
  let hv0 = Infinity;
  let hv1 = -Infinity;

  for (let j = j0; j <= j1; j++) {
    const dy = j + 0.5 - cy;
    let a0 = i0;
    let a1 = i1;
    if (!full) {
      // the cells of this row whose centre lies in the box
      let lo = -Infinity;
      let hi = Infinity;
      const us = dy * sn;
      if (cs > 1e-9 || cs < -1e-9) {
        const p = (box.u0 - us) / cs;
        const q = (box.u1 - us) / cs;
        lo = p < q ? p : q;
        hi = p < q ? q : p;
      } else if (us < box.u0 || us > box.u1) continue;
      const vs = dy * cs;
      if (sn > 1e-9 || sn < -1e-9) {
        const p = (vs - box.v1) / sn;
        const q = (vs - box.v0) / sn;
        if ((p < q ? p : q) > lo) lo = p < q ? p : q;
        if ((p < q ? q : p) < hi) hi = p < q ? q : p;
      } else if (vs < box.v0 || vs > box.v1) continue;
      if (lo > hi) continue;
      a0 = Math.max(i0, Math.ceil(cx + lo - 0.5));
      a1 = Math.min(i1, Math.floor(cx + hi - 0.5));
    }
    for (let i = a0; i <= a1; i++) {
      const dx = i + 0.5 - cx;
      const u = dx * cs + dy * sn;
      const v = -dx * sn + dy * cs;
      if (!A.sample(u, v, e)) continue;
      if (full) {
        if (u < hu0) hu0 = u;
        if (u > hu1) hu1 = u;
        if (v < hv0) hv0 = v;
        if (v > hv1) hv1 = v;
      }
      const idx = j * cols + i;
      const a = out.a * fade;
      if (a <= 0.01) continue;

      if (out.ch) {
        if (transparentBg) continue;
        const set = out.ch;
        const ch = set.length > 1 ? set[(hash2(i, j, e.seed + tick) * set.length) | 0] : set;
        glyphs.push(i, j, order, out.r * bright, out.g * bright, out.b * bright, a * (0.45 + 0.55 * bright), ch);
        continue;
      }

      const jit = 0.86 + 0.28 * hash2(i, j, e.seed);
      let r = out.r * jit;
      let g = out.g * jit;
      let b = out.b * jit;
      if (out.shine && hash2(i, j, e.seed ^ 77) < out.shine * 0.18) {
        r = lerp(r, 245, 0.65);
        g = lerp(g, 248, 0.65);
        b = lerp(b, 255, 0.65);
      }

      if (transparentBg) {
        const al = clamp(a * 255, 0, 255) | 0;
        buf[idx] = (al << 24) | (clamp(b, 0, 255) << 16) | (clamp(g, 0, 255) << 8) | clamp(r, 0, 255);
        const bb = R.bb;
        if (i < bb[0]) bb[0] = i;
        if (i > bb[1]) bb[1] = i;
        if (j < bb[2]) bb[2] = j;
        if (j > bb[3]) bb[3] = j;
        continue;
      }

      const p = buf[idx];
      const t = a * bright;
      const pr = p & 255;
      const pg = (p >>> 8) & 255;
      const pb = (p >>> 16) & 255;
      r = clamp(lerp(pr, r, t), 0, 255) | 0;
      g = clamp(lerp(pg, g, t), 0, 255) | 0;
      b = clamp(lerp(pb, b, t), 0, 255) | 0;
      buf[idx] = (255 << 24) | (b << 16) | (g << 8) | r;
      if (a > 0.5) occ[idx] = order;
    }
  }
  if (full && hu0 <= hu1) {
    // a cell's centre can sit up to a cell from what it shows: keep a margin
    const m = 1.5 / k;
    const b = A.box || (A.box = { u0: Infinity, u1: -Infinity, v0: Infinity, v1: -Infinity });
    if (hu0 - m < b.u0) b.u0 = hu0 - m;
    if (hu1 + m > b.u1) b.u1 = hu1 + m;
    if (hv0 - m < b.v0) b.v0 = hv0 - m;
    if (hv1 + m > b.v1) b.v1 = hv1 + m;
  }
}

function emitTrails(e, dt) {
  if (!settings.trails || e.bokeh || e.fade < 0.5) return;
  const A = e.A;
  const tr = A.trail;
  const k = scaleFor(e);
  const ang = spriteAngle(e);
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  e.trailFlip = (e.trailFlip + 1) % tr.at.length;
  const [tu, tv] = tr.at[e.trailFlip];
  const wx = e.x / R.cell + (tu * c - tv * s) * k;
  const wy = e.y / R.cell + (tu * s + tv * c) * k;
  const i = Math.floor(wx);
  const j = Math.floor(wy);
  if (i < 0 || j < 0 || i >= R.cols || j >= R.rows) return;
  const idx = j * R.cols + i;
  if (idx === e.lastTrail) return;
  e.lastTrail = idx;
  if (Math.random() > 0.75) return;
  const bright = lerp(0.35, 0.9, e.z);
  R.tLife[idx] = bright;
  R.tChar[idx] = (Math.random() * tr.chars.length) | 0;
  R.tCol[idx * 3] = tr.color[0];
  R.tCol[idx * 3 + 1] = tr.color[1];
  R.tCol[idx * 3 + 2] = tr.color[2];
}

let trailChars = ".";

function render(dt) {
  const buf = R.buf;
  paintScene(buf);
  R.occ.fill(-1);
  glyphs.length = 0;

  const sorted = entities.slice().sort((a, b) => a.z + (a.alt ?? 1) - b.z - (b.alt ?? 1)); // those on the ground first
  for (let n = 0; n < sorted.length; n++) {
    rasterize(sorted[n], n, buf, false);
    emitTrails(sorted[n], dt);
  }
  drawFood(buf);
  drawFire(buf);
  applyVignette(buf);

  R.loCtx.putImageData(R.img, 0, 0);

  // the grid lines, over the pixels and under the glyphs: replacing the last
  // frame with a copy of them also clears it
  ctx.globalCompositeOperation = "copy";
  ctx.drawImage(R.grid, 0, 0);
  ctx.globalCompositeOperation = "source-over";

  ctx.font = R.font;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const half = R.cell / 2 + R.line / 2;

  // burning trees flicker with ASCII flames, under the animals
  for (let g = 0; g < bgGlyphs.length; g += 7) {
    if (R.occ[bgGlyphs[g + 1] * R.cols + bgGlyphs[g]] >= 0) continue;
    ctx.fillStyle = `rgba(${bgGlyphs[g + 2] | 0},${bgGlyphs[g + 3] | 0},${bgGlyphs[g + 4] | 0},${bgGlyphs[g + 5].toFixed(3)})`;
    ctx.fillText(bgGlyphs[g + 6], bgGlyphs[g] * R.cell + half, bgGlyphs[g + 1] * R.cell + half);
  }

  // trails fade out underneath the animals
  const A = ANIMAL_BY_ID[current];
  trailChars = A.trail.chars;
  const life = R.tLife;
  const decay = dt / A.trail.life;
  const occ = R.occ;
  for (let idx = 0; idx < life.length; idx++) {
    const l = life[idx];
    if (l <= 0) continue;
    const nl = l - decay;
    life[idx] = nl;
    if (nl <= 0.02 || occ[idx] >= 0) continue;
    const i = idx % R.cols;
    const j = (idx / R.cols) | 0;
    ctx.fillStyle = `rgba(${R.tCol[idx * 3]},${R.tCol[idx * 3 + 1]},${R.tCol[idx * 3 + 2]},${(nl * 0.55).toFixed(3)})`;
    ctx.fillText(trailChars[R.tChar[idx] % trailChars.length], i * R.cell + half, j * R.cell + half);
  }

  for (let g = 0; g < glyphs.length; g += 8) {
    const i = glyphs[g];
    const j = glyphs[g + 1];
    const order = glyphs[g + 2];
    if (occ[j * R.cols + i] > order) continue;
    ctx.fillStyle = `rgba(${glyphs[g + 3] | 0},${glyphs[g + 4] | 0},${glyphs[g + 5] | 0},${glyphs[g + 6].toFixed(3)})`;
    ctx.fillText(glyphs[g + 7], i * R.cell + half, j * R.cell + half);
  }

  // embers, smoke and the ragged edges of flames go over everything else
  for (let g = 0; g < fireGlyphs.length; g += 7) {
    ctx.fillStyle = `rgba(${fireGlyphs[g + 2] | 0},${fireGlyphs[g + 3] | 0},${fireGlyphs[g + 4] | 0},${fireGlyphs[g + 5].toFixed(3)})`;
    ctx.fillText(fireGlyphs[g + 6], fireGlyphs[g] * R.cell + half, fireGlyphs[g + 1] * R.cell + half);
  }

  drawRipples(half);

  // out-of-focus foreground animals, blurred and slow: redrawn every other
  // frame; the layer is hidden while none is on screen
  R.bb[0] = R.bb[2] = Infinity;
  R.bb[1] = R.bb[3] = -Infinity;
  R.bokehTick = !R.bokehTick;
  if ((bokehs.length || R.bokehDrawn) && (R.bokehTick || !R.bokehDrawn)) {
    R.bbuf.fill(0);
    for (const b of bokehs) rasterize(b, 0, R.bbuf, true);
    const shown = R.bb[0] <= R.bb[1] && R.bb[2] <= R.bb[3];
    if (shown) {
      blurBokeh(R.bb[0], R.bb[1], R.bb[2], R.bb[3]);
      R.bloCtx.putImageData(R.bimg, 0, 0);
    }
    if (shown !== R.bokehDrawn) R.blo.style.visibility = shown ? "" : "hidden";
    R.bokehDrawn = shown;
  }
}

// pellets float on the surface, so they sit above the koi
const FOOD = [204, 126, 58];
function drawFood(buf) {
  const occ = R.occ;
  for (const f of foods) {
    const i = Math.floor(f.x / R.cell);
    const j = Math.floor(f.y / R.cell);
    if (i < 0 || j < 0 || i >= R.cols || j >= R.rows) continue;
    const pop = clamp(f.age / 0.18, 0, 1);
    const a = pop * clamp((f.life - f.age) / 2.5, 0, 1);
    if (a <= 0.02) continue;
    const idx = j * R.cols + i;
    const p = buf[idx];
    const r = clamp(lerp(p & 255, FOOD[0] * f.tint, a), 0, 255) | 0;
    const g = clamp(lerp((p >>> 8) & 255, FOOD[1] * f.tint, a), 0, 255) | 0;
    const b = clamp(lerp((p >>> 16) & 255, FOOD[2] * f.tint, a), 0, 255) | 0;
    buf[idx] = (255 << 24) | (b << 16) | (g << 8) | r;
    occ[idx] = 32000;
  }
}

// Flames are splatted into a heat field, which is then coloured like fire:
// overlapping flames make a white-hot core, thin edges turn into ASCII.
const fireGlyphs = []; // i, j, r, g, b, alpha, char
function drawFire(buf) {
  fireGlyphs.length = 0;
  if (!flames.length) return;
  const cols = R.cols;
  const cell = R.cell;
  const tick = (simTime * 12) | 0;

  let i0 = Infinity;
  let i1 = -Infinity;
  let j0 = Infinity;
  let j1 = -Infinity;
  for (const p of flames) {
    if (p.kind) continue;
    const r = lerp(p.r0, p.r1, p.age / p.life) + 1;
    i0 = Math.min(i0, Math.floor(p.x / cell - r));
    i1 = Math.max(i1, Math.ceil(p.x / cell + r));
    j0 = Math.min(j0, Math.floor(p.y / cell - r));
    j1 = Math.max(j1, Math.ceil(p.y / cell + r));
  }
  i0 = Math.max(0, i0);
  i1 = Math.min(cols - 1, i1);
  j0 = Math.max(0, j0);
  j1 = Math.min(R.rows - 1, j1);

  if (i0 <= i1 && j0 <= j1) {
    const heat = R.heat;
    for (let j = j0; j <= j1; j++) heat.fill(0, j * cols + i0, j * cols + i1 + 1);
    for (const p of flames) {
      if (p.kind) continue;
      const q = p.age / p.life;
      const r = Math.max(0.5, lerp(p.r0, p.r1, Math.sqrt(q))); // billows out quickly
      const h = p.heat * (1 - q * q) * p.b; // and stays hot until near the end
      const ci = p.x / cell;
      const cj = p.y / cell;
      const a0 = Math.max(i0, Math.floor(ci - r));
      const a1 = Math.min(i1, Math.ceil(ci + r));
      const b0 = Math.max(j0, Math.floor(cj - r));
      const b1 = Math.min(j1, Math.ceil(cj + r));
      const inv = 1 / (r * r);
      for (let j = b0; j <= b1; j++) {
        const dy = j + 0.5 - cj;
        for (let i = a0; i <= a1; i++) {
          const dx = i + 0.5 - ci;
          const d2 = (dx * dx + dy * dy) * inv;
          if (d2 < 1) heat[j * cols + i] += h * (1 - d2);
        }
      }
    }
    const occ = R.occ;
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const idx = j * cols + i;
        const raw = heat[idx];
        if (raw < 0.03) continue;
        const H = (1 - Math.exp(-raw * 0.6)) * (0.84 + 0.32 * hash2(i, j, tick));
        if (H < 0.13) {
          const c = fireColor(0.3 + H * 2);
          fireGlyphs.push(i, j, c[0], c[1], c[2], Math.min(1, H * 6), "^'`*"[(hash2(i, j, tick + 7) * 4) | 0]);
          continue;
        }
        const c = fireColor(H * 1.05);
        const a = clamp((H - 0.08) * 2.6, 0, 1);
        const p = buf[idx];
        const r = clamp(lerp(p & 255, c[0], a), 0, 255) | 0;
        const g = clamp(lerp((p >>> 8) & 255, c[1], a), 0, 255) | 0;
        const b = clamp(lerp((p >>> 16) & 255, c[2], a), 0, 255) | 0;
        buf[idx] = (255 << 24) | (b << 16) | (g << 8) | r;
        if (a > 0.5) occ[idx] = 32000;
      }
    }
  }

  drawBubbles(buf, tick);

  for (const p of flames) {
    if (p.kind !== 1 && p.kind !== 2) continue;
    const i = Math.floor(p.x / cell);
    const j = Math.floor(p.y / cell);
    if (i < 0 || j < 0 || i >= cols || j >= R.rows) continue;
    const q = p.age / p.life;
    if (p.kind === 1) {
      const c = fireColor(1 - q * 0.75);
      const a = Math.pow(1 - q, 0.6) * p.b * (0.6 + 0.4 * hash2(p.seed, tick, 3));
      fireGlyphs.push(i, j, c[0], c[1], c[2], a, p.ch);
    } else {
      const a = 0.45 * (1 - q) * Math.min(1, q * 4) * p.b * (p.a || 1);
      const c = p.col || SMOKE;
      fireGlyphs.push(i, j, c[0], c[1], c[2], Math.min(1, a), p.ch);
    }
  }
}

// bubbles grow as they rise towards the surface: small ones are glyphs, big
// ones a pale ring with a glint
function drawBubbles(buf, tick) {
  const cols = R.cols;
  const rows = R.rows;
  const cell = R.cell;
  for (const p of flames) {
    if (p.kind !== 4) continue;
    const q = p.age / p.life;
    const r = lerp(p.r0, p.r1, Math.sqrt(q));
    const a = Math.min(1, q * 8) * p.b;
    const ci = p.x / cell;
    const cj = p.y / cell;
    if (r < 1.1) {
      const i = Math.floor(ci);
      const j = Math.floor(cj);
      if (i < 0 || j < 0 || i >= cols || j >= rows) continue;
      fireGlyphs.push(i, j, BUBBLE_RIM[0], BUBBLE_RIM[1], BUBBLE_RIM[2], 0.85 * a * (0.8 + 0.2 * hash2(p.seed, tick, 5)), r < 0.45 ? "°" : "o");
      continue;
    }
    const i0 = Math.max(0, Math.floor(ci - r - 1));
    const i1 = Math.min(cols - 1, Math.ceil(ci + r + 1));
    const j0 = Math.max(0, Math.floor(cj - r - 1));
    const j1 = Math.min(rows - 1, Math.ceil(cj + r + 1));
    for (let j = j0; j <= j1; j++) {
      const dy = j + 0.5 - cj;
      for (let i = i0; i <= i1; i++) {
        const d = Math.hypot(i + 0.5 - ci, dy);
        const idx = j * cols + i;
        if (Math.abs(d - r) < 0.5) buf[idx] = mixPacked(buf[idx], BUBBLE_RIM, 0.55 * a);
        else if (d < r) buf[idx] = mixPacked(buf[idx], BUBBLE_FILL, 0.08 * a);
      }
    }
    if (r >= 1.2) {
      // a glint on the upper left of the bubble
      const i = Math.floor(ci - r * 0.45);
      const j = Math.floor(cj - r * 0.45);
      if (i >= 0 && j >= 0 && i < cols && j < rows) buf[j * cols + i] = mixPacked(buf[j * cols + i], BUBBLE_HI, 0.85 * a);
    }
  }
}

function drawRipples(half) {
  for (const rp of ripples) {
    const p = clamp(rp.age / rp.dur, 0, 1);
    const radius = 0.6 + rp.maxR * (1 - Math.pow(1 - p, 2.2));
    const alpha = Math.pow(1 - p, 1.3) * 0.8;
    if (alpha <= 0.02) continue;
    const ci = rp.x / R.cell;
    const cj = rp.y / R.cell;
    const n = Math.max(8, Math.ceil(TAU * radius * 1.15));
    const seen = new Set();
    ctx.fillStyle = `rgba(${rp.color[0] | 0},${rp.color[1] | 0},${rp.color[2] | 0},${alpha.toFixed(3)})`;
    for (let q = 0; q < n; q++) {
      const a = (q / n) * TAU;
      const i = Math.floor(ci + Math.cos(a) * radius);
      const j = Math.floor(cj + Math.sin(a) * radius);
      const key = i * 65536 + j;
      if (seen.has(key) || i < 0 || j < 0 || i >= R.cols || j >= R.rows) continue;
      seen.add(key);
      ctx.fillText(rp.chars[q % rp.chars.length], i * R.cell + half, j * R.cell + half);
    }
  }
}

// Frame rate: 20 frames a second is plenty for pixel animals that move a cell
// at a time. When nobody has touched the page for a minute they carry on at
// 12. Between frames the page asks Firefox for nothing (a timer, then one
// display refresh), so the browser can idle. Hidden tabs don't draw at all.
const FPS = 20;
const FPS_CALM = 12;
const CALM_AFTER = 60000;
let last = 0;
let lastInput = 0;
let looping = false;

function markActive() {
  lastInput = performance.now();
}

function frameGap() {
  return 1000 / (performance.now() - lastInput > CALM_AFTER ? FPS_CALM : FPS);
}

function nextFrame() {
  const wait = last + frameGap() - performance.now() - 12; // wake a little early, then wait for the display
  if (wait > 4) setTimeout(() => requestAnimationFrame(frame), wait);
  else requestAnimationFrame(frame);
}

function startLoop() {
  if (looping) return;
  looping = true;
  last = 0;
  requestAnimationFrame(frame);
}

function frame(now) {
  // a hidden tab draws nothing: the loop stops, and starts again when it shows
  if (document.hidden) {
    looping = false;
    return;
  }
  // a zero-sized window (still loading, minimised) has nothing to draw into
  if (!R.W || !R.H) {
    setTimeout(() => requestAnimationFrame(frame), 250);
    return;
  }
  // too early for the next frame (a fast display): wait for another refresh
  if (last && now - last < frameGap() - 4) {
    requestAnimationFrame(frame);
    return;
  }
  const dt = last ? clamp((now - last) / 1000, 0, 0.1) : 0.016;
  last = now;
  nextFrame();
  step(dt);
  render(dt);
}

/* =========================================================================
   UI: greeting, clock, search, shortcuts
   ========================================================================= */

const $ = (id) => document.getElementById(id);

function updateClock() {
  const now = new Date();
  const h = now.getHours();
  const name = settings.name.trim();
  let greet;
  if (h < 5 || h >= 22) greet = name ? `Still up, ${name}?` : "Still up?";
  else {
    const part = h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
    greet = name ? `${part}, ${name}` : part;
  }
  const date = now.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
  const time = now.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", hour12: !settings.clock24 });
  const clock = `${date} · ${time}`.toUpperCase();
  // only touch the page when the text changes: each change means a new layout and paint
  if ($("greeting").textContent !== greet) $("greeting").textContent = greet;
  if ($("clock").textContent !== clock) $("clock").textContent = clock;
}

function looksLikeUrl(text) {
  if (/\s/.test(text)) return false;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) return true;
  if (/^(localhost|\d{1,3}(\.\d{1,3}){3})(:\d+)?(\/.*)?$/i.test(text)) return true;
  if (/^[^/]*@/.test(text)) return false; // an e-mail address: searched for, not opened
  const m = /^[^\s/:]+\.([a-z]{2,})(:\d+)?(\/.*)?$/i.exec(text);
  if (!m) return false;
  // with a port, a path or "www.", it is an address
  if (m[2] || m[3] || /^www\./i.test(text)) return true;
  // alone, it could also be a file or a bit of code ("config.json", "numpy.array"):
  // only the endings that sites really use count
  return SITE_ENDINGS.has(m[1].toLowerCase());
}

// Country codes, the usual generic endings, then those of local networks. Left
// out: endings seen more often in code or files (md, py, rs, sh, data, name, run,
// show, zip…). A site using one still opens with a "/" at the end.
const SITE_ENDINGS = new Set(
  (
    "ac ad ae af ag ai al am ao aq ar as at au aw ax az ba bb bd be bf bg bh bi bj bm bn bo br bs bt " +
    "bv bw by bz ca cc cd cf cg ch ci ck cl cm cn co cr cu cv cw cx cy cz de dj dk dm do dz ec ee eg " +
    "er es et eu fi fj fk fm fo fr ga gb gd ge gf gg gh gi gl gm gn gp gq gr gs gt gu gw gy hk hm hn " +
    "hr ht hu id ie il im in io iq ir is it je jm jo jp ke kg kh ki km kn kp kr kw ky kz la lb lc li " +
    "lk lr ls lt lu lv ly ma mc me mg mh mk ml mm mn mo mp mq mr ms mt mu mv mw mx my mz na nc ne nf " +
    "ng ni nl no np nr nu nz om pa pe pf pg ph pk pl pm pn pr ps pt pw qa re ro ru rw sa sb sc sd se " +
    "sg si sj sk sl sm sn so sr ss st su sv sx sy sz tc td tf tg th tj tk tl tm tn to tr tt tv tw tz " +
    "ua ug uk us uy uz va vc ve vg vi vn vu wf ws ye yt za zm zw " +
    "com org net edu gov mil int info biz pro mobi tel jobs museum coop aero asia cat post dev app " +
    "page site website online store shop blog cloud host hosting domains tech technology software " +
    "digital systems solutions services agency company ltd inc xyz top icu vip club one world global " +
    "international life live today news media press wiki guide tips support help community social " +
    "chat email link click art design studio gallery photo photos photography graphics video film " +
    "movie music audio radio games game bet fun football fitness school university college academy " +
    "education training courses science engineering energy green eco earth bio health care clinic " +
    "dental doctor hospital law legal lawyer finance financial bank money capital fund ventures " +
    "partners consulting marketing business office work works careers build builders construction " +
    "house homes properties land estate garden farm cafe coffee pizza restaurant kitchen food wine " +
    "beer bar fashion clothing shoes jewelry beauty salon hair travel tours holiday flights vacations " +
    "taxi bike cars auto family kids baby dating wedding gifts toys pet dog church faith foundation " +
    "charity ngo gay lgbt africa amsterdam barcelona berlin brussels hamburg istanbul koeln london " +
    "madrid miami moscow nyc paris quebec sydney tokyo vegas wales wien alsace bzh corsica eus gal " +
    "scot swiss ovh google youtube lol ninja rocks guru expert plus zone space center city network " +
    "reviews directory exchange market deals sale " +
    "arpa home internal lan local localdomain localhost onion test"
  ).split(" "),
);

// Firefox hands favicons over as data: URLs from topSites.get(); a site with no
// stored favicon gets a plain globe, like Chrome's default favicon.
const FALLBACK_FAVICON =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="rgb(170,176,190)" stroke-width="1.2">' +
      '<circle cx="8" cy="8" r="6.3"/><path d="M1.7 8h12.6M8 1.7c1.8 1.7 2.7 3.8 2.7 6.3S9.8 12.6 8 14.3C6.2 12.6 5.3 10.5 5.3 8S6.2 3.4 8 1.7Z"/>' +
      "</svg>",
  );

// Some sites have a black icon, made for a light page: it would vanish on the dark
// lists. Those with hardly any light pixel are shown in light tones (.dark-icon).
const darkIcons = new Map(); // favicon -> is it dark

function isDarkIcon(img) {
  const size = 16;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const g = canvas.getContext("2d", { willReadFrequently: true });
  let seen = 0;
  let light = 0;
  try {
    g.drawImage(img, 0, 0, size, size);
    const { data } = g.getImageData(0, 0, size, size);
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 60) continue; // see-through
      seen++;
      if (Math.max(data[i], data[i + 1], data[i + 2]) > 96) light++;
    }
  } catch {
    return false; // can't be read: shown as it is
  }
  return seen > 0 && light / seen < 0.12;
}

function siteIcon(favicon) {
  const img = document.createElement("img");
  img.alt = "";
  if (favicon) {
    const paint = () => img.classList.toggle("dark-icon", darkIcons.get(favicon));
    if (darkIcons.has(favicon)) paint();
    else
      img.addEventListener("load", () => {
        darkIcons.set(favicon, isDarkIcon(img));
        paint();
      });
  }
  img.src = favicon || FALLBACK_FAVICON;
  return img;
}

// lower-case letters and digits only, accents dropped: "Wikipédia" → "wikipedia"
const fold = (s) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

// The site's own name for a shortcut. Page titles usually pair the page with
// the site ("Inbox (3) - me@gmail.com - Gmail"), so the title is split on the
// usual separators and the part that best matches the address wins
// (mail.google.com → "Gmail"). Otherwise a short title, otherwise the host.
function siteName(site) {
  let host = "";
  try {
    host = new URL(site.url).hostname.replace(/^www\./, "");
  } catch {
    host = site.url;
  }
  const title = (site.title || "")
    .replace(/\(\d+\+?\)|\[\d+\+?\]/g, " ") // unread counters: "(3)", "[12]"
    .replace(/\s+/g, " ")
    .trim();
  if (!title) return host;

  const whole = fold(host);
  const names = host
    .split(".")
    .slice(0, -1) // without the top-level domain
    .map(fold)
    .filter(Boolean);
  const parts = title
    .split(/\s+[-–—|·•»/]\s+|\s*:\s+|,\s+/)
    .map((p) => p.trim())
    .filter((p) => p && !p.includes("@")); // never show an e-mail address

  let best = "";
  let bestScore = 0;
  for (const p of parts) {
    const f = fold(p);
    if (!f) continue;
    // an exact match ("YouTube", "Amazon.fr") beats a part that contains
    // pieces of the address ("Gmail" ⊃ mail, "Google Drive" ⊃ google + drive)
    const score =
      f === whole || names.includes(f)
        ? 100
        : names.filter((n) => n.length >= 3 && (f.includes(n) || (f.length >= 3 && n.includes(f)))).length;
    if (score > bestScore || (score && score === bestScore && p.length < best.length)) {
      best = p;
      bestScore = score;
    }
  }
  if (best && best.length <= 24) return best;
  if (best) {
    // a long matching part ("Wikipedia the free encyclopedia"): keep the word that names the site
    const word = best.split(" ").find((w) => names.some((n) => n.length >= 3 && fold(w).includes(n)));
    if (word) return word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
  }
  return title.length <= 24 ? title : host;
}

let shortcutsRequest = 0;
async function renderShortcuts() {
  const nav = $("shortcuts");
  nav.hidden = !settings.shortcuts;
  if (!settings.shortcuts) return;
  if (!ext || !ext.topSites) return;
  const request = ++shortcutsRequest;
  let sites = [];
  try {
    sites = await ext.topSites.get({ includeFavicon: true, limit: 6 });
  } catch {
    return;
  }
  // a newer call (tab shown again, settings synced) has taken over
  if (request !== shortcutsRequest) return;
  nav.replaceChildren();
  for (const site of (sites || []).slice(0, 6)) {
    const a = document.createElement("a");
    a.className = "shortcut";
    a.href = site.url;
    a.title = site.title || site.url;
    a.append(siteIcon(site.favicon));
    const span = document.createElement("span");
    span.textContent = siteName(site);
    a.append(span);
    nav.append(a);
  }
}

/* =========================================================================
   UI: menu of animals and backgrounds (a burger menu in the top left corner)
   ========================================================================= */

// Menu icons are tiny sprites drawn with each animal's own sampler, so they
// match the scene. `A.icon` sets the pose: `angle` is where the animal's front
// points on screen (degrees, -90 = up), `phase`/`sway` feed its prep(),
// `state` overrides fields after prep() and `variant` picks a colour variant.

const ICON_CSS = 19; // target icon size, in CSS pixels

// the variant whose colours match the animal's swatch, so icons stay on theme
function iconPalette(A) {
  const isSwatch = (c) => Array.isArray(c) && c.join() === A.swatch.join();
  return A.variants.find((p) => Object.values(p).some(isSwatch)) || A.variants[0];
}

// whole device pixels per cell keep the pixels crisp at any zoom level
function iconCanvas() {
  const dpr = window.devicePixelRatio || 1;
  const px = Math.max(2, Math.round(dpr * 1.6));
  const cells = Math.max(8, Math.round((ICON_CSS * dpr) / px));
  const canvas = document.createElement("canvas");
  canvas.className = "animal-icon";
  canvas.setAttribute("aria-hidden", "true");
  canvas.width = canvas.height = cells * px;
  canvas.style.width = canvas.style.height = `${(cells * px) / dpr}px`;
  return { canvas, px, cells };
}

// a background icon is a tiny patch of the background itself
function drawBackgroundIcon(B) {
  const { canvas, px, cells } = iconCanvas();
  const size = cells * px;
  const g = canvas.getContext("2d");
  g.beginPath();
  g.roundRect(0, 0, size, size, px * 1.5);
  g.clip();
  if (!B.paint) {
    // "no background": an empty tile, struck through
    g.fillStyle = `rgb(${BG.join(",")})`;
    g.fillRect(0, 0, size, size);
    g.strokeStyle = "rgba(238, 241, 247, 0.22)";
    g.lineWidth = Math.max(1, Math.round(px / 2)) * 2;
    g.strokeRect(0, 0, size, size);
    g.strokeStyle = "rgba(238, 241, 247, 0.5)";
    g.lineWidth = Math.max(1, Math.round(px * 0.6));
    g.beginPath();
    g.moveTo(size * 0.24, size * 0.76);
    g.lineTo(size * 0.76, size * 0.24);
    g.stroke();
    return canvas;
  }
  // with `iconStep`, a wider view: one cell out of so many
  const step = B.iconStep || 1;
  const sc = B.paint(cells * step, cells * step, B.iconSeed);
  for (let j = 0; j < cells; j++) {
    for (let i = 0; i < cells; i++) {
      const p = (sc.icon || sc.base)[j * step * cells * step + i * step];
      // a little brighter than in the scene, so the tiny tile reads
      const ch = (v) => Math.min(255, (v * 1.4) | 0);
      g.fillStyle = `rgb(${ch(p & 255)},${ch((p >>> 8) & 255)},${ch((p >>> 16) & 255)})`;
      g.fillRect(i * px, j * px, px, px);
    }
  }
  return canvas;
}

function drawAnimalIcon(A) {
  const pose = A.icon || {};
  const pal = A.variants[pose.variant] || iconPalette(A);
  const e = { A, seed: pose.seed ?? 3, pal, phase: pose.phase ?? 0, scared: 0, speedMod: 1, phaseMod: 1 };
  if (A.prep) A.prep(e, pose.sway ?? 0.5, 0);
  Object.assign(e, pose.state);
  const ang = ((pose.angle ?? -90) * Math.PI) / 180;
  const cs = Math.cos(ang);
  const sn = Math.sin(ang);
  // screen offset (x right, y down) → sprite coordinates, as in rasterize()
  const hits = (x, y) => A.sample(x * cs + y * sn, -x * sn + y * cs, e);

  // bounds of the visible shape, in screen orientation
  const reach = A.radius + 6;
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (let y = -reach; y <= reach; y += 0.5) {
    for (let x = -reach; x <= reach; x += 0.5) {
      if (!hits(x, y) || out.a < 0.3) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }

  const { canvas, px, cells } = iconCanvas();
  if (!Number.isFinite(x0)) return canvas;

  const unit = (Math.max(x1 - x0, y1 - y0) + 0.5) / cells; // sprite units per cell
  const mx = (x0 + x1) / 2;
  const my = (y0 + y1) / 2;
  const g = canvas.getContext("2d");
  const SUB = 4; // 4×4 samples per cell, so thin legs and antennae still show
  for (let j = 0; j < cells; j++) {
    for (let i = 0; i < cells; i++) {
      let n = 0;
      let r = 0;
      let gr = 0;
      let b = 0;
      let a = 0;
      let wisps = 0;
      for (let sj = 0; sj < SUB; sj++) {
        for (let si = 0; si < SUB; si++) {
          const x = mx + (i - cells / 2 + (si + 0.5) / SUB) * unit;
          const y = my + (j - cells / 2 + (sj + 0.5) / SUB) * unit;
          if (!hits(x, y)) continue;
          n++;
          r += out.r;
          gr += out.g;
          b += out.b;
          a += out.a;
          if (out.ch) wisps++;
        }
      }
      if (n < SUB * SUB * 0.25) continue;
      // same per-cell colour jitter as the scene
      const jit = (0.86 + 0.28 * hash2(i, j, e.seed)) / n;
      const ch = (c) => clamp(c * jit, 0, 255) | 0;
      g.fillStyle = `rgba(${ch(r)},${ch(gr)},${ch(b)},${(a / n).toFixed(3)})`;
      if (wisps * 2 > n) {
        // parts drawn as ASCII in the scene become small dots
        const s = Math.max(1, Math.round(px * 0.6));
        const o = (px - s) >> 1;
        g.fillRect(i * px + o, j * px + o, s, s);
      } else {
        g.fillRect(i * px, j * px, px, px);
      }
    }
  }
  return canvas;
}

// One column of the menu: a listbox of options, each with a small pixel icon.
// `selected()` gives the current option's id (with `multi`, the list of ids
// that are on) and `pick(id)` applies a choice; `onChange()` runs after each.
// `remove(id)` takes an item marked `removable` off the list.
function makeListbox({ list, items, idPrefix, icon, selected, pick, onChange, remove, multi = false }) {
  let active = 0;
  let options = [];
  const isOn = (id) => (multi ? selected().includes(id) : id === selected());

  const makeOption = (item, n) => {
    const li = document.createElement("li");
    li.id = `${idPrefix}-${item.id}`;
    li.setAttribute("role", "option");
    if (item.title) li.title = item.title;
    const label = document.createElement("span");
    label.textContent = item.label;
    li.append(document.createElement("canvas"), label);
    li.addEventListener("pointermove", () => setActive(n, false));
    li.addEventListener("click", () => choose(n));
    if (item.removable) {
      const x = document.createElement("span"); // not a button: the keyboard has Delete
      x.className = "option-remove";
      x.title = `Remove ${item.label} from the list`;
      x.setAttribute("aria-hidden", "true");
      x.textContent = "×";
      x.addEventListener("click", (ev) => {
        ev.stopPropagation();
        drop(n);
      });
      li.append(x);
    }
    return li;
  };

  // replace the options, when they aren't the same ones
  function setItems(next) {
    if (options.length && next.map((it) => it.id).join() === items.map((it) => it.id).join()) return;
    items = next;
    options = items.map(makeOption);
    list.replaceChildren(...options);
    active = Math.min(active, options.length - 1);
    paintIcons();
  }

  function drop(n) {
    if (!remove || !items[n].removable) return;
    remove(items[n].id);
    onChange();
  }

  // (re)draw the icons for the current pixel density
  function paintIcons() {
    items.forEach((item, n) => options[n].firstChild.replaceWith(icon(item)));
  }
  setItems(items);

  function setActive(n, scroll = true) {
    active = (n + options.length) % options.length;
    options.forEach((o, i) => o.classList.toggle("active", i === active));
    list.setAttribute("aria-activedescendant", options[active].id);
    if (scroll) options[active].scrollIntoView({ block: "nearest" }); // when the window is too short for the whole list
  }

  function choose(n) {
    setActive(n, false);
    pick(items[n].id);
    onChange();
  }

  // arrow keys move, Enter or Space picks; returns false for other keys
  function onKey(k) {
    if (k === "ArrowDown") setActive(active + 1);
    else if (k === "ArrowUp") setActive(active - 1);
    else if (k === "Home") setActive(0);
    else if (k === "End") setActive(options.length - 1);
    else if (k === "Enter" || k === " ") choose(active);
    else if (k === "Delete" && remove) drop(active);
    else return false;
    return true;
  }

  // mark the current choice, and start keyboard moves from it
  function sync(scroll) {
    options.forEach((o, i) => o.setAttribute("aria-selected", String(isOn(items[i].id))));
    if (multi) return setActive(active, scroll); // several can be on: stay where the user is
    const n = items.findIndex((it) => it.id === selected());
    if (n >= 0) setActive(n, scroll);
  }

  return { list, sync, setItems, paintIcons, onKey };
}

// The burger menu in the top left corner: animals, the background for the
// animal on screen, and the widgets to show. Choices apply at once and the
// menu stays open, so several can be picked in one go.
function setupMenu() {
  const root = $("menu");
  const button = $("menuButton");
  const panel = $("menuPanel");
  const animals = makeListbox({
    list: $("animalList"),
    items: ANIMALS,
    idPrefix: "animal-option",
    icon: drawAnimalIcon,
    selected: () => current,
    pick: switchAnimal,
    onChange: syncAll,
  });
  const backgrounds = makeListbox({
    list: $("bgList"),
    items: BACKGROUNDS,
    idPrefix: "bg-option",
    icon: drawBackgroundIcon,
    selected: () => backgroundFor(current),
    pick: setBackground,
    onChange: syncAll,
  });
  const widgets = makeListbox({
    list: $("widgetList"),
    items: allWidgets(settings.stocks),
    idPrefix: "widget-option",
    icon: drawWidgetIcon,
    selected: () => settings.widgets,
    pick: toggleWidget,
    remove: removeStock,
    onChange: syncAll,
    multi: true,
  });
  const columns = [animals, backgrounds, widgets];
  setupStockSearch(syncAll);

  const isOpen = () => !panel.hidden;

  function open() {
    if (isOpen()) return;
    panel.hidden = false;
    button.setAttribute("aria-expanded", "true");
    syncAll(true);
    animals.list.focus({ preventScroll: true });
  }

  // focus goes back to the button only for keyboard users, so mouse users
  // don't get a stray focus ring
  function close(refocus) {
    if (!isOpen()) return;
    panel.hidden = true;
    button.setAttribute("aria-expanded", "false");
    if (refocus) button.focus();
  }

  button.addEventListener("click", (ev) => (isOpen() ? close(ev.detail === 0) : open()));
  button.addEventListener("keydown", (ev) => {
    if (ev.key !== "ArrowDown") return;
    ev.preventDefault();
    open();
  });

  panel.addEventListener("keydown", (ev) => {
    const k = ev.key;
    const col = columns.find((c) => c.list === document.activeElement);
    if (k === "Escape") close(true);
    else if (col && (k === "ArrowLeft" || k === "ArrowRight")) columns[clamp(columns.indexOf(col) + (k === "ArrowLeft" ? -1 : 1), 0, columns.length - 1)].list.focus();
    else if (!col || !col.onKey(k)) return; // Tab, number keys and "/" work as usual
    ev.preventDefault();
    ev.stopPropagation();
  });

  // close when focus or a click goes anywhere else; a press inside the menu
  // (e.g. on the button, to toggle it) is left to the click handler
  let pressingInside = false;
  root.addEventListener("pointerdown", () => (pressingInside = true));
  window.addEventListener("pointerup", () => (pressingInside = false));
  document.addEventListener("pointerdown", (ev) => {
    if (!root.contains(ev.target)) close(false);
  });
  root.addEventListener("focusout", (ev) => {
    if (pressingInside || root.contains(ev.relatedTarget)) return;
    close(false);
  });

  function syncAll(scroll) {
    animals.sync(scroll === true);
    backgrounds.sync(scroll === true);
    widgets.setItems(allWidgets(settings.stocks));
    widgets.sync(false);
    $("bgFor").textContent = ANIMAL_BY_ID[current].label;
    syncTweaks();
    syncWidgets();
  }

  let iconDpr = window.devicePixelRatio || 1;
  window.addEventListener("resize", () => {
    if ((window.devicePixelRatio || 1) === iconDpr) return;
    iconDpr = window.devicePixelRatio || 1;
    animals.paintIcons();
    backgrounds.paintIcons();
    widgets.paintIcons();
  });

  return syncAll;
}

/* =========================================================================
   UI: tweaks panel
   ========================================================================= */

const CONTROLS = [
  { section: "You" },
  { key: "name", label: "Your name", type: "text", placeholder: "Shown in the greeting" },
  { key: "clock24", label: "24-hour clock", type: "switch" },
  { key: "shortcuts", label: "Show top sites", type: "switch" },
  { section: "Search bar" },
  { key: "suggest", label: "Suggestions while typing", type: "switch" },
  { key: "suggestPages", label: "From history and bookmarks", type: "access", kind: "pages" },
  { key: "suggestWords", label: "From your search engine", type: "access", kind: "words" },
  { section: "New tab" },
  { key: "random", label: "Random animal each new tab", type: "switch" },
  { section: "Interaction" },
  { key: "reach", label: "Tap reach", type: "range", min: 80, max: 480, step: 10, fmt: (v) => `${v | 0}px` },
  { key: "scare", label: "Startle strength", type: "range", min: 0, max: 2, step: 0.05, fmt: (v) => v.toFixed(2) },
  { section: "Movement" },
  { key: "density", label: "Density", type: "range", min: 0.2, max: 2.5, step: 0.05, fmt: (v) => v.toFixed(2) },
  { key: "speed", label: "Speed", type: "range", min: 0.1, max: 3, step: 0.05, fmt: (v) => v.toFixed(2) },
  { key: "direction", label: "Direction", type: "range", min: 0, max: 359, step: 1, tune: true, fmt: (v) => `${v | 0}°` },
  { key: "spread", label: "Spread", type: "range", min: 0, max: 1, step: 0.01, tune: true, fmt: (v) => v.toFixed(2) },
  { key: "sway", label: "Sway", type: "range", min: 0, max: 1, step: 0.01, fmt: (v) => v.toFixed(2) },
  { section: "Look" },
  { key: "size", label: "Size", type: "range", min: 0.5, max: 2.2, step: 0.05, fmt: (v) => v.toFixed(2) },
  { key: "depth", label: "Depth", type: "range", min: 0, max: 1, step: 0.01, fmt: (v) => v.toFixed(2) },
  { key: "cell", label: "Cell size", type: "range", min: 6, max: 16, step: 1, fmt: (v) => `${v | 0}px` },
  { key: "trails", label: "ASCII trails", type: "switch" },
  { key: "bokeh", label: "Foreground blur", type: "switch" },
];

const controlEls = {};

function getValue(c) {
  return c.tune ? settings.tune[current][c.key] : settings[c.key];
}

function setValue(c, v) {
  if (c.tune) settings.tune[current][c.key] = v;
  else settings[c.key] = v;
  saveSettings();
  onSettingChanged(c.key);
}

function onSettingChanged(key) {
  if (key === "density" || key === "bokeh") syncPopulation();
  if (key === "cell") {
    resize();
  }
  if (key === "name" || key === "clock24") updateClock();
  if (key === "shortcuts") renderShortcuts();
}

function buildTweaks() {
  const body = $("tweaksBody");
  for (const c of CONTROLS) {
    if (c.section) {
      const h = document.createElement("div");
      h.className = "tweaks-section";
      h.textContent = c.section;
      body.append(h);
      continue;
    }
    const row = document.createElement("div");
    if (c.type === "access" && !(ext && ext.permissions)) continue; // page opened outside the extension
    row.className = "control" + (c.type === "switch" || c.type === "access" ? " switch" : "");
    const id = `tw-${c.key}`;
    const label = document.createElement("label");
    label.htmlFor = id;
    label.textContent = c.label;
    row.append(label);

    if (c.type === "range") {
      const o = document.createElement("output");
      o.htmlFor = id;
      const input = document.createElement("input");
      input.type = "range";
      input.id = id;
      input.min = c.min;
      input.max = c.max;
      input.step = c.step;
      input.addEventListener("input", () => {
        const v = parseFloat(input.value);
        setValue(c, v);
        paintRange(c);
      });
      row.append(o, input);
      controlEls[c.key] = { c, input, o };
    } else if (c.type === "switch") {
      const b = document.createElement("button");
      b.type = "button";
      b.id = id;
      b.className = "toggle";
      b.setAttribute("role", "switch");
      b.addEventListener("click", () => {
        setValue(c, !getValue(c));
        paintSwitch(c);
      });
      row.append(b);
      controlEls[c.key] = { c, input: b };
    } else if (c.type === "access") {
      // a permission given to the extension, not a setting: Firefox asks before turning it on
      const b = document.createElement("button");
      b.type = "button";
      b.id = id;
      b.className = "toggle";
      b.setAttribute("role", "switch");
      b.addEventListener("click", () => switchAccess(c.kind).then(() => paintAccess(c)));
      row.append(b);
      controlEls[c.key] = { c, input: b };
    } else {
      const input = document.createElement("input");
      input.type = "text";
      input.id = id;
      input.maxLength = 40;
      input.placeholder = c.placeholder || "";
      input.spellcheck = false;
      input.addEventListener("input", () => setValue(c, input.value));
      row.append(input);
      controlEls[c.key] = { c, input };
    }
    body.append(row);
  }

  const panel = $("tweaks");
  const toggle = $("tweaksToggle");
  const setOpen = (open) => {
    panel.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    if (open) syncTweaks();
  };
  toggle.addEventListener("click", () => setOpen(panel.hidden));
  $("tweaksClose").addEventListener("click", (ev) => {
    setOpen(false);
    // return focus only for keyboard users, so mouse users don't get a stray focus ring
    if (ev.detail === 0) toggle.focus();
  });
  $("tweaksReset").addEventListener("click", () => {
    const keep = { name: settings.name, animal: settings.animal, random: settings.random, backgrounds: settings.backgrounds, stocks: settings.stocks, widgets: settings.widgets, widgetPos: settings.widgetPos, weatherPlace: settings.weatherPlace };
    settings = { ...structuredClone(DEFAULTS), ...keep };
    saveSettings();
    resize();
    syncPopulation();
    updateClock();
    renderShortcuts();
    syncTweaks();
  });
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && !panel.hidden) setOpen(false);
  });
}

function paintRange(c) {
  const { input, o } = controlEls[c.key];
  const v = getValue(c);
  input.value = v;
  o.textContent = c.fmt(v);
  input.style.setProperty("--p", `${((v - c.min) / (c.max - c.min)) * 100}%`);
}

function paintSwitch(c) {
  controlEls[c.key].input.setAttribute("aria-checked", String(!!getValue(c)));
}

function paintAccess(c) {
  const b = controlEls[c.key].input;
  b.setAttribute("aria-checked", String(suggestAccess[c.kind].on()));
  b.disabled = !suggestAccess[c.kind].access(); // a search engine without suggestions
}

function syncTweaks() {
  for (const key in controlEls) {
    const { c, input } = controlEls[key];
    if (c.type === "range") paintRange(c);
    else if (c.type === "switch") paintSwitch(c);
    else if (c.type === "access") refreshAccess(true).then(() => paintAccess(c));
    else if (document.activeElement !== input) input.value = getValue(c);
  }
}

/* =========================================================================
   Boot
   ========================================================================= */

const LAST_SHOWN_KEY = "asciiNewtab.lastShown";

function rememberShown(id) {
  try {
    localStorage.setItem(LAST_SHOWN_KEY, id);
  } catch {
    /* best effort */
  }
}

function chooseAnimalForThisTab() {
  if (!settings.random) return settings.animal;
  let lastShown = null;
  try {
    lastShown = localStorage.getItem(LAST_SHOWN_KEY);
  } catch {
    lastShown = null;
  }
  // never show the same animal twice in a row
  return pick(ANIMALS.filter((a) => a.id !== lastShown)).id;
}

let hintTimer = 0;
function showHint() {
  const el = $("hint");
  if (!el) return;
  const A = ANIMAL_BY_ID[current];
  el.textContent = (A.sceneHints && A.sceneHints[backgroundFor(current)]) || A.hint || "";
  el.classList.add("show");
  clearTimeout(hintTimer);
  hintTimer = setTimeout(hideHint, 3800);
}

function hideHint() {
  const el = $("hint");
  if (el) el.classList.remove("show");
}

function isTyping(el) {
  return el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
}

// Which animal a key stands for, from 1. The number row goes by the place of the
// keys, not by what they type: on a French keyboard it types "&é\"'(-" without Shift.
function animalKey(ev) {
  const row = /^Digit(\d)$/.exec(ev.code);
  if (row) return Number(row[1]) || 10;
  if (ev.code === "Minus") return 11; // the two keys after 0
  if (ev.code === "Equal") return 12;
  if (/^\d$/.test(ev.key)) return Number(ev.key) || 10; // number pad
  return ev.key === "-" ? 11 : ev.key === "=" ? 12 : 0;
}

async function boot() {
  await loadSettings();
  try {
    await Promise.all([document.fonts.load('600 12px "Geist Mono"'), document.fonts.load('450 16px "Geist"')]);
  } catch {
    /* fall back to system fonts */
  }

  current = chooseAnimalForThisTab();
  rememberShown(current);
  resize();
  syncPopulation(true);

  buildTweaks();
  setupWidgets();
  const syncPicker = setupMenu();
  syncPicker(false);
  setupComposer();
  renderShortcuts();
  // the clock shows minutes: wake just after each new minute
  let clockTimer = 0;
  const tickClock = () => {
    updateClock();
    clockTimer = setTimeout(tickClock, 60000 - (Date.now() % 60000) + 50);
  };
  tickClock();
  showHint();

  // pause the clock while the tab is hidden; refresh it and the top sites on return
  document.addEventListener("visibilitychange", () => {
    clearTimeout(clockTimer);
    clockTimer = 0;
    if (document.hidden) return;
    tickClock();
    renderShortcuts();
    startLoop();
  });

  window.addEventListener("resize", () => {
    resize();
    syncPopulation();
  });

  // taps on empty space feed or startle the animals
  window.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0 || !ev.isPrimary) return;
    if (ev.target.closest(".glass, .composer, .menu, .tweaks, .widget, a, button, input, textarea, label")) return;
    if (document.activeElement && isTyping(document.activeElement)) document.activeElement.blur();
    tap(ev.clientX * R.dpr, ev.clientY * R.dpr);
  });

  window.addEventListener("pointermove", (ev) => {
    pointer.x = ev.clientX * R.dpr;
    pointer.y = ev.clientY * R.dpr;
    pointer.active = true;
    markActive();
  });
  for (const type of ["pointerdown", "keydown", "wheel", "focus"]) window.addEventListener(type, markActive, { capture: true, passive: true });
  document.addEventListener("pointerleave", () => (pointer.active = false));
  window.addEventListener("blur", () => (pointer.active = false));

  document.addEventListener("keydown", (ev) => {
    if (isTyping(document.activeElement) || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (ev.key === "/") {
      ev.preventDefault();
      searchBar.open();
      return;
    }
    const n = animalKey(ev);
    if (n >= 1 && n <= ANIMALS.length) {
      ev.preventDefault(); // on some keyboards these keys also open Firefox's quick find
      switchAnimal(ANIMALS[n - 1].id);
      syncPicker();
    }
  });

  if (hasExtStorage) {
    // keep multiple open new tabs in step
    ext.storage.onChanged.addListener((changes, area) => {
      if (area !== "sync" || !changes[STORAGE_KEY]) return;
      const raw = changes[STORAGE_KEY].newValue;
      if (!raw) return;
      // Compare sanitized copies (always in DEFAULTS' key order), so a copy that
      // comes back from sync with its keys in another order still counts as equal.
      const next = sanitizeSettings(raw);
      if (JSON.stringify(next) === JSON.stringify(settings)) return;
      const prevAnimal = settings.animal;
      const prevCell = settings.cell;
      settings = next;
      if (settings.cell !== prevCell) resize();
      applyBackground();
      if (!settings.random && settings.animal !== prevAnimal) showAnimal(settings.animal);
      syncPopulation();
      syncPicker();
      updateClock();
      renderShortcuts();
    });
  }

  markActive();
  startLoop();
}

boot();
