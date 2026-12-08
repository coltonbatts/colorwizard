// "Three Primaries": the ColorWizard welcome wordmark (brief: docs/welcome-wordmark-animation-brief.md).
//
// Overhead shot of thin painted tiles and ink letter blocks on the page's own cotton paper.
// A red square slides in heavy, a yellow triangle is tossed in and slaps flat, a blue disc glides in
// spinning, glances off the triangle and drifts back. They gather, overlap, and where they overlap the
// colors mix like paint (spectral.js, the same mixer the app uses). The cluster slides left into the
// mark and "ColorWizard" is set down letter by letter in reading order.
//
// Rendered at the delivered size (1536 x 512). Everything, shadows included, stays inside the band
// the page's edge mask leaves fully opaque (x 8–92%, y 22–74%). No grain, no vignette, no light
// patch: the ground is the page's paper so the clip disappears into it.
//
// Physical law: no two solids share space on the paper. Every frame is checked (checkFrame) and the
// render throws if two footprints intersect, or if resting letters come closer than MIN_GAP.
// Deterministic: seeded hashes only.
import React, { useMemo } from 'react';
import { AbsoluteFill, Easing, interpolate, staticFile, useCurrentFrame } from 'remotion';

export const TP_W = 1536, TP_H = 512, TP_FRAMES = 168;
const CX = TP_W / 2, CY = TP_H / 2, P = 1400; // overhead lens

// ---- Color. Primaries chosen so the three pairwise mixes stay distinct in spectral.js.
// Mixes are 1:1 spectral.js mixes, computed with the app's dependency (spectral.mix) on 2026-12-07:
//   red+yellow #F25E30, yellow+blue #5BA541, blue+red #523852, all three #7B623E.
const RED = '#D9243A', YELLOW = '#F7D117', BLUE = '#1E5BB8';
const MIX = { ry: '#F25E30', yb: '#5BA541', br: '#523852', ryb: '#7B623E' };
const INK = '#1d1a17';
const PAPER = '#f5f0e8';
const SHADOW = '70,50,30';
const FONT = '"Helvetica Neue", Helvetica, Arial, sans-serif';

// ---- Geometry
const SQ = 106;                       // square side
const TRI = 125, TRI_H = (TRI * Math.sqrt(3)) / 2; // triangle side, height
const CR = 56;                        // disc radius
const THICK = 12;                     // tile thickness
const S = 172;                        // letter size
const DEPTH = 26;                     // letter block depth
const TRACK = 6;                      // added tracking (blocks need air; flat-type tracking makes them fuse)
const MIN_GAP = 6;                    // paper between resting blocks, px
const GAP_MARK = 52;                  // mark to word
const WORD = 'ColorWizard';
const LX = 0.55, LY = 0.65;           // shadow offset per px of height (light from the top-left)

// ---- Timeline (30 fps), all derived from these
const SQ_IN = 12, SQ_STOP = 36;
const TRI_IN = 18, TRI_TOUCH = 42, TRI_FLAT = 46;
const DISC_IN = 30, DISC_HIT = 56, DISC_REST = 64;
const ANTIC = 66, MIX_IN = 72, MIX_MET = 84, BLOOM_END = 94, LOCK_IN = 102, LOCK_END = 116;
const WORD_IN = 112, LETTER_GAP = 3, FALL = 6;
const ACCENT = 152;

