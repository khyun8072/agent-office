#!/usr/bin/env node
// Generates placeholder Codex-pet-contract sprite sheets (no deps).
// Sheet: 8 cols x 9 rows, cell 192x208. Art drawn on a 24x26 logical grid scaled x8. Alpha is 0 or 255 only.
'use strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const CW = 192, CH = 208, COLS = 8, S = 8, GW = 24, GH = 26;
const ROW_FRAMES = [6, 8, 8, 4, 5, 8, 6, 6, 6];

// ---------- PNG encoder ----------
const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(buf) { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePng(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// ---------- logical canvas ----------
function hex(h) { return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; }
class Grid {
  constructor() { this.px = new Array(GW * GH).fill(null); this.oy = 0; this.ox = 0; }
  set(x, y, c) { x += this.ox; y += this.oy; if (x >= 0 && x < GW && y >= 0 && y < GH) this.px[y * GW + x] = c; }
  rect(x, y, w, h, c) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c); }
  span(y, x0, x1, c) { this.rect(x0, y, x1 - x0 + 1, 1, c); }
}

const C = {
  ink: '#1c1a1a', white: '#ffffff', grey: '#9aa3ad', dgrey: '#5b636d', lgrey: '#d9dee3', paper: '#fffdf5',
  claude: '#d97757', claudeD: '#b4563a', claudeL: '#e99478',
  codex: '#5b8def', codexL: '#8fb5ff', codexD: '#3a67cf', visor: '#14213d', cyan: '#7fe3ff', body: '#e9f0ff', bodyD: '#b9c8ec',
  wood: '#a9743f', gold: '#f2c14e', red: '#e0505a',
};

// ---------- pose per (row, frame) ----------
// pose: dy, dx, blink, face(-1,0,1), armL/armR ('down'|'up'|'out'|'front'), leg(0|1|2 walk phase), tuck, slump, prop, q
function pose(row, f) {
  const p = { dy: 0, dx: 0, blink: false, face: 0, armL: 'down', armR: 'down', leg: 0, tuck: false, slump: 0, prop: null, q: false, sweat: false };
  switch (row) {
    case 0: p.dy = [0, 0, 1, 1, 0, 0][f]; p.blink = f === 4; break;
    case 1: case 2: {
      const d = row === 1 ? 1 : -1; p.face = d; p.dy = f % 2 ? -1 : 0; p.leg = 1 + (f % 2);
      p.armL = f % 2 ? 'front' : 'down'; p.armR = f % 2 ? 'down' : 'front'; break;
    }
    case 3: p.armR = 'up'; p.armL = 'down'; p.dy = f % 2 ? 0 : -1; p.armWave = f % 2; p.blink = f === 3; break;
    case 4: p.dy = [0, -2, -4, -2, 0][f]; p.armL = p.armR = f === 0 || f === 4 ? 'down' : 'up'; p.tuck = f >= 1 && f <= 3; break;
    case 5: p.slump = 2; p.dy = 0; p.q = f % 4 < 3; p.sweat = f % 2 === 1; p.armL = p.armR = 'down'; p.face = 0; p.xeyes = true; break;
    case 6: p.dy = f % 2 && f > 1 ? 1 : 0; p.armL = p.armR = 'front'; p.prop = 'clipboard'; p.blink = f === 5; p.flip = f === 3; break;
    case 7: p.dy = 0; p.armL = p.armR = 'front'; p.prop = 'laptop'; p.typing = f; p.blink = f === 5; p.face = 0; break;
    case 8: p.dy = f % 3 === 2 ? 1 : 0; p.armL = 'front'; p.armR = 'out'; p.prop = 'review'; p.mf = f; p.blink = f === 5; break;
  }
  return p;
}

// ---------- Claude ("Clawd"-like) ----------
function drawClaude(g, p) {
  const { claude: B, claudeD: D, claudeL: L, ink } = C;
  g.oy = p.dy; g.ox = p.dx;
  const slump = p.slump; // lowers body, shortens legs
  const top = 10 + slump;
  // legs: 4 stubby
  const legH = 4 - slump;
  const legXs = [7, 9, 14, 16];
  legXs.forEach((x, i) => {
    let lh = legH, ly = 20;
    if (p.leg) { const up = (i + p.leg) % 2 === 0; if (up) lh -= 1; }
    if (p.tuck) { lh = 2; ly = 19; }
    g.rect(x, ly, 2, lh, B); g.rect(x, ly + lh - 1, 2, 1, D);
  });
  // body
  g.rect(6, top, 12, 10, B);
  g.rect(6, top + 9, 12, 1, D);
  g.rect(6, top, 12, 1, L);
  g.rect(17, top + 1, 1, 9, D);
  // eyes
  const ex = p.face === 1 ? 1 : p.face === -1 ? -1 : 0;
  const ey = top + 3;
  if (p.xeyes) { for (const x of [8, 14]) { g.set(x + ex, ey, ink); g.set(x + 1 + ex, ey + 1, ink); g.set(x + 1 + ex, ey, ink); g.set(x + ex, ey + 1, ink); g.set(x + ex, ey, ink); } g.rect(10, ey + 3, 4, 1, ink); }
  else if (p.blink) { g.rect(8 + ex, ey + 1, 2, 1, ink); g.rect(14 + ex, ey + 1, 2, 1, ink); }
  else { g.rect(8 + ex, ey, 2, 2, ink); g.rect(14 + ex, ey, 2, 2, ink); }
  arms(g, p, { lx: 4, rx: 18, y: top + 3, w: 2, col: B, dark: D, bodyL: 6, bodyR: 17 });
  props(g, p, top);
}

