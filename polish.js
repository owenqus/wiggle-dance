// "Auto-tune for dancing": takes the beat-locked raw dance and makes each move look danced.
//   Rule 1 律动  bounce: knees stay soft, the body sinks and rebounds on every beat.
//   Rule 2 鞭子  whip: pelvis leads, chest follows, head and hands arrive last and overshoot a little.
//   Rule 5 线条  lines: straight-ish elbows get straight, lifted thighs reach 45° or 90°, shoulders down,
//                feet land in one of two clean stances.
//   Rule 6 重心  weight: weight moves to the standing leg before a lift, the body counter-leans,
//                arms counter-swing, planted feet never slide, knees never lock.
// The whole dance is baked at 60 Hz so the passes can look forwards and backwards in time.
import { NB, NJ, fk, setNorm } from './skeleton.js';
import { clamp, smooth, pulse } from './util.js';

export const ALL_RULES = [1, 2, 5, 6];
export const STRENGTHS = { none: ['不修', 0], light: ['轻修', 0.5], mid: ['中修', 1], heavy: ['重修', 1.5] };
const GROOVE = {
  hiphop: { depth: 0.15, drop: 0.14, bob: 0.2, nod: 0.3 }, // deep, hits down hard
  pop: { depth: 0.09, drop: 0.26, bob: 0.12, nod: 0.24 }, // medium, springy
  disco: { depth: 0.1, drop: 0.36, bob: 0.08, nod: 0.2 }, // pops up on the off-beat
};
export const HZ = 60;
const ANKLE_Y = 0.155;
const THIGH = 0.9, SHIN = 0.88, LEG = THIGH + SHIN;
const DEG = Math.PI / 180;

// 0 at rest, 1 at the bottom of the bounce (just after the beat). Smooth everywhere.
export function sink(beat, drop) {
  const x = (((beat % 1) + 1 + drop) % 1); // beat lands at x = drop
  const xb = drop + 0.06;
  return x < xb ? smooth(x / xb) : 1 - smooth((x - xb) / (1 - xb));
}

function gauss1(a, sigma) {
  if (sigma <= 0) return a;
  const n = a.length, r = Math.ceil(sigma * 2.5), out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0, w = 0;
    for (let k = -r; k <= r; k++) {
      const j = i + k;
      if (j < 0 || j >= n) continue;
      const g = Math.exp((-k * k) / (2 * sigma * sigma));
      s += a[j] * g; w += g;
    }
    out[i] = s / w;
  }
  return out;
}

const dot = (a, i, b, j) => a[i] * b[j] + a[i + 1] * b[j + 1] + a[i + 2] * b[j + 2];
// Turn bone j's direction towards/away from bone i's so the angle between them becomes `to`.
function setAngle(d, i, j, to) {
  const c = clamp(dot(d, i, d, j), -1, 1), th = Math.acos(c);
  if (th < 1e-3 || Math.abs(Math.sin(th)) < 1e-4) return;
  const s = Math.sin(th), a = Math.sin(th - to) / s, b = Math.sin(to) / s;
  setNorm(d, j, d[i] * a + d[j] * b, d[i + 1] * a + d[j + 1] * b, d[i + 2] * a + d[j + 2] * b);
}
function rotAxis(d, o, ax, ay, az, ang) {
  const c = Math.cos(ang), s = Math.sin(ang), x = d[o], y = d[o + 1], z = d[o + 2];
  const k = ax * x + ay * y + az * z;
  d[o] = x * c + (ay * z - az * y) * s + ax * k * (1 - c);
  d[o + 1] = y * c + (az * x - ax * z) * s + ay * k * (1 - c);
  d[o + 2] = z * c + (ax * y - ay * x) * s + az * k * (1 - c);
}

