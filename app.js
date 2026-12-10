import { Music, STYLES } from './music.js';
import { buildDance } from './choreo.js';
import { Stage, COSTUMES } from './stage.js';
import { Composer } from './compose.js';
import { makeFakeRecording } from './fake.js';
import { sleep } from './util.js';

const $ = (s) => document.querySelector(s);
const state = { style: 'pop', costume: 'street', layout: 'pip', frames: null, beforeUrl: null, dance: null, result: null };
const LAYOUTS = { pip: '对比小窗', reveal: '先乱扭再揭晓' };
const music = new Music();
let stage = null, composer = null, cam = null;

function show(id) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('on', s.id === id));
}

function chips(el, options, key, onChange) {
  el.innerHTML = '';
  for (const [id, label] of options) {
    const b = document.createElement('button');
    b.className = 'chip' + (state[key] === id ? ' on' : '');
    b.textContent = label;
    b.onclick = () => {
      state[key] = id;
      renderChips();
      onChange?.(id);
    };
    el.appendChild(b);
  }
}
function renderChips() {
  chips($('[data-key=style]'), Object.entries(STYLES).map(([k, v]) => [k, `${v.name}`]), 'style');
  chips($('[data-key=costume]'), Object.entries(COSTUMES).map(([k, v]) => [k, v.name]), 'costume');
  chips($('[data-key=layout]'), Object.entries(LAYOUTS), 'layout');
  chips($('[data-key=costume2]'), Object.entries(COSTUMES).map(([k, v]) => [k, '换装：' + v.name]), 'costume', () => playResult());
}
renderChips();

const setStatus = (text, ok = false) => {
  const s = $('#camStatus');
  s.textContent = text;
  s.classList.toggle('ok', ok);
};

$('#btnStart').onclick = async () => {
  music.unlock();
  show('cam');
  $('#btnRecord').disabled = true;
  setStatus('正在打开摄像头…');
  try {
    const pose = await import('./pose.js');
    cam = cam || new pose.CameraSession($('#camVideo'), $('#camOverlay'));
    await cam.open();
    setStatus('正在加载动作识别（第一次约 10 秒）…');
    await cam.load();
    cam.startPreview(({ seen, full }) => {
      if (cam.recording) return;
      if (!seen) setStatus('没看到人，站到镜头前');
      else if (!full) setStatus('再退后一点，让全身入镜');
      else setStatus('很好！全身都在镜头里 ✓', true);
    });
    $('#btnRecord').disabled = false;
  } catch (e) {
    console.error(e);
    setStatus('打不开摄像头，请允许权限，或先看演示');
  }
};

$('#btnCamBack').onclick = () => {
  cam?.close();
  cam = null;
  show('home');
};

$('#btnRecord').onclick = async () => {
  const btn = $('#btnRecord');
  btn.disabled = true;
  music.unlock();
  const loop = music.playLoop(state.style, 22);
  const cd = $('#countdown');
  for (let c = 5; c >= 1; c--) {
    cd.textContent = c;
    music.beep(c === 1 ? 1320 : 880);
    await sleep(1000);
  }
  cd.textContent = '扭！';
  setTimeout(() => { cd.textContent = ''; }, 700);
  setStatus('随便扭！越乱越好 🔴', true);
  const bar = $('#recBar');
  bar.classList.add('on');
  const rec = await cam.record(15, (p) => { bar.firstElementChild.style.width = `${p * 100}%`; });
  bar.classList.remove('on');
  music.stop(loop);
  cam.close();
  cam = null;
  btn.disabled = false;
  if (state.beforeUrl) URL.revokeObjectURL(state.beforeUrl);
  state.beforeUrl = rec.blob ? URL.createObjectURL(rec.blob) : null;
  state.frames = rec.frames;
  if (rec.frames.length < 30) {
    show('cam');
    setStatus('没认出动作，请让全身入镜再试一次');
    $('#btnStart').click();
    return;
  }
  processDance();
};

$('#btnDemo').onclick = () => {
  music.unlock();
  if (state.beforeUrl) URL.revokeObjectURL(state.beforeUrl);
  state.beforeUrl = null;
  state.frames = makeFakeRecording(Math.floor(Math.random() * 1e6), 15);
  processDance();
};

async function processDance() {
  show('proc');
  const ul = $('#procSteps');
  ul.innerHTML = '';
  const S = STYLES[state.style];
  let dance;
  try {
    dance = buildDance(state.frames, S.bpm, makeFakeRecording(Math.floor(Math.random() * 1e6), 15));
  } catch (e) {
    console.error(e);
    show('home');
    alert('没识别到足够的动作，再试一次吧');
    return;
  }
  state.dance = dance;
  const steps = [
    `识别到 ${dance.frameCount} 帧动作`,
    '去掉抖动，动作放大',
    `按 ${S.bpm} BPM 对齐节拍`,
    '挑出最好的 8 个动作',
    '重复 + 镜像，排成完整舞段',
    '用你的动作生成专属旋律',
    '布置舞台和灯光',
  ];
  for (const s of steps) {
    const li = document.createElement('li');
    li.textContent = s;
    ul.appendChild(li);
    await sleep(380);
  }
  await sleep(300);
  playResult();
}

async function playResult() {
  show('result');
  if (!stage) {
    stage = new Stage(720, 1280);
    composer = new Composer($('#outCanvas'), stage, music);
  }
  stage.setStyle(state.style);
  stage.setCostume(state.costume);
  const notes = [];
  if (state.dance.spiced) notes.push('你这段动作有点少，AI 帮你加了几个动作。扭得越大效果越好！');
  if (state.dance.legsBad) notes.push('没拍到腿，腿部动作是 AI 补的。下次退后一点让全身入镜。');
  $('#resNote').textContent = notes.join(' ');
  const save = $('#btnSave');
  save.disabled = true;
  save.textContent = '正在生成视频…（看完就好）';
  let before;
  if (state.beforeUrl) {
    const v = $('#beforeVideo');
    if (v.src !== state.beforeUrl) v.src = state.beforeUrl;
    before = { video: v };
  } else {
    before = state.demoBefore && state.demoBefore.frames === state.frames ? state.demoBefore : { frames: state.frames };
    state.demoBefore = before;
  }
  const run = (state.run = (state.run || 0) + 1);
  const res = await composer.play({ dance: state.dance, style: state.style, layout: state.layout, before, record: true });
  if (run !== state.run) return; // replaced by a newer playback
  if (!res) {
    save.textContent = '这个浏览器不支持保存视频';
    return;
  }
  state.result = res;
  save.disabled = false;
  save.textContent = '⬇ 保存视频';
}

$('#btnSave').onclick = async () => {
  const r = state.result;
  if (!r) return;
  const ext = r.mime.includes('mp4') ? 'mp4' : 'webm';
  const file = new File([r.blob], `my-dance.${ext}`, { type: r.mime });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: '我的原创舞' });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(r.blob);
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
};

$('#btnReplay').onclick = () => { music.unlock(); playResult(); };
$('#btnAgain').onclick = () => { composer?.stop(); show('home'); $('#btnStart').click(); };
$('#btnHome').onclick = () => { composer?.stop(); show('home'); };

window.__wiggle = { state, music, get stage() { return stage; }, get composer() { return composer; } };
