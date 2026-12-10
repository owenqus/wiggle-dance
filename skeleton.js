// Cartoon skeleton shared by the choreographer, the polisher and the stage.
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
export const MIRROR_BONE = [0, 1, 2, 6, 7, 8, 3, 4, 5, 13, 14, 15, 16, 9, 10, 11, 12];
export const FOOT_JOINTS = [12, 13, 16, 17];

export function setNorm(a, o, x, y, z) {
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