// ---- Helpers
const hash = (n: number) => {
  let t = (n * 0x6d2b79f5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (f: number, a: number, b: number, e: (t: number) => number = Easing.inOut(Easing.cubic)) =>
  interpolate(f, [a, b], [0, 1], { ...clamp, easing: e });
const shade = (hex: string, k: number) => {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => Math.round(k < 0 ? v + (255 - v) * -k : v * (1 - k));
  return `rgb(${ch((n >> 16) & 255)},${ch((n >> 8) & 255)},${ch(n & 255)})`;
};
const kz = (z: number) => P / (P - z);
type Pt = [number, number];

// ---- Shapes in local coordinates (origin = centroid)
const triBaseY = TRI_H / 3;
const triLocal = (tilt: number): Pt[] => {
  const c = Math.cos((tilt * Math.PI) / 180);
  const f = (y: number) => triBaseY + (y - triBaseY) * c; // tilting about the base edge foreshortens it
  return [[0, f(-(2 * TRI_H) / 3)], [TRI / 2, triBaseY], [-TRI / 2, triBaseY]];
};
const sqLocal = (sx = 1, sy = 1): Pt[] => {
  const h = SQ / 2;
  return [[-h * sx, -h * sy], [h * sx, -h * sy], [h * sx, h * sy], [-h * sx, h * sy]];
};
const discLocal: Pt[] = Array.from({ length: 40 }, (_, i) => {
  const a = (i / 40) * Math.PI * 2;
  return [Math.cos(a) * CR, Math.sin(a) * CR] as Pt;
});
const toWorld = (pts: Pt[], x: number, y: number, rz: number): Pt[] => {
  const r = (rz * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  return pts.map(([px, py]) => [x + px * c - py * s, y + px * s + py * c]);
};
const pathOf = (pts: Pt[]) => `M${pts.map((p) => `${p[0].toFixed(2)} ${p[1].toFixed(2)}`).join(' L')} Z`;

// SAT separation between convex polygons: > 0 is a gap (a lower bound), < 0 is penetration depth.
const separation = (a: Pt[], b: Pt[]) => {
  let best = -Infinity;
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % poly.length];
      let nx = y2 - y1, ny = x1 - x2;
      const len = Math.hypot(nx, ny) || 1; nx /= len; ny /= len;
      let aMin = Infinity, aMax = -Infinity, bMin = Infinity, bMax = -Infinity;
      for (const [x, y] of a) { const d = x * nx + y * ny; aMin = Math.min(aMin, d); aMax = Math.max(aMax, d); }
      for (const [x, y] of b) { const d = x * nx + y * ny; bMin = Math.min(bMin, d); bMax = Math.max(bMax, d); }
      best = Math.max(best, bMin - aMax, aMin - bMax);
    }
  }
  return best;
};
const segDist = (px: number, py: number, [x1, y1]: Pt, [x2, y2]: Pt) => {
  const dx = x2 - x1, dy = y2 - y1;
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
};
const discToPoly = (x: number, y: number, poly: Pt[]) =>
  Math.min(...poly.map((p, i) => segDist(x, y, p, poly[(i + 1) % poly.length]))) - CR;

// ---- Staging positions
const ROW_Y = 250;
const SQ_MARK: Pt = [586, ROW_Y];
const TRI_MARK: Pt = [768, ROW_Y];
const DISC_FROM: Pt = [1720, 470];
// The disc glides in until it just touches the resting triangle: solve that x.
const DISC_TOUCH_X = (() => {
  const tri = toWorld(triLocal(0), TRI_MARK[0], TRI_MARK[1], 0);
  let lo = TRI_MARK[0], hi = TRI_MARK[0] + 400;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (discToPoly(mid, ROW_Y, tri) > 0) hi = mid; else lo = mid;
  }
  return hi + 0.3;
})();
const DISC_MARK_X = DISC_TOUCH_X + 34; // where the rebound leaves it
// Gathered (mixing) cluster, around the frame's centre
const CL_SQ: Pt = [731, 272], CL_TRI: Pt = [768, 228], CL_DISC: Pt = [806, 272];

type Tile = { x: number; y: number; z: number; rz: number; sx: number; sy: number; tilt: number; visible: boolean };

