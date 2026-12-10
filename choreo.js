// Turns a messy 15-second wiggle into a beat-locked, structured dance.
// Pose = bone directions (unit vectors) + a lateral root offset. Character proportions are fixed,
// so noisy body measurements never distort the dancer.
import { clamp, smooth, pulse } from './util.js';

export const FPS = 30;
export const TOTAL_BEATS = 44;
export const SECTIONS = { intro: [0, 4], A: [4, 12], A2: [12, 20], B: [20, 28], B2: [28, 36], fin: [36, 40], end: [40, 44] };
export function sectionAt(beat) {
  for (const [k, [a, b]] of Object.entries(SECTIONS)) if (beat >= a && beat < b) return k;
  return beat < 0 ? 'intro' : 'end';
}

// Joints: 0 pelvis 1 neck 2 head 3 nose 4 lSh 5 lEl 6 lWr 7 rSh 8 rEl 9 rWr 10 lHip 11 lKn 12 lAn 13 lToe 14 rHip 15 rKn 16 rAn 17 rToe
export const NJ = 18;
export const BONES = [
  [0, 1, 1.0, 'spine'], [1, 2, 0.42, 'head'], [2, 3, 0.24, 'face'],
  [1, 4, 0.36, 'shoulder'], [4, 5, 0.62, 'arm'], [5, 6, 0.58, 'arm'],
  [1, 7, 0.36, 'shoulder'], [7, 8, 0.62, 'arm'], [8, 9, 0.58, 'arm'],
  [0, 10, 0.2, 'hip'], [10, 11, 0.9, 'leg'], [11, 12, 0.88, 'leg'], [12, 13, 0.3, 'foot'],
  [0, 14, 0.2, 'hip'], [14, 15, 0.9, 'leg'], [15, 16, 0.88, 'leg'], [16, 17, 0.3, 'foot'],
];
export const NB = BONES.length;
const MIRROR_BONE = [0, 1, 2, 6, 7, 8, 3, 4, 5, 13, 14, 15, 16, 9, 10, 11, 12];
// MediaPipe landmark ids feeding each joint (averaged)
const JOINT_LM = [[23, 24], [11, 12], [7, 8], [0], [11], [13], [15], [12], [14], [16], [23], [25], [27], [31], [24], [26], [28], [32]];
// How much each bone's deviation from the dancer's average pose is exaggerated
const GAIN = { spine: 1.3, head: 1.25, face: 1, shoulder: 1.1, arm: 1.45, hip: 1, leg: 1.15, foot: 1 };
const FOOT_JOINTS = [12, 13, 16, 17];
const SPEED_JOINTS = [2, 5, 6, 8, 9, 11, 12, 15, 16];
const UPPER_SPEED_JOINTS = [2, 5, 6, 8, 9];
export const LOW_ENERGY = 2.0; // average joint speed (units/s) below which a move counts as "barely moving"

function gaussSmooth(arr, stride, n, sigma) {
  const r = Math.ceil(sigma * 2.5);
  const w = [];
  for (let k = -r; k <= r; k++) w.push(Math.exp((-k * k) / (2 * sigma * sigma)));
  const out = new Float32Array(arr.length);
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < stride; c++) {
      let s = 0, ws = 0;
      for (let k = -r; k <= r; k++) {
        const ii = i + k;
        if (ii < 0 || ii >= n) continue;
        s += arr[ii * stride + c] * w[k + r];
        ws += w[k + r];
      }
      out[i * stride + c] = s / ws;
    }
  }
  return out;
}

function setNorm(a, o, x, y, z) {
  const l = Math.hypot(x, y, z) || 1;
  a[o] = x / l; a[o + 1] = y / l; a[o + 2] = z / l;
}

