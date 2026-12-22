// pieces3d.js - every piece is built from Three.js geometry in code.
// Each piece is merged into ONE geometry with per-vertex colours, so a piece is a
// single draw call and all pieces of a kind share that geometry.
// Local axes: +y up, the piece faces -z (towards the opponent for White).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const _c = new THREE.Color(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion();
const _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class Builder {
  constructor() { this.parts = []; }
  add(geo, color, pos = [0, 0, 0], rot = [0, 0, 0], scl = [1, 1, 1]) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    geo.dispose();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    g.clearGroups();
    _e.set(rot[0], rot[1], rot[2]);
    _q.setFromEuler(_e);
    _m.compose(_p.set(pos[0], pos[1], pos[2]), _q, _s.set(scl[0], scl[1], scl[2]));
    g.applyMatrix4(_m);
    _c.set(color);
    const n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = _c.r; a[i * 3 + 1] = _c.g; a[i * 3 + 2] = _c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    this.parts.push(g);
    return this;
  }
  // A cylinder running between two points (arms, legs).
  limb(a, b, r, color) {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
    const len = va.distanceTo(vb);
    const g = new THREE.CylinderGeometry(r, r, len, 8);
    const dir = vb.clone().sub(va).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(UP, dir);
    const e = new THREE.Euler().setFromQuaternion(q);
    const mid = va.add(vb).multiplyScalar(0.5);
    return this.add(g, color, [mid.x, mid.y, mid.z], [e.x, e.y, e.z]);
  }
  build() {
    const g = mergeGeometries(this.parts, false);
    this.parts.forEach(p => p.dispose());
    this.parts = [];
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

const SEG = 24;
const V2 = pts => pts.map(p => new THREE.Vector2(p[0], p[1]));
const lathe = pts => new THREE.LatheGeometry(V2(pts), SEG);
function arc(cy, r, t0, t1, n) { // points on a circle centred on the axis (for heads/balls)
  const out = [];
  for (let i = 0; i <= n; i++) { const t = t0 + (t1 - t0) * i / n; out.push([r * Math.sin(t), cy - r * Math.cos(t)]); }
  return out;
}

// ------------------------------------------------------------------ Classic
const BASE = [[0, 0], [0.31, 0], [0.31, 0.045], [0.285, 0.065], [0.295, 0.09], [0.25, 0.115]];

function knightHeadShape(S, lift) {
  // Side profile of a horse head (snout towards -x), in 0..100 drawing units, y down.
  const P = (x, y) => [(x - 48) / 100 * S, (81 - y) / 100 * S + lift];
  const s = new THREE.Shape();
  s.moveTo(...P(30, 81));
  s.bezierCurveTo(...P(30, 67), ...P(41, 60), ...P(46, 50));
  s.bezierCurveTo(...P(40, 54), ...P(34, 56), ...P(30, 58));
  s.bezierCurveTo(...P(25, 62), ...P(17, 59), ...P(16, 53));
  s.bezierCurveTo(...P(15, 48), ...P(18, 45), ...P(22, 42));
  s.lineTo(...P(35, 28));
  s.bezierCurveTo(...P(38, 21), ...P(42, 17), ...P(46, 16));
  s.lineTo(...P(48, 7));
  s.lineTo(...P(55, 15));
  s.bezierCurveTo(...P(67, 19), ...P(75, 32), ...P(77, 48));
  s.bezierCurveTo(...P(79, 61), ...P(75, 72), ...P(73, 81));
  s.closePath();
  return { shape: s, P };
}

function classicPiece(color, type) {
  const w = color === 'w';
  const C = w ? '#efe3c6' : '#2a2420';
  const D = w ? '#7a6548' : '#8f806c'; // carved detail
  const b = new Builder();
  switch (type) {
    case 'p':
      b.add(lathe([...BASE, [0.19, 0.13], [0.145, 0.17], [0.115, 0.25], [0.1, 0.31], [0.165, 0.325], [0.165, 0.35],
        [0.105, 0.365], ...arc(0.445, 0.1, 0.7, Math.PI, 9)]), C);
      break;
    case 'r':
      b.add(lathe([...BASE, [0.21, 0.13], [0.18, 0.17], [0.17, 0.25], [0.165, 0.45], [0.19, 0.47], [0.2, 0.5],
        [0.215, 0.52], [0.225, 0.6], [0.225, 0.62], [0.17, 0.62], [0.17, 0.59], [0, 0.59]]), C);
      for (let k = 0; k < 6; k++) {
        const a = k / 6 * Math.PI * 2;
        b.add(new THREE.BoxGeometry(0.1, 0.07, 0.055), C, [Math.sin(a) * 0.197, 0.65, Math.cos(a) * 0.197], [0, a, 0]);
      }
      break;
    case 'n': {
      b.add(lathe([...BASE, [0.22, 0.13], [0.2, 0.16], [0.2, 0.2], [0, 0.2]]), C);
      const { shape, P } = knightHeadShape(0.74, 0.15);
      const head = new THREE.ExtrudeGeometry(shape, { depth: 0.17, bevelEnabled: true, bevelThickness: 0.035, bevelSize: 0.03, bevelSegments: 2, curveSegments: 6 });
      head.translate(0, 0, -0.085);
      b.add(head, C, [0, 0, 0], [0, -Math.PI / 2, 0]);
      const [ex, ey] = P(41, 30), [nx, ny] = P(19, 52);
      for (const sd of [-1, 1]) { // eyes and nostrils on both sides (after the -90deg turn: x -> -z, z -> x)
        b.add(new THREE.SphereGeometry(0.022, 8, 6), D, [sd * 0.12, ey, ex]);
        b.add(new THREE.SphereGeometry(0.014, 6, 4), D, [sd * 0.1, ny, nx]);
      }
      b.add(new THREE.BoxGeometry(0.05, 0.3, 0.05), D, [0, P(0, 34)[1], P(66, 0)[0]], [-0.55, 0, 0]); // mane ridge
      break;
    }
    case 'b':
      b.add(lathe([...BASE, [0.2, 0.13], [0.15, 0.17], [0.12, 0.28], [0.1, 0.4], [0.17, 0.42], [0.17, 0.445], [0.11, 0.46],
        [0.13, 0.49], [0.15, 0.55], [0.14, 0.61], [0.11, 0.66], [0.06, 0.7], [0.02, 0.715], ...arc(0.75, 0.035, 0.6, Math.PI, 6)]), C);
      b.add(new THREE.BoxGeometry(0.03, 0.13, 0.29), D, [0, 0.6, 0], [0, 0, 0.55]); // mitre slit
      break;
    case 'q':
      b.add(lathe([...BASE, [0.21, 0.13], [0.16, 0.17], [0.12, 0.3], [0.1, 0.52], [0.18, 0.54], [0.18, 0.565], [0.11, 0.58],
        [0.13, 0.62], [0.17, 0.7], [0.205, 0.76], [0.195, 0.78], [0.14, 0.77], [0.08, 0.79], [0, 0.8]]), C);
      for (let k = 0; k < 8; k++) {
        const a = k / 8 * Math.PI * 2;
        b.add(new THREE.SphereGeometry(0.03, 8, 6), C, [Math.sin(a) * 0.195, 0.79, Math.cos(a) * 0.195]);
      }
      b.add(new THREE.SphereGeometry(0.05, 12, 8), C, [0, 0.855, 0]);
      break;
    default: // king
      b.add(lathe([...BASE, [0.21, 0.13], [0.165, 0.17], [0.125, 0.3], [0.105, 0.55], [0.19, 0.57], [0.19, 0.595], [0.115, 0.61],
        [0.14, 0.65], [0.18, 0.74], [0.19, 0.79], [0.15, 0.81], [0.06, 0.84], [0, 0.845]]), C);
      b.add(new THREE.BoxGeometry(0.055, 0.18, 0.055), C, [0, 0.93, 0]);
      b.add(new THREE.BoxGeometry(0.15, 0.05, 0.055), C, [0, 0.955, 0]);
  }
  return b.build();
}

// ------------------------------------------------------------------ Lake Day
function hullGeo(L, W, H, bow = 0.35, stern = 0.9) {
  const s = new THREE.Shape(), hw = W / 2, hl = L / 2;
  s.moveTo(-hw * stern, -hl);
  s.lineTo(hw * stern, -hl);
  s.lineTo(hw, -hl + L * 0.15);
  s.lineTo(hw, hl - L * bow);
  s.quadraticCurveTo(hw, hl - L * bow * 0.2, 0, hl);
  s.quadraticCurveTo(-hw, hl - L * bow * 0.2, -hw, hl - L * bow);
  s.lineTo(-hw, -hl + L * 0.15);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: H, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2, curveSegments: 8 });
  g.rotateX(-Math.PI / 2); // shape +y -> forward (-z); extrusion -> up
  return g;
}