// Target thigh elevation: snap to 45° or 90°, leave small lifts alone. Continuous.
function thighTarget(a) {
  if (a < 25 * DEG) return a;
  if (a < 35 * DEG) return a + (45 * DEG - a) * smooth((a - 25 * DEG) / (10 * DEG));
  if (a < 58 * DEG) return 45 * DEG;
  if (a < 72 * DEG) return 45 * DEG + 45 * DEG * smooth((a - 58 * DEG) / (14 * DEG));
  if (a < 110 * DEG) return 90 * DEG;
  return a;
}

function applyLines(d, k) {
  // elbows: nearly straight -> straight
  for (const [u, f] of [[4, 5], [7, 8]]) {
    const th = Math.acos(clamp(dot(d, u * 3, d, f * 3), -1, 1)), tmax = 55 * DEG;
    if (th < tmax) setAngle(d, u * 3, f * 3, th - k * 0.85 * th * (1 - th / tmax));
  }
  // lifted thigh (clearly higher than the other one) -> clean 45° / 90°
  const aL = Math.acos(clamp(-d[10 * 3 + 1], -1, 1)), aR = Math.acos(clamp(-d[14 * 3 + 1], -1, 1));
  for (const [b, a, other] of [[10, aL, aR], [14, aR, aL]]) {
    const gate = smooth(clamp((a - other - 0.2) / 0.25, 0, 1));
    if (gate <= 0) continue;
    const to = a + (thighTarget(a) - a) * k * gate;
    const hx = d[b * 3], hz = d[b * 3 + 2], hl = Math.hypot(hx, hz);
    if (hl < 1e-3) continue;
    // rotate thigh, shin and foot together about the horizontal axis perpendicular to the thigh
    const ax = hz / hl, az = -hx / hl, ang = -(to - a);
    for (const bb of [b, b + 1, b + 2]) rotAxis(d, bb * 3, ax, 0, az, ang);
  }
  // shoulders relaxed: no shrugging
  for (const b of [3, 6]) {
    const y = d[b * 3 + 1];
    if (y > -0.06) setNorm(d, b * 3, d[b * 3], y + (-0.06 - y) * k, d[b * 3 + 2]);
  }
  // head sits on the spine instead of dropping forward
  const hd = Math.acos(clamp(dot(d, 0, d, 3), -1, 1));
  if (hd > 0.3) setAngle(d, 0, 3, hd - k * 0.4 * (hd - 0.3));
}

function ik(H, A, pole, knee, ankleOut) {
  let dx = A[0] - H[0], dy = A[1] - H[1], dz = A[2] - H[2];
  let d = Math.hypot(dx, dy, dz);
  const dmax = LEG * 0.985;
  if (d > dmax) { const s = dmax / d; dx *= s; dy *= s; dz *= s; d = dmax; }
  if (d < 0.25) { const s = 0.25 / (d || 1); dx *= s; dy *= s; dz *= s; d = 0.25; }
  const ux = dx / d, uy = dy / d, uz = dz / d;
  const ca = clamp((THIGH * THIGH + d * d - SHIN * SHIN) / (2 * THIGH * d), -1, 1), sa = Math.sqrt(1 - ca * ca);
  let px = pole[0], py = pole[1], pz = pole[2];
  let pu = px * ux + py * uy + pz * uz;
  px -= ux * pu; py -= uy * pu; pz -= uz * pu;
  let pl = Math.hypot(px, py, pz);
  if (pl < 1e-3) { px = -ux * uz; py = -uy * uz; pz = 1 - uz * uz; pl = Math.hypot(px, py, pz) || 1; }
  px /= pl; py /= pl; pz /= pl;
  knee[0] = H[0] + (ux * ca + px * sa) * THIGH;
  knee[1] = H[1] + (uy * ca + py * sa) * THIGH;
  knee[2] = H[2] + (uz * ca + pz * sa) * THIGH;
  ankleOut[0] = H[0] + dx; ankleOut[1] = H[1] + dy; ankleOut[2] = H[2] + dz;
}

