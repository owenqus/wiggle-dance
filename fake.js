// Generates a fake "messy wiggle" recording in MediaPipe format.
// Used for the no-camera demo, and to add a few extra moves when someone barely moves.
import { makeRng, smooth } from './util.js';
import { fk, NB, NJ } from './skeleton.js';

const JOINT_TO_LM = { 0: 3, 11: 4, 12: 7, 13: 5, 14: 8, 15: 6, 16: 9, 23: 10, 24: 14, 25: 11, 26: 15, 27: 12, 28: 16, 31: 13, 32: 17 };

export function makeFakeRecording(seed = 7, seconds = 15) {
  const rng = makeRng(seed);
  const rand = (a, b) => a + (b - a) * rng();
  const keys = [];
  for (let t = 0; t < seconds + 1.5; t += rand(0.3, 0.9)) {
    keys.push({
      t,
      la: rand(0.1, 2.9), lf: rand(-1, 1), lb: rand(0, 2.2),
      ra: rand(0.1, 2.9), rf: rand(-1, 1), rb: rand(0, 2.2),
      lean: rand(-0.35, 0.35), leanZ: rand(-0.2, 0.25), yaw: rand(-0.45, 0.45), tilt: rand(-0.35, 0.35),
      lk: rand(0, 0.6), rk: rand(0, 0.6), sway: rand(-0.7, 0.7),
    });
  }
  const frames = [];
  let k = 0;
  for (let i = 0; i < seconds * 30; i++) {
    const tt = i / 30;
    while (k < keys.length - 2 && keys[k + 1].t <= tt) k++;
    const a = keys[k], b = keys[k + 1];
    const u = smooth(Math.min(1, (tt - a.t) / (b.t - a.t)));
    const p = {};
    for (const key of Object.keys(a)) p[key] = a[key] + (b[key] - a[key]) * u;
    p.la += 0.08 * Math.sin(tt * 17); p.ra += 0.08 * Math.sin(tt * 13 + 1);
    frames.push(renderFrame(p, tt));
  }
  return frames;
}

const BASE = { la: 0.15, lf: 0, lb: 0.25, ra: 0.15, rf: 0, rb: 0.25, lean: 0, leanZ: 0, yaw: 0, tilt: 0, lk: 0.08, rk: 0.08, sway: 0, lLift: 0, rLift: 0, thrust: 0, jump: 0 };
const bump = (t, a, b) => (t <= a || t >= b ? 0 : Math.sin((Math.PI * (t - a)) / (b - a)) ** 2);

// Hand-written test clips that mimic what a person might really do.
export const SCRIPTS = {
  // right knee up, left knee up, then ~5 s of front-back hip thrusts, then waving
  owner: (t) => ({
    rLift: 1.3 * bump(t, 1.4, 2.6),
    lLift: 1.3 * bump(t, 3.0, 4.2),
    thrust: t > 4.8 && t < 10 ? Math.sin((t - 4.8) * Math.PI * 2 * 1.0) * 0.9 : 0,
    ra: 0.15 + 2.3 * bump(t, 10.4, 12.6), rb: 0.25 + 0.6 * bump(t, 10.4, 12.6), rf: Math.sin(t * 9) * 0.6 * bump(t, 10.4, 12.6),
    la: 0.15 + 2.3 * bump(t, 12.6, 14.8), lb: 0.25 + 0.6 * bump(t, 12.6, 14.8), lf: Math.sin(t * 9) * 0.6 * bump(t, 12.6, 14.8),
  }),
  legs: (t) => ({ rLift: 1.2 * bump(t % 3, 0.3, 1.3), lLift: 1.2 * bump(t % 3, 1.6, 2.6) }),
  hips: (t) => ({ thrust: Math.sin(t * Math.PI * 2) * 0.9, lk: 0.25, rk: 0.25 }),
  sway: (t) => ({ sway: Math.sin(t * Math.PI) * 0.6, lean: -Math.sin(t * Math.PI) * 0.15 }),
  wave: (t) => ({ ra: 2.5, rb: 0.5 + 0.4 * Math.sin(t * 8), rf: Math.sin(t * 6) * 0.8, la: 0.2 + 1.2 * bump(t % 2, 0, 1) }),
  squat: (t) => { const d = bump(t % 1.2, 0, 1.2); return { lk: 0.08 + 0.9 * d, rk: 0.08 + 0.9 * d, leanZ: 0.25 * d }; },
  twist: (t) => ({ yaw: Math.sin(t * Math.PI * 1.5) * 0.6 }),
  jump: (t) => ({ jump: Math.max(0, Math.sin(t * Math.PI * 1.6)) ** 3 * 0.12, lk: 0.2, rk: 0.2 }),
  still: () => ({}),
};

