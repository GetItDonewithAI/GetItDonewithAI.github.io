// pieces3d.js - every piece is built from Three.js geometry in code.
// Each piece is merged into ONE geometry with per-vertex colours, so a piece is a
// single draw call and all pieces of a kind share that geometry.
// Local axes: +y up, the piece faces -z (towards the opponent for White).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const _c = new THREE.Color(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion();
const _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class Builder {
  constructor() { this.parts = []; }
  add(geo, color, pos = [0, 0, 0], rot = [0, 0, 0], scl = [1, 1, 1]) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    geo.dispose();
    // color null: the geometry already carries its own per-vertex colours (lofted hulls, sails).
    const keep = color == null && !!g.attributes.color;
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && !(keep && k === 'color')) g.deleteAttribute(k);
    g.clearGroups();
    _e.set(rot[0], rot[1], rot[2]);
    _q.setFromEuler(_e);
    _m.compose(_p.set(pos[0], pos[1], pos[2]), _q, _s.set(scl[0], scl[1], scl[2]));
    g.applyMatrix4(_m);
    if (!keep) {
      _c.set(color);
      const n = g.attributes.position.count, a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { a[i * 3] = _c.r; a[i * 3 + 1] = _c.g; a[i * 3 + 2] = _c.b; }
      g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    }
    this.parts.push(g);
    return this;
  }
  // A cylinder running between two points (arms, legs, rigging).
  limb(a, b, r, color, sides = 8) {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
    return this._between(va, vb, new THREE.CylinderGeometry(r, r, va.distanceTo(vb), sides), color);
  }
  // A capsule whose ends sit roughly on two points (torsos); scl widens it sideways.
  capsule(a, b, r, color, scl) {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
    return this._between(va, vb, new THREE.CapsuleGeometry(r, Math.max(0.001, va.distanceTo(vb) - r), 4, 10), color, scl);
  }
  _between(va, vb, g, color, scl) {
    const dir = vb.clone().sub(va).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(UP, dir);
    const e = new THREE.Euler().setFromQuaternion(q);
    const mid = va.add(vb).multiplyScalar(0.5);
    return this.add(g, color, [mid.x, mid.y, mid.z], [e.x, e.y, e.z], scl);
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

// --- surfaces for the detailed boats (sailboat, jet ski) ---
const range = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n);
const smooth01 = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);

// An indexed grid surface: fn(u, v) -> [x, y, z, colour]. Normals come from orientOut/twoSided.
function gridGeo(us, vs, fn) {
  const pos = [], col = [], idx = [], nv = vs.length;
  for (const u of us) for (const v of vs) {
    const r = fn(u, v);
    pos.push(r[0], r[1], r[2]);
    _c.set(r[3]); col.push(_c.r, _c.g, _c.b);
  }
  for (let i = 0; i < us.length - 1; i++) for (let j = 0; j < nv - 1; j++) {
    const a = i * nv + j, b = a + nv;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}
function flipWinding(g) {
  const ix = g.index.array;
  for (let t = 0; t < ix.length; t += 3) { const k = ix[t + 1]; ix[t + 1] = ix[t + 2]; ix[t + 2] = k; }
  g.index.needsUpdate = true;
}
// Wind the faces so they point away from `center`, then smooth the normals.
function orientOut(g, center) {
  const p = g.attributes.position, ix = g.index.array, c = new THREE.Vector3(...center);
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), N = new THREE.Vector3();
  let s = 0;
  for (let t = 0; t < ix.length; t += 3) {
    A.fromBufferAttribute(p, ix[t]); B.fromBufferAttribute(p, ix[t + 1]); C.fromBufferAttribute(p, ix[t + 2]);
    N.crossVectors(B.clone().sub(A), C.clone().sub(A));
    s += N.dot(A.add(B).add(C).multiplyScalar(1 / 3).sub(c));
  }
  if (s < 0) flipWinding(g);
  g.computeVertexNormals();
  return g;
}
// A thin surface seen from both sides (sails): the same grid twice, wound opposite ways.
function addTwoSided(b, g) {
  g.computeVertexNormals();
  const back = g.clone();
  flipWinding(back);
  back.computeVertexNormals();
  b.add(g, null).add(back, null);
}

