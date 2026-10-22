// Pixel props drawn with rects on tiny canvases and shown with image-rendering: pixelated at an integer scale.
// art(name, opt) -> { url, w, h } (native pixels; CSS multiplies by U). Results are cached.
export const U = 3; // on-screen pixels per art pixel

const cache = new Map();
function make(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
  const r = (x, y, ww, hh, col) => { g.fillStyle = col; g.fillRect(x, y, ww, hh); };
  draw(r, g);
  return { url: c.toDataURL('image/png'), w, h };
}
const memo = (key, w, h, draw) => { let a = cache.get(key); if (!a) { a = make(w, h, draw); cache.set(key, a); } return a; };
function rng(seed) { let s = seed >>> 0 || 1; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

const WOOD = { hi: '#c99263', lt: '#b07a4a', md: '#8a5a34', dk: '#5e3b22', sh: '#3b2415' };

// ---------- desk ----------
const SCREENS = {
  work: ['#16243d', ['#6ee7a8', '#7cc4ff', '#f58bb2', '#e9c46a']],
  alert: ['#7d1d1d', ['#ffffff']],
  idle: ['#16222c', ['#34505e']],
  unknown: ['#3a3a44', ['#6b6b78', '#54545f']],
  report: ['#e8e6dc', ['#9aa1ad']],
  off: ['#12141c', []],
};
function monitor(r, x, y, kind) {
  const [bg, ink] = SCREENS[kind] || SCREENS.off;
  r(x, y, 13, 10, '#0e1018'); r(x + 1, y + 1, 11, 7, bg);
  if (kind === 'work') [[2, 2, 5], [2, 4, 8], [4, 6, 6], [2, 7, 3]].forEach(([dx, dy, ww], i) => r(x + dx, y + dy, ww, 1, ink[i % ink.length]));
  else if (kind === 'alert') { r(x + 6, y + 2, 1, 3, '#fff'); r(x + 6, y + 6, 1, 1, '#fff'); }
  else if (kind === 'idle') { r(x + 3, y + 3, 2, 1, ink[0]); r(x + 7, y + 5, 3, 1, ink[0]); }
  else if (kind === 'unknown') { for (let i = 0; i < 11; i += 2) { r(x + 1 + i, y + 2, 1, 1, ink[0]); r(x + 2 + i, y + 4, 1, 1, ink[1]); r(x + 1 + i, y + 6, 1, 1, ink[0]); } }
  else if (kind === 'report') { [[2, 2, 7], [2, 4, 6], [2, 6, 8]].forEach(([dx, dy, ww]) => r(x + dx, y + dy, ww, 1, ink[0])); }
  r(x + 5, y + 10, 3, 1, '#2a2f45'); r(x + 3, y + 11, 7, 1, '#2a2f45');
}
function props(r, set, lead) {
  switch (set % 4) {
    case 0: r(1, 6, 4, 5, '#e9e4d6'); r(1, 6, 4, 1, '#cfc8b4'); r(5, 7, 1, 3, '#e9e4d6'); r(2, 7, 2, 1, '#6a8fd8'); break; // mug
    case 1: r(1, 8, 6, 2, '#e8e6dc'); r(1, 10, 6, 1, '#c9c4b2'); r(2, 7, 5, 1, '#f3f1e8'); r(4, 5, 2, 2, '#d96b6b'); break; // papers + pin
    case 2: r(2, 6, 4, 4, '#b5603a'); r(2, 6, 4, 1, '#c97a50'); r(1, 2, 2, 4, '#4f9a5e'); r(3, 1, 2, 5, '#6cc17a'); r(5, 3, 2, 3, '#3f7f4c'); break; // plant
    default: r(3, 1, 1, 8, '#6b6f80'); r(1, 0, 5, 3, '#f2c14e'); r(2, 3, 3, 1, '#fff2b8'); r(1, 10, 5, 1, '#6b6f80'); break; // lamp
  }
  
}
export function desk({ screen = 'off', set = 0, lead = false } = {}) {
  const W = lead ? 44 : 38, H = lead ? 24 : 22;
  return memo(`desk|${screen}|${set % 4}|${lead}`, W, H, (r) => {
    const dy = lead ? 2 : 0; // lead desk is a little deeper
    const wood = lead ? { hi: '#b98a58', lt: '#8f5f38', md: '#6c4529', dk: '#4a2e1a', sh: '#2c1a0e' } : WOOD;
    monitor(r, W - 14, 0, screen);
    if (lead) monitor(r, 1, 1, screen);
    r(0, 10 + dy, W, 1, wood.hi); r(0, 11 + dy, W, 3, wood.lt); r(0, 14 + dy, W, 1, wood.md);
    const kx = lead ? 17 : 8; r(kx, 11 + dy, 11, 2, '#2a2f45'); for (let i = 0; i < 5; i++) r(kx + 1 + i * 2, 11 + dy, 1, 1, '#4a5170');
    r(kx + 13, 12 + dy, 2, 1, '#2a2f45');
    r(1, 15 + dy, W - 2, 6, wood.md); r(1, 15 + dy, W - 2, 1, wood.lt);
    r(1, 15 + dy, 3, 6, wood.dk); r(W - 4, 15 + dy, 3, 6, wood.dk);
    const mid = Math.floor(W / 2); r(mid, 16 + dy, 1, 5, wood.dk);
    r(mid - 6, 18 + dy, 4, 1, '#e9b949'); r(mid + 3, 18 + dy, 4, 1, '#e9b949');
    r(0, 21 + dy, W, 1, wood.sh);
    if (!lead) props(r, set, false);
    if (lead) { r(W - 9, 14 + dy - 1, 6, 1, '#e9b949'); } // name plate
  });
}

// ---------- back wall furniture ----------
export function windowArt() {
  return memo('window', 24, 30, (r) => {
    r(0, 0, 24, 30, '#6b4a30'); r(1, 1, 22, 24, '#1b2350');
    const sky = ['#1b2350', '#20285a', '#2a3068', '#343b78', '#434687', '#5a4f8f'];
    sky.forEach((c, i) => r(1, 1 + i * 4, 22, 4, c));
    const rn = rng(7); for (let i = 0; i < 9; i++) r(2 + Math.floor(rn() * 20), 2 + Math.floor(rn() * 10), 1, 1, '#f4f1ff');
    r(16, 4, 4, 4, '#f3e6a8'); r(18, 3, 2, 2, '#f3e6a8'); r(17, 4, 2, 2, '#1f2658'); // moon crescent
    const sk = [[1, 17, 4], [5, 14, 3], [8, 18, 5], [13, 12, 3], [16, 16, 4], [20, 15, 3]];
    for (const [x, y, w] of sk) { r(1 + x, 1 + y, w, 24 - y, '#10142b'); }
    const rl = rng(11); for (let i = 0; i < 16; i++) r(2 + Math.floor(rl() * 20), 16 + Math.floor(rl() * 7), 1, 1, '#f2c14e');
    r(11, 1, 2, 24, '#6b4a30'); r(1, 12, 22, 2, '#6b4a30'); // mullions
    r(0, 25, 24, 2, '#8a6240'); r(0, 27, 24, 3, '#5e3b22');
  });
}
export function doorArt() {
  return memo('door', 22, 38, (r) => {
    r(0, 0, 22, 38, '#3b2415'); r(2, 2, 18, 36, '#8a5a34'); r(2, 2, 18, 1, '#a87445');
    r(5, 5, 12, 10, '#4a6fa5'); r(5, 5, 12, 1, '#6f93c9'); r(10, 5, 2, 10, '#3b2415'); r(5, 9, 12, 1, '#3b2415');
    r(5, 19, 12, 14, '#7a4d2b'); r(5, 19, 12, 1, '#5e3b22'); r(5, 33, 12, 1, '#a87445');
    r(16, 22, 2, 3, '#e9b949');
  });
}
export function shelfArt() {
  return memo('shelf', 28, 34, (r) => {
    r(0, 0, 28, 34, WOOD.dk); r(1, 1, 26, 32, WOOD.sh);
    const cols = ['#c0504d', '#4f81bd', '#e0b84a', '#6aa86a', '#8e6bc9', '#d98aa8', '#5ab0b0', '#c9733a'];
    const rn = rng(5);
    [2, 13, 24].forEach((y, row) => {
      let x = 2;
      while (x < 25) { const w = 2 + Math.floor(rn() * 2); const h = 6 + Math.floor(rn() * 4); r(x, y + 9 - h, w, h, cols[Math.floor(rn() * cols.length)]); x += w + (rn() < 0.15 ? 2 : 0); }
      r(1, y + 9, 26, 2, WOOD.md); r(1, y + 9, 26, 1, WOOD.hi);
      if (row === 1) { r(19, y + 3, 5, 6, '#e9e4d6'); r(20, y + 4, 3, 1, '#9aa1ad'); }
    });
  });
}
export function coolerArt() {
  return memo('cooler', 12, 26, (r) => {
    r(2, 0, 8, 8, '#58a6e0'); r(3, 1, 2, 5, '#9fd3f5'); r(2, 7, 8, 1, '#3b86c0');
    r(1, 8, 10, 14, '#e6e9ef'); r(1, 8, 1, 14, '#cfd4de'); r(10, 8, 1, 14, '#aeb5c3'); r(3, 11, 6, 3, '#aeb5c3');
    r(4, 15, 2, 2, '#d96b6b'); r(7, 15, 2, 2, '#58a6e0'); r(3, 19, 6, 2, '#9aa1ad');
    r(1, 22, 10, 4, '#cfd4de'); r(1, 25, 10, 1, '#aeb5c3');
  });
}
export function plantArt(big = false) {
  const H = big ? 26 : 20;
  return memo(`plant|${big}`, 14, H, (r) => {
    const b = H - 8;
    r(2, 0 + (big ? 2 : 0), 3, b - 2, '#3f7f4c'); r(5, 0, 4, b - 1, '#4f9a5e'); r(9, 2 + (big ? 2 : 0), 3, b - 3, '#3f7f4c');
    r(1, 4, 12, b - 6, '#4f9a5e'); r(4, 2, 5, 4, '#6cc17a'); r(3, 6, 3, 3, '#6cc17a'); r(8, 7, 3, 3, '#6cc17a');
    r(6, b - 2, 2, 3, '#2f5a3a');
    r(2, b + 1, 10, 2, '#c97a50'); r(3, b + 3, 8, 5, '#b5603a'); r(3, b + 3, 8, 1, '#d98d63'); r(3, b + 7, 8, 1, '#8c4526');
  });
}
export function lampArt() {
  return memo('lamp', 10, 30, (r) => { r(1, 0, 8, 7, '#f6c667'); r(2, 1, 3, 4, '#ffe5a6'); r(1, 6, 8, 1, '#c99a3e'); r(4, 7, 2, 19, '#6b6f80'); r(1, 26, 8, 3, '#4a4e5e'); r(1, 28, 8, 1, '#2f3240'); });
}
export function sofaArt() {
  return memo('sofa', 56, 24, (r) => {
    r(2, 0, 52, 12, '#245e62'); r(2, 0, 52, 1, '#3c8a8f'); r(3, 2, 16, 8, '#2f7378'); r(20, 2, 16, 8, '#2f7378'); r(37, 2, 16, 8, '#2f7378');
    r(0, 8, 7, 12, '#1d4d51'); r(49, 8, 7, 12, '#1d4d51'); r(0, 8, 7, 1, '#3c8a8f'); r(49, 8, 7, 1, '#3c8a8f');
    r(7, 12, 42, 7, '#2f7378'); r(7, 12, 42, 1, '#4c9aa0'); r(23, 12, 1, 7, '#245e62'); r(36, 12, 1, 7, '#245e62');
    r(0, 20, 56, 1, '#143538'); r(2, 21, 3, 3, '#3b2415'); r(51, 21, 3, 3, '#3b2415');
  });
}
export function tankArt() {
  return memo('tank', 32, 28, (r) => {
    r(0, 0, 32, 20, '#cfe3ee'); r(1, 1, 30, 18, '#2b6fa8'); r(1, 1, 30, 3, '#4b93c8');
    r(1, 16, 30, 3, '#d9c28a'); r(4, 9, 2, 7, '#3f9a5e'); r(5, 7, 2, 5, '#5fc27e'); r(24, 10, 2, 6, '#3f9a5e'); r(10, 14, 4, 2, '#8a8f9c');
    r(0, 20, 32, 8, '#5e3b22'); r(0, 20, 32, 1, '#8a5a34'); r(2, 22, 13, 5, '#4a2e1a'); r(17, 22, 13, 5, '#4a2e1a'); r(13, 24, 3, 1, '#e9b949');
  });
}
export function alertArt() {
  return memo('alert', 12, 16, (r) => {
    r(0, 0, 12, 12, '#7d1d1d'); r(1, 1, 10, 10, '#e04545'); r(1, 1, 10, 2, '#f06a6a');
    r(5, 3, 2, 4, '#fff'); r(5, 8, 2, 2, '#fff'); r(4, 12, 4, 2, '#7d1d1d'); r(5, 14, 2, 2, '#7d1d1d');
  });
}
export function starArt() {
  return memo('star', 9, 9, (r) => { r(4, 0, 1, 2, '#ffd34d'); r(3, 2, 3, 2, '#ffd34d'); r(0, 3, 9, 2, '#ffd34d'); r(1, 5, 7, 1, '#ffd34d'); r(2, 6, 2, 2, '#ffd34d'); r(5, 6, 2, 2, '#ffd34d'); r(1, 7, 1, 1, '#ffd34d'); r(7, 7, 1, 1, '#ffd34d'); });
}

// ---------- tiles ----------
export function plankTile() {
  return memo('planks', 64, 24, (r) => {
    const tones = ['#4a3426', '#523a2b', '#43301f', '#4f372a'];
    const rn = rng(3);
    for (let row = 0; row < 3; row++) {
      let x = -Math.floor(rn() * 20);
      while (x < 64) {
        const w = 22 + Math.floor(rn() * 22); const c = tones[Math.floor(rn() * tones.length)];
        r(x, row * 8, w, 8, c); r(x, row * 8, w, 1, '#5b4130'); r(x, row * 8 + 7, w, 1, '#2e2016'); r(x + w - 1, row * 8, 1, 8, '#2e2016');
        for (let g = 0; g < 3; g++) r(x + 2 + Math.floor(rn() * (w - 4)), row * 8 + 2 + Math.floor(rn() * 4), 3, 1, '#3d2b1e');
        x += w;
      }
    }
  });
}
export const CARPETS = [['#272d52', '#2c335c'], ['#1f393e', '#244249'], ['#35284a', '#3c2d54'], ['#33372a', '#3a3f30'], ['#46302f', '#4e3534'], ['#2b3340', '#313a49']];
export function carpetTile(i) {
  const [a, b] = CARPETS[i % CARPETS.length];
  return memo(`carpet|${i % CARPETS.length}`, 8, 8, (r) => { r(0, 0, 8, 8, a); r(0, 0, 4, 4, b); r(4, 4, 4, 4, b); });
}
export function wallTile() {
  return memo('wall', 8, 8, (r) => { r(0, 0, 8, 8, '#232a4d'); r(0, 7, 8, 1, '#1d2342'); r(3, 0, 1, 7, '#1f2547'); });
}

// ---------- clock (redrawn each minute) ----------
export function drawClock(canvas, date) {
  const g = canvas.getContext('2d'); g.imageSmoothingEnabled = false; const S = canvas.width; const c = S / 2;
  g.clearRect(0, 0, S, S);
  const px = (x, y, col) => { g.fillStyle = col; g.fillRect(Math.round(x), Math.round(y), 1, 1); };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const d = Math.hypot(x + 0.5 - c, y + 0.5 - c); if (d <= c) px(x, y, d > c - 1.3 ? '#8a5a34' : '#efe9d6'); }
  for (let k = 0; k < 12; k++) { const a = k * Math.PI / 6; px(c + Math.sin(a) * (c - 2.6) - 0.5, c - Math.cos(a) * (c - 2.6) - 0.5, '#3b2415'); }
  const hand = (ang, len, col) => { for (let t = 0; t <= len; t += 0.5) px(c + Math.sin(ang) * t - 0.5, c - Math.cos(ang) * t - 0.5, col); };
  const h = date.getHours() % 12, m = date.getMinutes();
  hand((h + m / 60) * Math.PI / 6, c * 0.5, '#3b2415'); hand(m * Math.PI / 30, c * 0.78, '#7d1d1d');
  px(c - 0.5, c - 0.5, '#3b2415');
}
