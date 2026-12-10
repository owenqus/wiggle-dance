// Names what the person did in each little chunk of the recording ("lift right leg", "hip thrusts", ...).
// Works on the cleaned skeleton from choreo.framesToSource, so it is camera- and body-size independent.
import { NB, NJ, fk } from './skeleton.js';
const FPS = 30;

export const MOVE_NAMES = {
  legLift: '抬腿', hips: '摆胯', arm: '挥手', armUp: '举手', squat: '下蹲', twist: '扭身', step: '踏步', jump: '跳', nod: '点头', free: '自由动作',
};
const SIDE = { L: '左', R: '右' };
// Joint and bone ids are the person's own left/right (MediaPipe convention), not the screen's.

const median = (a) => { const s = Array.from(a).sort((x, y) => x - y); return s[s.length >> 1] || 0; };
const angDown = (dirs, i, b) => Math.acos(Math.max(-1, Math.min(1, -dirs[(i * NB + b) * 3 + 1])));

// Per-frame measurements the classifier looks at.
export function measure(src) {
  const { n, dirs } = src;
  const J = new Float32Array(NJ * 3);
  const m = {
    thighL: new Float32Array(n), thighR: new Float32Array(n), spineX: new Float32Array(n), spineZ: new Float32Array(n),
    wristL: new Float32Array(n * 3), wristR: new Float32Array(n * 3), upL: new Float32Array(n), upR: new Float32Array(n),
    yaw: new Float32Array(n), head: new Float32Array(n), pelvisH: new Float32Array(n),
  };
  for (let i = 0; i < n; i++) {
    fk(dirs.subarray(i * NB * 3, (i + 1) * NB * 3), 0, J, false);
    m.thighL[i] = angDown(dirs, i, 10);
    m.thighR[i] = angDown(dirs, i, 14);
    m.spineX[i] = dirs[i * NB * 3];
    m.spineZ[i] = dirs[i * NB * 3 + 2];
    for (let c = 0; c < 3; c++) {
      m.wristL[i * 3 + c] = J[6 * 3 + c] - J[1 * 3 + c];
      m.wristR[i * 3 + c] = J[9 * 3 + c] - J[1 * 3 + c];
    }
    m.upL[i] = J[6 * 3 + 1] - J[4 * 3 + 1];
    m.upR[i] = J[9 * 3 + 1] - J[7 * 3 + 1];
    m.yaw[i] = Math.atan2(J[7 * 3 + 2] - J[4 * 3 + 2], J[7 * 3] - J[4 * 3]);
    const sb = i * NB * 3, hb = sb + 3;
    m.head[i] = Math.acos(Math.max(-1, Math.min(1, dirs[sb] * dirs[hb] + dirs[sb + 1] * dirs[hb + 1] + dirs[sb + 2] * dirs[hb + 2])));
    m.pelvisH[i] = -Math.min(J[12 * 3 + 1], J[16 * 3 + 1]);
  }
  m.base = { thighL: median(m.thighL), thighR: median(m.thighR), hy: median(src.hy), pelvisH: Math.max(...m.pelvisH) };
  return m;
}

function range(a, s, e) {
  let lo = Infinity, hi = -Infinity;
  for (let i = s; i <= e; i++) { lo = Math.min(lo, a[i]); hi = Math.max(hi, a[i]); }
  return { lo, hi, r: hi - lo };
}
// how many times the signal turns around by more than h
function reversals(a, s, e, h) {
  let dir = 0, ext = a[s], count = 0;
  for (let i = s + 1; i <= e; i++) {
    const v = a[i];
    if (dir >= 0 && v > ext) ext = v;
    else if (dir <= 0 && v < ext) ext = v;
    if (dir >= 0 && v < ext - h) { if (dir > 0) count++; dir = -1; ext = v; }
    else if (dir <= 0 && v > ext + h) { if (dir < 0) count++; dir = 1; ext = v; }
  }
  return count;
}
function travel(w, s, e) {
  let d = 0;
  for (let i = s + 1; i <= e; i++) d += Math.hypot(w[i * 3] - w[i * 3 - 3], w[i * 3 + 1] - w[i * 3 - 2], w[i * 3 + 2] - w[i * 3 - 1]);
  return d / Math.max(1 / FPS, (e - s) / FPS);
}

