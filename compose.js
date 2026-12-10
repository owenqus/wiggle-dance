// Puts "before" (the raw wiggle) and "after" (the stage) into one shareable 9:16 video.
import { TOTAL_BEATS } from './choreo.js';
import { STYLES } from './music.js';
import { EDGES } from './edges.js';
import { clamp } from './util.js';

function pickMime() {
  if (!window.MediaRecorder) return '';
  for (const m of ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']) {
    if (MediaRecorder.isTypeSupported?.(m)) return m;
  }
  return '';
}

function pill(g, text, x, y, { bg = 'rgba(0,0,0,0.55)', fg = '#fff', size = 26, align = 'left' } = {}) {
  g.font = `bold ${size}px system-ui, -apple-system, "PingFang SC", sans-serif`;
  const w = g.measureText(text).width + size * 1.1, h = size * 1.7;
  const x0 = align === 'right' ? x - w : x;
  g.fillStyle = bg;
  g.beginPath();
  g.roundRect ? g.roundRect(x0, y, w, h, h / 2) : g.rect(x0, y, w, h);
  g.fill();
  g.fillStyle = fg;
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  g.fillText(text, x0 + size * 0.55, y + h / 2 + 1);
}

export class Composer {
  constructor(canvas, stage, music) {
    this.c = canvas;
    this.g = canvas.getContext('2d');
    this.stage = stage;
    this.music = music;
    this.token = 0;
  }

  stop() {
    this.token++;
    if (this.bus) this.music.stop(this.bus);
    this.bus = null;
    if (this.rec && this.rec.state !== 'inactive') {
      this.rec.onstop = null;
      try { this.rec.stop(); } catch (e) { /* ignore */ }
    }
    this.rec = null;
    this.before?.video?.pause();
  }

  play({ dance, style, layout, before, record }) {
    this.stop();
    const token = ++this.token;
    this.before = before;
    if (before.frames && !before.rel) {
      const t0 = before.frames[0]?.t || 0;
      before.rel = before.frames.map((f) => ({ t: f.t - t0, lm: f.lm }));
      before.dur = Math.max(1, before.rel[before.rel.length - 1]?.t || 1);
    }
    return new Promise((resolve) => {
      const ctx = this.music.ensure();
      let rec = null;
      const chunks = [];
      const mime = pickMime();
      if (record && mime && this.c.captureStream) {
        try {
          const tracks = [...this.c.captureStream(30).getVideoTracks()];
          if (this.music.dest) tracks.push(...this.music.dest.stream.getAudioTracks());
          rec = new MediaRecorder(new MediaStream(tracks), { mimeType: mime, videoBitsPerSecond: 6_000_000 });
        } catch (e) {
          console.warn('recorder unavailable', e);
          rec = null;
        }
      }
      this.rec = rec;
      this.stage.reset();
      const song = this.music.playSong(style, dance.seed);
      this.bus = song.bus;
      if (before.video) {
        before.video.currentTime = 0;
        before.video.play().catch(() => {});
      }
      if (rec) {
        rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
        rec.onstop = () => {
          const type = rec.mimeType || mime;
          resolve({ blob: new Blob(chunks, { type }), mime: type });
        };
        rec.start(250);
      }
      let last = performance.now();
      const endBeat = TOTAL_BEATS + 3.5;
      const frame = () => {
        if (token !== this.token) { resolve(null); return; }
        const now = performance.now();
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        const beat = (ctx.currentTime - song.t0) / song.beatDur;
        const b = Math.max(0, beat);
        this.stage.render(dance.pose(Math.min(b, TOTAL_BEATS - 0.001)), b, dt);
        this.draw(b, layout, before, style, dance);
        if (beat >= endBeat) {
          before.video?.pause();
          this.bus = null;
          if (rec && rec.state !== 'inactive') rec.stop();
          else resolve(null);
          return;
        }
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    });
  }

  drawBefore(before, x, y, w, h, seconds) {
    const g = this.g;
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    const v = before.video;
    if (v && v.readyState >= 2 && v.videoWidth) {
      const s = Math.max(w / v.videoWidth, h / v.videoHeight);
      const dw = v.videoWidth * s, dh = v.videoHeight * s;
      g.translate(x + w, y);
      g.scale(-1, 1);
      g.drawImage(v, (w - dw) / 2, (h - dh) / 2, dw, dh);
    } else if (before.rel?.length) {
      g.fillStyle = '#2b2b36';
      g.fillRect(x, y, w, h);
      const t = seconds % before.dur;
      let lo = 0, hi = before.rel.length - 1;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (before.rel[mid].t <= t) lo = mid; else hi = mid - 1; }
      const lm = before.rel[lo].lm;
      const P = (i) => [x + (1 - lm[i][0]) * w, y + lm[i][1] * h];
      g.strokeStyle = '#e8e8f0';
      g.lineWidth = Math.max(3, w * 0.018);
      g.lineCap = 'round';
      for (const [a, b] of EDGES) {
        const [x1, y1] = P(a), [x2, y2] = P(b);
        g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
      }
      const [hx, hy] = P(0);
      g.beginPath(); g.arc(hx, hy, w * 0.045, 0, Math.PI * 2); g.fillStyle = '#e8e8f0'; g.fill();
    } else {
      g.fillStyle = '#2b2b36';
      g.fillRect(x, y, w, h);
    }
    g.restore();
  }

