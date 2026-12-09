// "The Primaries Make the Ink": the ColorWizard welcome wordmark, v2 (brief v2, 2026-12-08; history in
// docs/welcome-wordmark-animation-brief.md).
//
// Overhead shot of three thin translucent tiles on the page's own cotton paper. A heavy red square slides
// in and inches into place, a light yellow triangle is tossed in, lands on a corner and rocks flat, and a
// blue disc slides in like a puck, rides up onto the square, overshoots and comes back. The triangle rides
// up onto both. Where tiles overlap the colour mixes, spreading in from the edge where they met. The heart,
// where all three overlap, deepens to the ink. The mark loads, a bead of that ink runs out of the heart,
// and each letter of "ColorWizard" is pressed in that ink as the bead reaches it. The triangle hops once.
//
// Every colour is computed with the app's mixer (spectral.js): primariesInk.json, checked by
// lib/brand/primariesInk.test.ts. The mark's geometry is primariesMark.json.
//
// Units: render px at 1536 x 512. The page shows the clip about 740 px wide, so motion amounts are given in
// PAGE px and multiplied by PAGE (2.08).
//
// Physical law, checked on every frame (checkFrame throws and fails the render):
// - two tiles may share paper only stacked, their heights differing by at least one tile thickness;
// - once every shape has entered, every tile and its whole shadow stays inside the opaque band of the page's
//   edge mask (x 8-92%, y 22-74%), and so do the letters.
// The timing table is checked at load (checkTiming): no two shapes start or stop on the same frame.
// Deterministic: seeded hashes only.
import React, { useEffect, useMemo, useState } from 'react';
import {
  AbsoluteFill, cancelRender, continueRender, delayRender, Easing, interpolate, staticFile, useCurrentFrame,
} from 'remotion';
import garamond600 from '../../../node_modules/@fontsource/eb-garamond/files/eb-garamond-latin-600-normal.woff2';
import palette from './primariesInk.json';
import markGeo from './primariesMark.json';

export const PI_W = 1536, PI_H = 512, PI_FRAMES = 108;
const CX = PI_W / 2, CY = PI_H / 2, LENS = 1400; // overhead lens, as in ThreePrimaries
const PAGE = 2.08;                                 // render px per page px
const pg = (n: number) => n * PAGE;
const THICK = 6;                                   // tile thickness, render px
const LX = 0.55, LY = 0.65;                        // shadow offset per px of height (light from the top-left)
const BAND = { l: 0.08 * PI_W, r: 0.92 * PI_W, t: 0.22 * PI_H, b: 0.74 * PI_H };

const { red: RED, yellow: YELLOW, blue: BLUE } = palette.primaries;
const { orange: ORANGE, green: GREEN, violet: VIOLET, ink: INK } = palette.mixes;
const PAPER = palette.paper;
const SHADOW_BASE: RGB = [70, 50, 30];
const FONT = 'CW EB Garamond';
const WORD = 'ColorWizard';
const LOCKUP_W = 0.8 * (BAND.r - BAND.l);          // mark + gap + word
const MARK_TO_CAP = 1.25;                          // mark height / cap height
const TRACK_EM = 0.004;                            // set by eye at display size

// ---- Timeline (30 fps). Everything is derived from these.
const SQ_STOP = 8, SQ_SET = 14;                                // square: stops short, inches on threes
const TRI_IN = 2, TRI_TOUCH = 16, TRI_FLAT = 20, TRI_REST = 26; // triangle: corner lands, falls flat (pushing the square), rocks
const DISC_IN = 6, DISC_PEAK = 34, DISC_BACK = 37, DISC_SET = 40; // disc: slides, rides onto the square, overshoots
const RIDE_HOP = 32, RIDE_STOP = 38, RIDE_SET = 41;            // triangle rides up onto both (lands on its own settle)
const WET = 6;                                                 // colour wets in from the contact edge over 6 frames
const DEEPEN_IN = 40, DEEPEN_END = 44;                         // the heart deepens to the ink, then holds
const ANTIC = 54, RELEASE = 58;                                // the mark loads (squash and recoil), then lets go
const BUTTON_UP = 86, BUTTON_LAND = 90, BUTTON_SET = 93;       // the triangle's hop after the last letter
const BAND_FROM = TRI_TOUCH;                                   // every shape is inside the band from here on

// Letters are pressed 2 frames apart in reading order; C and W carry one extra frame, and there is one
// extra frame between the words. C is pressed 3 frames after the bead leaves the heart (1 to clear the
// mark, 2 to cross the gap).
const PRESS = (() => {
  const out: number[] = [];
  let at = RELEASE + 3;
  for (let i = 0; i < WORD.length; i++) {
    out.push(at);
    at += 2 + (WORD[i] === 'C' || WORD[i] === 'W' ? 1 : 0) + (WORD[i + 1] === 'W' ? 1 : 0);
  }
  return out;
})();
export const PRIMARIES_INK_LAST_PRESS = PRESS[PRESS.length - 1];

