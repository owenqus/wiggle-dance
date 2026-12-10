// Camera + MediaPipe pose tracking. Everything runs on the device; nothing is uploaded.
const VER = '1.3.0';
const BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VER}`;
const MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/latest/pose_landmarker_full.task';

let lib = null;
let landmarker = null;

async function getLandmarker() {
  if (landmarker) return landmarker;
  lib = lib || (await import(`${BASE}/vision_bundle.mjs`));
  const files = await lib.FilesetResolver.forVisionTasks(`${BASE}/wasm`);
  const opts = (delegate) => ({
    baseOptions: { modelAssetPath: MODEL, delegate },
    runningMode: 'VIDEO',
    numPoses: 1,
    minPoseDetectionConfidence: 0.5,
    minTrackingConfidence: 0.5,
  });
  try {
    landmarker = await lib.PoseLandmarker.createFromOptions(files, opts('GPU'));
  } catch (e) {
    console.warn('GPU pose failed, using CPU', e);
    landmarker = await lib.PoseLandmarker.createFromOptions(files, opts('CPU'));
  }
  return landmarker;
}

import { EDGES } from './edges.js';

function pickMime() {
  const list = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  if (!window.MediaRecorder) return '';
  for (const m of list) if (MediaRecorder.isTypeSupported?.(m)) return m;
  return '';
}

export class CameraSession {
  constructor(video, overlay) {
    this.video = video;
    this.overlay = overlay;
    this.stream = null;
    this.running = false;
    this.recording = false;
    this.frames = [];
    this.lastVideoTime = -1;
    this.lastTs = 0;
  }

  async open() {
    if (this.stream) return;
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: 'user', width: { ideal: 720 }, height: { ideal: 1280 }, frameRate: { ideal: 30 } },
    });
    this.video.srcObject = this.stream;
    this.video.muted = true;
    this.video.playsInline = true;
    await this.video.play();
  }

  async load() {
    this.lm = await getLandmarker();
  }

  startPreview(onStatus) {
    this.onStatus = onStatus;
    if (this.running) return;
    this.running = true;
    const loop = () => {
      if (!this.running) return;
      this.step();
      this.raf = requestAnimationFrame(loop);
    };
    loop();
  }

  step() {
    const v = this.video;
    if (!this.lm || v.readyState < 2 || v.currentTime === this.lastVideoTime) return;
    this.lastVideoTime = v.currentTime;
    let ts = performance.now();
    if (ts <= this.lastTs) ts = this.lastTs + 1;
    this.lastTs = ts;
    let res;
    try {
      res = this.lm.detectForVideo(v, ts);
    } catch (e) {
      console.warn(e);
      return;
    }
    const lm = res?.landmarks?.[0];
    const wl = res?.worldLandmarks?.[0];
    let frame = null;
    if (lm && wl) {
      frame = {
        t: ts / 1000,
        lm: lm.map((p) => [p.x, p.y, p.z, p.visibility ?? 1]),
        wl: wl.map((p) => [p.x, p.y, p.z]),
      };
    }
    res?.close?.();
    this.draw(frame);
    if (this.recording && frame) this.frames.push(frame);
    const full = !!frame && frame.lm[0][3] > 0.5 && frame.lm[27][3] > 0.5 && frame.lm[28][3] > 0.5;
    this.onStatus?.({ seen: !!frame, full });
  }

  draw(frame) {
    const c = this.overlay;
    const w = c.clientWidth, h = c.clientHeight;
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const g = c.getContext('2d');
    g.clearRect(0, 0, w, h);
    if (!frame) return;
    const vw = this.video.videoWidth || 1, vh = this.video.videoHeight || 1;
    const s = Math.max(w / vw, h / vh);
    const ox = (w - vw * s) / 2, oy = (h - vh * s) / 2;
    const P = (i) => [ox + frame.lm[i][0] * vw * s, oy + frame.lm[i][1] * vh * s];
    g.lineWidth = 6;
    g.lineCap = 'round';
    g.strokeStyle = 'rgba(255,214,102,0.9)';
    for (const [a, b] of EDGES) {
      if (frame.lm[a][3] < 0.4 || frame.lm[b][3] < 0.4) continue;
      const [x1, y1] = P(a), [x2, y2] = P(b);
      g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
    }
    g.fillStyle = '#ff4d6d';
    for (const i of [0, 15, 16, 27, 28]) {
      if (frame.lm[i][3] < 0.4) continue;
      const [x, y] = P(i);
      g.beginPath(); g.arc(x, y, 8, 0, Math.PI * 2); g.fill();
    }
  }

  // Records `seconds` of pose frames plus the raw camera clip (kept on the phone only).
  record(seconds, onProgress) {
    return new Promise((resolve) => {
      this.frames = [];
      this.recording = true;
      let rec = null, chunks = [], mime = pickMime();
      try {
        rec = new MediaRecorder(this.stream, mime ? { mimeType: mime } : {});
        rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
        rec.start(250);
      } catch (e) {
        console.warn('camera clip not recorded', e);
        rec = null;
      }
      const t0 = performance.now();
      const tick = setInterval(() => {
        const p = (performance.now() - t0) / (seconds * 1000);
        onProgress?.(Math.min(1, p));
        if (p < 1) return;
        clearInterval(tick);
        this.recording = false;
        const frames = this.frames;
        if (!rec) { resolve({ frames, blob: null, mime: '' }); return; }
        rec.onstop = () => {
          const type = rec.mimeType || mime || 'video/webm';
          resolve({ frames, blob: chunks.length ? new Blob(chunks, { type }) : null, mime: type });
        };
        rec.stop();
      }, 50);
    });
  }

  close() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
  }
}