const square = (f: number, lock: Pt): Tile => {
  const t = ease(f, SQ_IN, SQ_STOP, Easing.bezier(0.12, 0.8, 0.22, 1));
  let x = lerp(-140, SQ_MARK[0], t), y = SQ_MARK[1];
  const rz = lerp(-7, 0, t);
  // heavy stop: 3% squash along the travel axis, recovered over two poses
  const sq = f >= SQ_STOP && f < SQ_STOP + 6 ? [0.03, 0.015, 0.006][Math.floor((f - SQ_STOP) / 2)] : 0;
  // the triangle slapping flat nudges it on the paper
  x -= 2 * ease(f, TRI_FLAT, TRI_FLAT + 2);
  x -= 10 * ease(f, ANTIC, MIX_IN);
  const m = ease(f, MIX_IN, MIX_MET);
  x = lerp(x, CL_SQ[0], m); y = lerp(y, CL_SQ[1], m);
  const l = ease(f, LOCK_IN, LOCK_END);
  return { x: x + lock[0] * l, y: y + lock[1] * l, z: 0, rz, sx: 1 - sq, sy: 1 + sq / 2, tilt: 0, visible: f >= SQ_IN };
};

const triangle = (f: number, lock: Pt): Tile => {
  const t = ease(f, TRI_IN, TRI_TOUCH, Easing.bezier(0.25, 0.4, 0.45, 1));
  let x = lerp(1420, TRI_MARK[0], t), y = lerp(-120, TRI_MARK[1], t);
  const z = f < TRI_TOUCH ? (1 - t) * 230 + Math.sin(t * Math.PI) * 70 : 0;
  let rz = -160 * Math.pow(1 - t, 1.4);
  // lands on its base corner, tilted, then falls flat (gravity: ease-in) and bounces twice
  let tilt = f < TRI_TOUCH ? lerp(62, 38, t) : lerp(38, 0, ease(f, TRI_TOUCH, TRI_FLAT, Easing.in(Easing.quad)));
  if (f >= TRI_FLAT && f < TRI_FLAT + 4) tilt = 6 * Math.sin((Math.PI * (f - TRI_FLAT)) / 4);
  if (f >= TRI_FLAT + 4 && f < TRI_FLAT + 8) tilt = 2 * Math.sin((Math.PI * (f - TRI_FLAT - 4)) / 4);
  // the disc glances off it: pushed 2 px and turned a degree and a half
  const hit = ease(f, DISC_HIT, DISC_HIT + 4, Easing.out(Easing.quad));
  x -= 2 * hit; rz += 1.5 * hit;
  y -= 6 * ease(f, ANTIC, MIX_IN);
  const m = ease(f, MIX_IN, MIX_MET);
  x = lerp(x, CL_TRI[0], m); y = lerp(y, CL_TRI[1], m); rz = lerp(rz, 0, m);
  const l = ease(f, LOCK_IN, LOCK_END);
  return { x: x + lock[0] * l, y: y + lock[1] * l, z, rz, sx: 1, sy: 1, tilt, visible: f >= TRI_IN };
};

const disc = (f: number, lock: Pt, accent: number): Tile => {
  const t = ease(f, DISC_IN, DISC_HIT, Easing.bezier(0.15, 0.55, 0.4, 1));
  let x = lerp(DISC_FROM[0], DISC_TOUCH_X, t), y = lerp(DISC_FROM[1], ROW_Y, t);
  x += (DISC_MARK_X - DISC_TOUCH_X) * ease(f, DISC_HIT, DISC_REST, Easing.out(Easing.quad));
  // spinning like a puck, slowing with friction
  let rz = -620 * (1 - Math.exp(-Math.max(0, f - DISC_IN) / 13));
  x += 10 * ease(f, ANTIC, MIX_IN);
  const m = ease(f, MIX_IN, MIX_MET);
  x = lerp(x, CL_DISC[0], m); y = lerp(y, CL_DISC[1], m);
  const l = ease(f, LOCK_IN, LOCK_END);
  // the last letter landing jostles it: a small drift and turn
  x += accent * 4; rz += accent * 6;
  return { x: x + lock[0] * l, y: y + lock[1] * l, z: 0, rz, sx: 1, sy: 1, tilt: 0, visible: f >= DISC_IN };
};