// Classify frames s..e of src. Returns {type, side, score, label, amount}.
export function classify(src, m, s, e) {
  const sc = {};
  const legL = range(m.thighL, s, e).hi - m.base.thighL, legR = range(m.thighR, s, e).hi - m.base.thighR;
  const lift = Math.max(legL, legR);
  let legSide = legR >= legL ? 'R' : 'L';
  if (lift > 0.45 && Math.abs(legL - legR) > 0.3) sc.legLift = (lift / 0.5) * 1.15;
  else if (legL > 0.4 && legR > 0.4) sc.squat = Math.min(legL, legR) / 0.45;
  const pz = range(m.spineZ, s, e), px = range(src.rx, s, e);
  const revZ = reversals(m.spineZ, s, e, 0.06), revX = reversals(src.rx, s, e, 0.04);
  const hipAmp = Math.max(pz.r / 0.28 * (revZ >= 1 ? 1 : 0.5), px.r / 0.3 * (revX >= 1 ? 1 : 0.4));
  sc.hips = hipAmp;
  if (revX === 0) sc.step = px.r / 0.45;
  const tL = travel(m.wristL, s, e), tR = travel(m.wristR, s, e);
  sc.arm = Math.max(tL, tR) / 2.6;
  const armSide = tR >= tL ? 'R' : 'L';
  const up = Math.max(range(m.upL, s, e).hi, range(m.upR, s, e).hi);
  if (up > 0.12) sc.armUp = 1 + up;
  sc.twist = range(m.yaw, s, e).r / 0.7;
  sc.squat = Math.max(sc.squat || 0, range(m.pelvisH, s, e).r / 0.3);
  sc.nod = range(m.head, s, e).r / 0.45 * 0.9;
  if (src.hy) sc.jump = (m.base.hy - range(src.hy, s, e).lo) / 0.05;
  let type = 'free', best = 0.999;
  for (const [k, v] of Object.entries(sc)) if (v > best) { best = v; type = k; }
  let side = '';
  if (type === 'legLift') side = legSide;
  if (type === 'arm' || type === 'armUp') side = (type === 'armUp' ? (range(m.upR, s, e).hi >= range(m.upL, s, e).hi ? 'R' : 'L') : armSide);
  const label = type === 'legLift' ? `抬${SIDE[side]}腿` : type === 'arm' || type === 'armUp' ? `${MOVE_NAMES[type][0]}${SIDE[side]}手` : MOVE_NAMES[type];
  return { type, side, score: +best.toFixed(2), label, reps: Math.max(1, Math.round(Math.max(revZ, revX) / 2)) };
}

// A leg lift must contain the whole "up and down": start and end with the foot down, peak in the middle,
// so it plays as "knee up on beat 1, foot down on beat 2".
function fitLift(src, m, c) {
  const T = c.move.side === 'L' ? m.thighL : m.thighR, base = c.move.side === 'L' ? m.base.thighL : m.base.thighR;
  let peak = c.s;
  for (let i = c.s; i <= c.e; i++) if (T[i] > T[peak]) peak = i;
  const lim = Math.round(1.5 * FPS), low = base + 0.12;
  let s = -1, e = -1;
  for (let i = peak; i >= Math.max(0, peak - lim); i--) if (T[i] <= low) { s = i; break; }
  for (let i = peak; i <= Math.min(src.n - 1, peak + lim); i++) if (T[i] <= low) { e = i; break; }
  if (s < 0 || e < 0 || e - s < 6) return;
  c.s = s; c.mid = peak; c.e = e;
}

// Label every cell, and build a short human summary of the whole recording.
export function recognize(src, cells) {
  if (!src) return { summary: [], text: '' };
  const m = measure(src);
  for (const c of cells) if (c.src === src) { c.move = classify(src, m, c.s, c.e); if (c.move.type === 'legLift') fitLift(src, m, c); }
  const ordered = cells.filter((c) => c.src === src && c.move).sort((a, b) => a.s - b.s);
  const summary = [];
  for (const c of ordered) {
    const last = summary[summary.length - 1];
    if (last && last.label === c.move.label) { last.e = c.e; last.cells++; } else summary.push({ label: c.move.label, type: c.move.type, s: c.s, e: c.e, cells: 1 });
  }
  const parts = summary.filter((p) => p.type !== 'free' || summary.length === 1).map((p) => {
    const sec = (p.e - p.s) / FPS;
    return sec >= 2.5 ? `${p.label}（约 ${Math.round(sec)} 秒）` : p.label;
  });
  return { summary, text: parts.join(' → ') };
}