function triGeo(pts, depth) {
  const s = new THREE.Shape();
  s.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) s.lineTo(pts[i][0], pts[i][1]);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false });
  g.translate(0, 0, -depth / 2);
  return g;
}

export const FLEET = {
  w: { H: '#f7f7f2', T: '#f2c21a', C: '#e3eaf0', L: '#2a3447', S: '#ffffff' },
  b: { H: '#1f3170', T: '#ff8a1f', C: '#2d4589', L: '#0d1430', S: '#2a3f8c' }
};
const GLASS = '#8fd6ff', SKIN = '#f0c39b';

function lakePiece(color, type) {
  const { H, T, C, L, S } = FLEET[color];
  const b = new Builder();
  switch (type) {
    case 'k': // houseboat
      b.add(hullGeo(0.86, 0.56, 0.16, 0.16, 0.95), H, [0, -0.06, 0]);
      b.add(hullGeo(0.89, 0.59, 0.035, 0.16, 0.95), T, [0, 0.05, 0]);
      b.add(new THREE.BoxGeometry(0.44, 0.3, 0.52), C, [0, 0.27, 0.04]);
      for (const z of [-0.14, 0.04, 0.2]) b.add(new THREE.BoxGeometry(0.455, 0.09, 0.09), GLASS, [0, 0.3, z]);
      b.add(new THREE.BoxGeometry(0.26, 0.09, 0.535), GLASS, [0, 0.3, 0.04]);
      b.add(new THREE.BoxGeometry(0.1, 0.17, 0.535), T, [0, 0.215, 0.04]);
      b.add(new THREE.BoxGeometry(0.56, 0.05, 0.68), T, [0, 0.445, 0.04]);
      b.add(new THREE.CylinderGeometry(0.013, 0.013, 0.5, 6), L, [0, 0.72, 0.16]);
      b.add(new THREE.BoxGeometry(0.008, 0.11, 0.18), T, [0, 0.91, 0.25]);
      break;
    case 'q': { // speedboat: the longest, widest boat
      const tilt = [0.06, 0, 0];
      b.add(hullGeo(0.96, 0.46, 0.17, 0.45, 0.85), H, [0, -0.05, 0], tilt);
      b.add(hullGeo(0.98, 0.48, 0.04, 0.45, 0.85), T, [0, 0.05, 0], tilt);
      b.add(new THREE.BoxGeometry(0.38, 0.15, 0.02), GLASS, [0, 0.23, -0.1], [-0.55, 0, 0]);
      b.add(new THREE.BoxGeometry(0.32, 0.08, 0.13), C, [0, 0.17, 0.1]);
      b.add(new THREE.BoxGeometry(0.32, 0.14, 0.04), C, [0, 0.22, 0.17]);
      b.add(new THREE.TorusGeometry(0.21, 0.022, 6, 16, Math.PI), T, [0, 0.15, 0.26], [0, 0, 0], [1, 1.5, 1]);
      b.add(new THREE.CylinderGeometry(0.01, 0.01, 0.16, 5), L, [0, 0.54, 0.26]);
      b.add(new THREE.SphereGeometry(0.026, 8, 6), T, [0, 0.63, 0.26]);
      // small white wake behind the stern
      const wake = new THREE.ShapeGeometry(new THREE.Shape([
        new THREE.Vector2(-0.14, -0.44), new THREE.Vector2(0.14, -0.44), new THREE.Vector2(0.32, -0.66),
        new THREE.Vector2(0.18, -0.66), new THREE.Vector2(0, -0.5), new THREE.Vector2(-0.18, -0.66), new THREE.Vector2(-0.32, -0.66)]));
      b.add(wake, '#ffffff', [0, 0.012, 0], [-Math.PI / 2, 0, 0]);
      break;
    }
    case 'r': { // lighthouse
      b.add(new THREE.DodecahedronGeometry(0.3, 0), '#8b9098', [0, 0.0, 0], [0, 0.4, 0], [1, 0.35, 1]);
      const r = y => 0.17 - (y - 0.06) * 0.1;
      for (let k = 0; k < 4; k++) {
        const y0 = 0.06 + k * 0.15, y1 = y0 + 0.15;
        b.add(new THREE.CylinderGeometry(r(y1), r(y0), 0.15, 18), k % 2 ? T : H, [0, (y0 + y1) / 2, 0]);
      }
      b.add(new THREE.BoxGeometry(0.07, 0.11, 0.02), L, [0, 0.13, -0.163]);
      b.add(new THREE.CylinderGeometry(0.16, 0.14, 0.035, 18), L, [0, 0.675, 0]);
      b.add(new THREE.TorusGeometry(0.15, 0.008, 4, 18), L, [0, 0.725, 0], [Math.PI / 2, 0, 0]);
      b.add(new THREE.ConeGeometry(0.115, 0.1, 14), T, [0, 0.855, 0]);
      b.add(new THREE.SphereGeometry(0.02, 6, 4), T, [0, 0.91, 0]);
      break;
    }
    case 'b': { // sailboat
      b.add(hullGeo(0.62, 0.28, 0.12, 0.4), H, [0, -0.05, 0]);
      b.add(hullGeo(0.64, 0.3, 0.03, 0.4), T, [0, 0.04, 0]);
      b.add(new THREE.CylinderGeometry(0.012, 0.014, 0.72, 6), L, [0, 0.43, -0.04]);
      // main sail (aft of the mast) and jib (forward); after the -90deg turn shape x -> +z
      b.add(triGeo([[0, 0], [0, 0.62], [0.26, 0]], 0.012), S, [0, 0.13, -0.025], [0, -Math.PI / 2, 0]);
      b.add(triGeo([[0, 0.2], [0, 0.28], [0.26 * (1 - 0.28 / 0.62), 0.28], [0.26 * (1 - 0.2 / 0.62), 0.2]], 0.022), T, [0, 0.13, -0.025], [0, -Math.PI / 2, 0]);
      b.add(triGeo([[0, 0], [0, 0.52], [-0.2, 0]], 0.012), S, [0, 0.13, -0.055], [0, -Math.PI / 2, 0]);
      b.add(new THREE.BoxGeometry(0.006, 0.05, 0.1), T, [0, 0.77, 0.01]);
      break;
    }
    case 'n': { // jet ski with a rider leaning forward
      b.add(hullGeo(0.58, 0.26, 0.13, 0.45), H, [0, -0.04, 0]);
      b.add(hullGeo(0.6, 0.28, 0.035, 0.45), T, [0, 0.04, 0]);
      b.add(new THREE.BoxGeometry(0.11, 0.07, 0.24), '#202833', [0, 0.16, 0.08]);
      b.add(new THREE.BoxGeometry(0.13, 0.1, 0.08), T, [0, 0.17, -0.13], [0.4, 0, 0]);
      b.add(new THREE.CylinderGeometry(0.012, 0.012, 0.24, 6), '#202833', [0, 0.25, -0.15], [0, 0, Math.PI / 2]);
      const lean = 0.9, hip = [0, 0.21, 0.07];
      const up = [0, Math.cos(lean), -Math.sin(lean)];
      const at = d => [hip[0] + up[0] * d, hip[1] + up[1] * d, hip[2] + up[2] * d];
      b.add(new THREE.CapsuleGeometry(0.058, 0.13, 4, 8), T, at(0.12), [-lean, 0, 0]);
      const head = at(0.3);
      b.add(new THREE.SphereGeometry(0.06, 10, 8), SKIN, head);
      b.add(new THREE.SphereGeometry(0.067, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), H, [head[0], head[1] + 0.005, head[2] + 0.01], [-0.5, 0, 0]);
      const sh = at(0.2);
      for (const sd of [-1, 1]) {
        b.limb([sd * 0.065, sh[1], sh[2]], [sd * 0.1, 0.25, -0.16], 0.02, SKIN);
        b.limb([sd * 0.05, hip[1], hip[2]], [sd * 0.085, 0.21, -0.03], 0.026, L);
        b.limb([sd * 0.085, 0.21, -0.03], [sd * 0.09, 0.12, 0.02], 0.022, L);
      }
      const g = b.build();
      g.rotateZ(0.12); // leaning into a turn
      return g;
    }
    default: { // swimmer in an inner tube
      b.add(new THREE.TorusGeometry(0.17, 0.065, 8, 22), H, [0, 0.03, 0], [Math.PI / 2, 0, 0]);
      for (let k = 0; k < 4; k++) {
        b.add(new THREE.TorusGeometry(0.17, 0.068, 8, 3, 0.42), T, [0, 0.03, 0], [Math.PI / 2, 0, k * Math.PI / 2 + 0.6]);
      }
      b.add(new THREE.CylinderGeometry(0.065, 0.08, 0.15, 12), T, [0, 0.1, 0]);
      b.add(new THREE.SphereGeometry(0.072, 12, 10), SKIN, [0, 0.245, 0]);
      b.add(new THREE.SphereGeometry(0.076, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), T, [0, 0.255, 0.004], [0.25, 0, 0]);
      for (const sd of [-1, 1]) {
        b.add(new THREE.SphereGeometry(0.011, 6, 4), '#1b1b1b', [sd * 0.026, 0.25, -0.066]);
        b.limb([sd * 0.06, 0.16, -0.01], [sd * 0.16, 0.085, -0.07], 0.019, SKIN);
      }
    }
  }
  return b.build();
}