// ---------- Codex-like ----------
function drawCodex(g, p) {
  const { codex: B, codexL: L, codexD: D, visor: V, cyan: E, body: BO, bodyD: BD } = C;
  g.oy = p.dy; g.ox = p.dx;
  const slump = p.slump;
  const hy = slump; // head offset
  // legs
  const legH = 3 - (slump ? 1 : 0);
  [[9, 0], [13, 1]].forEach(([x, i]) => {
    let lh = legH, ly = 21;
    if (p.leg) { const up = (i + p.leg) % 2 === 0; if (up) lh -= 1; }
    if (p.tuck) { lh = 2; ly = 20; }
    g.rect(x, ly, 2, lh, BD); g.rect(x - (i ? 0 : 1), ly + lh - 1, 3, 1, D);
  });
  // chest body
  g.rect(8, 17 + (slump ? 1 : 0), 8, 4 - (slump ? 1 : 0) + (slump ? 0 : 0), BO);
  g.rect(8, 20, 8, 1, BD);
  // >_ mark
  const cy = 18 + (slump ? 1 : 0);
  g.set(10, cy, V); g.set(11, cy + 1, V); g.set(10, cy + 2 > 20 ? 20 : cy + 2, V); g.rect(12, cy + 2 > 20 ? 20 : cy + 2, 2, 1, V);
  // head (cloud)
  const rows = [[5, [[7, 9], [14, 16]]], [6, [[5, 18]]]];
  for (let y = 7; y <= 14; y++) rows.push([y, [[4, 19]]]);
  rows.push([15, [[5, 18]]], [16, [[7, 16]]]);
  rows.forEach(([y, spans]) => spans.forEach(([a, b]) => g.span(y + hy, a, b, B)));
  g.span(6 + hy, 5, 18, L); g.span(5 + hy, 7, 9, L); g.span(5 + hy, 14, 16, L);
  g.span(16 + hy, 7, 16, D); g.span(15 + hy, 5, 18, D);
  g.rect(19, 8 + hy, 1, 7, D);
  // visor
  for (let y = 8; y <= 13; y++) { const a = y === 8 || y === 13 ? 7 : 6; const b = y === 8 || y === 13 ? 16 : 17; g.span(y + hy, a, b, V); }
  // eyes (curved arcs)
  const ex = p.face === 1 ? 1 : p.face === -1 ? -1 : 0;
  const ey = 10 + hy;
  const eye = (x) => { if (p.blink) { g.rect(x + ex, ey + 1, 3, 1, E); } else if (p.xeyes) { g.set(x + ex, ey, E); g.set(x + 2 + ex, ey, E); g.set(x + 1 + ex, ey + 1, E); g.set(x + ex, ey + 2, E); g.set(x + 2 + ex, ey + 2, E); } else { g.set(x + ex, ey + 1, E); g.set(x + 1 + ex, ey, E); g.set(x + 2 + ex, ey + 1, E); } };
  eye(8); eye(13);
  arms(g, p, { lx: 6, rx: 16, y: 18 + (slump ? 1 : 0), w: 2, col: BO, dark: BD, bodyL: 8, bodyR: 15, hand: D });
  props(g, p, 17);
}

function arms(g, p, o) {
  const one = (side, mode) => {
    const left = side === 'L';
    const x = left ? o.lx : o.rx;
    const y = o.y;
    if (mode === 'down') { g.rect(x, y, o.w, 3, o.col); g.rect(x, y + 2, o.w, 1, o.dark); }
    else if (mode === 'up') {
      const w = p.armWave && !left ? 1 : 0; // wave wiggle
      g.rect(x + (left ? -1 : 1) + (left ? 0 : w), y - 5, o.w, 6, o.col); g.rect(x + (left ? -1 : 1) + (left ? 0 : w), y - 5, o.w, 1, o.dark);
    }
    else if (mode === 'out') { g.rect(left ? x - 2 : x, y, 4, 2, o.col); g.rect(left ? x - 2 : x + 3, y, 1, 2, o.dark); }
    else if (mode === 'front') { g.rect(left ? o.bodyL - 1 : o.bodyR - 2, y + 2, 4, 2, o.col); g.rect(left ? o.bodyL - 1 : o.bodyR - 2, y + 3, 4, 1, o.dark); }
  };
  one('L', p.armL); one('R', p.armR);
}