// Letter fall schedule: reading order, C and W hang a frame longer so the two words read.
const LETTER_START = (() => {
  let at = WORD_IN;
  return WORD.split('').map((ch) => { const s = at; at += LETTER_GAP + (ch === 'C' || ch === 'W' ? 1 : 0); return s; });
})();
const fallOf = (i: number) => FALL + (WORD[i] === 'C' || WORD[i] === 'W' ? 1 : 0);
const LAST_LAND = LETTER_START[WORD.length - 1] + fallOf(WORD.length - 1);

const useLayout = () => useMemo(() => {
  const ctx = document.createElement('canvas').getContext('2d')!;
  ctx.font = `700 ${S}px ${FONT}`;
  const pen0 = WORD.split('').map((_, i) => ctx.measureText(WORD.slice(0, i)).width + i * TRACK);
  const ink = WORD.split('').map((ch) => {
    const m = ctx.measureText(ch);
    return { l: -m.actualBoundingBoxLeft, r: m.actualBoundingBoxRight, a: m.actualBoundingBoxAscent, d: m.actualBoundingBoxDescent, w: m.width };
  });
  const capH = ctx.measureText('H').actualBoundingBoxAscent;
  // the gathered cluster's footprint
  const cl = [
    ...toWorld(sqLocal(), CL_SQ[0], CL_SQ[1], 0),
    ...toWorld(triLocal(0), CL_TRI[0], CL_TRI[1], 0),
    ...toWorld(discLocal, CL_DISC[0], CL_DISC[1], 0),
  ];
  const clL = Math.min(...cl.map((p) => p[0])), clR = Math.max(...cl.map((p) => p[0]));
  const clT = Math.min(...cl.map((p) => p[1])), clB = Math.max(...cl.map((p) => p[1]));
  const midY = (clT + clB) / 2;
  const baseline = midY + capH / 2;
  // Open any pair whose extruded blocks (perspective included) would come closer than MIN_GAP + 1.
  // Projection depends on absolute x, so lay out, centre, and repeat until it holds.
  let pen = pen0.slice(), left = 0, wordLeft = 0;
  for (let pass = 0; pass < 6; pass++) {
    const wordInkW = pen[WORD.length - 1] + ink[WORD.length - 1].r - ink[0].l;
    left = CX - (clR - clL + GAP_MARK + wordInkW) / 2;
    wordLeft = left + (clR - clL) + GAP_MARK - ink[0].l;
    let push = 0;
    const next = pen.slice();
    for (let i = 1; i < WORD.length; i++) {
      next[i] = pen[i] + push;
      const gap = separation(letterBox(wordLeft + next[i - 1], baseline, ink[i - 1]), letterBox(wordLeft + next[i], baseline, ink[i]));
      if (gap < MIN_GAP + 1) { const d = MIN_GAP + 1 - gap; next[i] += d; push += d; }
    }
    if (push === 0) break;
    pen = next;
  }
  const lock: Pt = [left - clL, 0];
  return { pen: pen.map((p) => wordLeft + p), ink, baseline, lock };
}, []);

type Letter = { i: number; x: number; z: number; s: number; visible: boolean };
const letterAt = (f: number, i: number, x: number): Letter => {
  const st = LETTER_START[i], land = st + fallOf(i);
  const z = f < land ? 80 * (1 - ease(f, st, land, Easing.in(Easing.quad))) : 0;
  const s = f >= land && f < land + 2 ? 1.02 : 1; // 2% squash on the landing pose
  return { i, x, z, s, visible: f >= st };
};