// ---- Helpers
type Pt = [number, number];
type RGB = [number, number, number];
const hash = (n: number) => {
  let t = (n * 0x6d2b79f5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (f: number, a: number, b: number, e: (t: number) => number = Easing.inOut(Easing.quad)) =>
  interpolate(f, [a, b], [0, 1], { ...clamp, easing: e });
const rgbOf = (hex: string): RGB => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const css = ([r, g, b]: RGB, a = 1) => `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${a})`;
const mixRgb = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const shade = (hex: string, k: number) => css(k < 0 ? mixRgb(rgbOf(hex), [255, 255, 255], -k) : mixRgb(rgbOf(hex), [0, 0, 0], k));
const kz = (z: number) => LENS / (LENS - z);
const proj = (x: number, y: number, z: number): Pt => [CX + (x - CX) * kz(z), CY + (y - CY) * kz(z)];
const rot = ([x, y]: Pt, deg: number): Pt => { const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r); return [x * c - y * s, x * s + y * c]; };
const pathOf = (pts: Pt[]) => `M${pts.map((p) => `${p[0].toFixed(2)} ${p[1].toFixed(2)}`).join(' L')} Z`;
const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
const add = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]];
const scl = (a: Pt, k: number): Pt => [a[0] * k, a[1] * k];
const dot = (a: Pt, b: Pt) => a[0] * b[0] + a[1] * b[1];
const len = (a: Pt) => Math.hypot(a[0], a[1]);
const norm = (a: Pt): Pt => scl(a, 1 / (len(a) || 1));

// Stop motion: on twos during action, on threes inside the given settle windows.
const posed = (frame: number, settles: [number, number][]) => {
  for (const [a, b] of settles) if (frame >= a && frame < b) return a + Math.floor((frame - a) / 3) * 3;
  return Math.floor(frame / 2) * 2;
};

// SAT separation between convex polygons: > 0 is a gap (a lower bound), < 0 is penetration depth.
const separation = (a: Pt[], b: Pt[]) => {
  let best = -Infinity;
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % poly.length];
      let nx = y2 - y1, ny = x1 - x2;
      const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
      let aMin = Infinity, aMax = -Infinity, bMin = Infinity, bMax = -Infinity;
      for (const [x, y] of a) { const d = x * nx + y * ny; aMin = Math.min(aMin, d); aMax = Math.max(aMax, d); }
      for (const [x, y] of b) { const d = x * nx + y * ny; bMin = Math.min(bMin, d); bMax = Math.max(bMax, d); }
      best = Math.max(best, bMin - aMax, aMin - bMax);
    }
  }
  return best;
};

// ---- Timing check: no two shapes start or stop on the same frame. (The square's push is the triangle's
// landing acting on it, so it shares the triangle's frames by cause, and is left out.)
const checkTiming = (discHop: number, discContact: number) => {
  const events: Record<string, number[]> = {
    square: [SQ_STOP, SQ_SET],
    triangle: [TRI_IN, TRI_TOUCH, TRI_FLAT, TRI_REST, RIDE_HOP, RIDE_STOP, RIDE_SET, BUTTON_UP, BUTTON_LAND, BUTTON_SET],
    disc: [DISC_IN, discHop, discContact, DISC_PEAK, DISC_BACK, DISC_SET],
  };
  const seen = new Map<number, string>();
  for (const [who, frames] of Object.entries(events)) for (const f of frames) {
    const other = seen.get(f);
    if (other && other !== who) throw new Error(`PrimariesInk timing: ${other} and ${who} both start or stop on frame ${f} (disc hop ${discHop}, contact ${discContact})`);
    seen.set(f, who);
  }
};

// ---- Grain: faint pigment strokes and specks in each tile's own coordinates, so a turning disc reads as turning
type Grain = { strokes: { d: string; light: boolean; w: number }[]; specks: { x: number; y: number; r: number; light: boolean }[] };
const grainOf = (seed: number, r: number): Grain => ({
  strokes: Array.from({ length: 7 }, (_, j) => {
    const y = (hash(seed * 7 + j) - 0.5) * r * 1.6, a = (hash(seed * 13 + j) - 0.5) * 0.6;
    const x1 = -r * 1.2, x2 = r * 1.2;
    return { d: `M${x1} ${y + x1 * a} Q0 ${y + (hash(seed * 17 + j) - 0.5) * r * 0.4} ${x2} ${y + x2 * a}`, light: j % 2 === 0, w: r * (0.12 + hash(seed * 19 + j) * 0.16) };
  }),
  specks: Array.from({ length: 90 }, (_, j) => ({
    x: (hash(seed * 31 + j) - 0.5) * r * 2.2, y: (hash(seed * 37 + j) - 0.5) * r * 2.2,
    r: 0.7 + hash(seed * 41 + j) * 1.4, light: hash(seed * 43 + j) > 0.5,
  })),
});

// ---- Font: the exact EB Garamond SemiBold file the app ships (@fontsource), never a system fallback
let fontLoaded = false;
const useGaramond = () => {
  const [ready, setReady] = useState(fontLoaded);
  const [handle] = useState(() => (fontLoaded ? null : delayRender('Loading EB Garamond 600')));
  useEffect(() => {
    if (fontLoaded) return;
    const face = new FontFace(FONT, `url(${garamond600}) format('woff2')`, { weight: '600', style: 'normal' });
    face.load().then((f) => {
      document.fonts.add(f);
      fontLoaded = true;
      setReady(true);
      if (handle !== null) continueRender(handle);
    }).catch((err) => cancelRender(err));
  }, [handle]);
  return ready;
};