function props(g, p, top) {
  const { ink, white, grey, dgrey, lgrey, paper, wood, gold, red } = C;
  if (p.prop === 'laptop') {
    // open laptop seen from behind: lid (grey) over keys, in front of the torso
    g.rect(5, 15, 14, 5, dgrey); g.rect(5, 15, 14, 1, grey);
    g.rect(11, 17, 2, 1, lgrey); // logo
    g.rect(4, 20, 16, 2, grey); g.rect(4, 21, 16, 1, dgrey);
    const t = p.typing | 0;
    g.rect(t % 2 ? 7 : 15, 19, 2, 1, C.cyan); // key flash
    g.rect(t % 2 ? 6 : 16, 19, 2, 2, dgrey);
  } else if (p.prop === 'clipboard') {
    const x = p.flip ? 11 : 9, y = 14;
    g.rect(x, y, 7, 9, wood); g.rect(x + 1, y + 1, 5, 7, paper); g.rect(x + 2, y - 1, 3, 2, grey);
    g.rect(x + 2, y + 3, 3, 1, grey); g.rect(x + 2, y + 5, 3, 1, grey); g.set(x + 1, y + 3, red);
  } else if (p.prop === 'review') {
    // paper in left hand, magnifier in right
    g.rect(2, 13, 6, 8, paper); g.rect(2, 13, 6, 1, lgrey); g.rect(3, 15, 4, 1, grey); g.rect(3, 17, 4, 1, grey); g.rect(3, 19, 3, 1, grey);
    const mx = 17 + (p.mf % 3 === 1 ? 1 : 0), my = 11 + (p.mf % 3 === 2 ? 1 : 0);
    g.rect(mx, my, 5, 5, ink); g.rect(mx + 1, my + 1, 3, 3, C.cyan); g.set(mx, my, null); g.set(mx + 4, my, null); g.set(mx, my + 4, null); g.set(mx + 4, my + 4, null);
    g.rect(mx - 1, my + 5, 1, 1, wood); g.rect(mx - 2, my + 6, 1, 1, wood);
  }
  if (p.q) { // '?' above the head
    const qx = 18, qy = 1;
    g.rect(qx, qy, 3, 1, ink); g.rect(qx + 2, qy + 1, 2, 2, ink); g.rect(qx + 1, qy + 3, 2, 1, ink); g.rect(qx + 1, qy + 5, 1, 1, ink);
    g.rect(qx, qy + 1, 1, 1, ink);
  }
  if (p.sweat) { g.rect(3, 6, 1, 2, C.cyan); g.rect(2, 8, 3, 1, C.cyan); }
}

// ---------- compose sheet ----------
function render(kind) {
  const W = CW * COLS, H = CH * ROW_FRAMES.length;
  const buf = Buffer.alloc(W * H * 4); // all zero = transparent
  ROW_FRAMES.forEach((n, row) => {
    for (let f = 0; f < n; f++) {
      const g = new Grid();
      const p = pose(row, f);
      (kind === 'claude' ? drawClaude : drawCodex)(g, p);
      // ground-contact shadow (hard pixels, still alpha 255)
      const ox = f * CW, oy = row * CH;
      // character art block: 24*8=192 wide, 26*8=208 tall -> exactly one cell
      for (let gy = 0; gy < GH; gy++) for (let gx = 0; gx < GW; gx++) {
        const c = g.px[gy * GW + gx]; if (!c) continue;
        const [r, gg, b] = hex(c);
        for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
          const X = ox + gx * S + sx, Y = oy + gy * S + sy; const i = (Y * W + X) * 4;
          buf[i] = r; buf[i + 1] = gg; buf[i + 2] = b; buf[i + 3] = 255;
        }
      }
    }
  });
  return { W, H, png: encodePng(W, H, buf) };
}

const outDir = path.join(__dirname, '..', 'public', 'sprites');
fs.mkdirSync(outDir, { recursive: true });
for (const kind of ['claude', 'codex']) {
  const { W, H, png } = render(kind);
  const file = path.join(outDir, kind + '.png');
  fs.writeFileSync(file, png);
  console.log(`wrote ${file} ${W}x${H} (${png.length} bytes)`);
}