// Forward kinematics with fixed cartoon proportions. Feet are pinned to the floor (y=0).
export function fk(dirs, rootX, out = new Float32Array(NJ * 3), ground = true) {
  out[0] = rootX; out[1] = 0; out[2] = 0;
  for (let b = 0; b < NB; b++) {
    const [p, c, len] = BONES[b];
    out[c * 3] = out[p * 3] + dirs[b * 3] * len;
    out[c * 3 + 1] = out[p * 3 + 1] + dirs[b * 3 + 1] * len;
    out[c * 3 + 2] = out[p * 3 + 2] + dirs[b * 3 + 2] * len;
  }
  if (ground) {
    let m = Infinity;
    for (const j of FOOT_JOINTS) m = Math.min(m, out[j * 3 + 1]);
    const dy = 0.07 - m;
    for (let j = 0; j < NJ; j++) out[j * 3 + 1] += dy;
  }
  return out;
}

// frames: [{t (s), lm:[[x,y,z,vis]x33], wl:[[x,y,z]x33]}]  ->  cleaned, exaggerated motion source
export function framesToSource(frames) {
  const fr = (frames || []).filter((f) => f && f.wl && f.lm);
  if (fr.length < 15) return null;
  const t0 = fr[0].t;
  const T = fr[fr.length - 1].t - t0;
  const n = Math.max(2, Math.floor(T * FPS) + 1);
  let pts = new Float32Array(n * NJ * 3);
  let rx = new Float32Array(n);
  const vis = new Float32Array(n);
  let k = 0;
  for (let i = 0; i < n; i++) {
    const t = t0 + i / FPS;
    while (k < fr.length - 2 && fr[k + 1].t <= t) k++;
    const a = fr[k], b = fr[Math.min(k + 1, fr.length - 1)];
    let u = b.t > a.t ? (t - a.t) / (b.t - a.t) : 0;
    u = clamp(u, 0, 1);
    if (b.t - a.t > 0.5) u = u < 1 ? 0 : 1; // long tracking gap: hold instead of sliding
    for (let j = 0; j < NJ; j++) {
      const ids = JOINT_LM[j];
      for (let c = 0; c < 3; c++) {
        let va = 0, vb = 0;
        for (const id of ids) { va += a.wl[id][c]; vb += b.wl[id][c]; }
        va /= ids.length; vb /= ids.length;
        // MediaPipe world (x image-right, y down, z away) -> mirrored scene (x screen-right, y up, z toward camera)
        pts[(i * NJ + j) * 3 + c] = -(va + (vb - va) * u);
      }
    }
    const ha = (a.lm[23][0] + a.lm[24][0]) / 2, hb = (b.lm[23][0] + b.lm[24][0]) / 2;
    rx[i] = (0.5 - (ha + (hb - ha) * u)) * 4;
    const legA = Math.min(a.lm[25][3], a.lm[26][3], a.lm[27][3], a.lm[28][3]);
    const legB = Math.min(b.lm[25][3], b.lm[26][3], b.lm[27][3], b.lm[28][3]);
    vis[i] = legA + (legB - legA) * u;
  }
  pts = gaussSmooth(pts, NJ * 3, n, 1.6);
  rx = gaussSmooth(rx, 1, n, 4);
  let mx = 0;
  for (let i = 0; i < n; i++) mx += rx[i];
  mx /= n;
  for (let i = 0; i < n; i++) rx[i] = clamp((rx[i] - mx) * 0.6, -0.9, 0.9);

  const dirs = new Float32Array(n * NB * 3);
  for (let i = 0; i < n; i++) {
    for (let b = 0; b < NB; b++) {
      const [p, c] = BONES[b];
      const o = (i * NJ) * 3;
      const x = pts[o + c * 3] - pts[o + p * 3];
      const y = pts[o + c * 3 + 1] - pts[o + p * 3 + 1];
      const z = pts[o + c * 3 + 2] - pts[o + p * 3 + 2];
      const d = (i * NB + b) * 3;
      if (Math.hypot(x, y, z) < 1e-5) {
        if (i > 0) { dirs[d] = dirs[d - NB * 3]; dirs[d + 1] = dirs[d - NB * 3 + 1]; dirs[d + 2] = dirs[d - NB * 3 + 2]; }
        else dirs[d + 1] = 1;
      } else setNorm(dirs, d, x, y, z);
    }
  }

  // exaggerate: push each bone away from the dancer's own average pose
  const mean = new Float32Array(NB * 3);
  for (let i = 0; i < n; i++) for (let q = 0; q < NB * 3; q++) mean[q] += dirs[i * NB * 3 + q];
  for (let b = 0; b < NB; b++) setNorm(mean, b * 3, mean[b * 3], mean[b * 3 + 1], mean[b * 3 + 2]);
  for (let i = 0; i < n; i++) {
    for (let b = 0; b < NB; b++) {
      const g = GAIN[BONES[b][3]];
      const d = (i * NB + b) * 3, m = b * 3;
      setNorm(dirs, d, mean[m] + (dirs[d] - mean[m]) * g, mean[m + 1] + (dirs[d + 1] - mean[m + 1]) * g, mean[m + 2] + (dirs[d + 2] - mean[m + 2]) * g);
    }
  }

  const sortedVis = Array.from(vis).sort((a, b) => a - b);
  const legsBad = sortedVis[Math.floor(n / 2)] < 0.5;

  const cur = new Float32Array(NJ * 3), prev = new Float32Array(NJ * 3);
  let speed = new Float32Array(n);
  const sj = legsBad ? UPPER_SPEED_JOINTS : SPEED_JOINTS;
  for (let i = 0; i < n; i++) {
    fk(dirs.subarray(i * NB * 3, (i + 1) * NB * 3), rx[i], cur, false);
    if (i > 0) {
      let s = Math.abs(rx[i] - rx[i - 1]);
      for (const j of sj) s += Math.hypot(cur[j * 3] - prev[j * 3], cur[j * 3 + 1] - prev[j * 3 + 1], cur[j * 3 + 2] - prev[j * 3 + 2]);
      speed[i] = s * FPS * (legsBad ? 9 / 5 : 1);
    }
    prev.set(cur);
  }
  speed[0] = speed[1] || 0;
  speed = gaussSmooth(speed, 1, n, 2);
  return { n, dirs, rx, speed, legsBad, duration: T };
}

