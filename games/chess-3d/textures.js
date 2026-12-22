// textures.js - every texture is painted on a canvas in code (no image files).
import * as THREE from 'three';

let ANISO = 4;
export function setAnisotropy(a) { ANISO = a; }

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

// Small deterministic random generator so textures look the same every visit.
export function rand(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

function toTexture(canvas, { repeat = null, color = true } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
  }
  t.anisotropy = ANISO;
  return t;
}

// Wavy wood-grain lines inside a rectangle.
function grain(ctx, x, y, w, h, base, rgb, r, vertical, count = 36) {
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  ctx.fillStyle = base; ctx.fillRect(x, y, w, h);
  const across = vertical ? w : h, along = vertical ? h : w;
  for (let i = 0; i < count; i++) {
    const p = r() * across, amp = 0.5 + r() * 3, fq = 0.004 + r() * 0.02, ph = r() * 6.28;
    ctx.strokeStyle = `rgba(${rgb},${(0.04 + r() * 0.16).toFixed(3)})`;
    ctx.lineWidth = 0.6 + r() * 2.2;
    ctx.beginPath();
    for (let t = -4; t <= along + 4; t += 6) {
      const o = Math.sin(t * fq + ph) * amp + Math.sin(t * fq * 3.1 + ph) * amp * 0.3;
      if (vertical) ctx.lineTo(x + p + o, y + t); else ctx.lineTo(x + t, y + p + o);
    }
    ctx.stroke();
  }
  ctx.restore();
}

// Canvas row 0 is rank 8, column 0 is file a (matches a plane laid flat with -PI/2 on X).
export function classicBoard() {
  const S = 1024, q = S / 8, c = makeCanvas(S, S), ctx = c.getContext('2d'), r = rand(7);
  for (let rank = 0; rank < 8; rank++) {
    for (let f = 0; f < 8; f++) {
      const light = (f + rank) % 2 === 1, x = f * q, y = (7 - rank) * q;
      if (light) grain(ctx, x, y, q, q, '#e4c999', '150,105,55', r, (f + rank) % 4 === 1, 26);
      else grain(ctx, x, y, q, q, '#6a4125', '25,12,4', r, (f + rank) % 4 === 0, 30);
    }
  }
  const g = ctx.createLinearGradient(0, 0, S, S);
  g.addColorStop(0, 'rgba(255,255,255,0.06)'); g.addColorStop(1, 'rgba(0,0,0,0.07)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  ctx.strokeStyle = 'rgba(20,10,0,0.35)'; ctx.lineWidth = 1.5;
  for (let i = 1; i < 8; i++) {
    ctx.beginPath(); ctx.moveTo(i * q, 0); ctx.lineTo(i * q, S); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i * q); ctx.lineTo(S, i * q); ctx.stroke();
  }
  return toTexture(c);
}

export function walnut(repeat = [0.25, 0.25]) {
  const S = 512, c = makeCanvas(S, S), ctx = c.getContext('2d');
  grain(ctx, 0, 0, S, S, '#5a361d', '20,8,2', rand(11), false, 90);
  grain(ctx, 0, 0, S, S, 'rgba(0,0,0,0)', '140,90,50', rand(12), false, 25);
  return toTexture(c, { repeat });
}

export function tableWood() {
  const S = 512, c = makeCanvas(S, S), ctx = c.getContext('2d');
  grain(ctx, 0, 0, S, S, '#3b2416', '10,4,0', rand(21), false, 80);
  return toTexture(c, { repeat: [6, 6] });
}