// ------------------------------------------------------------------ objects
const geoCache = new Map();
export function pieceGeometry(theme, color, type) {
  const key = theme + color + type;
  if (!geoCache.has(key)) {
    const g = theme === 'lake' ? lakePiece(color, type) : classicPiece(color, type);
    if (theme === 'lake') { g.scale(1.1, 1.1, 1.1); g.computeBoundingBox(); g.computeBoundingSphere(); }
    geoCache.set(key, g);
  }
  return geoCache.get(key);
}

let lampMat = null, haloMat = null, lampGeo = null;
export function setHaloTexture(tex) {
  haloMat = new THREE.SpriteMaterial({ map: tex, color: 0xffe27a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.9 });
}

// A Group holding the piece mesh (plus the glowing lamp for a lighthouse).
export function buildPieceObject(theme, color, type, material) {
  const group = new THREE.Group();
  const mesh = new THREE.Mesh(pieceGeometry(theme, color, type), material);
  mesh.castShadow = true;
  group.add(mesh);
  if (theme === 'lake' && type === 'r') {
    if (!lampMat) { lampMat = new THREE.MeshBasicMaterial({ color: 0xfff0a0, toneMapped: false }); lampGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.11, 14); }
    const lamp = new THREE.Mesh(lampGeo, lampMat);
    lamp.position.y = 0.825;
    lamp.scale.setScalar(1.1);
    group.add(lamp);
    if (haloMat) {
      const halo = new THREE.Sprite(haloMat);
      halo.position.y = 0.825; halo.scale.setScalar(0.55);
      halo.raycast = () => {};
      group.add(halo);
    }
  }
  return group;
}