function sigOf(src, fs) {
  const out = [];
  for (const f of fs) for (const b of [0, 4, 5, 7, 8]) for (let c = 0; c < 3; c++) out.push(src.dirs[(f * NB + b) * 3 + c]);
  return out;
}
const sigDist = (a, b) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2;
  return Math.sqrt(s);
};

// Cut the recording into "2-beat moves", preferring to cut where the dancer pauses.
export function makeCells(src, beatDur) {
  const { n, speed } = src;
  const target = 2 * beatDur * FPS;
  let maxS = 0;
  for (let i = 0; i < n; i++) maxS = Math.max(maxS, speed[i]);
  const minima = [];
  for (let i = 4; i < n - 4; i++) {
    let ok = true;
    for (let k = -4; k <= 4 && ok; k++) if (speed[i + k] < speed[i]) ok = false;
    if (ok) minima.push(i);
  }
  const cells = [];
  let s = Math.round(0.3 * FPS);
  while (s + target * 0.6 < n - 2) {
    let best = -1, bs = Infinity;
    for (const m of minima) {
      const L = m - s;
      if (L < target * 0.6 || L > target * 1.6) continue;
      const sc = Math.abs(L - target) / target + (speed[m] / (maxS || 1)) * 0.8;
      if (sc < bs) { bs = sc; best = m; }
    }
    const e = best > 0 ? best : Math.min(n - 1, Math.round(s + target));
    if (e - s < 4) break;
    let mid = Math.round((s + e) / 2), mv = Infinity;
    for (let i = Math.round(s + (e - s) * 0.3); i <= Math.round(s + (e - s) * 0.7); i++) {
      if (speed[i] < mv) { mv = speed[i]; mid = i; }
    }
    let en = 0;
    for (let i = s; i <= e; i++) en += speed[i];
    en /= e - s + 1;
    cells.push({ src, s, mid, e, energy: en, mirror: false, sig: sigOf(src, [s, mid, e]) });
    s = e;
  }
  return cells;
}