  draw(beat, layout, before, style, dance) {
    const g = this.g, W = this.c.width, H = this.c.height;
    const S = STYLES[style];
    const seconds = beat * dance.beatDur;
    g.drawImage(this.stage.canvas, 0, 0, W, H);
    for (const fb of [4, 20, 36, 40]) {
      const d = beat - fb;
      if (d >= 0 && d < 0.35) {
        g.fillStyle = `rgba(255,255,255,${0.55 * (1 - d / 0.35)})`;
        g.fillRect(0, 0, W, H);
      }
    }
    if (layout === 'reveal' && beat < 4) {
      this.drawBefore(before, 0, 0, W, H, seconds);
      g.fillStyle = 'rgba(0,0,0,0.25)';
      g.fillRect(0, 0, W, H);
      g.textAlign = 'center';
      g.fillStyle = '#fff';
      g.font = 'bold 54px system-ui, -apple-system, "PingFang SC", sans-serif';
      g.fillText('我随便扭了 15 秒…', W / 2, H * 0.14);
      if (beat >= 2.5) {
        const k = clamp((beat - 2.5) / 0.3, 0, 1);
        g.font = `bold ${Math.round(80 + 90 * k)}px system-ui, -apple-system, "PingFang SC", sans-serif`;
        g.fillStyle = '#ffd166';
        g.fillText('变！', W / 2, H * 0.5);
      }
      pill(g, 'BEFORE · 原始乱扭', 24, 28);
    } else {
      const pw = Math.round(W * 0.28), ph = Math.round(pw * 16 / 9);
      const px = 22, py = H - ph - 110;
      g.save();
      g.shadowColor = 'rgba(0,0,0,0.6)';
      g.shadowBlur = 18;
      g.fillStyle = '#fff';
      g.beginPath();
      g.roundRect ? g.roundRect(px - 5, py - 5, pw + 10, ph + 10, 18) : g.rect(px - 5, py - 5, pw + 10, ph + 10);
      g.fill();
      g.restore();
      g.save();
      g.beginPath();
      g.roundRect ? g.roundRect(px, py, pw, ph, 14) : g.rect(px, py, pw, ph);
      g.clip();
      this.drawBefore(before, px, py, pw, ph, seconds);
      g.restore();
      pill(g, 'BEFORE', px + 8, py + 8, { size: 20 });
      pill(g, 'AFTER · 我的原创舞', 24, 28, { bg: 'rgba(255,77,109,0.85)' });
    }
    pill(g, `${S.name} · ${S.bpm} BPM`, W - 24, 28, { align: 'right', size: 22 });
    g.textAlign = 'right';
    g.textBaseline = 'alphabetic';
    g.font = 'bold 30px system-ui, -apple-system, "PingFang SC", sans-serif';
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.fillText('乱扭变大片', W - 26, H - 48);
    if (beat >= TOTAL_BEATS) {
      const a = clamp((beat - TOTAL_BEATS) / 0.8, 0, 1);
      g.fillStyle = `rgba(8,4,20,${0.72 * a})`;
      g.fillRect(0, 0, W, H);
      g.globalAlpha = a;
      g.textAlign = 'center';
      g.fillStyle = '#fff';
      g.font = 'bold 72px system-ui, -apple-system, "PingFang SC", sans-serif';
      g.fillText('我的原创舞', W / 2, H * 0.42);
      g.font = '30px system-ui, -apple-system, "PingFang SC", sans-serif';
      g.fillText(`${S.name} · ${S.bpm} BPM · 动作全部来自我`, W / 2, H * 0.42 + 64);
      g.fillStyle = '#ffd166';
      g.font = 'bold 34px system-ui, -apple-system, "PingFang SC", sans-serif';
      g.fillText('你也来扭一段 →', W / 2, H * 0.42 + 140);
      g.globalAlpha = 1;
    }
  }
}