// ---- Layout: the final frame, designed as a still. Mark left, word right, optically centred in the band.
type Glyph = { l: number; r: number; a: number };
type Layout = {
  S: number; capH: number; baseline: number; pen: number[]; glyphs: Glyph[]; gap: number;
  k: number; markLeft: number; markTop: number; markW: number; markH: number;
};
const measureLayout = (): Layout => {
  const ctx = document.createElement('canvas').getContext('2d')!;
  const fontAt = (s: number) => `600 ${s}px "${FONT}"`;
  if (!document.fonts.check(fontAt(100))) throw new Error('PrimariesInk: EB Garamond 600 is not loaded');
  // the counter of the "o", measured from pixels at a large size
  const big = 400, cv = document.createElement('canvas'); cv.width = 600; cv.height = 600;
  const c2 = cv.getContext('2d')!; c2.font = fontAt(big); c2.fillStyle = '#000'; c2.fillText('o', 100, 500);
  const xh = c2.measureText('x').actualBoundingBoxAscent;
  const row = c2.getImageData(0, Math.round(500 - xh / 2), 600, 1).data;
  const inkAt = (x: number) => row[x * 4 + 3] > 128;
  let x = 0; while (x < 600 && !inkAt(x)) x++; while (x < 600 && inkAt(x)) x++; const cL = x;
  while (x < 600 && !inkAt(x)) x++; const counter400 = x - cL;
  const measure = (s: number) => {
    ctx.font = fontAt(s);
    const tr = TRACK_EM * s;
    const pen0 = WORD.split('').map((_, i) => ctx.measureText(WORD.slice(0, i)).width + i * tr);
    const glyphs = WORD.split('').map((ch) => { const m = ctx.measureText(ch); return { l: -m.actualBoundingBoxLeft, r: m.actualBoundingBoxRight, a: m.actualBoundingBoxAscent }; });
    const capH = ctx.measureText('H').actualBoundingBoxAscent;
    const inkW = pen0[WORD.length - 1] + glyphs[WORD.length - 1].r - glyphs[0].l;
    const markH = MARK_TO_CAP * capH, markW = (markH * markGeo.bbox.W) / markGeo.bbox.H;
    const gap = (counter400 / big) * s;
    return { pen0, glyphs, capH, inkW, markH, markW, gap, total: markW + gap + inkW };
  };
  const m0 = measure(100);
  const S = (100 * LOCKUP_W) / m0.total;
  const m = measure(S);
  const bandCY = (BAND.t + BAND.b) / 2;
  const left = (BAND.l + BAND.r) / 2 - m.total / 2;
  const markTop = bandCY - m.markH / 2;
  const baseline = bandCY + m.capH / 2;
  const wordLeft = left + m.markW + m.gap - m.glyphs[0].l;
  return {
    S, capH: m.capH, baseline, glyphs: m.glyphs, gap: m.gap, pen: m.pen0.map((p) => wordLeft + p),
    k: m.markH / markGeo.bbox.H, markLeft: left, markTop, markW: m.markW, markH: m.markH,
  };
};

// ---- Tiles
type Id = 'sq' | 'tri' | 'disc';
type Tilt = { kind: 'corner' | 'rock'; deg: number }; // corner: landing corner down, rest raised; rock: landing corner raised
type Tile = { id: Id; x: number; y: number; rz: number; z: number; sx: number; sy: number; tilt: Tilt | null; visible: boolean };
type Vert = { x: number; y: number; h: number };   // paper position and height above the tile's base z