/**
 * rawAt(beat) -> {dirs, rootX}: the un-polished, beat-locked dance (shared object, copy it).
 * Returns pose(beat) -> {joints, dirs, rootX} plus debug info.
 */
export function bake({ rawAt, beatDur, totalBeats, style = 'pop', strength = 1, rules = ALL_RULES, legsBad = false }) {
  const S = strength;
  const R = new Set(S > 0 ? rules : []);
  const on = (r) => R.has(r);
  const G = GROOVE[style] || GROOVE.pop;
  const n = Math.ceil(totalBeats * beatDur * HZ) + 2;
  const bpf = 1 / (beatDur * HZ); // beats per frame
  const fpb = beatDur * HZ; // frames per beat
  const dirs = new Float32Array(n * NB * 3);
  const rootX = new Float32Array(n), pelvLead = new Float32Array(n);
  const S1 = Math.min(S, 1.3);

  // ---- rule 2: sample body parts at different moments (pelvis leads, hands/head on the beat)
  const zeta = clamp(0.72 - 0.28 * S, 0.3, 0.72);
  const omega = (2 * Math.PI * 2.2) / beatDur;
  const springLead = on(2) ? (2 * zeta) / omega / beatDur : 0;
  const leadPelvis = on(2) ? 0.2 * S1 : 0, leadSpine = on(2) ? 0.1 * S1 : 0;
  const UPPER = [1, 2, 3, 4, 5, 6, 7, 8];
  for (let f = 0; f < n; f++) {
    const beat = Math.min(f * bpf, totalBeats - 1e-3);
    const o = f * NB * 3;
    let p = rawAt(beat);
    dirs.set(p.dirs, o);
    rootX[f] = p.rootX;
    if (springLead > 0) {
      p = rawAt(Math.min(beat + springLead, totalBeats - 1e-3));
      for (const b of UPPER) dirs.set(p.dirs.subarray(b * 3, b * 3 + 3), o + b * 3);
    }
    if (leadSpine > 0) { p = rawAt(Math.min(beat + leadSpine, totalBeats - 1e-3)); dirs.set(p.dirs.subarray(0, 3), o); }
    if (leadPelvis > 0) { p = rawAt(Math.min(beat + leadPelvis, totalBeats - 1e-3)); pelvLead[f] = p.rootX - rootX[f]; }
  }

  // ---- rule 5: clean lines
  if (on(5)) {
    const k = clamp(0.65 * S, 0, 0.92);
    for (let f = 0; f < n; f++) applyLines(dirs.subarray(f * NB * 3, (f + 1) * NB * 3), k);
  }

  // ---- raw skeleton (feet pinned the old way) to find lifts, drops and where the feet want to be
  const J = new Float32Array(NJ * 3);
  const raw = new Float32Array(n * NJ * 3);
  for (let f = 0; f < n; f++) raw.set(fk(dirs.subarray(f * NB * 3, (f + 1) * NB * 3), rootX[f], J, true), f * NJ * 3);
  const RJ = (f, j, c) => raw[(f * NJ + j) * 3 + c];
  const FEET = [{ hip: 10, knee: 11, ank: 12, toe: 13, bone: 10, side: -1 }, { hip: 14, knee: 15, ank: 16, toe: 17, bone: 14, side: 1 }];
  const lifted = FEET.map(() => new Uint8Array(n));
  if (!legsBad) {
    for (const [i, F] of FEET.entries()) {
      const O = FEET[1 - i];
      let st = 0;
      for (let f = 0; f < n; f++) {
        const h = RJ(f, F.ank, 1) - Math.min(RJ(f, F.ank, 1), RJ(f, O.ank, 1));
        if (!st && h > 0.12) st = 1; else if (st && h < 0.05) st = 0;
        lifted[i][f] = st;
      }
    }
    // never both feet in the air (no jumps yet): keep the higher one lifted
    for (let f = 0; f < n; f++) if (lifted[0][f] && lifted[1][f]) lifted[RJ(f, 12, 1) > RJ(f, 16, 1) ? 1 : 0][f] = 0;
  }
  // weight-shift weights: start ~1/8 beat before the lift (look ahead), ease in and out
  const ahead = Math.round(0.15 * fpb);
  const wLift = lifted.map((L) => {
    const a = new Float32Array(n);
    for (let f = 0; f < n; f++) { let v = 0; for (let k = 0; k <= ahead && f + k < n; k++) if (L[f + k]) { v = 1; break; } a[f] = v; }
    return gauss1(a, 0.06 * fpb);
  });
  const fade = (f) => { const b = f * bpf; return b < 40 ? 1 : 1 - 0.75 * smooth(clamp(b - 40, 0, 1)); };

  // ---- rule 1 (upper body part) + rule 6 counter-lean / counter-swing; old nod when rule 1 is off
  for (let f = 0; f < n; f++) {
    const d = dirs.subarray(f * NB * 3, (f + 1) * NB * 3), beat = f * bpf;
    if (on(1)) {
      const amp = S * fade(f);
      const g = sink(beat, G.drop), gh = sink(beat - 0.12, G.drop);
      setNorm(d, 0, d[0], d[1], d[2] + G.bob * g * amp);
      setNorm(d, 3, d[3], d[4], d[5] + G.nod * 0.6 * gh * amp);
      setNorm(d, 6, d[6], d[7] - G.nod * gh * amp, d[8]);
    } else if (beat < 40) {
      const p = pulse(beat);
      setNorm(d, 3, d[3], d[4], d[5] + 0.22 * p);
      setNorm(d, 6, d[6], d[7] - 0.35 * p, d[8]);
    }
    if (on(6)) {
      const wl = wLift[0][f], wr = wLift[1][f], w = Math.max(wl, wr) * S1;
      if (w > 0.01) {
        // lean towards the standing leg, chest slightly back
        setNorm(d, 0, d[0] + 0.12 * (wl - wr) * S1, d[1], d[2] - 0.07 * w);
        // arms that are just hanging swing in opposition to the lifted leg
        const fwd = wl > wr ? [7, 8] : [4, 5], back = wl > wr ? [4, 5] : [7, 8];
        const q = (b) => smooth(clamp((-d[b * 3 + 1] - 0.7) / 0.25, 0, 1));
        const qf = q(fwd[0]) * w, qb = q(back[0]) * w;
        setNorm(d, fwd[0] * 3, d[fwd[0] * 3], d[fwd[0] * 3 + 1], d[fwd[0] * 3 + 2] + 0.6 * qf);
        setNorm(d, fwd[1] * 3, d[fwd[1] * 3], d[fwd[1] * 3 + 1] + 0.5 * qf, d[fwd[1] * 3 + 2] + 1.0 * qf);
        setNorm(d, back[0] * 3, d[back[0] * 3], d[back[0] * 3 + 1], d[back[0] * 3 + 2] - 0.35 * qb);
        setNorm(d, back[1] * 3, d[back[1] * 3], d[back[1] * 3 + 1], d[back[1] * 3 + 2] - 0.2 * qb);
      }
    }
  }

  // ---- rule 2: follow-through. Head and arms are springs chasing their target: they arrive and overshoot.
  if (on(2)) {
    const dt = 1 / HZ;
    for (const b of [1, 2, 4, 5, 7, 8]) {
      for (let c = 0; c < 3; c++) {
        let x = dirs[b * 3 + c], v = 0;
        for (let f = 0; f < n; f++) {
          const o = (f * NB + b) * 3 + c;
          const t = dirs[o];
          v += (omega * omega * (t - x) - 2 * zeta * omega * v) * dt;
          x += v * dt;
          dirs[o] = x;
        }
      }
      for (let f = 0; f < n; f++) { const o = (f * NB + b) * 3; setNorm(dirs, o, dirs[o], dirs[o + 1], dirs[o + 2]); }
    }
  }

  const joints = new Float32Array(n * NJ * 3);
  const stepping = FEET.map(() => new Uint8Array(n));
  const pelvisX = new Float32Array(n);
  const lower = on(1) || on(6);
  if (!lower) {
    for (let f = 0; f < n; f++) {
      fk(dirs.subarray(f * NB * 3, (f + 1) * NB * 3), rootX[f] + pelvLead[f], J, true);
      joints.set(J, f * NJ * 3);
      pelvisX[f] = J[0];
    }
    return finish();
  }

  // ---- rule 6: where each foot is planted (no sliding; clean stance on landing; step to follow travel)
  const weight = on(6);
  const kStance = clamp(0.7 * S, 0, 0.95);
  const plantX = FEET.map(() => new Float32Array(n)), plantZ = FEET.map(() => new Float32Array(n));
  const airY = FEET.map(() => new Float32Array(n)); // extra ankle height of procedural steps
  const landW = FEET.map(() => new Float32Array(n)), landF = FEET.map(() => new Int32Array(n));
  const snap = (i, x, z, ox, oz) => {
    const side = FEET[i].side; // left foot sits at -x of the right foot
    let dx = (x - ox) * side; // positive = correct side
    const tgt = dx < 0.45 ? 0.26 : 0.66;
    dx = Math.max(0.18, dx + (tgt - Math.max(dx, 0)) * kStance);
    return [ox + dx * side, z + (oz - z) * kStance * 0.7];
  };
  if (weight) {
    const cur = FEET.map((F) => [RJ(0, F.ank, 0), RJ(0, F.ank, 2)]);
    {
      const c = (cur[0][0] + cur[1][0]) / 2, z = (cur[0][1] + cur[1][1]) / 2;
      let w = Math.abs(cur[1][0] - cur[0][0]);
      w = w + ((w < 0.45 ? 0.26 : 0.66) - w) * kStance;
      cur[0] = [c - w / 2, z]; cur[1] = [c + w / 2, z];
    }
    const step = FEET.map(() => null);
    const stepLen = Math.max(6, Math.round(0.4 * fpb));
    for (let f = 0; f < n; f++) {
      for (let i = 0; i < 2; i++) {
        const F = FEET[i], o = 1 - i;
        const rx = RJ(f, F.ank, 0), rz = RJ(f, F.ank, 2);
        if (lifted[i][f]) { step[i] = null; cur[i] = [rx, rz]; continue; }
        if (f > 0 && lifted[i][f - 1]) cur[i] = snap(i, rx, rz, cur[o][0], cur[o][1]); // landing
        if (!step[i] && !step[o] && !lifted[o][f] && Math.abs(rx - cur[i][0]) > 0.3) { // travelled sideways: step to follow
          step[i] = { f0: f, from: cur[i].slice(), to: snap(i, rx, cur[i][1], cur[o][0], cur[o][1]) };
        }
        if (step[i]) {
          const u = (f - step[i].f0) / stepLen;
          if (u >= 1) { cur[i] = step[i].to; step[i] = null; } else {
            const e = smooth(u);
            plantX[i][f] = step[i].from[0] + (step[i].to[0] - step[i].from[0]) * e;
            plantZ[i][f] = step[i].from[1] + (step[i].to[1] - step[i].from[1]) * e;
            airY[i][f] = 0.13 * Math.sin(Math.PI * u);
            stepping[i][f] = 1;
            continue;
          }
        }
        plantX[i][f] = cur[i][0]; plantZ[i][f] = cur[i][1];
      }
    }
    // just before landing, steer the falling foot to where it will land so it doesn't skid
    for (let i = 0; i < 2; i++) {
      for (let f = 1; f < n; f++) {
        if (lifted[i][f - 1] && !lifted[i][f]) {
          const blend = Math.max(3, Math.round(0.2 * fpb));
          for (let k = 1; k <= blend && f - k >= 0 && lifted[i][f - k]; k++) {
            landW[i][f - k] = smooth(1 - k / (blend + 1));
            landF[i][f - k] = f;
          }
        }
      }
    }
  } else {
    for (let f = 0; f < n; f++) for (let i = 0; i < 2; i++) { plantX[i][f] = RJ(f, FEET[i].ank, 0); plantZ[i][f] = RJ(f, FEET[i].ank, 2); }
  }

  // ---- pelvis: travel like the user, shift over the standing leg, sink with the groove, never lock the knees
  const hs = [];
  for (let f = 0; f < n; f++) hs.push(RJ(f, 0, 1));
  const sorted = hs.slice().sort((a, b) => a - b);
  const standH = sorted[Math.floor(sorted.length * 0.9)];
  const H0 = ANKLE_Y + LEG * 0.962;
  const pX = new Float32Array(n), pY = new Float32Array(n), pZ = new Float32Array(n);
  const shift = new Float32Array(n);
  for (let f = 0; f < n; f++) {
    const planted = [0, 1].filter((i) => !lifted[i][f] && !stepping[i][f]);
    let rawZ = 0, plZ = 0;
    if (weight && planted.length) {
      for (const i of planted) { rawZ += RJ(f, FEET[i].ank, 2); plZ += plantZ[i][f]; }
      pZ[f] = clamp((plZ - rawZ) / planted.length, -0.45, 0.45); // keep the user's pelvis-to-feet offset (hip thrusts)
    }
    pX[f] = RJ(f, 0, 0) + pelvLead[f];
    if (weight) {
      const sx = wLift[0][f] * (plantX[1][f] - pX[f]) + wLift[1][f] * (plantX[0][f] - pX[f]);
      shift[f] = sx;
    }
    const drop = Math.max(0, standH - RJ(f, 0, 1));
    let y = H0 - drop * 0.9;
    if (on(1)) y -= G.depth * S * fade(f) * sink(f * bpf, G.drop);
    if (weight) y -= 0.05 * S1 * Math.max(wLift[0][f], wLift[1][f]);
    pY[f] = y;
  }
  const shiftS = gauss1(shift, 0.05 * fpb);
  const pZs = gauss1(pZ, 2);
  for (let f = 0; f < n; f++) { pX[f] += shiftS[f] * 0.6 * S1; pZ[f] = pZs[f]; }

  // where the ankle should be this frame; returns the hip position
  const ankleTarget = (i, f, out) => {
    const F = FEET[i];
    const hx = pX[f] + (RJ(f, F.hip, 0) - RJ(f, 0, 0)), hy = pY[f] + (RJ(f, F.hip, 1) - RJ(f, 0, 1)), hz = pZ[f] + (RJ(f, F.hip, 2) - RJ(f, 0, 2));
    if (lifted[i][f]) {
      // keep the user's leg shape relative to the hip
      out[0] = hx + RJ(f, F.ank, 0) - RJ(f, F.hip, 0);
      out[1] = Math.max(ANKLE_Y + 0.02, hy + RJ(f, F.ank, 1) - RJ(f, F.hip, 1));
      out[2] = hz + RJ(f, F.ank, 2) - RJ(f, F.hip, 2);
      if (landW[i][f] > 0) {
        const land = landF[i][f], w = landW[i][f];
        out[0] += (plantX[i][land] - out[0]) * w;
        out[2] += (plantZ[i][land] - out[2]) * w;
      }
    } else {
      out[0] = plantX[i][f]; out[1] = ANKLE_Y + airY[i][f]; out[2] = plantZ[i][f];
    }
    return [hx, hy, hz];
  };

  const lim = LEG * 0.972;
  const A = [0, 0, 0], K = [0, 0, 0], AO = [0, 0, 0], pole = [0, 0, 0];
  for (let f = 0; f < n; f++) {
    // knees never lock: lower the pelvis until every planted foot is comfortably reachable
    for (let i = 0; i < 2; i++) {
      if (lifted[i][f]) continue;
      const H = ankleTarget(i, f, A);
      const dh = Math.hypot(A[0] - H[0], A[2] - H[2]);
      if (dh > lim * 0.85) { // too far sideways: pull the pelvis over
        const s = (dh - lim * 0.85) / dh;
        pX[f] += (A[0] - H[0]) * s; pZ[f] += (A[2] - H[2]) * s;
      }
      const H2 = ankleTarget(i, f, A);
      const dh2 = Math.hypot(A[0] - H2[0], A[2] - H2[2]);
      const maxY = A[1] + Math.sqrt(Math.max(0.01, lim * lim - dh2 * dh2)) - (H2[1] - pY[f]);
      if (pY[f] > maxY) pY[f] = maxY;
    }
  }
  const pYs = gauss1(pY, 1.5);
  for (let f = 0; f < n; f++) pY[f] = Math.min(pYs[f], pY[f]);

  for (let f = 0; f < n; f++) {
    const d = dirs.subarray(f * NB * 3, (f + 1) * NB * 3);
    fk(d, 0, J, false); // upper body + hips relative to the pelvis
    const o = f * NJ * 3;
    for (let j = 0; j < NJ; j++) {
      joints[o + j * 3] = J[j * 3] + pX[f];
      joints[o + j * 3 + 1] = J[j * 3 + 1] + pY[f];
      joints[o + j * 3 + 2] = J[j * 3 + 2] + pZ[f];
    }
    for (let i = 0; i < 2; i++) {
      const F = FEET[i];
      ankleTarget(i, f, A);
      const H = [joints[o + F.hip * 3], joints[o + F.hip * 3 + 1], joints[o + F.hip * 3 + 2]];
      pole[0] = RJ(f, F.knee, 0) - RJ(f, F.hip, 0); pole[1] = RJ(f, F.knee, 1) - RJ(f, F.hip, 1); pole[2] = RJ(f, F.knee, 2) - RJ(f, F.hip, 2) + 0.25;
      ik(H, A, pole, K, AO);
      joints[o + F.knee * 3] = K[0]; joints[o + F.knee * 3 + 1] = K[1]; joints[o + F.knee * 3 + 2] = K[2];
      joints[o + F.ank * 3] = AO[0]; joints[o + F.ank * 3 + 1] = AO[1]; joints[o + F.ank * 3 + 2] = AO[2];
      const fb = F.bone + 2;
      let fx = d[fb * 3], fy = d[fb * 3 + 1], fz = d[fb * 3 + 2];
      if (!lifted[i][f] && !stepping[i][f]) { const l = Math.hypot(fx, fz) || 1; fx = (fx / l) * 0.95; fz = (fz / l) * 0.95; fy = -0.28; }
      const l = Math.hypot(fx, fy, fz) || 1;
      joints[o + F.toe * 3] = AO[0] + (fx / l) * 0.3;
      joints[o + F.toe * 3 + 1] = Math.max(0.07, AO[1] + (fy / l) * 0.3);
      joints[o + F.toe * 3 + 2] = AO[2] + (fz / l) * 0.3;
    }
    pelvisX[f] = pX[f];
  }
  return finish();

  function finish() {
    const out = { joints: new Float32Array(NJ * 3), dirs: new Float32Array(NB * 3), rootX: 0 };
    return {
      n, joints, pelvisX, dirs, lifted, stepping,
      pose(beat) {
        const x = clamp(beat * fpb, 0, n - 1.001), i = Math.floor(x), u = x - i;
        const a = i * NJ * 3, b = a + NJ * 3;
        for (let q = 0; q < NJ * 3; q++) out.joints[q] = joints[a + q] + (joints[b + q] - joints[a + q]) * u;
        out.dirs.set(dirs.subarray(i * NB * 3, (i + 1) * NB * 3));
        out.rootX = pelvisX[i] + (pelvisX[i + 1] - pelvisX[i]) * u;
        return out;
      },
    };
  }
}