// ---- The check: no two solids share the paper; resting letters keep MIN_GAP
const letterBox = (x: number, baseline: number, ink: { l: number; r: number; a: number; d: number }): Pt[] => {
  const L = x + ink.l, R = x + ink.r, T = baseline - ink.a, B = baseline + ink.d;
  const k = kz(DEPTH);
  const pr = (px: number, py: number): Pt => [CX + (px - CX) * k, CY + (py - CY) * k];
  const pts = [[L, T], [R, T], [R, B], [L, B]].flatMap(([px, py]) => [[px, py] as Pt, pr(px, py)]);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const l = Math.min(...xs), r = Math.max(...xs), t = Math.min(...ys), b = Math.max(...ys);
  return [[l, t], [r, t], [r, b], [l, b]];
};
const checkFrame = (f: number, tiles: { name: string; tile: Tile; poly: Pt[] }[], letters: { L: Letter; box: Pt[] }[]) => {
  const onPaper = tiles.filter((t) => t.tile.visible && t.tile.z < 2);
  const stacked = f >= MIX_IN; // from the gathering on, tiles are laid over each other on purpose
  const problems: string[] = [];
  if (!stacked) {
    for (let a = 0; a < onPaper.length; a++) for (let b = a + 1; b < onPaper.length; b++) {
      const s = separation(onPaper[a].poly, onPaper[b].poly);
      if (s < -0.75) problems.push(`${onPaper[a].name}/${onPaper[b].name} overlap ${(-s).toFixed(1)}px`);
    }
  }
  const resting = letters.filter((l) => l.L.visible && l.L.z < 2);
  for (let a = 0; a < resting.length; a++) {
    for (let b = a + 1; b < resting.length; b++) {
      const s = separation(resting[a].box, resting[b].box);
      if (s < MIN_GAP) problems.push(`${WORD[resting[a].L.i]}/${WORD[resting[b].L.i]} gap ${s.toFixed(1)}px`);
    }
    for (const t of onPaper) {
      const s = separation(resting[a].box, t.poly);
      if (s < MIN_GAP) problems.push(`${WORD[resting[a].L.i]}/${t.name} gap ${s.toFixed(1)}px`);
    }
  }
  if (problems.length) throw new Error(`ThreePrimaries frame ${f}: solids touch: ${problems.join('; ')}`);
};

// ---- Rendering
const filterIds = new Map<number, string>();
const blurId = (std: number) => {
  const q = Math.max(0.5, Math.round(std * 2) / 2);
  if (!filterIds.has(q)) filterIds.set(q, `blur${String(q).replace('.', '_')}`);
  return filterIds.get(q)!;
};

// A few faint brush strokes per tile, so a spinning disc reads as spinning
const strokes = (seed: number, r: number) => Array.from({ length: 6 }, (_, j) => {
  const y = (hash(seed * 7 + j) - 0.5) * r * 1.6, a = (hash(seed * 13 + j) - 0.5) * 0.5;
  const x1 = -r * 1.1, x2 = r * 1.1;
  return { d: `M${x1} ${y + x1 * a} Q0 ${y + (hash(seed * 17 + j) - 0.5) * 14} ${x2} ${y + x2 * a}`, light: j % 2 === 0, w: 9 + hash(seed * 19 + j) * 10 };
});
const STROKES = { sq: strokes(1, SQ / 2), tri: strokes(2, TRI / 2), disc: strokes(3, CR) };

