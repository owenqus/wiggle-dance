// Objective checks of the polished dance. Usage: node tools/test-polish.mjs [clip.json ...]
import { readFileSync } from 'node:fs';
import { buildDance, TOTAL_BEATS, NJ } from '../choreo.js';
import { makeScriptedRecording, makeFakeRecording } from '../fake.js';
import { HZ } from '../polish.js';

const clips = {};
const files = process.argv.slice(2);
if (files.length) for (const f of files) clips[f] = JSON.parse(readFileSync(f, 'utf8')).frames;
else {
  for (const s of ['owner', 'legs', 'hips', 'squat', 'wave', 'still']) clips[s] = makeScriptedRecording(s);
  clips.random = makeFakeRecording(12345);
}
const D = (J, a, b) => Math.hypot(J[a * 3] - J[b * 3], J[a * 3 + 1] - J[b * 3 + 1], J[a * 3 + 2] - J[b * 3 + 2]);
let fail = 0;
for (const [name, frames] of Object.entries(clips)) {
  for (const strength of [0, 0.5, 1, 1.5]) {
    const d = buildDance(frames, 118, makeFakeRecording(99), { style: 'pop', strength });
    const { joints, n, lifted, stepping } = d.baked;
    let nan = 0, minFoot = 9, maxReach = 0, backKnee = 0, lenErr = 0, slide = 0, liftFrames = 0;
    const py = [];
    for (let f = 0; f < n; f++) {
      const J = joints.subarray(f * NJ * 3, (f + 1) * NJ * 3);
      for (const v of J) if (!Number.isFinite(v)) nan++;
      for (const j of [12, 13, 16, 17]) minFoot = Math.min(minFoot, J[j * 3 + 1]);
      for (const [h, k, a] of [[10, 11, 12], [14, 15, 16]]) {
        maxReach = Math.max(maxReach, D(J, h, a) / 1.78);
        lenErr = Math.max(lenErr, Math.abs(D(J, h, k) - 0.9), Math.abs(D(J, k, a) - 0.88));
        // knee must not point backwards (towards -z) relative to the hip-ankle line
        const mz = (J[h * 3 + 2] + J[a * 3 + 2]) / 2;
        backKnee = Math.max(backKnee, mz - J[k * 3 + 2]);
      }
      py.push(J[1]);
      if (strength > 0 && f > 0) {
        for (const [i, a] of [[0, 12], [1, 16]]) {
          if (lifted[i][f] || lifted[i][f - 1]) { liftFrames++; continue; }
          if (stepping[i][f] || stepping[i][f - 1]) continue;
          const P = joints.subarray((f - 1) * NJ * 3);
          const v = Math.hypot(J[a * 3] - P[a * 3], J[a * 3 + 2] - P[a * 3 + 2]) * HZ;
          if (J[a * 3 + 1] < 0.17 && v > 0.05) slide += v / HZ; // metres slid while on the floor
        }
      }
    }
    // bounce: average pelvis height range per beat (beats 4..40)
    let bounce = 0;
    for (let b = 4; b < 40; b++) {
      const s = py.slice(Math.round((b * 60) / 118 * HZ), Math.round(((b + 1) * 60) / 118 * HZ));
      bounce += Math.max(...s) - Math.min(...s);
    }
    bounce /= 36;
    const bad = strength > 0 && (nan || minFoot < 0.06 || maxReach > 0.99 || lenErr > 0.02 || backKnee > 0.12);
    if (bad) fail++;
    console.log(`${name.padEnd(7)} s=${strength}  moves: ${strength === 0 ? d.moves.text : ''}`.padEnd(70),
      `nan ${nan} minFoot ${minFoot.toFixed(3)} reach ${maxReach.toFixed(3)} lenErr ${lenErr.toFixed(3)} backKnee ${backKnee.toFixed(2)} slide ${slide.toFixed(2)}m bounce ${bounce.toFixed(3)} lifts ${liftFrames}`, bad ? 'FAIL' : '');
  }
}
console.log(fail ? `${fail} FAILED` : 'all ok');
