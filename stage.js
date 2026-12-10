// Cartoon dancer + concert stage, all drawn in the browser (three.js).
import * as THREE from 'three';
import { fk, NJ, sectionAt } from './choreo.js';
import { clamp, smooth, pulse, makeRng } from './util.js';

export const COSTUMES = {
  street: { name: '街头', skin: 0xf1c27d, top: 0xff4d6d, bottom: 0x2b2d42, shoe: 0xffffff, hair: 0x2a1a12, acc: 'cap', accColor: 0xffd166 },
  disco: { name: '闪耀迪斯科', skin: 0xc68642, top: 0xffcf33, bottom: 0xffcf33, shoe: 0xffffff, hair: 0x24140c, acc: 'afro', accColor: 0x24140c, shiny: true },
  robot: { name: '机器人', skin: 0xc9d3e3, top: 0x4cc9f0, bottom: 0x3a86ff, shoe: 0x222233, hair: 0x222233, acc: 'visor', accColor: 0x00f5ff },
};
const PALETTES = {
  hiphop: [0xff3d7f, 0x7b2cff, 0xffd166],
  pop: [0x00d2ff, 0xff4fd8, 0xfff35c],
  disco: [0xffcf33, 0xff4d00, 0xb517ff],
};

const GRAD = (() => {
  const t = new THREE.DataTexture(new Uint8Array([90, 170, 255]), 3, 1, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
})();
const toon = (c = 0xffffff) => new THREE.MeshToonMaterial({ color: c, gradientMap: GRAD });
const OUTLINE = new THREE.MeshBasicMaterial({ color: 0x0b0614, side: THREE.BackSide });
const UP = new THREE.Vector3(0, 1, 0);
const _d = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _v = new THREE.Vector3();
const _m = new THREE.Matrix4();

function placeLimb(mesh, a, b) {
  _d.subVectors(b, a);
  const len = _d.length() || 1e-4;
  mesh.position.addVectors(a, b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(UP, _d.divideScalar(len));
  mesh.scale.set(1, len, 1);
}

class Character {
  constructor() {
    this.g = new THREE.Group();
    const m = (this.m = {
      skin: toon(), top: toon(), bottom: toon(), shoe: toon(), hair: toon(), acc: toon(),
      dark: new THREE.MeshBasicMaterial({ color: 0x14101c }),
      white: new THREE.MeshBasicMaterial({ color: 0xffffff }),
      glow: new THREE.MeshBasicMaterial({ color: 0x00f5ff }),
      mouth: new THREE.MeshBasicMaterial({ color: 0x5a1020 }),
    });
    const SPH = new THREE.SphereGeometry(1, 24, 16);
    const withOutline = (me, s) => {
      const o = new THREE.Mesh(me.geometry, OUTLINE);
      if (Array.isArray(s)) o.scale.set(...s); else o.scale.setScalar(s);
      me.add(o);
      return me;
    };
    const mk = (geo, mat, ol, parent = this.g) => {
      const me = new THREE.Mesh(geo, mat);
      if (ol) withOutline(me, ol);
      parent.add(me);
      return me;
    };
    const limb = (ra, rb, mat) => mk(new THREE.CylinderGeometry(rb, ra, 1, 16), mat, [1.16, 1, 1.16]);
    const ball = (r, mat) => { const me = mk(SPH, mat, 1.1); me.scale.setScalar(r); return me; };

    this.torso = mk(SPH, m.top, 1.05);
    this.hips = mk(SPH, m.bottom, 1.05);
    this.neck = limb(0.1, 0.1, m.skin);
    const side = () => ({
      sh: ball(0.13, m.top), ua: limb(0.12, 0.1, m.top), el: ball(0.09, m.skin), fa: limb(0.09, 0.075, m.skin), hand: ball(0.115, m.skin),
      th: limb(0.16, 0.13, m.bottom), kn: ball(0.13, m.bottom), sn: limb(0.13, 0.1, m.bottom), shoe: mk(SPH, m.shoe, 1.1),
    });
    this.L = side();
    this.R = side();

    const h = (this.head = new THREE.Group());
    this.g.add(h);
    const skull = mk(SPH, m.skin, 1.06, h);
    skull.scale.setScalar(0.36);
    this.eyes = new THREE.Group();
    h.add(this.eyes);
    for (const s of [-1, 1]) {
      const e = mk(SPH, m.dark, 0, this.eyes);
      e.scale.setScalar(0.055); e.position.set(s * 0.13, 0.04, 0.32);
      const hl = mk(SPH, m.white, 0, this.eyes);
      hl.scale.setScalar(0.018); hl.position.set(s * 0.13 + 0.02, 0.065, 0.37);
    }
    const mouth = mk(new THREE.TorusGeometry(0.08, 0.016, 8, 20, Math.PI), m.mouth, 0, h);
    mouth.rotation.z = Math.PI; mouth.position.set(0, -0.11, 0.335);
    this.hair = mk(new THREE.SphereGeometry(0.375, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.42), m.hair, 1.04, h);
    this.hair.rotation.x = -0.35;

    this.capG = new THREE.Group(); h.add(this.capG);
    const crown = mk(new THREE.SphereGeometry(0.39, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.4), m.acc, 1.04, this.capG);
    crown.rotation.x = -0.2;
    const brim = mk(new THREE.CylinderGeometry(0.32, 0.32, 0.035, 24), m.acc, 1.06, this.capG);
    brim.position.set(0, 0.2, 0.3); brim.scale.set(1, 1, 1.15); brim.rotation.x = 0.25;

    this.afroG = new THREE.Group(); h.add(this.afroG);
    const afro = mk(SPH, m.hair, 1.05, this.afroG);
    afro.scale.setScalar(0.5); afro.position.set(0, 0.26, -0.24);
    for (const s of [-1, 1]) {
      const lens = mk(new THREE.CylinderGeometry(0.11, 0.11, 0.03, 20), m.dark, 0, this.afroG);
      lens.rotation.x = Math.PI / 2; lens.position.set(s * 0.13, 0.05, 0.345);
    }
    const bridge = mk(new THREE.BoxGeometry(0.1, 0.025, 0.02), m.dark, 0, this.afroG);
    bridge.position.set(0, 0.07, 0.35);

    this.robotG = new THREE.Group(); h.add(this.robotG);
    const visor = mk(new THREE.BoxGeometry(0.62, 0.15, 0.1), m.glow, 0, this.robotG);
    visor.position.set(0, 0.05, 0.31);
    const stick = mk(new THREE.CylinderGeometry(0.015, 0.015, 0.25, 8), m.dark, 0, this.robotG);
    stick.position.set(0, 0.45, 0);
    const bulb = mk(SPH, m.glow, 0, this.robotG);
    bulb.scale.setScalar(0.05); bulb.position.set(0, 0.58, 0);

    this.P = Array.from({ length: NJ }, () => new THREE.Vector3());
  }

  setCostume(id) {
    const c = COSTUMES[id] || COSTUMES.street;
    this.m.skin.color.setHex(c.skin);
    this.m.top.color.setHex(c.top);
    this.m.top.emissive.setHex(c.shiny ? 0x4a3000 : 0x000000);
    this.m.bottom.color.setHex(c.bottom);
    this.m.bottom.emissive.setHex(c.shiny ? 0x4a3000 : 0x000000);
    this.m.shoe.color.setHex(c.shoe);
    this.m.hair.color.setHex(c.hair);
    this.m.acc.color.setHex(c.accColor);
    this.m.glow.color.setHex(c.accColor);
    this.capG.visible = c.acc === 'cap';
    this.afroG.visible = c.acc === 'afro';
    this.robotG.visible = c.acc === 'visor';
    this.hair.visible = c.acc !== 'visor';
    this.eyes.visible = c.acc !== 'visor';
  }

  update(J) {
    const p = this.P;
    for (let i = 0; i < NJ; i++) p[i].set(J[i * 3], J[i * 3 + 1], J[i * 3 + 2]);
    // torso
    _y.subVectors(p[1], p[0]).normalize();
    _x.subVectors(p[7], p[4]);
    _x.addScaledVector(_y, -_x.dot(_y)).normalize();
    _z.crossVectors(_x, _y);
    _m.makeBasis(_x, _y, _z);
    this.torso.quaternion.setFromRotationMatrix(_m);
    this.torso.position.lerpVectors(p[0], p[1], 0.55);
    this.torso.scale.set(0.42, 0.6, 0.3);
    _x.subVectors(p[14], p[10]);
    _x.addScaledVector(_y, -_x.dot(_y)).normalize();
    _z.crossVectors(_x, _y);
    _m.makeBasis(_x, _y, _z);
    this.hips.quaternion.setFromRotationMatrix(_m);
    this.hips.position.copy(p[0]).addScaledVector(_y, 0.02);
    this.hips.scale.set(0.38, 0.26, 0.28);
    // neck + head
    _v.lerpVectors(p[1], p[2], 0.55);
    placeLimb(this.neck, p[1], _v);
    _y.subVectors(p[2], p[1]).normalize();
    _z.subVectors(p[3], p[2]);
    _z.addScaledVector(_y, -_z.dot(_y)).normalize();
    _x.crossVectors(_y, _z);
    _m.makeBasis(_x, _y, _z);
    this.head.quaternion.setFromRotationMatrix(_m);
    this.head.position.copy(p[2]).addScaledVector(_y, 0.12);
    // limbs
    for (const [s, sh, el, wr, hip, kn, an, toe] of [[this.L, 4, 5, 6, 10, 11, 12, 13], [this.R, 7, 8, 9, 14, 15, 16, 17]]) {
      s.sh.position.copy(p[sh]);
      placeLimb(s.ua, p[sh], p[el]);
      s.el.position.copy(p[el]);
      placeLimb(s.fa, p[el], p[wr]);
      _d.subVectors(p[wr], p[el]).normalize();
      s.hand.position.copy(p[wr]).addScaledVector(_d, 0.07);
      placeLimb(s.th, p[hip], p[kn]);
      s.kn.position.copy(p[kn]);
      placeLimb(s.sn, p[kn], p[an]);
      _d.subVectors(p[toe], p[an]);
      const fl = _d.length() || 1e-4;
      s.shoe.position.lerpVectors(p[an], p[toe], 0.45);
      s.shoe.position.y += 0.02;
      s.shoe.quaternion.setFromUnitVectors(UP, _d.divideScalar(fl));
      s.shoe.scale.set(0.14, fl * 0.65 + 0.05, 0.11);
    }
  }
}

const WALL_VS = `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`;
const WALL_FS = `
varying vec2 vUv; uniform float uTime; uniform float uPulse; uniform vec3 uC1; uniform vec3 uC2;
void main(){
  vec2 uv=vUv; float bars=28.0; float i=floor(uv.x*bars); float fx=fract(uv.x*bars);
  float h=0.16+0.5*abs(sin(i*1.37+uTime*2.3)*sin(i*0.51-uTime*1.1))*(0.55+0.7*uPulse);
  float seg=step(0.28,fract(uv.y*36.0));
  float on=step(uv.y,h)*step(0.18,fx)*step(fx,0.82)*seg;
  vec3 col=mix(uC2,uC1,clamp(uv.y/max(h,0.01),0.0,1.0));
  vec3 bg=mix(vec3(0.02,0.0,0.05), uC2*0.22, uv.y);
  vec2 c=(uv-vec2(0.5,0.6))*vec2(1.8,1.0); float r=length(c);
  float ring=smoothstep(0.018,0.0,abs(r-0.3-0.04*uPulse));
  gl_FragColor=vec4(bg+col*on*(0.7+0.5*uPulse)+uC1*ring*(0.5+uPulse),1.0);
  #include <colorspace_fragment>
}`;

export class Stage {
  constructor(w = 720, h = 1280) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = w; this.canvas.height = h;
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' }));
    r.setPixelRatio(1);
    r.setSize(w, h, false);
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x07040f);
    this.scene.fog = new THREE.Fog(0x07040f, 16, 32);
    this.camera = new THREE.PerspectiveCamera(40, w / h, 0.1, 100);
    this.joints = new Float32Array(NJ * 3);
    this.buildEnv();
    this.char = new Character();
    this.scene.add(this.char.g);
    this.time = 0;
    this.lastBeat = -1;
    this.setStyle('pop');
    this.setCostume('street');
  }

  buildEnv() {
    const s = this.scene;
    s.add(new THREE.HemisphereLight(0xcfd8ff, 0x2a1a40, 1.5));
    const key = new THREE.DirectionalLight(0xffffff, 1.7);
    key.position.set(2, 6, 8);
    s.add(key);
    this.pl1 = new THREE.PointLight(0xff00ff, 20, 14);
    this.pl1.position.set(-3.5, 3, 2);
    this.pl2 = new THREE.PointLight(0x00ffff, 20, 14);
    this.pl2.position.set(3.5, 3, 2);
    s.add(this.pl1, this.pl2);

    const base = new THREE.Mesh(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x0a0614 }));
    s.add(base);
    const n = 11;
    const geo = new THREE.PlaneGeometry(0.88, 0.88).rotateX(-Math.PI / 2);
    this.tiles = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: 0xffffff }), n * n);
    const mtx = new THREE.Matrix4();
    const dark = new THREE.Color(0x1a1030);
    let k = 0;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      mtx.makeTranslation((i - 5) * 0.95, 0.003, (j - 5) * 0.95 - 0.5);
      this.tiles.setMatrixAt(k, mtx);
      this.tiles.setColorAt(k, dark);
      k++;
    }
    s.add(this.tiles);

    this.wallMat = new THREE.ShaderMaterial({
      vertexShader: WALL_VS, fragmentShader: WALL_FS, fog: false,
      uniforms: { uTime: { value: 0 }, uPulse: { value: 0 }, uC1: { value: new THREE.Color() }, uC2: { value: new THREE.Color() } },
    });
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(18, 10), this.wallMat);
    wall.position.set(0, 5, -6);
    s.add(wall);

    this.cones = [];
    const cg = new THREE.ConeGeometry(1.4, 10, 24, 1, true).translate(0, -5, 0);
    for (const x of [-4.5, -1.5, 1.5, 4.5]) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
      const c = new THREE.Mesh(cg, mat);
      c.position.set(x, 9, -2);
      s.add(c);
      this.cones.push(c);
    }

    const N = 600;
    this.cPos = new Float32Array(N * 3).fill(-50);
    this.cVel = new Float32Array(N * 3);
    const col = new Float32Array(N * 3);
    const rng = makeRng(42);
    const tmp = new THREE.Color();
    const conf = [0xff4d6d, 0xffd166, 0x06d6a0, 0x4cc9f0, 0xffffff, 0xb517ff];
    for (let i = 0; i < N; i++) {
      tmp.setHex(conf[i % conf.length]);
      col[i * 3] = tmp.r; col[i * 3 + 1] = tmp.g; col[i * 3 + 2] = tmp.b;
    }
    this.rng = rng;
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(this.cPos, 3));
    pg.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.confetti = new THREE.Points(pg, new THREE.PointsMaterial({ size: 0.13, vertexColors: true, fog: false }));
    this.confetti.frustumCulled = false;
    s.add(this.confetti);

    const sc = document.createElement('canvas');
    sc.width = sc.height = 128;
    const g = sc.getContext('2d');
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(0,0,0,0.7)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(2, 1.1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false }));
    this.shadow.position.y = 0.01;
    s.add(this.shadow);
  }

  setStyle(id) {
    this.palette = (PALETTES[id] || PALETTES.pop).map((h) => new THREE.Color(h));
    this.wallMat.uniforms.uC1.value.copy(this.palette[0]);
    this.wallMat.uniforms.uC2.value.copy(this.palette[1]);
    this.cones.forEach((c, i) => c.material.color.copy(this.palette[i % 3]));
    this.pl1.color.copy(this.palette[0]);
    this.pl2.color.copy(this.palette[1]);
  }

  setCostume(id) {
    this.char.setCostume(id);
  }

  reset() {
    this.cPos.fill(-50);
    this.confetti.geometry.attributes.position.needsUpdate = true;
    this.lastBeat = -1;
    this.lastTileBeat = -999;
  }

  burst(count) {
    const r = this.rng;
    for (let i = 0; i < this.cPos.length / 3 && count > 0; i++) {
      if (this.cPos[i * 3 + 1] > -1) continue;
      this.cPos[i * 3] = (r() - 0.5) * 7;
      this.cPos[i * 3 + 1] = 6 + r() * 4;
      this.cPos[i * 3 + 2] = (r() - 0.5) * 4;
      this.cVel[i * 3] = (r() - 0.5) * 1.5;
      this.cVel[i * 3 + 1] = -0.5 - r() * 1.5;
      this.cVel[i * 3 + 2] = (r() - 0.5) * 0.8;
      count--;
    }
  }

  updateTiles(beat) {
    const bi = Math.floor(beat);
    if (bi === this.lastTileBeat) return;
    this.lastTileBeat = bi;
    const sec = sectionAt(beat);
    const dark = new THREE.Color(0x1a1030);
    const c = new THREE.Color();
    let k = 0;
    for (let i = 0; i < 11; i++) for (let j = 0; j < 11; j++) {
      let lit = false;
      if (sec === 'intro') lit = false;
      else if (sec === 'B' || sec === 'B2' || sec === 'fin') lit = Math.round(Math.hypot(i - 5, j - 5)) % 4 === bi % 4;
      else lit = (i + j + bi) % 2 === 0;
      if (lit) c.copy(this.palette[(bi + i) % 3]).multiplyScalar(0.8);
      else c.copy(dark);
      this.tiles.setColorAt(k++, c);
    }
    this.tiles.instanceColor.needsUpdate = true;
  }

  cameraAt(beat, rootX) {
    const sec = sectionAt(beat);
    const L = (a, b, u) => a + (b - a) * u;
    // character is ~4.5 units tall with arms up; keep the whole body in frame
    let pos = [0, 2.3, 12.5], tgt = [0, 2.2, 0], fov = 40;
    if (sec === 'intro') {
      const u = smooth(clamp(beat / 4, 0, 1));
      pos = [0, L(2.8, 2.4, u), L(18, 13, u)];
    } else if (sec === 'A') {
      const u = (beat - 4) / 8;
      pos = [L(0, 1.6, u), 2.4, L(13, 12, u)];
    } else if (sec === 'A2') {
      const u = (beat - 12) / 8, a = L(-0.65, -0.35, u);
      pos = [Math.sin(a) * 11.5, 3.0, Math.cos(a) * 11.5];
    } else if (sec === 'B') {
      const u = (beat - 20) / 8;
      pos = [L(0.9, -0.6, u), 1.1, L(10, 9.4, u)];
      tgt = [0, 2.4, 0];
      fov = 44;
    } else if (sec === 'B2') {
      const u = (beat - 28) / 8, a = L(0.6, -0.6, u);
      pos = [Math.sin(a) * 12, L(3.4, 2.4, u), Math.cos(a) * 12];
    } else if (sec === 'fin') {
      const u = (beat - 36) / 4, sh = pulse(beat) * 0.08;
      pos = [Math.sin(beat * 40) * sh, 2.4 + Math.cos(beat * 37) * sh, L(13.5, 12, u)];
    } else {
      const u = smooth(clamp((beat - 40) / 4, 0, 1));
      pos = [0, L(2.4, 2.7, u), L(12, 10.5, u)];
      tgt = [0, L(2.2, 2.5, u), 0];
    }
    const downbeat = beat >= 4 && beat < 40 && beat % 4 < 1;
    fov -= (downbeat ? 2.5 : 0.8) * pulse(beat);
    this.camera.position.set(pos[0] + rootX * 0.3, pos[1], pos[2]);
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(tgt[0] + rootX * 0.5, tgt[1], tgt[2]);
  }

  render(pose, beat, dt) {
    this.time += dt;
    const p = beat >= 0 ? pulse(beat) : 0;
    if (pose.joints) this.joints.set(pose.joints); else fk(pose.dirs, pose.rootX, this.joints, true);
    this.char.update(this.joints);
    this.shadow.position.x = this.joints[0];
    this.updateTiles(beat);
    this.wallMat.uniforms.uTime.value = this.time;
    this.wallMat.uniforms.uPulse.value = beat < 4 ? p * 0.3 : p;
    this.cones.forEach((c, i) => {
      c.rotation.z = Math.sin(this.time * 0.8 + i * 1.7) * 0.5;
      c.rotation.x = 0.25 + Math.sin(this.time * 0.6 + i * 2) * 0.2;
      c.material.opacity = 0.07 + 0.08 * p;
    });
    this.pl1.intensity = 14 + 26 * p;
    this.pl2.intensity = 14 + 26 * (beat >= 0 ? pulse(beat + 0.5) : 0);
    if (this.lastBeat < 36 && beat >= 36) this.burst(250);
    if (this.lastBeat < 40 && beat >= 40) this.burst(350);
    this.lastBeat = beat;
    const P = this.cPos, V = this.cVel;
    for (let i = 0; i < P.length / 3; i++) {
      if (P[i * 3 + 1] < -1) continue;
      P[i * 3] += (V[i * 3] + Math.sin(this.time * 3 + i) * 0.4) * dt;
      P[i * 3 + 1] += V[i * 3 + 1] * dt;
      P[i * 3 + 2] += V[i * 3 + 2] * dt;
      if (P[i * 3 + 1] < 0) P[i * 3 + 1] = -50;
    }
    this.confetti.geometry.attributes.position.needsUpdate = true;
    this.cameraAt(beat, pose.rootX);
    this.renderer.render(this.scene, this.camera);
  }
}