function pickCells(cells, need) {
  if (!cells.length || need <= 0) return [];
  const maxE = Math.max(...cells.map((c) => c.energy));
  const cand = cells.filter((c) => c.energy >= maxE * 0.3).sort((a, b) => b.energy - a.energy);
  const picked = [];
  for (const c of cand) {
    if (picked.length >= need) break;
    if (picked.every((p) => sigDist(p.sig, c.sig) > 0.55)) picked.push(c);
  }
  for (const c of cand) {
    if (picked.length >= need) break;
    if (!picked.includes(c)) picked.push(c);
  }
  return picked;
}

const ease = (x) => 0.45 * x + 0.55 * smooth(x);
function cellFrame(c, u) {
  if (u < 1) return c.s + (c.mid - c.s) * ease(clamp(u, 0, 1));
  return c.mid + (c.e - c.mid) * ease(clamp(u - 1, 0, 1));
}

function sampleSrc(src, f, mirror, out) {
  const i = clamp(Math.floor(f), 0, src.n - 1), i2 = Math.min(i + 1, src.n - 1), u = clamp(f - i, 0, 1);
  for (let b = 0; b < NB; b++) {
    const sb = mirror ? MIRROR_BONE[b] : b;
    const a = (i * NB + sb) * 3, c = (i2 * NB + sb) * 3;
    let x = src.dirs[a] + (src.dirs[c] - src.dirs[a]) * u;
    const y = src.dirs[a + 1] + (src.dirs[c + 1] - src.dirs[a + 1]) * u;
    const z = src.dirs[a + 2] + (src.dirs[c + 2] - src.dirs[a + 2]) * u;
    if (mirror) x = -x;
    setNorm(out.dirs, b * 3, x, y, z);
  }
  const r = src.rx[i] + (src.rx[i2] - src.rx[i]) * u;
  out.rootX = mirror ? -r : r;
  return out;
}

function blendInto(out, a, b, w) {
  for (let q = 0; q < NB; q++) {
    const o = q * 3;
    setNorm(out.dirs, o, a.dirs[o] + (b.dirs[o] - a.dirs[o]) * w, a.dirs[o + 1] + (b.dirs[o + 1] - a.dirs[o + 1]) * w, a.dirs[o + 2] + (b.dirs[o + 2] - a.dirs[o + 2]) * w);
  }
  out.rootX = a.rootX + (b.rootX - a.rootX) * w;
  return out;
}

const newPose = () => ({ dirs: new Float32Array(NB * 3), rootX: 0 });

// Procedural groove legs, used when the camera didn't see the legs.
function proceduralLegs(pose, beat) {
  const hx = pose.dirs[13 * 3], hz = pose.dirs[13 * 3 + 2];
  const yaw = Math.atan2(-hz, hx);
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const p = pulse(beat);
  const k = 0.15 + 0.3 * p;
  const sway = Math.sin(Math.PI * beat) * 0.08;
  const put = (b, x, y, z) => setNorm(pose.dirs, b * 3, x * cy + z * sy, y, -x * sy + z * cy);
  for (const [s, b0] of [[-1, 10], [1, 14]]) {
    put(b0, s * 0.07 + sway, -Math.cos(k), Math.sin(k));
    put(b0 + 1, s * 0.03 + sway * 0.5, -Math.cos(k), -Math.sin(k) * 0.9);
    put(b0 + 2, s * 0.2, -0.3, 1);
  }
  pose.rootX += Math.sin((Math.PI * beat) / 2) * 0.12;
}

// Big "ta-da" finish
function tadaPose(pose) {
  setNorm(pose.dirs, 0, 0, 1, 0.05);
  setNorm(pose.dirs, 3, 0, 1, 0.12);
  setNorm(pose.dirs, 4 * 3, -0.6, 0.78, 0.18);
  setNorm(pose.dirs, 5 * 3, -0.3, 0.95, 0.1);
  setNorm(pose.dirs, 7 * 3, 0.6, 0.78, 0.18);
  setNorm(pose.dirs, 8 * 3, 0.3, 0.95, 0.1);
  return pose;
}

