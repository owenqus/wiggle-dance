import { framesToSource, makeCells } from '../choreo.js';
import { makeScriptedRecording, SCRIPTS, makeFakeRecording } from '../fake.js';
import { recognize } from '../moves.js';
for (const name of Object.keys(SCRIPTS)) {
  const src = framesToSource(makeScriptedRecording(name));
  const cells = makeCells(src, 60 / 118);
  const r = recognize(src, cells);
  console.log(name.padEnd(6), '|', r.text, '|', cells.map((c) => c.move.type[0] + c.move.score).join(' '));
}
const src = framesToSource(makeFakeRecording(12345));
console.log('random |', recognize(src, makeCells(src, 60 / 118)).text);
