import { buildDance, framesToSource, makeCells, TOTAL_BEATS, fk, NJ } from '../choreo.js';
import { makeFakeRecording } from '../fake.js';

const frames = makeFakeRecording(12345, 15);
const src = framesToSource(frames);
console.log('frames', frames.length, 'src n', src.n, 'legsBad', src.legsBad);
const sp = Array.from(src.speed);
console.log('speed min/median/max', Math.min(...sp).toFixed(2), sp.sort((a, b) => a - b)[sp.length >> 1].toFixed(2), Math.max(...sp).toFixed(2));
for (const bpm of [94, 118, 124]) {
  const cells = makeCells(src, 60 / bpm);
  const d = buildDance(frames, bpm, makeFakeRecording(99));
  let bad = 0, minY = Infinity, maxH = 0;
  const J = new Float32Array(NJ * 3);
  for (let b = 0; b < TOTAL_BEATS; b += 0.05) {
    const p = d.pose(b);
    for (const v of p.dirs) if (!Number.isFinite(v)) bad++;
    fk(p.dirs, p.rootX, J, true);
    for (let j = 0; j < NJ; j++) { minY = Math.min(minY, J[j * 3 + 1]); maxH = Math.max(maxH, J[j * 3 + 1]); }
  }
  console.log(`bpm ${bpm}: cells ${cells.length}, stats`, JSON.stringify(d.stats), 'spiced', d.spiced, 'NaN', bad, 'minY', minY.toFixed(2), 'maxH', maxH.toFixed(2));
}
// barely moving: freeze frames
const still = makeFakeRecording(5, 15).map((f, i, all) => ({ ...f, lm: all[0].lm, wl: all[0].wl.map((p) => p.map((v) => v + (Math.random() - 0.5) * 0.004)) }));
const ds = buildDance(still, 118, makeFakeRecording(99));
console.log('still:', JSON.stringify(ds.stats), 'spiced', ds.spiced);