function hashSeed(src) {
  let h = 2166136261;
  const step = Math.max(1, Math.floor(src.dirs.length / 400));
  for (let i = 0; i < src.dirs.length; i += step) {
    h ^= Math.round(src.dirs[i] * 1000);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function buildDance(frames, bpm, spiceFrames) {
  const beatDur = 60 / bpm;
  const src = framesToSource(frames);
  const cells = src ? makeCells(src, beatDur) : [];
  const good = cells.filter((c) => c.energy >= LOW_ENERGY);
  let picked = pickCells(good, 8);
  let spiced = false;
  if (picked.length < 4 && spiceFrames) {
    const sp = framesToSource(spiceFrames);
    if (sp) {
      picked = picked.concat(pickCells(makeCells(sp, beatDur), 8 - picked.length));
      spiced = true;
    }
  }
  if (!picked.length && cells.length) picked = pickCells(cells, 8);
  if (!picked.length) throw new Error('no_motion');
  const base = picked.slice();
  for (let i = 0; picked.length < 8; i++) {
    const c = base[i % base.length];
    picked.push({ ...c, mirror: !c.mirror });
  }
  // calmer moves first (A), stronger ones later (B); each group keeps the dancer's original order
  const byEnergy = picked.slice().sort((a, b) => a.energy - b.energy);
  const order = (list) => list.sort((a, b) => (a.src === b.src ? a.s - b.s : a.src === src ? -1 : 1));
  const groupA = order(byEnergy.slice(0, 4));
  const groupB = order(byEnergy.slice(4, 8));
  const best = byEnergy[byEnergy.length - 1];

  const segs = [];
  let start = 4;
  const add = (cell, mirror) => { segs.push({ cell, mirror, start }); start += 2; };
  for (const c of groupA) add(c, c.mirror);
  for (const c of groupA) add(c, !c.mirror);
  for (const c of groupB) add(c, c.mirror);
  for (const c of groupB) add(c, !c.mirror);
  add(best, best.mirror);
  add(best, !best.mirror);

  const tmpA = newPose(), tmpB = newPose(), out = newPose();
  const segPose = (seg, u, o) => sampleSrc(seg.cell.src, cellFrame(seg.cell, u), seg.mirror, o);

  function pose(beat) {
    let seg;
    if (beat < 4) {
      seg = segs[0];
      segPose(seg, 0, out);
      out.rootX += Math.sin(Math.PI * beat) * 0.08;
    } else if (beat < 40) {
      const idx = clamp(Math.floor((beat - 4) / 2), 0, segs.length - 1);
      seg = segs[idx];
      const u = beat - seg.start;
      segPose(seg, u, tmpB);
      if (u < 0.25 && idx > 0) {
        segPose(segs[idx - 1], 2, tmpA);
        blendInto(out, tmpA, tmpB, smooth(u / 0.25));
      } else {
        out.dirs.set(tmpB.dirs);
        out.rootX = tmpB.rootX;
      }
    } else {
      seg = segs[segs.length - 1];
      segPose(seg, 2, tmpA);
      tmpB.dirs.set(tmpA.dirs);
      tmpB.rootX = tmpA.rootX * 0.5;
      tadaPose(tmpB);
      const w = smooth(clamp((beat - 40) / 0.5, 0, 1));
      blendInto(out, tmpA, tmpB, w);
      const wave = Math.sin(beat * Math.PI) * 0.12 * w;
      setNorm(out.dirs, 5 * 3, out.dirs[15] + wave, out.dirs[16], out.dirs[17]);
      setNorm(out.dirs, 8 * 3, out.dirs[24] - wave, out.dirs[25], out.dirs[26]);
    }
    if (seg.cell.src.legsBad) proceduralLegs(out, beat);
    if (beat < 40) {
      // nod on every beat so even small moves feel on-rhythm
      const p = pulse(beat);
      setNorm(out.dirs, 3, out.dirs[3], out.dirs[4], out.dirs[5] + 0.22 * p);
      setNorm(out.dirs, 6, out.dirs[6], out.dirs[7] - 0.35 * p, out.dirs[8]);
    }
    return out;
  }

  return {
    pose,
    bpm,
    beatDur,
    seed: src ? hashSeed(src) : 12345,
    spiced,
    legsBad: !!src?.legsBad,
    frameCount: (frames || []).length,
    stats: { cells: cells.length, good: good.length, energies: picked.map((c) => +c.energy.toFixed(2)) },
  };
}