type Scene = ReturnType<typeof buildScene>;
const buildScene = (L: Layout) => {
  const P = markGeo.params;
  const toPx = (u: number, v: number): Pt => [L.markLeft + (u - markGeo.bbox.minX) * L.k, L.markTop + (v - markGeo.bbox.minY) * L.k];
  // local shapes (px), about each tile's own centre
  const half = 50 * L.k;
  const sqLocal: Pt[] = [[-half, -half], [half, -half], [half, half], [-half, half]];
  const triH = ((P.a * Math.sqrt(3)) / 2) * P.th * L.k, triA = P.a * L.k;
  const triLocal: Pt[] = [[0, (-2 * triH) / 3], [triA / 2, triH / 3], [-triA / 2, triH / 3]];
  const discR = P.r * L.k;
  const discLocal: Pt[] = Array.from({ length: 64 }, (_, i) => { const t = (i / 64) * Math.PI * 2; return [Math.cos(t) * discR, Math.sin(t) * discR] as Pt; });
  const LOCAL: Record<Id, Pt[]> = { sq: sqLocal, tri: triLocal, disc: discLocal };
  const COLOR: Record<Id, string> = { sq: RED, tri: YELLOW, disc: BLUE };
  const BASE_Z: Record<Id, number> = { sq: 0, disc: THICK, tri: 2 * THICK }; // stacking order once met
  const GRAIN: Record<Id, Grain> = { sq: grainOf(1, half), tri: grainOf(2, triA / 2), disc: grainOf(3, discR) };

  const SQ_F = toPx(50, 50), TRI_F = toPx(P.tx, P.ty), DISC_F = toPx(P.dx, P.dy);
  const markCentre: Pt = [L.markLeft + L.markW / 2, L.markTop + L.markH / 2];

  // world vertices of a tile pose (before the anticipation transform)
  const LAND_CORNER = 2; // the triangle's bottom-left corner lands first (it arrives moving down-left)
  const vertsOf = (t: Tile): Vert[] => {
    let pts = LOCAL[t.id].map((p) => rot([p[0] * t.sx, p[1] * t.sy], 0) as Pt);
    let hs = pts.map(() => 0);
    if (t.tilt && t.id === 'tri') {
      const A = pts[LAND_CORNER], u = norm(sub([0, 0], A));
      const along = pts.map((p) => dot(sub(p, A), u)), dmax = Math.max(...along);
      const th = (t.tilt.deg * Math.PI) / 180;
      hs = along.map((d) => (t.tilt!.kind === 'corner' ? d : dmax - d) * Math.sin(th));
      pts = pts.map((p, i) => sub(p, scl(u, along[i] * (1 - Math.cos(th)) * (t.tilt!.kind === 'corner' ? 1 : 0))));
    }
    return pts.map((p, i) => { const [x, y] = rot(p, t.rz); return { x: t.x + x, y: t.y + y, h: hs[i] }; });
  };
  const footprint = (t: Tile): Pt[] => vertsOf(t).map((v) => [v.x, v.y]);

  // The triangle waits beside the square before riding on: as far up (and a little right) from its final
  // place as it takes to clear the square, so it can touch it, and the disc's final place.
  const TRI_DIR = norm([0.22, -1]);
  const triAt = (d: number): Tile => ({ id: 'tri', x: TRI_F[0] + TRI_DIR[0] * d, y: TRI_F[1] + TRI_DIR[1] * d, rz: P.rot, z: 0, sx: 1, sy: 1, tilt: null, visible: true });
  const sqFinal: Tile = { id: 'sq', x: SQ_F[0], y: SQ_F[1], rz: P.srot, z: 0, sx: 1, sy: 1, tilt: null, visible: true };
  const discFinal: Tile = { id: 'disc', x: DISC_F[0], y: DISC_F[1], rz: 0, z: THICK, sx: 1, sy: 1, tilt: null, visible: true };
  const TRI_WAIT_D = (() => {
    let lo = 0, hi = 400;
    for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (separation(footprint(triAt(mid)), footprint(sqFinal)) > 0) hi = mid; else lo = mid; }
    let d = hi + 0.4;
    while (separation(footprint(triAt(d)), footprint(discFinal)) < pg(2)) d += 0.5; // clear of the disc too
    return d;
  })();
  const TRI_WAIT = add(TRI_F, scl(TRI_DIR, TRI_WAIT_D));
  // The landing pushes the square 3 page px, away from the triangle.
  const PUSH = scl(norm(sub(SQ_F, TRI_WAIT)), pg(3));
  const touchesAtWait = separation(footprint(triAt(TRI_WAIT_D)), footprint(sqFinal)) < 1.5;
  const SQ_PRE = touchesAtWait ? sub(SQ_F, PUSH) : SQ_F;
  const TRI_TOUCH_AT = touchesAtWait ? sub(TRI_WAIT, PUSH) : TRI_WAIT;
  const TRI_FROM: Pt = [BAND.r + 120, BAND.t - 170];

  // ---- Square: heavy, certain
  const square = (frame: number): Tile => {
    const f = posed(frame, [[SQ_STOP, SQ_SET]]);
    const stopShort: Pt = [SQ_PRE[0] - pg(4), SQ_PRE[1]];
    const from: Pt = [BAND.l - 1.15 * half, SQ_PRE[1] + 4];
    const t = ease(f, 0, SQ_STOP, Easing.out(Easing.cubic)); // already moving on frame 0, friction brakes it hard
    let p: Pt = [lerp(from[0], stopShort[0], t), lerp(from[1], stopShort[1], t)];
    p = add(p, [pg(4) * ease(f, SQ_STOP, SQ_SET, Easing.inOut(Easing.quad)), 0]); // inches the last 4 page px
    p = add(p, scl(sub(SQ_F, SQ_PRE), ease(f, TRI_TOUCH, TRI_FLAT, Easing.out(Easing.quad)))); // pushed by the landing
    const squash = f >= SQ_STOP && f < SQ_SET ? [0.03, 0.012][Math.floor((f - SQ_STOP) / 3)] ?? 0 : 0;
    const rz = P.srot - 4 * (1 - t);
    return { id: 'sq', x: p[0], y: p[1], rz, z: 0, sx: 1 - squash, sy: 1 + squash / 2, tilt: null, visible: true };
  };

  // ---- Triangle: light, quick, a showoff
  const triangle = (frame: number): Tile => {
    const f = posed(frame, [[RIDE_STOP, RIDE_SET], [BUTTON_LAND, BUTTON_SET]]);
    if (f < TRI_IN) return { ...triAt(TRI_WAIT_D), visible: false };
    if (f < TRI_TOUCH) {
      const t = ease(f, TRI_IN, TRI_TOUCH, Easing.bezier(0.3, 0.45, 0.55, 1));
      const x = lerp(TRI_FROM[0], TRI_TOUCH_AT[0], t), y = lerp(TRI_FROM[1], TRI_TOUCH_AT[1], t);
      const z = 280 * Math.pow(1 - t, 1.6) + 60 * Math.sin(Math.PI * t) * (1 - t);
      return { id: 'tri', x, y, z, rz: P.rot + 150 * Math.pow(1 - t, 1.3), sx: 1, sy: 1, tilt: { kind: 'corner', deg: lerp(55, 32, t) }, visible: true };
    }
    if (f < TRI_FLAT) {
      const t = ease(f, TRI_TOUCH, TRI_FLAT, Easing.out(Easing.quad));
      const p = add(TRI_TOUCH_AT, scl(sub(TRI_WAIT, TRI_TOUCH_AT), t));
      const deg = lerp(32, 0, ease(f, TRI_TOUCH, TRI_FLAT, Easing.in(Easing.quad))); // gravity
      return { id: 'tri', x: p[0], y: p[1], z: 0, rz: P.rot, sx: 1, sy: 1, tilt: { kind: 'corner', deg }, visible: true };
    }
    let tile: Tile = { ...triAt(TRI_WAIT_D) };
    if (f < TRI_REST) { // two decaying rocks, landing corner lifting: 6 deg, then 2 deg
      const deg = f < TRI_FLAT + 2 ? 6 : f < TRI_FLAT + 4 ? 0 : f < TRI_FLAT + 6 ? 2 : 0;
      tile.tilt = deg ? { kind: 'rock', deg } : null;
    }
    if (f >= RIDE_HOP) { // hops up two thicknesses and slides onto the square and the disc
      tile.z = 2 * THICK;
      const t = ease(f, RIDE_HOP + 2, RIDE_STOP, Easing.inOut(Easing.cubic));
      const settle = f >= RIDE_STOP && f < RIDE_SET ? 1.2 : 0; // a hair past, back on the next pose
      const p = add(TRI_WAIT, scl(sub(TRI_F, TRI_WAIT), t));
      tile = { ...tile, x: p[0] - TRI_DIR[0] * settle, y: p[1] - TRI_DIR[1] * settle };
    }
    if (f >= BUTTON_UP && f < BUTTON_LAND) { // the button: one small hop, 6 page px of shadow separation at the top
      const hop = pg(6) / Math.hypot(LX, LY);
      tile.z += hop * Math.sin((Math.PI * (f - BUTTON_UP)) / (BUTTON_LAND - BUTTON_UP));
    }
    if (f >= BUTTON_LAND && f < BUTTON_LAND + 3) { tile.sx = 1.02; tile.sy = 0.99; }
    return tile;
  };

  // ---- Disc: a puck. Constant friction (quadratic ease-out), spins as it travels, overshoots 12 page px.
  const DISC_FROM: Pt = [PI_W + 90, DISC_F[1] + 120];
  const DISC_DIR = norm(sub(DISC_F, DISC_FROM)), DISC_LEN = len(sub(DISC_F, DISC_FROM));
  const discS = (f: number) => {
    if (f < DISC_PEAK) return (DISC_LEN + pg(12)) * ease(f, DISC_IN, DISC_PEAK, Easing.out(Easing.quad));
    if (f < DISC_BACK) return DISC_LEN + pg(12) * (1 - ease(f, DISC_PEAK, DISC_BACK, Easing.inOut(Easing.quad)));
    return DISC_LEN;
  };
  const discFlat = (f: number): Tile => { const s = discS(f); return { id: 'disc', x: DISC_FROM[0] + DISC_DIR[0] * s, y: DISC_FROM[1] + DISC_DIR[1] * s, rz: -(s / discR) * (180 / Math.PI) * 0.75, z: 0, sx: 1, sy: 1, tilt: null, visible: true }; };
  // first posed frame where the disc would meet the square: it has ridden up by then (a 2-frame hop)
  const DISC_CONTACT = (() => {
    for (let f = Math.ceil(DISC_IN / 2) * 2; f <= DISC_PEAK; f += 2) if (separation(footprint(discFlat(f)), footprint(square(f))) < 0) return f;
    throw new Error('PrimariesInk: the disc never reaches the square');
  })();
  const DISC_HOP = DISC_CONTACT - 2;
  if (typeof window !== 'undefined') console.log(`PrimariesInk: disc hop ${DISC_HOP}, contact ${DISC_CONTACT}, triangle waits ${TRI_WAIT_D.toFixed(1)}px away, touches square: ${touchesAtWait}`);
  checkTiming(DISC_HOP, DISC_CONTACT);
  const disc = (frame: number): Tile => {
    const f = posed(frame, [[DISC_BACK, DISC_SET]]);
    const t = discFlat(f);
    t.z = f >= DISC_CONTACT ? THICK : f >= DISC_HOP ? THICK * 0.6 : 0;
    if (f >= DISC_BACK && f < DISC_SET) { t.x += DISC_DIR[0] * -0.8; t.y += DISC_DIR[1] * -0.8; } // last little give
    t.visible = frame >= DISC_IN;
    return t;
  };

  // hand boil at rest: 0.4 page px, changing on threes
  const boil = (t: Tile, n: number, frame: number, resting: boolean): Tile => {
    if (!resting) return t;
    const pose = Math.floor(frame / 3);
    return { ...t, x: t.x + (hash(pose * 31 + n * 7) - 0.5) * pg(0.4), y: t.y + (hash(pose * 53 + n * 11) - 0.5) * pg(0.4) };
  };
  const tilesAt = (frame: number): Tile[] => [
    boil(square(frame), 1, frame, frame >= TRI_FLAT + 2 && !(frame >= ANTIC && frame < RELEASE + 2)),
    boil(disc(frame), 2, frame, frame >= DISC_SET && !(frame >= ANTIC && frame < RELEASE + 2)),
    boil(triangle(frame), 3, frame, frame >= RIDE_SET && !(frame >= ANTIC && frame < RELEASE + 2) && !(frame >= BUTTON_UP && frame < BUTTON_SET)),
  ];

  // ---- The mark loads: squash 3% and recoil 4 page px to the left, then let go
  const antic = (frame: number) => {
    const f = posed(frame, []);
    const load = f >= ANTIC && f < RELEASE ? ease(f, ANTIC, RELEASE - 2, Easing.out(Easing.quad)) : 0;
    const back = f >= RELEASE && f < RELEASE + 4 ? [-0.25, 0][Math.floor((f - RELEASE) / 2)] : 0; // springs a hair past
    const a = load + back;
    return { sx: 1 - 0.03 * a, sy: 1 + 0.015 * a, dx: -pg(4) * a };
  };
  const applyAntic = (v: Vert, A: ReturnType<typeof antic>): Vert => ({
    x: markCentre[0] + (v.x - markCentre[0]) * A.sx + A.dx, y: markCentre[1] + (v.y - markCentre[1]) * A.sy, h: v.h,
  });
  const worldVerts = (t: Tile, frame: number) => { const A = antic(frame); return vertsOf(t).map((v) => applyAntic(v, A)); };

  // heart centroid at rest (for the bead)
  const heartPx = toPx(markGeo.heart[0], markGeo.heart[1]);
  return {
    L, LOCAL, COLOR, BASE_Z, GRAIN, tilesAt, worldVerts, footprint, DISC_CONTACT, RIDE_HOP, heartPx, markCentre,
    meet: { sqDisc: DISC_CONTACT, triSq: RIDE_HOP + 2, triDisc: RIDE_HOP + 4, heart: RIDE_HOP + 6 },
  };
};