export const ThreePrimaries: React.FC = () => {
  const frame = useCurrentFrame();
  const f = Math.floor(frame / 2) * 2;          // stop-motion on twos
  const pose = Math.floor(frame / 3);           // hand boil changes on threes
  const { pen, ink, baseline, lock } = useLayout();
  filterIds.clear();

  const accent = interpolate(frame, [ACCENT, ACCENT + 3, ACCENT + 6], [0, 1, 0.75], clamp);
  const tilesState = [
    { name: 'square', color: RED, tile: square(f, lock), local: (t: Tile) => sqLocal(t.sx, t.sy), st: STROKES.sq, id: 'sq' },
    { name: 'triangle', color: YELLOW, tile: triangle(f, lock), local: (t: Tile) => triLocal(t.tilt), st: STROKES.tri, id: 'tri' },
    { name: 'disc', color: BLUE, tile: disc(f, lock, accent), local: () => discLocal, st: STROKES.disc, id: 'disc' },
  ];
  const restBoil = (n: number, z: number) => (z > 0 ? 0 : (hash(pose * 31 + n * 7) - 0.5) * 0.8);
  const tiles = tilesState.map((s, n) => {
    const t = { ...s.tile, x: s.tile.x + restBoil(n, s.tile.z), y: s.tile.y + restBoil(n + 5, s.tile.z) };
    return { ...s, tile: t, poly: toWorld(s.local(t), t.x, t.y, t.rz) };
  });
  const letters = WORD.split('').map((_, i) => {
    const L = letterAt(f, i, pen[i] + restBoil(i + 20, 0) * 0.6);
    return { L, box: letterBox(L.x, baseline, ink[i]) };
  });
  checkFrame(frame, tiles, letters);

  // project a local shape: tile top face sits at z + THICK
  const tf = (t: Tile, z: number, dx = 0, dy = 0) => {
    const k = kz(z);
    return `translate(${CX + (t.x + dx - CX) * k} ${CY + (t.y + dy - CY) * k}) scale(${k}) rotate(${t.rz})`;
  };
  const shapeEl = (s: (typeof tiles)[number], transform: string, props: React.SVGProps<SVGPathElement>, key: string) =>
    <path key={key} d={pathOf(s.local(s.tile))} transform={transform} {...props} />;

  const shadowEls: React.ReactNode[] = [];
  const tileEls: React.ReactNode[] = [];
  const order = [...tiles].sort((a, b) => a.tile.z - b.tile.z || 0);
  for (const s of order) {
    const t = s.tile;
    if (!t.visible) continue;
    const h = t.z + THICK + (s.id === 'tri' ? Math.sin((t.tilt * Math.PI) / 180) * TRI_H * 0.5 : 0);
    const fade = interpolate(t.z, [0, 300], [1, 0.35], clamp);
    for (let j = 1; j <= 3; j++) {
      const d = t.z + (h - t.z) * (j / 3);
      shadowEls.push(shapeEl(s, `translate(${t.x + d * LX} ${t.y + d * LY}) rotate(${t.rz})`,
        { fill: `rgba(${SHADOW},${0.16 * fade})`, filter: `url(#${blurId(2 + d * 0.12)})` }, `ts-${s.id}-${j}`));
    }
    if (t.z < 3) {
      shadowEls.push(shapeEl(s, `translate(${t.x + 1.2} ${t.y + 1.8}) rotate(${t.rz})`,
        { fill: `rgba(${SHADOW},0.32)`, filter: `url(#${blurId(1.5)})` }, `tc-${s.id}`));
    }
    // body: side (base), a light rim on the top-left edges, then the face
    tileEls.push(shapeEl(s, tf(t, t.z), { fill: shade(s.color, 0.35) }, `side-${s.id}`));
    tileEls.push(shapeEl(s, tf(t, t.z + THICK * 0.5), { fill: shade(s.color, 0.2) }, `side2-${s.id}`));
    tileEls.push(shapeEl(s, tf(t, t.z + THICK, -1.3, -1.3), { fill: shade(s.color, -0.45) }, `rim-${s.id}`));
    tileEls.push(shapeEl(s, tf(t, t.z + THICK), { fill: s.color }, `face-${s.id}`));
    tileEls.push(
      <g key={`tex-${s.id}`} clipPath={`url(#own-${s.id})`}>
        <g transform={tf(t, t.z + THICK)}>
          {s.st.map((st, j) => (
            <path key={j} d={st.d} fill="none" stroke={st.light ? '#fff' : '#000'} strokeOpacity={st.light ? 0.045 : 0.035}
              strokeWidth={st.w} strokeLinecap="round" />
          ))}
        </g>
      </g>,
    );
  }

  // the paint mixing where tiles overlap, spreading out from where they meet
  const T = Object.fromEntries(tiles.map((s) => [s.id, s]));
  const bloom = ease(f, MIX_MET - 2, BLOOM_END, Easing.out(Easing.cubic));
  const bloomCenter: Pt = [lerp(CL_TRI[0], CL_TRI[0] + lock[0], ease(f, LOCK_IN, LOCK_END)), 262];
  const face = (id: string, fill: string) => shapeEl(T[id], tf(T[id].tile, T[id].tile.z + THICK), { fill }, `mix-${id}-${fill}`);

  const letterEls: React.ReactNode[] = [];
  const letterShadows: React.ReactNode[] = [];
  letters.forEach(({ L }) => {
    if (!L.visible) return;
    const g = ink[L.i], gx = (g.l + g.r) / 2, gy = -g.a / 2;
    const at = (z: number, dx = 0, dy = 0, s = L.s) => {
      const k = kz(z);
      return `translate(${CX} ${CY}) scale(${k}) translate(${-CX} ${-CY}) translate(${L.x + gx + dx} ${baseline + gy + dy}) scale(${s}) translate(${-gx} ${-gy})`;
    };
    const ch = WORD[L.i];
    const fade = interpolate(L.z, [0, 80], [1, 0.5], clamp);
    for (let j = 1; j <= 7; j++) {
      const d = L.z + DEPTH * (j / 7);
      letterShadows.push(<text key={`ls${L.i}-${j}`} transform={`translate(${L.x + d * LX} ${baseline + d * LY})`}
        fill={`rgba(${SHADOW},${0.075 * fade})`} filter={`url(#${blurId(2.5 + d * 0.16)})`}>{ch}</text>);
    }
    if (L.z < 3) {
      letterShadows.push(<text key={`lc${L.i}`} transform={`translate(${L.x + 1.5} ${baseline + 2})`}
        fill={`rgba(${SHADOW},0.38)`} filter={`url(#${blurId(1.5)})`}>{ch}</text>);
    }
    const N = 16;
    for (let k = 0; k < N; k++) {
      const z = L.z + (k / N) * DEPTH;
      letterEls.push(<text key={`l${L.i}-${k}`} transform={at(z)} fill={shade('#2e2925', interpolate(k, [0, N - 1], [0.55, 0.12]))}>{ch}</text>);
    }
    letterEls.push(<text key={`lr${L.i}`} transform={at(L.z + DEPTH, -1.2, -1.2)} fill="#7a7068">{ch}</text>);
    letterEls.push(<text key={`lf${L.i}`} transform={at(L.z + DEPTH)} fill={INK}>{ch}</text>);
  });

  return (
    <AbsoluteFill style={{ background: `${PAPER} url(${staticFile('cotton-paper.webp')}) repeat`, backgroundSize: '1600px 1600px' }}>
      <svg width={TP_W} height={TP_H} style={{ position: 'absolute', inset: 0 }}
        fontFamily={FONT} fontWeight={700} fontSize={S}>
        <defs>
          {[...filterIds.entries()].map(([std, id]) => (
            <filter key={id} id={id} x="-30%" y="-30%" width="160%" height="160%" colorInterpolationFilters="sRGB">
              <feGaussianBlur stdDeviation={std} />
            </filter>
          ))}
          {tiles.map((s) => (
            <clipPath key={s.id} id={`own-${s.id}`}>{shapeEl(s, tf(s.tile, s.tile.z + THICK), {}, 'c')}</clipPath>
          ))}
          <radialGradient id="bloomGrad">
            <stop offset="0.82" stopColor="#fff" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </radialGradient>
          <mask id="bloom" maskUnits="userSpaceOnUse" x="0" y="0" width={TP_W} height={TP_H}>
            <circle cx={bloomCenter[0]} cy={bloomCenter[1]} r={Math.max(0.01, bloom * 190)} fill="url(#bloomGrad)" />
          </mask>
        </defs>
        {shadowEls}
        {letterShadows}
        {tileEls}
        {f >= MIX_IN && (
          <g mask="url(#bloom)">
            <g clipPath="url(#own-sq)">{face('tri', MIX.ry)}</g>
            <g clipPath="url(#own-sq)">{face('disc', MIX.br)}</g>
            <g clipPath="url(#own-tri)">{face('disc', MIX.yb)}</g>
            <g clipPath="url(#own-sq)"><g clipPath="url(#own-tri)">{face('disc', MIX.ryb)}</g></g>
          </g>
        )}
        {letterEls}
      </svg>
    </AbsoluteFill>
  );
};

export const THREE_PRIMARIES_LAST_LAND = LAST_LAND;