// Rank/file letters for the frame. style: 'carved' (Classic) or 'painted' (Lake Day dock).
// The plane is `size` units across; the frame band is `band` units wide.
export function labels(style, size, band) {
  const S = 1024, U = S / size, c = makeCanvas(S, S), ctx = c.getContext('2d');
  ctx.font = `bold ${Math.round(U * 0.5)}px Georgia, "Times New Roman", serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const edge = (size - 8) / 2, mid = edge - band / 2;
  const draw = (txt, x, y, rot) => {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
    if (style === 'carved') {
      ctx.fillStyle = 'rgba(255,215,160,0.35)'; ctx.fillText(txt, 1.5, 1.5);
      ctx.fillStyle = 'rgba(22,10,3,0.88)'; ctx.fillText(txt, 0, 0);
    } else {
      ctx.fillStyle = 'rgba(60,30,8,0.45)'; ctx.fillText(txt, 1.5, 2);
      ctx.fillStyle = '#fff6e0'; ctx.fillText(txt, 0, 0);
    }
    ctx.restore();
  };
  for (let i = 0; i < 8; i++) {
    const along = (edge + i + 0.5) * U;
    draw('abcdefgh'[i], along, S - mid * U, 0);          // White's edge
    draw('abcdefgh'[i], along, mid * U, Math.PI);        // Black's edge, readable from Black's side
    draw(String(8 - i), mid * U, along, 0);              // left edge
    draw(String(8 - i), S - mid * U, along, Math.PI);    // right edge
  }
  return toTexture(c);
}

export function lakeBoard() {
  const S = 1024, q = S / 8, c = makeCanvas(S, S), ctx = c.getContext('2d'), r = rand(5);
  for (let rank = 0; rank < 8; rank++) {
    for (let f = 0; f < 8; f++) {
      const light = (f + rank) % 2 === 1, x = f * q, y = (7 - rank) * q;
      const g = ctx.createLinearGradient(x, y, x + q, y + q);
      if (light) { g.addColorStop(0, '#74e4d8'); g.addColorStop(1, '#3fc2bd'); }
      else { g.addColorStop(0, '#2a82bd'); g.addColorStop(1, '#175c93'); }
      ctx.fillStyle = g; ctx.fillRect(x, y, q, q);
      // soft sunlit caustic blobs
      for (let k = 0; k < (light ? 10 : 5); k++) {
        ctx.fillStyle = `rgba(255,255,255,${(light ? 0.05 : 0.03) + r() * 0.05})`;
        ctx.beginPath();
        ctx.ellipse(x + r() * q, y + r() * q, 6 + r() * 16, 3 + r() * 8, r() * 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.28)'; ctx.lineWidth = 2;
  for (let i = 1; i < 8; i++) {
    ctx.beginPath(); ctx.moveTo(i * q, 0); ctx.lineTo(i * q, S); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i * q); ctx.lineTo(S, i * q); ctx.stroke();
  }
  return toTexture(c);
}

// Tileable water normal map from a sum of sine waves with whole-number frequencies.
export function waterNormal() {
  const N = 256, c = makeCanvas(N, N), ctx = c.getContext('2d'), r = rand(3);
  const waves = [];
  for (let k = 0; k < 9; k++) {
    waves.push({ kx: Math.round(r() * 6) - 3 || 1, ky: Math.round(r() * 6) - 3 || 2, a: 0.6 + r(), ph: r() * 6.28 });
  }
  const h = new Float32Array(N * N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      let v = 0;
      for (const w of waves) v += w.a * Math.sin(2 * Math.PI * (w.kx * x + w.ky * y) / N + w.ph);
      h[y * N + x] = v;
    }
  }
  const img = ctx.createImageData(N, N), d = img.data, s = 2.2;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const dx = h[y * N + ((x + 1) % N)] - h[y * N + ((x + N - 1) % N)];
      const dy = h[((y + 1) % N) * N + x] - h[((y + N - 1) % N) * N + x];
      let nx = -dx * s * 0.05, ny = -dy * s * 0.05, nz = 1;
      const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
      const i = (y * N + x) * 4;
      d[i] = (nx * 0.5 + 0.5) * 255; d[i + 1] = (ny * 0.5 + 0.5) * 255; d[i + 2] = (nz * 0.5 + 0.5) * 255; d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return toTexture(c, { repeat: [3, 3], color: false });
}

export function sand() {
  const S = 256, c = makeCanvas(S, S), ctx = c.getContext('2d'), r = rand(9);
  ctx.fillStyle = '#e3c992'; ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 2600; i++) {
    const v = r();
    ctx.fillStyle = v < 0.5 ? `rgba(150,110,60,${0.1 + r() * 0.2})` : `rgba(255,245,215,${0.15 + r() * 0.3})`;
    ctx.fillRect(r() * S, r() * S, 1 + r() * 2, 1 + r() * 2);
  }
  return toTexture(c, { repeat: [30, 30] });
}

export function planks() {
  const W = 512, H = 512, c = makeCanvas(W, H), ctx = c.getContext('2d'), r = rand(17);
  const rows = 8, ph = H / rows;
  const bases = ['#b07c46', '#a5713d', '#ba8850', '#9c6a38', '#b38049'];
  for (let i = 0; i < rows; i++) {
    let x = -r() * 200;
    while (x < W) {
      const len = 180 + r() * 220;
      grain(ctx, x, i * ph, len, ph, bases[Math.floor(r() * bases.length)], '70,40,12', r, false, 10);
      ctx.fillStyle = 'rgba(50,25,5,0.7)'; ctx.fillRect(x, i * ph, 2, ph);
      ctx.fillStyle = 'rgba(40,30,25,0.8)';
      ctx.beginPath(); ctx.arc(x + 8, i * ph + ph * 0.3, 1.8, 0, 7); ctx.arc(x + 8, i * ph + ph * 0.7, 1.8, 0, 7); ctx.fill();
      x += len;
    }
    ctx.fillStyle = 'rgba(45,22,4,0.75)'; ctx.fillRect(0, i * ph, W, 2);
  }
  return toTexture(c, { repeat: [0.35, 0.35] });
}

// Equirectangular sky with a warm afternoon sun at direction `sun` (normalized Vector3).
export function sky(sun) {
  const W = 1024, H = 512, c = makeCanvas(W, H), ctx = c.getContext('2d'), r = rand(13);
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#3f8fd6'); g.addColorStop(0.35, '#86c3ee'); g.addColorStop(0.49, '#ffe3b5');
  g.addColorStop(0.5, '#e9d3a3'); g.addColorStop(1, '#c9b48a');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // clouds
  for (let i = 0; i < 26; i++) {
    const cx = r() * W, cy = H * (0.12 + r() * 0.3), w = 40 + r() * 90;
    ctx.fillStyle = `rgba(255,255,255,${0.25 + r() * 0.3})`;
    for (let k = 0; k < 5; k++) {
      ctx.beginPath(); ctx.ellipse(cx + (r() - 0.5) * w, cy + (r() - 0.5) * 10, w * (0.3 + r() * 0.3), 6 + r() * 8, 0, 0, Math.PI * 2); ctx.fill();
    }
  }
  // sun (three.js equirect: u = atan2(z, x) / 2PI + 0.5, v = asin(y) / PI + 0.5)
  const u = Math.atan2(sun.z, sun.x) / (2 * Math.PI) + 0.5, v = Math.asin(sun.y) / Math.PI + 0.5;
  const sx = u * W, sy = (1 - v) * H;
  const sg = ctx.createRadialGradient(sx, sy, 0, sx, sy, 140);
  sg.addColorStop(0, 'rgba(255,255,240,1)'); sg.addColorStop(0.08, 'rgba(255,245,200,1)');
  sg.addColorStop(0.25, 'rgba(255,215,140,0.5)'); sg.addColorStop(1, 'rgba(255,200,120,0)');
  ctx.fillStyle = sg; ctx.fillRect(sx - 150, sy - 150, 300, 300);
  const t = toTexture(c);
  t.mapping = THREE.EquirectangularReflectionMapping;
  return t;
}

// Soft studio-like environment for glossy Classic pieces.
export function room() {
  const W = 512, H = 256, c = makeCanvas(W, H), ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#fff6e8'); g.addColorStop(0.45, '#8a7460'); g.addColorStop(1, '#1e150f');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(255,255,250,0.9)'; ctx.fillRect(W * 0.3, 8, W * 0.4, 30);
  ctx.fillStyle = 'rgba(255,240,220,0.5)'; ctx.fillRect(W * 0.8, 60, 60, 50);
  const t = toTexture(c);
  t.mapping = THREE.EquirectangularReflectionMapping;
  return t;
}

export function softDot() {
  const S = 64, c = makeCanvas(S, S), ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.4, 'rgba(255,255,255,0.8)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  return toTexture(c);
}

export function cursorFrame() {
  const S = 128, c = makeCanvas(S, S), ctx = c.getContext('2d');
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 12;
  ctx.strokeRect(8, 8, S - 16, S - 16);
  return toTexture(c);
}