// ---- The check: tiles share paper only stacked; everything stays in the band once in
const checkFrame = (frame: number, sc: Scene, tiles: Tile[]) => {
  const problems: string[] = [];
  const vis = tiles.filter((t) => t.visible);
  for (let a = 0; a < vis.length; a++) for (let b = a + 1; b < vis.length; b++) {
    const s = separation(sc.footprint(vis[a]), sc.footprint(vis[b]));
    const za = vis[a].z + Math.min(...sc.worldVerts(vis[a], frame).map((v) => v.h)), zb = vis[b].z + Math.min(...sc.worldVerts(vis[b], frame).map((v) => v.h));
    if (s < -0.75 && Math.abs(za - zb) < THICK - 1e-6) problems.push(`${vis[a].id}/${vis[b].id} overlap ${(-s).toFixed(1)}px at heights ${za.toFixed(1)}/${zb.toFixed(1)}`);
  }
  if (frame >= BAND_FROM) {
    for (const t of vis) {
      const vs = sc.worldVerts(t, frame);
      for (const v of vs) {
        const top = t.z + v.h + THICK, spread = 3 * (1.5 + top * 0.12);
        const face = proj(v.x, v.y, top), sh: Pt = [v.x + top * LX, v.y + top * LY];
        for (const [x, y, pad] of [[face[0], face[1], 0], [sh[0], sh[1], spread]] as const) {
          if (x - pad < BAND.l || x + pad > BAND.r || y - pad < BAND.t || y + pad > BAND.b) { problems.push(`${t.id} or its shadow leaves the band (${x.toFixed(0)}, ${y.toFixed(0)})`); break; }
        }
      }
    }
  }
  if (problems.length) throw new Error(`PrimariesInk frame ${frame}: ${[...new Set(problems)].join('; ')}`);
};