// A boat hull lofted from cross-sections: V-shaped bottom, flared topsides, a sheer line
// that rises to the bow, and a cambered deck. u runs from the transom (0, +z) to the bow
// (1, -z). Colour bands: antifouling bottom, boot stripe at the waterline, topsides, sheer stripe.
// bowPow < 1 gives a blunter bow (houseboat). col.well sinks a cockpit into the deck.
function hullForm({ L, W, keel, deck, bowRise = 0.03, transom = 0.75, camber = 0.1, mid = 0.42, bowPow = 0.85 }) {
  const F = {
    z: u => L / 2 - u * L,
    u: z => (L / 2 - z) / L,
    hb: u => W / 2 * (u < mid ? transom + (1 - transom) * Math.sin(u / mid * Math.PI / 2)
      : Math.pow(Math.max(0, Math.cos((u - mid) / (1 - mid) * Math.PI / 2)), bowPow)),
    sheer: u => deck + bowRise * Math.pow(u, 2.5),
    keelY: u => -keel * (1 - 0.85 * smooth01((u - 0.7) / 0.3)),
    // fraction of the deck half-beam at height fraction v (0 keel .. 1 sheer)
    xf: v => v < 0.3 ? 0.78 * Math.pow(v / 0.3, 0.85) : 0.78 + 0.22 * Math.pow((v - 0.3) / 0.7, 0.55),
    deckY: (u, x = 0) => {
      const h = F.hb(u), f = h > 1e-6 ? Math.min(1, (x / h) ** 2) : 1;
      return F.sheer(u) + camber * h * (1 - f);
    }
  };
  F.build = (b, col) => {
    const us = range(0, 1, 24);
    // rows at fixed heights so the colour bands have crisp edges
    const rows = [];
    for (let t = 0; t <= 2; t++) rows.push([(k, s) => k + (-0.004 - k) * t / 2, col.bottom]);
    rows.push([() => -0.0035, col.boot], [() => 0.012, col.boot]);
    for (let t = 0; t <= 4; t++) rows.push([(k, s) => 0.0125 + (s - 0.0165 - 0.0125) * t / 4, col.side]);
    rows.push([(k, s) => s - 0.016, col.stripe], [(k, s) => s, col.stripe]);
    const js = rows.map((_, j) => j);
    for (const sd of [1, -1]) {
      b.add(orientOut(gridGeo(us, js, (u, j) => {
        const k = F.keelY(u), s = F.sheer(u);
        const y = Math.min(s, Math.max(k, rows[j][0](k, s)));
        return [sd * F.hb(u) * F.xf((y - k) / (s - k)), y, F.z(u), rows[j][1]];
      }), [0, 0.02, 0]), null);
    }
    // deck; a well (cockpit) is a sunken floor inside |v| < vin between u0 and u1, with
    // vertical walls made by doubling the grid lines on its edges
    const wl = col.well;
    let rowsU = us.map(u => ({ u, inU: false })), colsV = range(-1, 1, 6).map(v => ({ v, inV: false }));
    if (wl) {
      rowsU = us.filter(u => Math.abs(u - wl.u0) > 1e-4 && Math.abs(u - wl.u1) > 1e-4).map(u => ({ u, inU: u > wl.u0 && u < wl.u1 }));
      rowsU.push({ u: wl.u0, inU: false, o: 0 }, { u: wl.u0, inU: true, o: 1 }, { u: wl.u1, inU: true, o: 0 }, { u: wl.u1, inU: false, o: 1 });
      rowsU.sort((a, b) => a.u - b.u || (a.o || 0) - (b.o || 0));
      const vi = wl.vin, out = v => ({ v, inV: false }), inn = v => ({ v, inV: true });
      colsV = [out(-1), out(-(1 + vi) / 2), out(-vi), ...range(-vi, vi, 6).map(inn), out(vi), out((1 + vi) / 2), out(1)];
    }
    b.add(orientOut(gridGeo(rowsU, colsV, (r, c) => {
      const h = F.hb(r.u), floor = r.inU && c.inV;
      return [h * c.v, floor ? F.sheer(r.u) - wl.depth : F.sheer(r.u) + camber * h * (1 - c.v * c.v), F.z(r.u), floor ? wl.color : col.deck];
    }), [0, -1, 0]), null);
    // flat transom
    const k0 = F.keelY(0), s0 = F.sheer(0), h0 = F.hb(0), pts = [];
    for (let j = 12; j >= 0; j--) pts.push([h0 * F.xf(j / 12), k0 + (s0 - k0) * j / 12]);
    for (let j = 1; j <= 12; j++) pts.push([-h0 * F.xf(j / 12), k0 + (s0 - k0) * j / 12]);
    for (let i = 1; i < 6; i++) { const v = -1 + 2 * i / 6; pts.push([h0 * v, s0 + camber * h0 * (1 - v * v)]); }
    b.add(new THREE.ShapeGeometry(new THREE.Shape(V2(pts))), col.transom || col.side, [0, 0, L / 2]);
  };
  return F;
}

// A sail with a curved belly between a luff line and a leech line (both functions of height
// fraction h -> Vector3), filled to the side given by up x chord. One patch per colour band.
function addSail(b, luff, leech, depth, bands) {
  for (const [h0, h1, j0, j1, color] of bands) {
    const g = gridGeo(range(h0, h1, Math.max(2, Math.round((h1 - h0) * 16))), range(j0, j1, Math.max(2, Math.round((j1 - j0) * 9))), (h, j) => {
      const a = luff(h), c = leech(h), chord = c.clone().sub(a);
      const side = new THREE.Vector3().crossVectors(UP, chord).normalize();
      const p = a.lerp(c, j).addScaledVector(side, depth * chord.length() * Math.sin(Math.PI * Math.pow(j, 0.8)));
      return [p.x, p.y, p.z, color];
    });
    addTwoSided(b, g);
  }
}
// A rounded box (superellipsoid): cushions, consoles, canopies. e near 0 = boxy, 1 = ellipsoid.
function blobGeo(w, h, d, color, e = 0.25, nu = 8, nv = 16) {
  const f = (x, p) => Math.sign(x) * Math.pow(Math.abs(x), p);
  return orientOut(gridGeo(range(-Math.PI / 2, Math.PI / 2, nu), range(-Math.PI, Math.PI, nv), (a, o) => {
    const ca = f(Math.cos(a), e);
    return [w / 2 * ca * f(Math.cos(o), e), h / 2 * f(Math.sin(a), e), d / 2 * ca * f(Math.sin(o), e), color];
  }), [0, 0, 0]);
}
// A flat ribbon lying on the water along path(t) -> [x, z], width(t) (wake and foam).
function ribbonGeo(path, width, y, color, n = 12) {
  return orientOut(gridGeo(range(0, 1, n), [-1, 1], (t, s) => {
    const [x, z] = path(t), [x2, z2] = path(Math.min(1, t + 0.01)), [x1, z1] = path(Math.max(0, t - 0.01));
    const dx = x2 - x1, dz = z2 - z1, l = Math.hypot(dx, dz) || 1, w = width(t) * s;
    return [x - dz / l * w, y, z + dx / l * w, color(t)];
  }), [0, -1, 0]);
}
const shade = (hex, k) => '#' + new THREE.Color(hex).lerp(new THREE.Color(0, 0, 0), k).getHexString();
const RAIL = '#e9edf0';
// A craggy rock: a subdivided icosahedron pushed in and out by a position hash, flat-shaded.
function rockGeo(r, seed) {
  const g = new THREE.IcosahedronGeometry(r, 1), p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const h = Math.sin(v.x * 91.7 + v.y * 47.3 + v.z * 63.1 + seed * 12.9) * 43758.5453;
    v.multiplyScalar(1 + 0.28 * (h - Math.floor(h) - 0.5));
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals(); // non-indexed, so every facet stays flat
  return g;
}
// A torus with crisp colour bands: bands = [[a0, a1], ...] angles painted `band`, the rest `base`.
function bandedTorus(R, r, base, band, bands, nu = 28, nv = 10) {
  const us = range(0, Math.PI * 2, nu).map(a => ({ a, o: 0 }));
  for (const [a0, a1] of bands) us.push({ a: a0, o: -1, c: base }, { a: a0, o: 1, c: band }, { a: a1, o: -1, c: band }, { a: a1, o: 1, c: base });
  us.sort((x, y) => x.a - y.a || x.o - y.o);
  const inBand = a => bands.some(([a0, a1]) => a > a0 && a < a1);
  return orientOut(gridGeo(us, range(0, Math.PI * 2, nv), (u, v) => {
    const k = R + r * Math.cos(v);
    return [k * Math.cos(u.a), r * Math.sin(v), k * Math.sin(u.a), u.c || (inBand(u.a) ? band : base)];
  }), [0, 0, 0]);
}
const METAL = '#cfd5dc', RIG = '#3d434c', WOOD = '#b98a55', TEAK = '#d2a46c', TINT = '#1d2733', RUB = '#22272e';