export function makeScriptedRecording(name, seconds = 15) {
  const fn = SCRIPTS[name] || SCRIPTS.still;
  const frames = [];
  for (let i = 0; i < seconds * 30; i++) {
    const tt = i / 30;
    const p = { ...BASE, ...fn(tt) };
    p.la += 0.02 * Math.sin(tt * 3); p.ra += 0.02 * Math.sin(tt * 2.6 + 1); // tiny natural drift
    frames.push(renderFrame(p, tt));
  }
  return frames;
}

const dirs = new Float32Array(NB * 3);
const J = new Float32Array(NJ * 3);
const set = (b, x, y, z) => {
  const l = Math.hypot(x, y, z) || 1;
  dirs[b * 3] = x / l; dirs[b * 3 + 1] = y / l; dirs[b * 3 + 2] = z / l;
};
function renderFrame(p, tt) {
  const lLift = p.lLift || 0, rLift = p.rLift || 0, thrust = p.thrust || 0, jump = p.jump || 0;
  const cy = Math.cos(p.yaw), sy = Math.sin(p.yaw);
  const rot = (x, z) => [x * cy + z * sy, -x * sy + z * cy];
  // hip thrust: pelvis forward means the chest tips back and the feet end up behind the pelvis
  set(0, p.lean, 1, p.leanZ - thrust * 0.35);
  set(1, p.lean * 1.3 + p.tilt, 1, p.leanZ - thrust * 0.2 + 0.1);
  let [x, z] = rot(0, 1); set(2, x, -0.15, z);
  [x, z] = rot(-1, 0); set(3, x, 0.05, z);
  [x, z] = rot(1, 0); set(6, x, 0.05, z);
  const arm = (bu, s, A, F, B) => {
    const ux = s * Math.sin(A) * Math.cos(F * 0.8), uy = -Math.cos(A), uz = Math.sin(A) * Math.sin(F * 0.8) * 0.9 + 0.15;
    const [rx, rz] = rot(ux, uz);
    set(bu, rx, uy, rz);
    const l = Math.hypot(-s * 0.4, 1, 0.5);
    set(bu + 1, rx * Math.cos(B) + (-s * 0.4 / l) * Math.sin(B), uy * Math.cos(B) + (1 / l) * Math.sin(B), rz * Math.cos(B) + (0.5 / l) * Math.sin(B));
  };
  arm(4, -1, p.la, p.lf, p.lb);
  arm(7, 1, p.ra, p.rf, p.rb);
  [x, z] = rot(-1, 0); set(9, x, 0, z);
  [x, z] = rot(1, 0); set(13, x, 0, z);
  for (const [s, b0, kk, lift] of [[-1, 10, p.lk, lLift], [1, 14, p.rk, rLift]]) {
    const th = kk + lift - thrust * 0.3; // thigh angle forward of straight down
    const sh = -kk * 0.9 + lift * 0.15 - thrust * 0.25; // shin angle
    set(b0, s * 0.08, -Math.cos(th), Math.sin(th));
    set(b0 + 1, s * 0.03, -Math.cos(sh), Math.sin(sh) * (sh < 0 ? 0.9 : 1));
    set(b0 + 2, s * 0.2, -0.3, 1);
  }
  fk(dirs, 0, J, false);
  const hx = 0.5 - p.sway / 4;
  const wl = [], lm = [];
  for (let id = 0; id < 33; id++) {
    let j = JOINT_TO_LM[id];
    let X, Y, Z;
    if (id === 7 || id === 8) {
      const [ex, ez] = rot(id === 7 ? -0.12 : 0.12, 0);
      X = J[6] + ex; Y = J[7]; Z = J[8] + ez;
    } else {
      if (j === undefined) j = 3;
      X = J[j * 3]; Y = J[j * 3 + 1]; Z = J[j * 3 + 2];
    }
    wl.push([-X * 0.5, -Y * 0.5, -Z * 0.5]);
    lm.push([hx - X * 0.21, 0.55 - Y * 0.12 - jump, -Z * 0.1, 0.95]);
  }
  return { t: tt, lm, wl };
}
