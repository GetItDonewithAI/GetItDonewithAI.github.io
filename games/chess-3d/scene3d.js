// scene3d.js - the 3D board: renderer, both theme environments, pieces, highlights,
// animations, camera views and tap picking. No chess rules here; main.js asks the engine.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import * as TX from './textures.js';
import { Builder, buildPieceObject, setHaloTexture, loadQueenModels } from './pieces3d.js';

const FILES = 'abcdefgh';
export function sqToXZ(name) {
  return [FILES.indexOf(name[0]) - 3.5, 3.5 - (+name[1] - 1)];
}
function xzToSq(x, z) {
  const f = Math.floor(x + 4), r = Math.floor(4 - z);
  return f < 0 || f > 7 || r < 0 || r > 7 ? null : FILES[f] + (r + 1);
}
const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOut = t => 1 - Math.pow(1 - t, 3);
const wrapAngle = a => Math.atan2(Math.sin(a), Math.cos(a));
const IDLE_FPS = 24;

const HL_COLORS = {
  classic: { sel: 0xffd24a, last: 0xffe07a, hint: 0x5cd65c, cpu: 0x3fa6ff, dot: 0xffd060, cursor: 0x3fa6ff, lastOp: 0.3 },
  lake:    { sel: 0xfff59a, last: 0xffffff, hint: 0xffe23a, cpu: 0xff8a1f, dot: 0xf2ffff, cursor: 0xff8a1f, lastOp: 0.22 }
};

export class Board3D {
  constructor(container) {
    this.container = container;
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    r.setSize(window.innerWidth, window.innerHeight);
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    container.appendChild(r.domElement);
    TX.setAnisotropy(Math.min(4, r.capabilities.getMaxAnisotropy()));
    setHaloTexture(TX.softDot());

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.1, 220);
    this.camera.position.set(0, 9, 8);
    this.pmrem = new THREE.PMREMGenerator(r);