export const FLEET = {
  w: { H: '#f7f7f2', T: '#f2c21a', C: '#e3eaf0', L: '#2a3447', S: '#ffffff' },
  b: { H: '#1f3170', T: '#ff8a1f', C: '#2d4589', L: '#0d1430', S: '#2a3f8c' }
};
const GLASS = '#8fd6ff', SKIN = '#f0c39b';

function lakePiece(color, type) {
  const { H, T, C, L, S } = FLEET[color];
  const b = new Builder();
  switch (type) {
    case 'k': { // houseboat: cabin with big windows, wooden decks, railed roof deck, canopy, slide, flag
      const F = hullForm({ L: 0.88, W: 0.56, keel: 0.05, deck: 0.065, bowRise: 0.012, transom: 0.96, camber: 0.02, mid: 0.7, bowPow: 0.45 });
      F.build(b, { bottom: L, boot: T, side: H, stripe: T, deck: '#c9a476' });
      const dy = (z, x = 0) => F.deckY(F.u(z), x);
      // cabin
      const cz0 = 0.34, cz1 = -0.18, cw = 0.42, cy0 = 0.068, cy1 = 0.3, czc = (cz0 + cz1) / 2, cl = cz0 - cz1;
      b.add(new THREE.BoxGeometry(cw, cy1 - cy0, cl), C, [0, (cy0 + cy1) / 2, czc]);
      b.add(new THREE.BoxGeometry(cw + 0.008, 0.018, cl + 0.008), T, [0, cy0 + 0.012, czc]); // skirting trim
      const win = (w, h, pos, axis) => { // framed window on a wall facing along axis ('x' or 'z')
        const [x, y, z] = pos, fr = axis === 'x' ? [0.004, h + 0.016, w + 0.016] : [w + 0.016, h + 0.016, 0.004];
        const gl = axis === 'x' ? [0.006, h, w] : [w, h, 0.006];
        b.add(new THREE.BoxGeometry(...fr), '#f4f4f0', [x, y, z]);
        b.add(new THREE.BoxGeometry(...gl), '#2f5673', [x + (axis === 'x' ? Math.sign(x) * 0.002 : 0), y, z + (axis === 'z' ? Math.sign(z) * 0.002 : 0)]);
      };
      for (const sd of [-1, 1]) for (const z of [-0.09, 0.05, 0.19]) win(0.095, 0.085, [sd * (cw / 2 + 0.001), 0.205, z], 'x');
      win(0.15, 0.17, [0, 0.165, cz1 - 0.001], 'z');                       // sliding glass door
      for (const sd of [-1, 1]) win(0.07, 0.085, [sd * 0.145, 0.205, cz1 - 0.001], 'z');
      win(0.075, 0.17, [0.09, 0.165, cz0 + 0.001], 'z');                    // back door
      b.add(new THREE.TorusGeometry(0.032, 0.011, 6, 16), '#e8452e', [-0.09, 0.2, cz0 + 0.012]); // life ring
      for (let k = 0; k < 4; k++) b.add(new THREE.TorusGeometry(0.0325, 0.0118, 6, 2, 0.35), '#ffffff', [-0.09, 0.2, cz0 + 0.012], [0, 0, k * Math.PI / 2]);
      // roof with fascia trim, railings, canopy and flag
      const ry = cy1 + 0.014, rw = 0.5, rl = 0.6, rzc = czc;
      b.add(new THREE.BoxGeometry(rw + 0.006, 0.016, rl + 0.006), T, [0, cy1 + 0.004, rzc]);
      b.add(new THREE.BoxGeometry(rw, 0.016, rl), H, [0, ry, rzc]);
      const top = ry + 0.008, rh = 0.055, ex = rw / 2 - 0.015, ez0 = rzc + rl / 2 - 0.015, ez1 = rzc - rl / 2 + 0.015;
      const corners = [[-ex, ez0], [-ex, ez1], [ex, ez1], [ex, ez0]];
      for (let i = 0; i < 3; i++) { // three sides; the back stays open for the ladder
        const [x0, z0] = corners[i], [x1, z1] = corners[i + 1], n = Math.max(2, Math.round(Math.hypot(x1 - x0, z1 - z0) / 0.12));
        b.limb([x0, top + rh, z0], [x1, top + rh, z1], 0.005, RAIL);
        b.limb([x0, top + rh * 0.5, z0], [x1, top + rh * 0.5, z1], 0.0035, RAIL, 5);
        for (let k = i ? 1 : 0; k <= n; k++) { const t = k / n; b.limb([x0 + (x1 - x0) * t, top, z0 + (z1 - z0) * t], [x0 + (x1 - x0) * t, top + rh, z0 + (z1 - z0) * t], 0.004, RAIL, 5); }
      }
      for (const [x, z] of [[-0.15, -0.14], [0.15, -0.14], [-0.15, 0.06], [0.15, 0.06]]) b.limb([x, top, z], [x, 0.5, z], 0.006, RAIL, 6);
      b.add(blobGeo(0.36, 0.028, 0.26, T, 0.18), null, [0, 0.512, -0.04]);   // canopy
      for (const sd of [-1, 1]) {                                            // loungers under it
        b.add(blobGeo(0.07, 0.022, 0.12, S, 0.3), null, [sd * 0.08, top + 0.02, -0.03]);
        b.add(blobGeo(0.07, 0.05, 0.02, S, 0.3), null, [sd * 0.08, top + 0.045, 0.035], [0.45, 0, 0]);
      }
      b.limb([0, top, 0.3], [0, 0.95, 0.3], 0.006, METAL, 6);                // flagpole
      b.add(new THREE.SphereGeometry(0.011, 8, 6), T, [0, 0.955, 0.3]);
      addTwoSided(b, gridGeo(range(0, 1, 6), [0, 1], (t, v) => [0.012 * Math.sin(t * 5), 0.84 + v * 0.075, 0.305 + t * 0.13, T]));
      // ladder up the back, and a water slide curling down the starboard side
      for (const sd of [-1, 1]) b.limb([-0.15 + sd * 0.03, cy0, cz0 + 0.012], [-0.15 + sd * 0.03, top + rh, cz0 + 0.012], 0.0045, RAIL, 5);
      for (let k = 1; k <= 5; k++) { const y = cy0 + (top - cy0) * k / 5; b.limb([-0.18, y, cz0 + 0.012], [-0.12, y, cz0 + 0.012], 0.0035, RAIL, 5); }
      // the slide is an open trough: a half-pipe swept along a curve
      const slide = new THREE.CatmullRomCurve3([[0.2, top + 0.014, 0.27], [0.3, 0.275, 0.21], [0.345, 0.185, 0.09], [0.355, 0.105, -0.03], [0.37, 0.045, -0.11], [0.41, 0.018, -0.15]].map(p => new THREE.Vector3(...p)));
      const sideV = new THREE.Vector3(), upV = new THREE.Vector3();
      addTwoSided(b, gridGeo(range(0, 1, 30), range(-0.15, Math.PI + 0.15, 8), (t, a) => {
        const c = slide.getPointAt(t), tg = slide.getTangentAt(t);
        sideV.crossVectors(tg, UP).normalize(); upV.crossVectors(sideV, tg).normalize();
        const p = c.addScaledVector(sideV, 0.026 * Math.cos(a)).addScaledVector(upV, -0.02 * Math.sin(a));
        return [p.x, p.y, p.z, T];
      }));
      // front porch: railing round the bow, two deck chairs; fenders on the hull sides
      const edge = (u, sd) => [sd * F.hb(u) * 0.9, F.deckY(u, F.hb(u) * 0.9), F.z(u)];
      const pu = [0.72, 0.8, 0.88, 0.95, 1];
      for (const sd of [-1, 1]) {
        for (let i = 0; i < pu.length - 1; i++) {
          const a = edge(pu[i], sd), c = edge(pu[i + 1], sd);
          b.limb([a[0], a[1] + 0.05, a[2]], [c[0], c[1] + 0.05, c[2]], 0.0045, RAIL, 5);
          b.limb([a[0], a[1], a[2]], [a[0], a[1] + 0.05, a[2]], 0.004, RAIL, 5);
        }
        b.add(blobGeo(0.06, 0.018, 0.06, T, 0.3), null, [sd * 0.1, dy(-0.27) + 0.03, -0.27]);
        b.add(blobGeo(0.06, 0.06, 0.016, T, 0.3), null, [sd * 0.1, dy(-0.27) + 0.06, -0.24], [0.3, 0, 0]);
        for (const z of [0.15, -0.08]) b.add(new THREE.CylinderGeometry(0.017, 0.017, 0.055, 8), '#f2f2f2', [sd * (F.hb(F.u(z)) + 0.012), 0.035, z]);
      }
      break;
    }
    case 'q': { // speedboat: a wake boat planing bow-up, sunken cockpit, wraparound windscreen, tower
      const qb = new Builder();
      const F = hullForm({ L: 0.96, W: 0.44, keel: 0.075, deck: 0.085, bowRise: 0.06, transom: 0.86, camber: 0.08, mid: 0.4 });
      const u0 = 0.1, u1 = 0.6, depth = 0.045, floorC = shade(C, 0.22);
      F.build(qb, { bottom: L, boot: T, side: H, stripe: T, deck: C, well: { u0, u1, vin: 0.8, depth, color: floorC } });
      const dy = (z, x = 0) => F.deckY(F.u(z), x), fy = z => F.sheer(F.u(z)) - depth;
      // wraparound tinted windscreen with a metal top rail
      const wsP = (s, t) => { const x = 0.185 * s, z = -0.112 + 0.075 * s * s; return [x, dy(z, x) - 0.004 + t * 0.085, z + t * 0.045]; };
      addTwoSided(qb, gridGeo(range(-1, 1, 14), [0, 1], (s, t) => [...wsP(s, t), '#4b86a8']));
      for (let i = 0; i < 8; i++) qb.limb(wsP(-1 + i / 4, 1), wsP(-1 + (i + 1) / 4, 1), 0.004, METAL, 5);
      // helm console with wheel (starboard), passenger console, bucket seats
      for (const sd of [-1, 1]) {
        qb.add(blobGeo(0.11, 0.075, 0.07, C, 0.2), null, [sd * 0.1, fy(-0.05) + 0.037, -0.055]);
        qb.add(new THREE.CylinderGeometry(0.012, 0.012, 0.03, 8), METAL, [sd * 0.1, fy(0.05) + 0.015, 0.05]);
        qb.add(blobGeo(0.1, 0.034, 0.09, S, 0.3), null, [sd * 0.1, fy(0.05) + 0.045, 0.05]);
        qb.add(blobGeo(0.1, 0.09, 0.03, S, 0.3), null, [sd * 0.1, fy(0.05) + 0.1, 0.1], [0.2, 0, 0]);
      }
      qb.add(new THREE.TorusGeometry(0.026, 0.005, 6, 18), RUB, [0.1, fy(-0.05) + 0.09, -0.02], [0.6, 0, 0]);
      qb.add(new THREE.BoxGeometry(0.07, 0.004, 0.03), '#1a2a3a', [0.1, fy(-0.05) + 0.076, -0.06], [0.4, 0, 0]); // dash screen
      // U-shaped rear lounge
      const bz = F.z(u0);
      qb.add(blobGeo(0.32, 0.035, 0.08, S, 0.3), null, [0, fy(bz) + 0.02, bz - 0.05]);
      qb.add(blobGeo(0.32, 0.07, 0.028, S, 0.3), null, [0, fy(bz) + 0.06, bz - 0.012], [-0.12, 0, 0]);
      for (const sd of [-1, 1]) qb.add(blobGeo(0.065, 0.035, 0.15, S, 0.3), null, [sd * 0.13, fy(0.24) + 0.02, 0.24]);
      // wakeboard tower with speakers and a flag
      const tz0 = 0.11, tz1 = 0.05, ty = 0.4;
      for (const sd of [-1, 1]) {
        const base = [sd * 0.19, dy(tz0, 0.19), tz0];
        qb.limb(base, [sd * 0.14, ty, tz1], 0.011, METAL);
        qb.add(new THREE.CylinderGeometry(0.019, 0.016, 0.045, 10), RUB, [sd * 0.1, ty - 0.028, tz1 + 0.012], [Math.PI / 2 - 0.4, 0, 0]);
      }
      qb.limb([-0.14, ty, tz1], [0.14, ty, tz1], 0.011, METAL);
      qb.limb([0, ty, tz1], [0, 0.62, tz1 + 0.02], 0.005, METAL, 6);
      addTwoSided(qb, gridGeo(range(0, 1, 5), [0, 1], (t, v) => [0.01 * Math.sin(t * 5), 0.555 + v * 0.06, tz1 + 0.02 + t * 0.1, T]));
      // bow rail, navigation lights, teak swim platform with ladder
      const edge = (u, sd) => { const h = F.hb(u) * 0.88; return [sd * h, F.deckY(u, h), F.z(u)]; };
      const pu = [0.72, 0.8, 0.88, 0.95, 0.99];
      for (const sd of [-1, 1]) {
        for (let i = 0; i < pu.length - 1; i++) {
          const a = edge(pu[i], sd), c = edge(pu[i + 1], sd);
          qb.limb([a[0], a[1] + 0.035, a[2]], [c[0], c[1] + 0.035, c[2]], 0.0045, METAL, 5);
          if (i % 2 === 0) qb.limb(a, [a[0], a[1] + 0.035, a[2]], 0.004, METAL, 5);
        }
        const nl = edge(0.9, sd);
        qb.add(new THREE.SphereGeometry(0.009, 6, 4), sd > 0 ? '#2ecc71' : '#e74c3c', [nl[0] * 1.05, nl[1] + 0.005, nl[2]]);
      }
      qb.add(new THREE.BoxGeometry(0.36, 0.012, 0.07), TEAK, [0, 0.02, 0.48 + 0.035]);
      for (const sd of [-1, 1]) qb.limb([sd * 0.03, 0.02, 0.545], [sd * 0.03, -0.03, 0.55], 0.004, METAL, 5);
      const boat = qb.build();
      boat.rotateX(0.06);          // bow up, planing
      boat.translate(0, 0.012, 0);
      b.add(boat, null);
      // foaming wake: prop wash narrowing astern and two spreading wake lines, broken foam
      // that fades towards the colour of the water
      const foam = (t, k) => '#' + new THREE.Color('#ffffff').lerp(new THREE.Color('#9fd6ea'), Math.min(1, Math.pow(t, 1.3) * 0.85 + (Math.sin(t * k) > 0.55 ? 0.18 : 0))).getHexString();
      b.add(ribbonGeo(t => [0, 0.47 + 0.2 * t], t => 0.1 * Math.pow(1 - t, 1.4) + 0.004, 0.012, t => foam(t, 31), 16), null);
      for (const sd of [-1, 1]) b.add(ribbonGeo(t => [sd * (0.16 + 0.16 * t + 0.04 * t * t), 0.45 + 0.22 * t], t => 0.022 * (1 - 0.5 * t), 0.013, t => foam(t, 23 + sd * 4), 16), null);
      break;
    }
    case 'r': { // lighthouse on a rocky islet: striped tower, door and windows, gallery, lantern, dome
      b.add(new THREE.CylinderGeometry(0.175, 0.195, 0.06, 22), '#a8a49b', [0, 0.04, 0]);       // stone plinth
      const rocks = [[0.2, 0.0, 0.06, 0.085], [0.13, -0.17, 0.08, 0.075], [-0.12, -0.18, 0.02, 0.08], [-0.21, 0.02, 0.04, 0.09],
        [-0.12, 0.17, 0.0, 0.075], [0.12, 0.18, 0.03, 0.07], [0.24, -0.1, -0.01, 0.055], [-0.03, 0.23, -0.01, 0.06]];
      const greys = ['#8d8a84', '#7b776f', '#9a968d', '#86827a'];
      rocks.forEach(([x, z, y, r], i) => b.add(rockGeo(r, i + 1), greys[i % 4], [x, y, z], [0, i * 1.3, 0], [1.25, 0.7, 1.1]));
      const rr = y => 0.155 - (y - 0.07) * (0.05 / 0.56);                                         // tower radius
      for (let k = 0; k < 4; k++) {
        const y0 = 0.07 + k * 0.14, y1 = y0 + 0.14;
        b.add(new THREE.LatheGeometry(V2([[rr(y0), y0], [rr(y1), y1]]), 28), k % 2 ? T : H);
      }
      // door with steps, and three windows up the side facing the owner (+z)
      b.add(new THREE.BoxGeometry(0.056, 0.09, 0.012), '#f4f4f0', [0, 0.115, rr(0.115) + 0.002]);
      b.add(new THREE.BoxGeometry(0.044, 0.08, 0.012), '#7a3b22', [0, 0.112, rr(0.112) + 0.006]);
      b.add(new THREE.BoxGeometry(0.075, 0.012, 0.035), '#a8a49b', [0, 0.072, rr(0.07) + 0.018]);
      for (const [y, a] of [[0.27, 0.35], [0.41, -0.45], [0.53, 0.3]]) {
        const d = rr(y) + 0.003;
        b.add(new THREE.BoxGeometry(0.036, 0.05, 0.006), '#f4f4f0', [Math.sin(a) * d, y, Math.cos(a) * d], [0, a, 0]);
        b.add(new THREE.BoxGeometry(0.026, 0.04, 0.006), TINT, [Math.sin(a) * (d + 0.002), y, Math.cos(a) * (d + 0.002)], [0, a, 0]);
      }
      // gallery deck with railing, lantern room with glazing bars, domed roof, vent ball and rod
      b.add(new THREE.CylinderGeometry(0.152, 0.118, 0.028, 28), L, [0, 0.642, 0]);
      for (const y of [0.668, 0.692]) b.add(new THREE.TorusGeometry(0.145, 0.004, 4, 28), L, [0, y, 0], [Math.PI / 2, 0, 0]);
      for (let k = 0; k < 14; k++) { const a = k / 14 * Math.PI * 2; b.limb([Math.sin(a) * 0.145, 0.655, Math.cos(a) * 0.145], [Math.sin(a) * 0.145, 0.692, Math.cos(a) * 0.145], 0.0035, L, 4); }
      b.add(new THREE.CylinderGeometry(0.1, 0.104, 0.042, 24), H, [0, 0.676, 0]);
      for (const y of [0.698, 0.804]) b.add(new THREE.TorusGeometry(0.088, 0.006, 4, 24), L, [0, y, 0], [Math.PI / 2, 0, 0]);
      for (let k = 0; k < 8; k++) { const a = (k + 0.5) / 8 * Math.PI * 2; b.limb([Math.sin(a) * 0.088, 0.698, Math.cos(a) * 0.088], [Math.sin(a) * 0.088, 0.804, Math.cos(a) * 0.088], 0.0045, L, 4); }
      b.add(new THREE.LatheGeometry(V2([[0.108, 0.803], [0.106, 0.818], [0.092, 0.842], [0.07, 0.862], [0.042, 0.876], [0.015, 0.882], [0, 0.883]]), 24), T);
      b.add(new THREE.CylinderGeometry(0.108, 0.108, 0.003, 24), T, [0, 0.8035, 0]);
      b.add(new THREE.SphereGeometry(0.017, 10, 8), L, [0, 0.894, 0]);
      b.limb([0, 0.9, 0], [0, 0.935, 0], 0.003, L, 4);
      b.add(new THREE.BoxGeometry(0.004, 0.004, 0.045), L, [0, 0.925, 0.006]);
      break;
    }
    case 'b': { // sailboat: a little cruising sloop on a broad reach, heeling slightly
      const F = hullForm({ L: 0.64, W: 0.27, keel: 0.065, deck: 0.055, bowRise: 0.03, transom: 0.72, camber: 0.1 });
      F.build(b, { bottom: L, boot: T, side: H, stripe: T, deck: C });
      const dy = (z, x = 0) => F.deckY(F.u(z), x);
      // cabin trunk with a sloped front, portlights and teak handrails
      const cy0 = dy(-0.07) - 0.012, ch = 0.055;
      const cab = new THREE.ExtrudeGeometry(new THREE.Shape(V2([[-0.03, 0], [-0.03, ch], [0.11, ch], [0.17, ch * 0.35], [0.17, 0]])),
        { depth: 0.15, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 2 });
      cab.rotateY(Math.PI / 2); // shape x -> -z, extrusion -> +x
      b.add(cab, C, [-0.075, cy0, 0]);
      for (const sd of [-1, 1]) {
        for (const z of [-0.09, -0.02]) b.add(new THREE.BoxGeometry(0.004, 0.016, 0.045), TINT, [sd * 0.082, cy0 + 0.034, z]);
        b.add(new THREE.BoxGeometry(0.008, 0.006, 0.11), WOOD, [sd * 0.05, cy0 + ch + 0.009, -0.04]);
      }
      // cockpit: sole, coamings, benches, tiller and a transom-hung rudder
      const kz0 = 0.07, kz1 = 0.27, kw = 0.15, ky = dy(0.17), kl = kz1 - kz0, kc = (kz0 + kz1) / 2;
      b.add(new THREE.BoxGeometry(kw, 0.006, kl), '#5b6573', [0, ky - 0.002, kc]);
      for (const sd of [-1, 1]) {
        b.add(new THREE.BoxGeometry(0.01, 0.03, kl), WOOD, [sd * kw / 2, ky + 0.008, kc]);
        b.add(new THREE.BoxGeometry(0.032, 0.012, kl - 0.02), TEAK, [sd * (kw / 2 - 0.021), ky + 0.007, kc + 0.005]);
      }
      b.add(new THREE.BoxGeometry(kw + 0.01, 0.03, 0.01), WOOD, [0, ky + 0.008, kz0]);
      b.limb([0, ky + 0.014, 0.315], [0, ky + 0.034, 0.16], 0.0055, '#8a5a2b');
      b.add(new THREE.BoxGeometry(0.008, 0.08, 0.04), L, [0, 0.0, 0.335]);
      // mast, spreaders, boom and standing rigging
      const mz = -0.06, mBase = cy0 + ch, mTop = 0.8;
      b.add(new THREE.CylinderGeometry(0.0065, 0.0095, mTop - mBase, 8), METAL, [0, (mBase + mTop) / 2, mz]);
      b.add(new THREE.SphereGeometry(0.009, 8, 6), METAL, [0, mTop, mz]);
      b.add(new THREE.BoxGeometry(0.115, 0.005, 0.008), METAL, [0, 0.47, mz]);
      const rr = 0.0032;
      b.limb([0, dy(-0.31) + 0.006, -0.312], [0, 0.72, mz - 0.006], rr, RIG, 5);           // forestay
      b.limb([0, dy(0.31) + 0.01, 0.318], [0, mTop - 0.012, mz + 0.006], rr, RIG, 5);     // backstay
      for (const sd of [-1, 1]) {
        b.limb([sd * 0.115, dy(-0.05, 0.115) + 0.004, -0.05], [sd * 0.057, 0.47, mz], rr, RIG, 5);
        b.limb([sd * 0.057, 0.47, mz], [0, 0.74, mz], rr, RIG, 5);
      }
      const gz = mz + 0.01, gy = 0.16, bl = 0.25, th = 0.7;
      const clew = new THREE.Vector3(Math.sin(th) * bl, gy + 0.008, gz + Math.cos(th) * bl);
      b.limb([0, gy, gz], [clew.x, gy, clew.z], 0.0065, METAL);
      b.limb([clew.x * 0.85, gy - 0.004, gz + Math.cos(th) * bl * 0.85], [0.04, ky + 0.02, 0.22], 0.0025, RIG, 5); // mainsheet
      // mainsail with a coloured band, and a jib with a sun-cover strip on its leech
      const head = new THREE.Vector3(0, 0.775, gz - 0.003), tack = new THREE.Vector3(0, gy + 0.008, gz - 0.002);
      addSail(b, h => tack.clone().lerp(head, h), h => clew.clone().lerp(head, h), 0.09,
        [[0, 0.3, 0, 1, S], [0.3, 0.36, 0, 1, T], [0.36, 1, 0, 1, S]]);
      const jt = new THREE.Vector3(0, dy(-0.3) + 0.012, -0.3), jh = jt.clone().lerp(new THREE.Vector3(0, 0.72, mz - 0.006), 0.88);
      const jc = new THREE.Vector3(0.11, 0.135, -0.03);
      addSail(b, h => jt.clone().lerp(jh, h), h => jc.clone().lerp(jh, h), 0.1, [[0, 1, 0, 0.84, S], [0, 1, 0.84, 1, T]]);
      b.limb([jc.x, jc.y, jc.z], [0.11, dy(0.08, 0.11) + 0.01, 0.08], 0.0025, RIG, 5); // jib sheet
      b.add(triGeo([[0, 0], [0, 0.03], [0.075, 0.015]], 0.003), T, [0, mTop - 0.04, mz], [0, -Math.PI / 2, 0]); // pennant
      const g = b.build();
      g.rotateZ(-0.09); // heeling away from the wind
      return g;
    }
    case 'n': { // jet ski: deep-V hull, sculpted hood, saddle seat, and a rider leaning into a turn
      const F = hullForm({ L: 0.6, W: 0.28, keel: 0.05, deck: 0.06, bowRise: 0.035, transom: 0.86, camber: 0.05, mid: 0.5 });
      F.build(b, { bottom: L, boot: T, side: H, stripe: RUB, deck: C });
      const dy = (z, x = 0) => F.deckY(F.u(z), x);
      // hood: rounded rear face, peaks over the handlebars, slopes down to the bow; racing stripe
      const cz0 = -0.035, cz1 = -0.29, sw = 0.2, sE = 0.004, PI2 = Math.PI / 2;
      const ang = [0, 0.3, 0.6, 0.9, 1.15, PI2 - sw - sE, PI2 - sw, PI2, PI2 + sw, PI2 + sw + sE, 2, 2.25, 2.55, 2.85, Math.PI];
      b.add(orientOut(gridGeo(range(0, 1, 22), ang, (s, a) => {
        const z = cz0 + (cz1 - cz0) * s, u = F.u(z), r = Math.sqrt(Math.min(1, s / 0.1));
        const w = Math.min(F.hb(u) * 0.86, 0.105) * r;
        const hgt = (s < 0.3 ? 0.105 : 0.105 * (1 - Math.pow((s - 0.3) / 0.7, 1.3))) * r + 0.004;
        const ca = Math.cos(a);
        return [w * Math.sign(ca) * Math.pow(Math.abs(ca), 0.6), F.deckY(u) - 0.006 + hgt * Math.pow(Math.sin(a), 0.7), z,
          Math.abs(a - PI2) <= sw + 1e-9 ? T : H];
      }), [0, 0, -0.15]), null);
      // saddle seat with rounded ends and a stripe of piping
      const sz0 = 0.235, sz1 = -0.045;
      const sAng = [0, 0.18, 0.19, 0.5, 0.9, 1.3, PI2, 1.85, 2.25, 2.65, Math.PI - 0.19, Math.PI - 0.18, Math.PI];
      b.add(orientOut(gridGeo(range(0, 1, 18), sAng, (s, a) => {
        const z = sz0 + (sz1 - sz0) * s, e = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(2 * s - 1), 6)), 1 / 6);
        const w = 0.06 * e, hgt = 0.055 * Math.sqrt(e), ca = Math.cos(a);
        return [w * Math.sign(ca) * Math.pow(Math.abs(ca), 0.5), dy(z) - 0.004 + hgt * Math.pow(Math.sin(a), 0.5), z,
          (a < 0.185 || a > Math.PI - 0.185) ? T : '#1d232b'];
      }), [0, 0, 0.1]), null);
      // steering column, handlebars, grips, mirrors, windscreen
      b.limb([0, 0.165, -0.08], [0, 0.205, -0.062], 0.012, RUB);
      b.limb([-0.1, 0.212, -0.058], [0.1, 0.212, -0.058], 0.0065, METAL);
      for (const sd of [-1, 1]) {
        b.limb([sd * 0.075, 0.212, -0.058], [sd * 0.108, 0.212, -0.058], 0.011, RUB);
        b.limb([sd * 0.055, 0.19, -0.09], [sd * 0.085, 0.228, -0.1], 0.003, RUB, 5);
        b.add(new THREE.BoxGeometry(0.03, 0.018, 0.006), RUB, [sd * 0.09, 0.234, -0.1]);
      }
      b.add(new THREE.BoxGeometry(0.1, 0.035, 0.004), '#35556e', [0, 0.195, -0.105], [0.6, 0, 0]);
      // grab handle and jet nozzle at the stern
      b.add(new THREE.TorusGeometry(0.035, 0.0065, 6, 12, Math.PI), RUB, [0, dy(0.265), 0.265]);
      b.add(new THREE.CylinderGeometry(0.016, 0.02, 0.04, 10), '#3a3f45', [0, 0.004, 0.31], [Math.PI / 2, 0, 0]);
      // rider: life vest with straps, cap and sunglasses, hands on the grips, feet in the footwells
      const hip = [0, 0.145, 0.075], sh = [0, 0.28, -0.005], hd = [0, 0.338, -0.028];
      b.capsule(hip, sh, 0.05, T, [1.25, 1, 0.9]);
      for (const sd of [-1, 1]) b.limb([sd * 0.03, hip[1] + 0.03, hip[2] + 0.05], [sd * 0.03, sh[1] - 0.01, sh[2] + 0.045], 0.006, RUB, 5);
      b.limb(sh, hd, 0.018, SKIN);
      b.add(new THREE.SphereGeometry(0.045, 12, 10), SKIN, hd);
      b.add(new THREE.SphereGeometry(0.048, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), H, [hd[0], hd[1] + 0.008, hd[2] + 0.004], [-0.25, 0, 0]);
      b.add(new THREE.BoxGeometry(0.06, 0.006, 0.04), H, [hd[0], hd[1] + 0.02, hd[2] - 0.05], [0.1, 0, 0]);
      b.add(new THREE.BoxGeometry(0.066, 0.009, 0.01), '#1a2a3a', [hd[0], hd[1] + 0.004, hd[2] - 0.042]);
      const deckF = dy(0.04, 0.092);
      for (const sd of [-1, 1]) {
        const shd = [sd * 0.07, sh[1] - 0.01, sh[2]], elb = [sd * 0.115, 0.232, -0.035], grip = [sd * 0.095, 0.212, -0.058];
        b.limb(shd, elb, 0.017, SKIN).limb(elb, grip, 0.015, SKIN);
        b.add(new THREE.SphereGeometry(0.017, 8, 6), SKIN, grip);
        const hp = [sd * 0.04, hip[1], hip[2]], knee = [sd * 0.085, 0.16, 0.0], ank = [sd * 0.092, deckF + 0.02, 0.045];
        b.limb(hp, knee, 0.025, L).limb(knee, ank, 0.019, SKIN);
        b.add(new THREE.SphereGeometry(0.021, 8, 6), SKIN, knee);
        b.add(new THREE.BoxGeometry(0.03, 0.018, 0.055), '#2b2f36', [sd * 0.092, deckF + 0.01, 0.03]);
      }
      const g = b.build();
      g.rotateZ(0.1); // leaning into a turn
      return g;
    }
    default: { // swimmer lounging in an inner tube with a drink: leaning back, legs over the front
      b.add(bandedTorus(0.16, 0.062, H, T, [0, 1, 2, 3].map(k => [k * Math.PI / 2 + 0.38, k * Math.PI / 2 + 0.8]), 24, 8), null, [0, 0.03, 0]);
      const TOP = T, SUIT = L, HAT = '#e6d3a3';
      b.add(new THREE.SphereGeometry(0.05, 8, 5), SUIT, [0, 0.015, 0.03], [0, 0, 0], [1.1, 0.7, 1.05]);  // seat in the hole
      b.capsule([0, 0.035, 0.045], [0, 0.165, 0.105], 0.047, TOP, [1.22, 1, 0.82]);                  // torso, leaning back
      b.limb([0, 0.17, 0.108], [0, 0.205, 0.12], 0.017, SKIN, 6);                                    // neck
      const hd = [0, 0.232, 0.125];
      b.add(new THREE.SphereGeometry(0.046, 10, 8), SKIN, hd);
      b.add(new THREE.BoxGeometry(0.062, 0.012, 0.01), '#1a2a3a', [0, hd[1] + 0.006, hd[2] - 0.042], [-0.25, 0, 0]); // sunglasses
      // straw sun hat with a ribbon in the fleet colour, tipped back
      b.add(new THREE.CylinderGeometry(0.085, 0.085, 0.006, 14), HAT, [0, hd[1] + 0.032, hd[2] + 0.008], [0.3, 0, 0]);
      b.add(new THREE.CylinderGeometry(0.04, 0.047, 0.036, 12), HAT, [0, hd[1] + 0.05, hd[2] + 0.014], [0.3, 0, 0]);
      b.add(new THREE.CylinderGeometry(0.0475, 0.048, 0.01, 12, 1, true), T, [0, hd[1] + 0.039, hd[2] + 0.011], [0.3, 0, 0]);
      for (const sd of [-1, 1]) {
        // arms resting on the tube; the right hand holds a cup with a straw
        const sh = [sd * 0.062, 0.152, 0.098], el = [sd * 0.15, 0.104, 0.07], hand = [sd * 0.175, 0.11, -0.02];
        b.limb(sh, el, 0.017, SKIN, 6).limb(el, hand, 0.015, SKIN, 6);
        b.add(new THREE.SphereGeometry(0.017, 6, 4), SKIN, hand);
        // legs: shorts, knees over the front of the tube, feet dangling in the water
        const hp = [sd * 0.038, 0.02, 0.0], kn = [sd * 0.058, 0.115, -0.145], an = [sd * 0.064, 0.0, -0.205];
        b.limb(hp, kn, 0.026, SUIT, 7).limb(kn, an, 0.021, SKIN, 6);
        b.add(new THREE.SphereGeometry(0.021, 6, 4), SKIN, kn);
      }
      const cup = [0.178, 0.135, -0.03];
      b.add(new THREE.CylinderGeometry(0.022, 0.016, 0.06, 12), '#d63b2f', cup);
      b.add(new THREE.CylinderGeometry(0.0225, 0.0225, 0.01, 12), '#ffffff', [cup[0], cup[1] + 0.026, cup[2]]);
      b.limb([cup[0], cup[1] + 0.02, cup[2]], [cup[0] - 0.008, cup[1] + 0.065, cup[2] + 0.004], 0.003, T, 4);       // straw
      b.add(new THREE.ConeGeometry(0.028, 0.014, 10), '#3ec1c9', [cup[0] + 0.012, cup[1] + 0.062, cup[2] - 0.004]); // paper umbrella
      b.limb([cup[0] + 0.004, cup[1] + 0.02, cup[2]], [cup[0] + 0.012, cup[1] + 0.058, cup[2] - 0.004], 0.0018, '#ffffff', 4);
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

// ------------------------------------------------------------------ boat models
// The Lake Day queen is a speedboat model from Models/. Each file is loaded once, and every
// queen on the board (promoted ones too) is a clone sharing its geometry and materials.
// Until a model arrives, or if it fails to load, that side keeps the queen built in code.
// A model fits a 1 x 1 square, sits on y = 0, is centred and points its bow at +z; pieces
// here face -z, so it is turned half a circle. Its crown is a child node named "Crown", so
// it is cloned, shadowed and picked along with the boat.
const SQUARE = 1; // board square size (see sqToXZ in scene3d.js)
const QUEEN_FILES = { w: 'speedboat-white.glb', b: 'speedboat-navy.glb' };
const queenModels = { w: null, b: null };

export function loadQueenModels() {
  const loader = new GLTFLoader();
  return Promise.all(Object.entries(QUEEN_FILES).map(([color, file]) =>
    loader.loadAsync(new URL('./Models/' + file, import.meta.url).href).then(gltf => {
      const model = gltf.scene;
      if (!model.getObjectByName('Crown')) console.warn(`Chess 3D: ${file} has no "Crown" object.`);
      model.rotation.y = Math.PI;
      model.scale.setScalar(SQUARE);
      model.traverse(o => { if (o.isMesh) o.castShadow = !o.material.transparent; }); // glass casts none
      queenModels[color] = model;
    }, err => console.warn(`Chess 3D: could not load ${file}, using the built-in queen.`, err))));
}

let lampMat = null, haloMat = null, lampGeo = null;
export function setHaloTexture(tex) {
  haloMat = new THREE.SpriteMaterial({ map: tex, color: 0xffe27a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.9 });
}

// A Group holding the piece mesh (plus the glowing lamp for a lighthouse), or a clone of
// the boat model for a Lake Day queen.
export function buildPieceObject(theme, color, type, material) {
  const group = new THREE.Group();
  const model = theme === 'lake' && type === 'q' ? queenModels[color] : null;
  if (model) {
    group.add(model.clone());
    return group;
  }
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