// ---- Rendering
const blurIds = new Map<number, string>();
const blurId = (std: number) => {
  const q = Math.max(0.5, Math.round(std * 2) / 2);
  if (!blurIds.has(q)) blurIds.set(q, `pb${String(q).replace('.', '_')}`);
  return blurIds.get(q)!;
};

export const PrimariesInk: React.FC = () => {
  const ready = useGaramond();
  const scene = useMemo(() => (ready ? buildScene(measureLayout()) : null), [ready]);
  const frame = useCurrentFrame();
  if (!scene) return <AbsoluteFill style={{ background: PAPER }} />;
  return <Frame scene={scene} frame={frame} />;
};

const Frame: React.FC<{ scene: Scene; frame: number }> = ({ scene: sc, frame }) => {
  const { L } = sc;
  blurIds.clear();
  const tilesNow = sc.tilesAt(frame);
  checkFrame(frame, sc, tilesNow);

  // projected faces (top surface) at a frame
  const facesAt = (f: number) => Object.fromEntries(sc.tilesAt(Math.max(0, f)).map((t) => [t.id, {
    t, face: sc.worldVerts(t, Math.max(0, f)).map((v) => proj(v.x, v.y, t.z + v.h + THICK)),
  }])) as Record<Id, { t: Tile; face: Pt[] }>;
  const now = facesAt(frame);
  const verts = Object.fromEntries(tilesNow.map((t) => [t.id, sc.worldVerts(t, frame)])) as Record<Id, Vert[]>;

  const defs: React.ReactNode[] = [];
  const shadows: React.ReactNode[] = [];
  const body: React.ReactNode[] = [];
  const order = [...tilesNow].filter((t) => t.visible).sort((a, b) => a.z - b.z);

  // cast shadows on the paper: smeared along the light, softer and lighter with height, tinted 25% by the tile
  for (const t of order) {
    const vs = verts[t.id];
    const tint = css(mixRgb(SHADOW_BASE, rgbOf(sc.COLOR[t.id]), 0.25), 1);
    const zMin = t.z + Math.min(...vs.map((v) => v.h));
    const fade = interpolate(zMin, [0, 300], [1, 0.3], clamp);
    for (let j = 1; j <= 3; j++) {
      const pts = vs.map((v) => { const h = t.z + v.h + (THICK * j) / 3; return [v.x + h * LX, v.y + h * LY] as Pt; });
      const hAvg = zMin + (THICK * j) / 3;
      shadows.push(<path key={`cs-${t.id}-${j}`} d={pathOf(pts)} fill={tint} fillOpacity={0.15 * fade} filter={`url(#${blurId(1.5 + hAvg * 0.12)})`} />);
    }
    if (zMin < 2) {
      const pts = vs.map((v) => [v.x + 1.2, v.y + 1.8] as Pt);
      shadows.push(<path key={`cc-${t.id}`} d={pathOf(pts)} fill={tint} fillOpacity={0.3} filter={`url(#${blurId(1.5)})`} />);
    }
  }

  // tiles, bottom up; each tile catches the shadows of the tiles stacked on it
  for (const t of order) {
    const vs = verts[t.id];
    const top = vs.map((v) => proj(v.x, v.y, t.z + v.h + THICK));
    const bot = vs.map((v) => proj(v.x, v.y, t.z + v.h));
    defs.push(<clipPath key={`own-${t.id}`} id={`own-${t.id}`}><path d={pathOf(top)} /></clipPath>);
    body.push(<path key={`side-${t.id}`} d={pathOf(bot)} fill={shade(sc.COLOR[t.id], 0.3)} transform="translate(0.8 0.8)" />);
    body.push(<path key={`rim-${t.id}`} d={pathOf(top)} fill={shade(sc.COLOR[t.id], -0.3)} transform="translate(-0.8 -0.8)" />);
    body.push(<path key={`face-${t.id}`} d={pathOf(top)} fill={sc.COLOR[t.id]} />);
    // grain, in the tile's own frame so it turns with it
    const g = sc.GRAIN[t.id];
    const c = top.reduce((a, p) => add(a, scl(p, 1 / top.length)), [0, 0] as Pt);
    const k = kz(t.z + THICK);
    const dark = t.id === 'disc';
    body.push(
      <g key={`grain-${t.id}`} clipPath={`url(#own-${t.id})`}>
        <g transform={`translate(${c[0]} ${c[1]}) scale(${k}) rotate(${t.rz})`}>
          {g.strokes.map((s, j) => <path key={j} d={s.d} fill="none" stroke={s.light ? '#fff' : '#000'} strokeOpacity={s.light ? (dark ? 0.035 : 0.035) : (dark ? 0.09 : 0.05)} strokeWidth={s.w} strokeLinecap="round" />)}
          {g.specks.map((s, j) => <circle key={`s${j}`} cx={s.x} cy={s.y} r={s.r} fill={s.light ? '#fff' : '#000'} fillOpacity={s.light ? (dark ? 0.1 : 0.08) : (dark ? 0.16 : 0.08)} />)}
        </g>
      </g>,
    );
    for (const u of order) {
      if (u.z < t.z + THICK - 0.01 || !u.visible) continue;
      const dh = u.z - t.z;
      const pts = verts[u.id].map((v) => proj(v.x + (dh + v.h) * LX, v.y + (dh + v.h) * LY, t.z + THICK));
      body.push(
        <g key={`ss-${u.id}-on-${t.id}`} clipPath={`url(#own-${t.id})`}>
          <path d={pathOf(pts)} fill={css(mixRgb(SHADOW_BASE, rgbOf(sc.COLOR[u.id]), 0.25))} fillOpacity={0.3} filter={`url(#${blurId(1.2 + dh * 0.1)})`} />
        </g>,
      );
    }
  }

  // ---- Mixing where tiles overlap: a translucent stack first, then the computed mix wets in from the
  // contact edge (the part covered longest mixes first), 6 frames behind the moving edge.
  const back = [0, 2, 4, 6].map((k) => (k === 0 ? now : facesAt(frame - k)));
  let maskN = 0;
  const maskOf = (pts: Pt[]) => {
    const id = `wm${maskN++}`;
    defs.push(
      <mask key={id} id={id} maskUnits="userSpaceOnUse" x="0" y="0" width={PI_W} height={PI_H}>
        <path d={pathOf(pts)} fill="#fff" filter={`url(#${blurId(1.5)})`} />
      </mask>,
    );
    return id;
  };
  const clipOf = (pts: Pt[]) => { const id = `wc${maskN++}`; defs.push(<clipPath key={id} id={id}><path d={pathOf(pts)} /></clipPath>); return id; };
  const nestClip = (ids: string[], child: React.ReactNode) => ids.reduceRight<React.ReactNode>((acc, id) => <g clipPath={`url(#${id})`}>{acc}</g>, child);
  const nestMask = (ids: string[], child: React.ReactNode) => ids.reduceRight<React.ReactNode>((acc, id) => <g mask={`url(#${id})`}>{acc}</g>, child);
  const full = <rect x={0} y={0} width={PI_W} height={PI_H} />;
  const mixLayers: React.ReactNode[] = [];
  const region = (ids: Id[], interim: string, color: string, met: number, wetTo: number, key: string) => {
    if (frame < met) return;
    const clips = ids.map((id) => clipOf(now[id].face));
    const layers: React.ReactNode[] = [<g key="i" fill={interim}>{full}</g>];
    [[1, 0.35], [2, 0.5], [3, 1]].forEach(([bi, op]) => {
      const masks = ids.map((id) => maskOf(back[bi][id].face));
      layers.push(<g key={bi} fill={color} fillOpacity={op * wetTo}>{nestMask(masks, full)}</g>);
    });
    mixLayers.push(<g key={key}>{nestClip(clips, layers)}</g>);
  };
  const half = (a: string, b: string) => css(mixRgb(rgbOf(a), rgbOf(b), 0.5));
  region(['sq', 'disc'], half(RED, BLUE), VIOLET, sc.meet.sqDisc, 1, 'violet');
  region(['sq', 'tri'], half(RED, YELLOW), ORANGE, sc.meet.triSq, 1, 'orange');
  region(['tri', 'disc'], half(BLUE, YELLOW), GREEN, sc.meet.triDisc, 1, 'green');
  if (frame >= sc.meet.heart) {
    region(['sq', 'tri', 'disc'], half(VIOLET, YELLOW), INK, sc.meet.heart, 0.6, 'heart-wet');
    const deepen = ease(frame, DEEPEN_IN, DEEPEN_END, Easing.inOut(Easing.quad));
    const press = frame >= ANTIC && frame < RELEASE + 2 ? interpolate(frame, [ANTIC, RELEASE, RELEASE + 2], [0, 1, 0], clamp) : 0;
    const clips = (['sq', 'tri', 'disc'] as Id[]).map((id) => clipOf(now[id].face));
    mixLayers.push(<g key="heart-deep">{nestClip(clips, <>
      <g fill={INK} fillOpacity={deepen}>{full}</g>
      <g fill={shade(INK, 0.25)} fillOpacity={press * 0.5}>{full}</g>
    </>)}</g>);
  }

  // ---- The ink bead: leaves the heart on release, clears the mark in 1 frame, crosses the gap in 2,
  // and runs along the word; each letter is pressed as it reaches it.
  const beadY = L.baseline - L.capH * 0.42;
  const centreOf = (i: number) => L.pen[i] + (L.glyphs[i].l + L.glyphs[i].r) / 2;
  const markRight = L.markLeft + L.markW;
  const keys: [number, Pt][] = [
    [RELEASE, sc.heartPx], [RELEASE + 1, [markRight + 2, beadY]],
    ...PRESS.map((f, i) => [f, [i === 0 ? L.pen[0] + L.glyphs[0].l + 4 : centreOf(i), beadY]] as [number, Pt]),
  ];
  const beadAt = (f: number): Pt | null => {
    if (f < RELEASE || f > PRESS[PRESS.length - 1] + 2) return null;
    for (let i = 0; i < keys.length - 1; i++) {
      const [f0, p0] = keys[i], [f1, p1] = keys[i + 1];
      if (f <= f1) { const t = (f - f0) / (f1 - f0); return [lerp(p0[0], p1[0], t), lerp(p0[1], p1[1], t)]; }
    }
    return keys[keys.length - 1][1];
  };
  const beadR = pg(3) * interpolate(frame, [PRESS[PRESS.length - 1], PRESS[PRESS.length - 1] + 2], [1, 0], clamp);
  const bead: React.ReactNode[] = [];
  const bp = beadAt(frame);
  if (bp && beadR > 0.1) {
    [1.5, 1, 0.5].forEach((dt, j) => { const p = beadAt(frame - dt); if (p) bead.push(<circle key={`tr${j}`} cx={p[0]} cy={p[1]} r={beadR * (0.45 + 0.15 * j)} fill={INK} fillOpacity={0.2 + 0.2 * j} />); });
    bead.push(<circle key="b" cx={bp[0]} cy={bp[1]} r={beadR} fill={INK} />);
    bead.push(<circle key="bh" cx={bp[0] - beadR * 0.35} cy={bp[1] - beadR * 0.35} r={beadR * 0.25} fill="#fff" fillOpacity={0.25} />);
  }

  // ---- Letterpress: each letter pressed flat into the cotton paper in the ink, with a 1 page px deboss
  const letters = WORD.split('').map((ch, i) => {
    if (frame < PRESS[i]) return null;
    const age = frame - PRESS[i];
    const wet = age < 4;
    return (
      <g key={`L${i}`}>
        <text x={L.pen[i]} y={L.baseline} fill={wet ? shade(INK, 0.04) : INK} fillOpacity={0.95} filter={`url(#${age < 2 ? 'debossHard' : 'deboss'})`} style={{ mixBlendMode: 'multiply' }}>{ch}</text>
        {wet && <text x={L.pen[i]} y={L.baseline} fill="url(#sheen)" fillOpacity={0.9 * (1 - age / 4)}>{ch}</text>}
      </g>
    );
  });

  const deboss = (id: string, d: number, sh: number, hl: number) => (
    <filter key={id} id={id} x="-5%" y="-10%" width="110%" height="120%" colorInterpolationFilters="sRGB">
      <feOffset in="SourceAlpha" dx={d} dy={d} result="sOff" />
      <feComposite in="SourceAlpha" in2="sOff" operator="out" result="tl" />
      <feGaussianBlur in="tl" stdDeviation={0.6} result="tlB" />
      <feFlood floodColor="#000" floodOpacity={sh} result="tlC" />
      <feComposite in="tlC" in2="tlB" operator="in" result="tlS" />
      <feComposite in="tlS" in2="SourceAlpha" operator="in" result="tlIn" />
      <feOffset in="SourceAlpha" dx={-d} dy={-d} result="hOff" />
      <feComposite in="SourceAlpha" in2="hOff" operator="out" result="br" />
      <feGaussianBlur in="br" stdDeviation={0.6} result="brB" />
      <feFlood floodColor="#fff" floodOpacity={hl} result="brC" />
      <feComposite in="brC" in2="brB" operator="in" result="brS" />
      <feComposite in="brS" in2="SourceAlpha" operator="in" result="brIn" />
      <feMerge><feMergeNode in="SourceGraphic" /><feMergeNode in="tlIn" /><feMergeNode in="brIn" /></feMerge>
    </filter>
  );

  return (
    <AbsoluteFill style={{ background: `${PAPER} url(${staticFile('cotton-paper.webp')}) repeat`, backgroundSize: '1600px 1600px' }}>
      <svg width={PI_W} height={PI_H} style={{ position: 'absolute', inset: 0 }} fontFamily={`"${FONT}"`} fontWeight={600} fontSize={L.S}>
        <defs>
          {[...blurIds.entries()].map(([std, id]) => (
            <filter key={id} id={id} x="-30%" y="-30%" width="160%" height="160%" colorInterpolationFilters="sRGB"><feGaussianBlur stdDeviation={std} /></filter>
          ))}
          {deboss('deboss', pg(0.7), 0.5, 0.2)}
          {deboss('debossHard', pg(1), 0.6, 0.26)}
          <linearGradient id="sheen" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0.3" stopColor="#fff" stopOpacity="0" />
            <stop offset="0.5" stopColor="#fff" stopOpacity="0.14" />
            <stop offset="0.7" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
          {defs}
        </defs>
        <g style={{ mixBlendMode: 'multiply' }}>{shadows}</g>
        {body}
        {mixLayers}
        {letters}
        {bead}
      </svg>
    </AbsoluteFill>
  );
};