    const c = this.controls = new OrbitControls(this.camera, r.domElement);
    c.enablePan = false;
    c.enableDamping = true;
    c.dampingFactor = 0.12;
    c.rotateSpeed = 0.7;
    c.minPolarAngle = 0;
    c.maxPolarAngle = 1.36;          // never below the board
    c.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN }; // pan disabled => pinch zoom only
    c.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: null };
    c.addEventListener('change', () => this.requestRender());
    c.addEventListener('start', () => { this._interacting = true; this.requestRender(); });
    c.addEventListener('end', () => { this._interacting = false; this.requestRender(); });

    this.sun = new THREE.DirectionalLight(0xffffff, 2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    const sc = this.sun.shadow.camera;
    sc.left = -6.5; sc.right = 6.5; sc.top = 6.5; sc.bottom = -6.5; sc.near = 1; sc.far = 40;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.02;
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 0.6);
    this.scene.add(this.sun, this.sun.target, this.hemi);

    this.envRoot = new THREE.Group();
    this.piecesRoot = new THREE.Group();
    this.fxRoot = new THREE.Group();
    this.scene.add(this.envRoot, this.piecesRoot, this.fxRoot);

    this.pieces = new Map();   // square -> piece object
    this._leaving = [];        // captured pieces still animating out
    this.anims = [];
    this.gen = 0;
    this.theme = null;
    this.reduced = false;
    this.h = {};
    this.view = 'player';
    this.side = 'w';
    this.camTween = null;
    this._raf = 0;
    this._dirty = true;
    this._lastRender = 0;
    this._frames = 0;
    this._fpsT = performance.now();
    this.onFps = null;
    this.raycaster = new THREE.Raycaster();
    this.boardPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.pieceMats = {};
    this.previews = new Map();
    this.onModelsReady = null;
    loadQueenModels().then(() => this._modelsLoaded());

    this._makeHighlights();
    this._fitDist = this._fit();
    this._applyLimits();

    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.requestRender(); });
    this.requestRender();
  }

  // ---------------------------------------------------------------- render loop
  requestRender() {
    this._dirty = true;
    if (!this._raf && !document.hidden) this._raf = requestAnimationFrame(t => this._loop(t));
  }

  _idleAnimated() {
    return (this.theme === 'lake' && !this.reduced) || !!this.h.check || !!this.h.cpu;
  }

  _loop(now) {
    this._raf = 0;
    if (document.hidden) return; // paused completely while the tab is hidden
    const damping = this.controls.update();
    const busy = this._dirty || this.anims.length > 0 || !!this.camTween || this._interacting || damping;
    const idle = this._idleAnimated();
    if (busy || (idle && now - this._lastRender >= 1000 / IDLE_FPS - 2)) {
      this._dirty = false;
      this._update(now / 1000);
      this.renderer.render(this.scene, this.camera);
      this._lastRender = now;
      this._frames++;
    }
    if (now - this._fpsT >= 1000) {
      if (this.onFps) this.onFps(Math.round(this._frames * 1000 / (now - this._fpsT)));
      this._frames = 0; this._fpsT = now;
    }
    if (busy || idle) this._raf = requestAnimationFrame(t => this._loop(t));
  }

  _update(t) {
    const now = performance.now();
    // animations
    for (const a of this.anims.slice()) {
      const k = Math.min(1, (now - a.start) / a.dur);
      if (k >= 0) a.step(k);
      if (k >= 1) this._endAnim(a);
    }
    if (this.camTween) this._stepCamera(now);
    // water
    if (this.theme === 'lake' && !this.reduced && this.waterNormals) {
      for (const n of this.waterNormals) { n.offset.x = t * 0.012; n.offset.y = t * 0.008; }
    }
    // pulsing highlights
    if (this.h.check) this.hlCheck.material.opacity = 0.5 + 0.25 * Math.sin(t * 5);
    if (this.h.cpu) this.hlCpu.material.opacity = 0.45 + 0.3 * Math.sin(t * 9);
    for (const obj of this.pieces.values()) this._applyPiece(obj, t);
    for (const obj of this._leaving || []) this._applyPiece(obj, t);
  }

  _applyPiece(o, t) {
    let y = o.pos.y + o.lift, rx = o.tipX, rz = 0;
    if (this.theme === 'lake' && !this.reduced) {
      y += 0.018 * Math.sin(t * 1.7 + o.phase);
      rx += 0.035 * Math.sin(t * 1.3 + o.phase * 1.7);
      rz += 0.04 * Math.sin(t * 1.1 + o.phase * 0.6);
    }
    if (o.rocking) rz += 0.16 * Math.sin(t * 4.2);
    rz += o.heel;
    o.group.position.set(o.pos.x, y, o.pos.z);
    o.group.rotation.set(rx, o.yaw, rz, 'YXZ');
    o.group.scale.setScalar(o.scale);
  }

  // ---------------------------------------------------------------- animation helpers
  _anim(dur, step, done, delay = 0) {
    return new Promise(resolve => {
      this.anims.push({ start: performance.now() + delay, dur, step, done, resolve });
      this.requestRender();
    });
  }
  _endAnim(a) {
    const i = this.anims.indexOf(a);
    if (i < 0) return;
    this.anims.splice(i, 1);
    a.step(1);
    if (a.done) a.done();
    a.resolve();
  }
  finishAll() {
    this.gen++;
    let guard = 0;
    while (this.anims.length && guard++ < 100) this._endAnim(this.anims[0]);
  }
  get animating() { return this.anims.length > 0; }

  // ---------------------------------------------------------------- themes
  setTheme(theme, game) {
    this.finishAll();
    this.theme = theme;
    for (const child of this.envRoot.children.slice()) { this.envRoot.remove(child); disposeTree(child); }
    this.waterNormals = null;
    if (theme === 'lake') this._buildLake(); else this._buildClassic();
    const hc = HL_COLORS[theme];
    this.hlSel.material.color.set(hc.sel);
    this.hlLast.forEach(m => { m.material.color.set(hc.last); m.material.opacity = hc.lastOp; });
    this.hlHint.forEach(m => m.material.color.set(hc.hint));
    this.hlCpu.material.color.set(hc.cpu);
    this.dots.material.color.set(hc.dot);
    this.rings.material.color.set(hc.dot);
    this.cursor.material.color.set(hc.cursor);
    const additive = theme === 'lake' ? THREE.AdditiveBlending : THREE.NormalBlending;
    this.dots.material.blending = additive; this.rings.material.blending = additive;
    this.dots.material.needsUpdate = true; this.rings.material.needsUpdate = true;
    if (game) this.syncPieces(game, true);
    this.setReduced(this.reduced);
    this.requestRender();
  }

  _pieceMaterial(theme) {
    if (!this.pieceMats[theme]) {
      this.pieceMats[theme] = theme === 'lake'
        ? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.05 })
        : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.0, envMapIntensity: 1.1 });
    }
    return this.pieceMats[theme];
  }

  _frameRing(half, inner, depth, material) {
    const s = new THREE.Shape();
    s.moveTo(-half, -half); s.lineTo(half, -half); s.lineTo(half, half); s.lineTo(-half, half); s.closePath();
    const hole = new THREE.Path();
    hole.moveTo(-inner, -inner); hole.lineTo(-inner, inner); hole.lineTo(inner, inner); hole.lineTo(inner, -inner); hole.closePath();
    s.holes.push(hole);
    const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2 });
    g.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, material);
    m.castShadow = true; m.receiveShadow = true;
    return m;
  }

  _buildClassic() {
    const s = this.scene;
    s.background = new THREE.Color(0x231912);
    s.fog = new THREE.Fog(0x231912, 20, 48);
    this._setEnvironment(TX.room(), 0.55);
    this.sun.color.set(0xfff4e0); this.sun.intensity = 2.3;
    this.sun.position.set(3, 14, 5);
    this.hemi.color.set(0xfff0dc); this.hemi.groundColor.set(0x3a2a1e); this.hemi.intensity = 0.65;

    const walnut = new THREE.MeshStandardMaterial({ map: TX.walnut(), roughness: 0.45 });
    const table = new THREE.Mesh(new THREE.PlaneGeometry(70, 70), new THREE.MeshStandardMaterial({ map: TX.tableWood(), roughness: 0.6 }));
    table.rotation.x = -Math.PI / 2; table.position.y = -0.32; table.receiveShadow = true;
    const body = new THREE.Mesh(new THREE.BoxGeometry(8, 0.3, 8), walnut);
    body.position.y = -0.152;
    const top = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.MeshStandardMaterial({ map: TX.classicBoard(), roughness: 0.38 }));
    top.rotation.x = -Math.PI / 2; top.receiveShadow = true;
    const frame = this._frameRing(4.9, 4.0, 0.37, walnut);
    frame.position.y = -0.32; // top face at y = 0.07
    const lbl = new THREE.Mesh(new THREE.PlaneGeometry(9.8, 9.8),
      new THREE.MeshStandardMaterial({ map: TX.labels('carved', 9.8, 0.9), transparent: true, depthWrite: false, roughness: 0.6 }));
    lbl.rotation.x = -Math.PI / 2; lbl.position.y = 0.073; lbl.receiveShadow = true;
    this.envRoot.add(table, body, top, frame, lbl);
    this.surfaceY = 0;
  }

  _buildLake() {
    const s = this.scene;
    const sunDir = new THREE.Vector3(7, 7.5, 5).normalize();
    const skyTex = TX.sky(sunDir);
    s.background = skyTex;
    s.fog = new THREE.Fog(0xcfe6f2, 40, 95);
    this._setEnvironment(skyTex, 0.9);
    this.sun.color.set(0xffe2b8); this.sun.intensity = 2.6;
    this.sun.position.copy(sunDir).multiplyScalar(16);
    this.hemi.color.set(0xbfe3ff); this.hemi.groundColor.set(0xe8d3a0); this.hemi.intensity = 0.8;

    const n1 = TX.waterNormal(), n2 = n1.clone();
    n2.repeat.set(10, 10); n2.needsUpdate = true;
    this.waterNormals = [n1, n2];
    const water = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.MeshStandardMaterial({
      map: TX.lakeBoard(), normalMap: n1, normalScale: new THREE.Vector2(0.3, 0.3), roughness: 0.1, metalness: 0.05, envMapIntensity: 0.9 }));
    water.rotation.x = -Math.PI / 2; water.receiveShadow = true;
    const lake = new THREE.Mesh(new THREE.CircleGeometry(16, 48), new THREE.MeshStandardMaterial({
      color: 0x1f78aa, normalMap: n2, normalScale: new THREE.Vector2(0.35, 0.35), roughness: 0.12, metalness: 0.05 }));
    lake.rotation.x = -Math.PI / 2; lake.position.y = -0.06; lake.receiveShadow = true;
    const shore = new THREE.Mesh(new THREE.RingGeometry(15.4, 80, 64, 1), new THREE.MeshStandardMaterial({ map: TX.sand(), roughness: 0.95 }));
    shore.rotation.x = -Math.PI / 2; shore.position.y = -0.02;

    const planks = new THREE.MeshStandardMaterial({ map: TX.planks(), roughness: 0.75 });
    const dock = this._frameRing(4.95, 4.0, 0.22, planks);
    dock.position.y = -0.15; // top face at y = 0.09
    const lbl = new THREE.Mesh(new THREE.PlaneGeometry(9.9, 9.9),
      new THREE.MeshStandardMaterial({ map: TX.labels('painted', 9.9, 0.95), transparent: true, depthWrite: false, roughness: 0.8 }));
    lbl.rotation.x = -Math.PI / 2; lbl.position.y = 0.093;

    // dock posts and trees, each merged into one mesh
    const pb = new Builder();
    for (const x of [-4.95, 0, 4.95]) for (const z of [-4.95, 0, 4.95]) {
      if (x === 0 && z === 0) continue;
      pb.add(new THREE.CylinderGeometry(0.1, 0.11, 0.6, 8), '#6b4a2a', [x, -0.05, z]);
    }
    const posts = new THREE.Mesh(pb.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }));
    posts.castShadow = true;
    const tb = new Builder(), rnd = TX.rand(31);
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2 + rnd() * 0.2, d = 19 + rnd() * 9, x = Math.cos(a) * d, z = Math.sin(a) * d;
      const h = 2.2 + rnd() * 1.8, greens = ['#2f6b34', '#3c7d3a', '#2a5d33', '#4a8a3f'];
      tb.add(new THREE.CylinderGeometry(0.14, 0.2, h * 0.45, 6), '#6b4a2a', [x, h * 0.22, z]);
      for (let k = 0; k < 3; k++) {
        tb.add(new THREE.ConeGeometry(h * (0.42 - k * 0.09), h * 0.5, 7), greens[(i + k) % 4], [x, h * (0.5 + k * 0.22), z]);
      }
    }
    const trees = new THREE.Mesh(tb.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true }));
    this.envRoot.add(water, lake, shore, dock, lbl, posts, trees);
    this.surfaceY = 0;
  }

  _setEnvironment(equirect, intensity) {
    if (this._envRT) this._envRT.dispose();
    this._envRT = this.pmrem.fromEquirectangular(equirect);
    this.scene.environment = this._envRT.texture;
    this.scene.environmentIntensity = intensity;
  }

  setReduced(on) {
    this.reduced = !!on;
    this.sun.castShadow = !this.reduced; // no shadow pass at all when reduced
    this.requestRender();
  }

  // ---------------------------------------------------------------- pieces
  _makePiece(color, type, square) {
    const group = buildPieceObject(this.theme, color, type, this._pieceMaterial(this.theme));
    const [x, z] = sqToXZ(square);
    // Pieces face the opponent. Classic knights are turned to their owner's left, like a real
    // set, so the horse-head profile is what the player sees.
    let home = color === 'w' ? 0 : Math.PI;
    if (this.theme === 'classic' && type === 'n') home += Math.PI / 2;
    const o = {
      group, color, type, square, theme: this.theme,
      pos: new THREE.Vector3(x, 0, z), homeYaw: home,
      yaw: home, phase: Math.random() * Math.PI * 2,
      lift: 0, tipX: 0, heel: 0, scale: 1, rocking: false
    };
    group.userData.piece = o;
    this.piecesRoot.add(group);
    this._applyPiece(o, performance.now() / 1000);
    return o;
  }

  // The boat models load in the background: rebuild any Lake Day queen already on the board
  // and forget the queen preview images drawn before they arrived.
  _modelsLoaded() {
    this.previews.delete('lakewq'); this.previews.delete('lakebq');
    for (const o of [...this.pieces.values(), ...this._leaving]) {
      if (o.theme !== 'lake' || o.type !== 'q' || o.group.parent !== this.piecesRoot) continue;
      this.piecesRoot.remove(o.group);
      o.group = buildPieceObject(o.theme, o.color, o.type, this._pieceMaterial(o.theme));
      o.group.userData.piece = o;
      this.piecesRoot.add(o.group);
      this._applyPiece(o, performance.now() / 1000);
    }
    this.requestRender();
    if (this.onModelsReady) this.onModelsReady();
  }

  _removePiece(o) {
    this.piecesRoot.remove(o.group);
    o.group.traverse(m => { if (m.isMesh && m.material && m.material.userData.owned) m.material.dispose(); });
  }

  // Place every piece to match the game, rebuilding only if something differs.
  syncPieces(game, force = false) {
    this.finishAll();
    this.game = game;
    const want = game.pieces();
    const same = !force && want.length === this.pieces.size && want.every(p => {
      const o = this.pieces.get(p.square);
      return o && o.color === p.color && o.type === p.type && o.theme === this.theme;
    });
    if (same) {
      for (const o of this.pieces.values()) {
        const [x, z] = sqToXZ(o.square);
        o.pos.set(x, 0, z); o.yaw = o.homeYaw; o.lift = 0; o.tipX = 0; o.heel = 0; o.scale = 1;
      }
    } else {
      for (const o of this.pieces.values()) this._removePiece(o);
      this.pieces.clear();
      for (const p of want) this.pieces.set(p.square, this._makePiece(p.color, p.type, p.square));
    }
    for (const o of this._leaving || []) this._removePiece(o);
    this._leaving = [];
    for (const child of this.fxRoot.children.slice()) { this.fxRoot.remove(child); disposeTree(child); }
    this._updateRocking();
    this.requestRender();
  }

  // Animate a move record from the engine (glide, hop, castle, capture, promotion).
  animateMove(rec, cb = {}) {
    this.finishAll();
    const gen = this.gen;
    const o = this.pieces.get(rec.from);
    if (!o) return Promise.resolve();
    const victim = rec.captured ? this.pieces.get(rec.capturedSquare) : null;
    this.pieces.delete(rec.from);
    if (victim) { this.pieces.delete(rec.capturedSquare); this._leaving.push(victim); }
    this.pieces.set(rec.to, o); o.square = rec.to;

    const [fx, fz] = sqToXZ(rec.from), [tx, tz] = sqToXZ(rec.to);
    const dist = Math.hypot(tx - fx, tz - fz);
    const jump = rec.piece === 'n';
    const dur = jump ? 650 : Math.min(850, 380 + 70 * dist);
    const jobs = [this._glide(o, rec.to, dur, jump, cb.onLand)];
    if (rec.castle) {
      const rook = this.pieces.get(rec.castle.rookFrom);
      if (rook) {
        this.pieces.delete(rec.castle.rookFrom);
        this.pieces.set(rec.castle.rookTo, rook); rook.square = rec.castle.rookTo;
        jobs.push(this._glide(rook, rec.castle.rookTo, dur, false));
      }
    }
    if (victim) jobs.push(this._anim(1, () => {}, null, dur * 0.62).then(() => gen === this.gen && this._capture(victim, o)));
    let p = Promise.all(jobs);
    if (rec.promotion) p = p.then(() => gen === this.gen && this._promote(o, rec.promotion));
    return p.then(() => { if (gen === this.gen) this._updateRocking(); });
  }

  _glide(o, to, dur, jump, onLand) {
    const fx = o.pos.x, fz = o.pos.z, [tx, tz] = sqToXZ(to), dx = tx - fx, dz = tz - fz;
    const turns = this.theme === 'lake' && o.type !== 'r';
    const home = o.homeYaw, dYaw = wrapAngle(Math.atan2(-dx, -dz) - home);
    const lake = this.theme === 'lake', fx2 = lake && !this.reduced;
    // the sailboat leans harder while it sails; the jet ski throws spray on take-off and landing
    const heels = lake && o.type === 'b', sprays = fx2 && o.type === 'n' && jump;
    if (sprays) this._splash(fx, fz, 0.5);
    return this._anim(dur, k => {
      const e = ease(k);
      o.pos.x = fx + dx * e; o.pos.z = fz + dz * e;
      o.pos.y = jump ? Math.sin(Math.PI * k) * 0.9 : 0;
      if (turns) {
        const a = k < 0.25 ? ease(k / 0.25) : k > 0.72 ? 1 - ease((k - 0.72) / 0.28) : 1;
        o.yaw = home + dYaw * a;
      }
      if (heels) o.heel = -0.16 * Math.sin(Math.PI * k);
    }, () => {
      o.pos.set(tx, 0, tz); o.yaw = home; o.heel = 0;
      if (sprays) this._splash(tx, tz, 0.6);
      if (onLand) onLand();
    });
  }

  _capture(v, attacker) {
    const done = () => { this._removePiece(v); this._leaving = this._leaving.filter(x => x !== v); };
    if (this.theme === 'lake') {
      this._splash(v.pos.x, v.pos.z);
      const y0 = v.pos.y;
      return this._anim(950, k => { v.pos.y = y0 - 0.85 * ease(k); v.tipX = 0.5 * k; }, done);
    }
    // Classic: tip over away from the attacker and fade out.
    const away = Math.atan2(-(v.pos.x - attacker.pos.x), -(v.pos.z - attacker.pos.z));
    v.yaw = away;
    const mats = [];
    v.group.traverse(m => {
      if (m.isMesh) {
        m.material = m.material.clone();
        m.material.userData.owned = true;
        m.material.transparent = true;
        mats.push(m.material);
      }
    });
    return this._anim(750, k => {
      v.tipX = -Math.PI / 2 * easeOut(Math.min(1, k * 1.5));
      const f = Math.max(0, (k - 0.35) / 0.65);
      for (const m of mats) m.opacity = 1 - f;
    }, done);
  }

  _splash(x, z, size = 1) {
    const N = Math.round(40 * size), pos = new Float32Array(N * 3), vel = [];
    const up = 0.55 + 0.45 * size;
    for (let i = 0; i < N; i++) {
      const a = Math.random() * Math.PI * 2, sp = (0.5 + Math.random() * 1.1) * size;
      vel.push([Math.cos(a) * sp, (1.6 + Math.random() * 1.6) * up, Math.sin(a) * sp]);
      pos[i * 3] = x; pos[i * 3 + 1] = 0.05; pos[i * 3 + 2] = z;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    if (!this._dropTex) { this._dropTex = TX.softDot(); this._dropTex.userData.keep = true; }
    const pts = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.11, map: this._dropTex, color: 0xe8fbff, transparent: true, depthWrite: false }));
    this.fxRoot.add(pts);
    const rings = [0, 220].map(() => {
      const m = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.37, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false }));
      m.rotation.x = -Math.PI / 2; m.position.set(x, 0.015, z);
      this.fxRoot.add(m);
      return m;
    });
    const cleanup = obj => { this.fxRoot.remove(obj); disposeTree(obj); };
    this._anim(900, k => {
      const t = k * 0.9;
      for (let i = 0; i < N; i++) {
        pos[i * 3] = x + vel[i][0] * t;
        pos[i * 3 + 1] = Math.max(0.02, 0.05 + vel[i][1] * t - 4.9 * t * t);
        pos[i * 3 + 2] = z + vel[i][2] * t;
      }
      g.attributes.position.needsUpdate = true;
      pts.material.opacity = 1 - k * k;
    }, () => cleanup(pts));
    rings.forEach((m, i) => this._anim(1200, k => {
      m.scale.setScalar(size * (1 + 2.4 * easeOut(k)));
      m.material.opacity = 0.85 * (1 - k);
    }, () => cleanup(m), i * 220));
  }

  _promote(o, newType) {
    const gen = this.gen, home = o.homeYaw;
    return this._anim(420, k => {
      const e = ease(k);
      o.pos.y = 0.75 * e; o.yaw = home + Math.PI * 2 * e; o.scale = 1 - 0.8 * e;
    }, () => this._removePiece(o)).then(() => {
      if (gen !== this.gen) return;
      const n = this._makePiece(o.color, newType, o.square);
      this.pieces.set(o.square, n);
      n.pos.y = 0.75; n.scale = 0.2;
      return this._anim(480, k => {
        const e = easeOut(k);
        n.pos.y = 0.75 * (1 - e); n.scale = 0.2 + 0.8 * e; n.yaw = home - Math.PI * 2 * (1 - e);
      }, () => { n.pos.y = 0; n.scale = 1; n.yaw = home; });
    });
  }

  // Lift and highlight a piece briefly (used before the computer moves).
  flashSquare(square, ms = 650) {
    const o = this.pieces.get(square);
    this.h = Object.assign({}, this.h, { cpu: square });
    this._placeHighlights();
    return this._anim(ms, k => { if (o) o.lift = 0.16 * Math.sin(Math.PI * Math.min(1, k * 1.15)); },
      () => { if (o) o.lift = 0; this.h = Object.assign({}, this.h, { cpu: null }); this._placeHighlights(); });
  }

  _updateRocking() {
    for (const o of this.pieces.values()) o.rocking = false;
    if (this.theme === 'lake' && this.h.check) {
      const k = this.pieces.get(this.h.check);
      if (k && k.type === 'k') k.rocking = true;
    }
  }

  // ---------------------------------------------------------------- highlights
  _makeHighlights() {
    const plane = new THREE.PlaneGeometry(0.96, 0.96);
    plane.rotateX(-Math.PI / 2);
    const mk = (opacity, map) => {
      const m = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity, depthWrite: false, toneMapped: false, map: map || null }));
      m.visible = false; m.renderOrder = 2;
      this.scene.add(m);
      return m;
    };
    this.hlLast = [mk(0.3), mk(0.3)];
    this.hlSel = mk(0.5);
    this.hlHint = [mk(0.55), mk(0.55)];
    this.hlCpu = mk(0.6);
    this.hlCheck = mk(0.7);
    this.hlCheck.material.color.set(0xff2414);
    this.cursor = mk(0.95, TX.cursorFrame());

    const dotGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.02, 20);
    const ringGeo = new THREE.TorusGeometry(0.4, 0.032, 6, 36);
    ringGeo.rotateX(Math.PI / 2);
    const glow = () => new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false });
    this.dots = new THREE.InstancedMesh(dotGeo, glow(), 32);
    this.rings = new THREE.InstancedMesh(ringGeo, glow(), 16);
    for (const m of [this.dots, this.rings]) { m.count = 0; m.renderOrder = 3; m.frustumCulled = false; this.scene.add(m); }
  }

  // h = { selected, targets: [{sq, capture}], last: {from,to}, check, cursor, hint: {from,to} }
  setHighlights(h) {
    this.h = Object.assign({ cpu: this.h.cpu }, h);
    this._placeHighlights();
    this._updateRocking();
  }

  _placeHighlights() {
    const h = this.h, y = (this.surfaceY || 0) + 0.008;
    const put = (m, sq, dy = 0) => {
      m.visible = !!sq;
      if (sq) { const [x, z] = sqToXZ(sq); m.position.set(x, y + dy, z); }
    };
    put(this.hlLast[0], h.last && h.last.from);
    put(this.hlLast[1], h.last && h.last.to);
    put(this.hlSel, h.selected, 0.001);
    put(this.hlHint[0], h.hint && h.hint.from, 0.002);
    put(this.hlHint[1], h.hint && h.hint.to, 0.002);
    put(this.hlCpu, h.cpu, 0.003);
    put(this.hlCheck, h.check, 0.004);
    put(this.cursor, h.cursor, 0.005);
    const m4 = new THREE.Matrix4();
    let nd = 0, nr = 0;
    for (const t of h.targets || []) {
      const [x, z] = sqToXZ(t.sq);
      if (t.capture && nr < 16) { m4.makeTranslation(x, y + 0.02, z); this.rings.setMatrixAt(nr++, m4); }
      else if (!t.capture && nd < 32) { m4.makeTranslation(x, y + 0.012, z); this.dots.setMatrixAt(nd++, m4); }
    }
    this.dots.count = nd; this.rings.count = nr;
    this.dots.instanceMatrix.needsUpdate = true; this.rings.instanceMatrix.needsUpdate = true;
    this.requestRender();
  }

  // ---------------------------------------------------------------- picking
  // Returns the square under the screen point. Rays are tested against the pieces and
  // against the board plane, so small pieces and empty squares both register.
  pick(clientX, clientY, targets) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    let pieceSq = null;
    for (const hit of this.raycaster.intersectObjects(this.piecesRoot.children, true)) {
      let g = hit.object;
      while (g && !g.userData.piece) g = g.parent;
      if (g && this.pieces.get(g.userData.piece.square) === g.userData.piece) { pieceSq = g.userData.piece.square; break; }
    }
    const pt = new THREE.Vector3();
    const boardSq = this.raycaster.ray.intersectPlane(this.boardPlane, pt) ? xzToSq(pt.x, pt.z) : null;
    if (targets && boardSq && targets.has(boardSq) && !(pieceSq && targets.has(pieceSq))) return boardSq;
    return pieceSq || boardSq;
  }

  // Arrow key -> square step, relative to how the camera is looking at the board.
  arrowStep(key) {
    const sph = new THREE.Spherical().setFromVector3(this.camera.position.clone().sub(this.controls.target));
    const th = sph.theta;
    const axis = (vx, vz) => (Math.abs(vz) >= Math.abs(vx) ? { df: 0, dr: vz < 0 ? 1 : -1 } : { df: vx > 0 ? 1 : -1, dr: 0 });
    const fwd = axis(-Math.sin(th), -Math.cos(th)), right = axis(Math.cos(th), -Math.sin(th));
    const neg = d => ({ df: -d.df, dr: -d.dr });
    return { ArrowUp: fwd, ArrowDown: neg(fwd), ArrowRight: right, ArrowLeft: neg(right) }[key];
  }

  // ---------------------------------------------------------------- camera
  _fit() {
    const vfov = THREE.MathUtils.degToRad(this.camera.fov);
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * this.camera.aspect);
    return 5.4 / Math.tan(Math.min(vfov, hfov) / 2) * 1.08;
  }

  _applyLimits() {
    this.controls.minDistance = this._fitDist * 0.45;
    this.controls.maxDistance = this._fitDist * 1.6;
  }

  _viewSpherical(view, side) {
    const b = side === 'b', f = this._fitDist;
    if (view === 'top') return new THREE.Spherical(f * 0.98, 0.0005, b ? Math.PI : 0);
    if (view === 'side') return new THREE.Spherical(f * 0.92, 1.12, b ? -Math.PI / 2 : Math.PI / 2);
    return new THREE.Spherical(f * 1.0, 0.84, b ? Math.PI : 0);
  }

  setView(view, side, animate = true) {
    this.view = view; this.side = side;
    const to = this._viewSpherical(view, side);
    if (!animate) {
      this.camTween = null;
      this.camera.position.setFromSpherical(to);
      this.camera.lookAt(0, 0, 0);
      this.controls.target.set(0, 0, 0);
      this.controls.enabled = true;
      this.controls.update();
      this.requestRender();
      return;
    }
    const from = new THREE.Spherical().setFromVector3(this.camera.position.clone().sub(this.controls.target));
    this.camTween = { from, to, start: performance.now(), dur: 950 };
    this.controls.enabled = false;
    this.requestRender();
  }

  _stepCamera(now) {
    const tw = this.camTween, k = Math.min(1, (now - tw.start) / tw.dur), e = ease(k);
    const s = new THREE.Spherical(
      tw.from.radius + (tw.to.radius - tw.from.radius) * e,
      tw.from.phi + (tw.to.phi - tw.from.phi) * e,
      tw.from.theta + wrapAngle(tw.to.theta - tw.from.theta) * e);
    this.camera.position.setFromSpherical(s);
    this.controls.target.set(0, 0, 0);
    this.camera.lookAt(0, 0, 0);
    if (k >= 1) { this.camTween = null; this.controls.enabled = true; this.controls.update(); }
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const old = this._fitDist;
    this._fitDist = this._fit();
    this._applyLimits();
    if (this.camTween) this.setView(this.view, this.side, false);
    else {
      // keep the viewing angle, rescale the distance so the board still fits and stays centred
      const off = this.camera.position.clone().sub(this.controls.target).multiplyScalar(this._fitDist / old);
      this.controls.target.set(0, 0, 0);
      this.camera.position.copy(off);
      this.controls.update();
    }
    this.requestRender();
  }

  // ---------------------------------------------------------------- previews
  // Small rendered image of one piece (promotion picker and captured pieces).
  previewImage(theme, color, type) {
    const key = theme + color + type;
    if (this.previews.has(key)) return this.previews.get(key);
    const S = 128;
    if (!this._pv) {
      const scene = new THREE.Scene();
      scene.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 1.6));
      const d = new THREE.DirectionalLight(0xffffff, 2.2); d.position.set(2, 4, 3); scene.add(d);
      const rt = new THREE.WebGLRenderTarget(S, S, { samples: 4 });
      rt.texture.colorSpace = THREE.SRGBColorSpace;
      this._pv = { scene, rt, cam: new THREE.PerspectiveCamera(26, 1, 0.05, 20), buf: new Uint8Array(S * S * 4) };
    }
    const { scene, rt, cam, buf } = this._pv;
    scene.environment = this.scene.environment;
    const g = buildPieceObject(theme, color, type, this._pieceMaterial(theme));
    g.rotation.y = (theme === 'lake' ? -1.1 : -0.5) + (color === 'b' ? 0 : 0);
    scene.add(g);
    const box = new THREE.Box3().setFromObject(g), size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3());
    const ext = Math.max(size.x, size.y, size.z);
    cam.position.set(mid.x, mid.y + ext * 0.55, mid.z + ext * 2.6);
    cam.lookAt(mid);
    const r = this.renderer, prevTarget = r.getRenderTarget(), prevColor = r.getClearColor(new THREE.Color()), prevAlpha = r.getClearAlpha();
    r.setRenderTarget(rt);
    r.setClearColor(0x000000, 0);
    r.clear();
    r.render(scene, cam);
    r.readRenderTargetPixels(rt, 0, 0, S, S, buf);
    r.setRenderTarget(prevTarget);
    r.setClearColor(prevColor, prevAlpha);
    scene.remove(g);
    const cv = document.createElement('canvas'); cv.width = S; cv.height = S;
    const ctx = cv.getContext('2d'), img = ctx.createImageData(S, S);
    for (let y = 0; y < S; y++) img.data.set(buf.subarray((S - 1 - y) * S * 4, (S - y) * S * 4), y * S * 4);
    ctx.putImageData(img, 0, 0);
    const url = cv.toDataURL();
    this.previews.set(key, url);
    return url;
  }
}

function disposeTree(obj) {
  obj.traverse(o => {
    if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
    if (o.material) {
      for (const m of [].concat(o.material)) {
        for (const k of ['map', 'normalMap']) if (m[k] && m[k] !== null && !m[k].userData.keep) m[k].dispose();
        m.dispose();
      }
    }
  });
}
