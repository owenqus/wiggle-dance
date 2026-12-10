// Generates a fake "messy wiggle" recording in MediaPipe format.
// Used for the no-camera demo, and to add a few extra moves when someone barely moves.
import { makeRng, smooth } from './util.js';
import { fk, NB, NJ } from './choreo.js';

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
  const dirs = new Float32Array(NB * 3);
  const J = new Float32Array(NJ * 3);
  const set = (b, x, y, z) => {
    const l = Math.hypot(x, y, z) || 1;
    dirs[b * 3] = x / l; dirs[b * 3 + 1] = y / l; dirs[b * 3 + 2] = z / l;
  };
  let k = 0;
  for (let i = 0; i < seconds * 30; i++) {
    const tt = i / 30;
    while (k < keys.length - 2 && keys[k + 1].t <= tt) k++;
    const a = keys[k], b = keys[k + 1];
    const u = smooth(Math.min(1, (tt - a.t) / (b.t - a.t)));
    const p = {};
    for (const key of Object.keys(a)) p[key] = a[key] + (b[key] - a[key]) * u;
    p.la += 0.08 * Math.sin(tt * 17); p.ra += 0.08 * Math.sin(tt * 13 + 1);
    const cy = Math.cos(p.yaw), sy = Math.sin(p.yaw);
    const rot = (x, z) => [x * cy + z * sy, -x * sy + z * cy];
    set(0, p.lean, 1, p.leanZ);
    set(1, p.lean * 1.3 + p.tilt, 1, p.leanZ + 0.1);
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
    for (const [s, b0, kk] of [[-1, 10, p.lk], [1, 14, p.rk]]) {
      set(b0, s * 0.08, -Math.cos(kk), Math.sin(kk));
      set(b0 + 1, s * 0.03, -Math.cos(kk), -Math.sin(kk) * 0.9);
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
      lm.push([hx - X * 0.21, 0.55 - Y * 0.12, -Z * 0.1, 0.95]);
    }
    frames.push({ t: tt, lm, wl });
  }
  return frames;
}
