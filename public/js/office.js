// Isometric office: SVG scenery + HTML employee layer (sprites via CSS background stepping).
import { esc } from './md.js';

const VW = 1000, WALL = 34;
const PJ = { ox: 380, oy: 70, tw: 40, th: 20 };
const P = (x, y, z = 0) => [PJ.ox + (x - y) * PJ.tw, PJ.oy + (x + y) * PJ.th - z];
const setPJ = (o) => Object.assign(PJ, o);
const pts = (arr) => arr.map((p) => p.map((n) => n.toFixed(1)).join(',')).join(' ');
const poly = (arr, fill, extra = '') => `<polygon points="${pts(arr)}" fill="${fill}" ${extra}/>`;

export const ROOMS = {
  library: { name: '자료실', purpose: '문서 읽기', x: 0, y: 0, w: 4, h: 4, floor: 'wood' },
  dev:     { name: '개발실', purpose: '코드 수정', x: 5, y: 0, w: 5, h: 4, floor: 'carpet' },
  server:  { name: '서버실', purpose: '명령·테스트', x: 11, y: 0, w: 4, h: 4, floor: 'tile' },
  search:  { name: '검색실', purpose: '자료 조사', x: 0, y: 5, w: 4, h: 4, floor: 'wood' },
  meeting: { name: '회의실', purpose: '계획·검토·대기', x: 5, y: 5, w: 5, h: 4, floor: 'rug' },
  ceo:     { name: '대표실', purpose: '응답·결재·보고', x: 11, y: 5, w: 4, h: 4, floor: 'ceo' },
  lobby:   { name: '휴게실', purpose: '대기 · 퇴근', x: 0, y: 0, w: 0, h: 0 },
};
export const ROOM_ORDER = ['library', 'dev', 'server', 'search', 'meeting', 'ceo', 'lobby'];
export const MAX_PER_ROOM = 4;

// ---------- scenery ----------
function box(x, y, w, d, h, c) {
  const top = [P(x, y, h), P(x + w, y, h), P(x + w, y + d, h), P(x, y + d, h)];
  const right = [P(x + w, y, h), P(x + w, y + d, h), P(x + w, y + d, 0), P(x + w, y, 0)];
  const left = [P(x, y + d, h), P(x + w, y + d, h), P(x + w, y + d, 0), P(x, y + d, 0)];
  return poly(left, c.left) + poly(right, c.right) + poly(top, c.top);
}
const tone = (top, left, right) => ({ top, left, right });
const WOODC = tone('#c79a64', '#a97a46', '#946a3b');
const WHITEC = tone('#fbfaf6', '#e2ddd0', '#d0cabb');
const DARKC = tone('#59616b', '#444b54', '#383e46');

function floorTiles(r) {
  let s = '';
  for (let i = 0; i < r.w; i++) for (let j = 0; j < r.h; j++) {
    const t = [P(r.x + i, r.y + j), P(r.x + i + 1, r.y + j), P(r.x + i + 1, r.y + j + 1), P(r.x + i, r.y + j + 1)];
    let fill;
    switch (r.floor) {
      case 'wood': fill = j % 2 ? '#dcb888' : '#d4ad7c'; break;
      case 'carpet': fill = (i + j) % 2 ? '#a9d29b' : '#9fca90'; break;
      case 'tile': fill = (i + j) % 2 ? '#bcd8f2' : '#a9c9ea'; break;
      case 'rug': fill = (i + j) % 2 ? '#ece6f4' : '#e4ddee'; break;
      default: fill = (i + j) % 2 ? '#f1e4b8' : '#ecdcab';
    }
    s += poly(t, fill, 'stroke="rgba(60,50,30,.10)" stroke-width="1"');
  }
  return s;
}
function glass(r) {
  const f = (a, b) => {
    const q = [P(a[0], a[1]), P(b[0], b[1]), P(b[0], b[1], WALL), P(a[0], a[1], WALL)];
    let s = poly(q, 'rgba(190,226,232,.38)', 'stroke="#8fb9c0" stroke-width="1.2"');
    const n = Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]));
    for (let k = 1; k < n; k++) { const x = a[0] + (b[0] - a[0]) * k / n, y = a[1] + (b[1] - a[1]) * k / n; s += `<line x1="${P(x, y)[0]}" y1="${P(x, y)[1]}" x2="${P(x, y, WALL)[0]}" y2="${P(x, y, WALL)[1]}" stroke="#8fb9c0" stroke-width=".8" opacity=".7"/>`; }
    s += `<polyline points="${pts([P(a[0], a[1], WALL), P(b[0], b[1], WALL)])}" stroke="#6f9aa3" stroke-width="3" fill="none"/>`;
    return s;
  };
  return f([r.x, r.y + r.h], [r.x, r.y]) + f([r.x, r.y], [r.x + r.w, r.y]);
}
function ellipse(cx, cy, z, rt, fill, extra = '') { const [sx, sy] = P(cx, cy, z); const rx = rt * PJ.tw * 1.4142; return `<ellipse cx="${sx}" cy="${sy}" rx="${rx}" ry="${rx / 2}" fill="${fill}" ${extra}/>`; }
function cyl(cx, cy, h, rt, top, side) { const [sx, sy] = P(cx, cy, 0); const rx = rt * PJ.tw * 1.4142, ry = rx / 2; return `<path d="M${sx - rx},${sy - h} v${h} a${rx},${ry} 0 0 0 ${2 * rx},0 v${-h} z" fill="${side}"/>` + ellipse(cx, cy, h, rt, top); }

function furniture(key, r) {
  const x = r.x, y = r.y; let s = '';
  const strips = (bx, by, bw, bd, bh, face) => {
    const cols = ['#d9534f', '#4f8fd9', '#f0b840', '#5fae6a', '#8e6bc9', '#e07a9a'];
    for (let k = 0; k < 9; k++) for (const [z0, z1] of [[bh * .12, bh * .42], [bh * .55, bh * .88]]) {
      const c = cols[(k * 2 + (z0 > 10 ? 1 : 0)) % cols.length];
      if (face === 'y') { const a = bx + 0.08 + (bw - .16) * k / 9, b = bx + 0.08 + (bw - .16) * (k + .7) / 9; s += poly([P(a, by + bd, z1), P(b, by + bd, z1), P(b, by + bd, z0), P(a, by + bd, z0)], c); }
      else { const a = by + 0.08 + (bd - .16) * k / 9, b = by + 0.08 + (bd - .16) * (k + .7) / 9; s += poly([P(bx + bw, a, z1), P(bx + bw, b, z1), P(bx + bw, b, z0), P(bx + bw, a, z0)], c); }
    }
  };
  switch (key) {
    case 'library':
      s += box(x + .2, y + .1, 3.6, .5, 44, WOODC); strips(x + .2, y + .1, 3.6, .5, 44, 'y');
      s += box(x + .1, y + .8, .5, 1.6, 40, WOODC); strips(x + .1, y + .8, .5, 1.6, 40, 'x');
      s += box(x + 2.9, y + 1.0, .8, .6, 12, WOODC) + box(x + 3.05, y + 1.1, .3, .25, 14, WHITEC);
      break;
    case 'dev':
      for (let k = 0; k < 3; k++) {
        const dx = x + .35 + k * 1.55;
        s += box(dx, y + .2, 1.3, .7, 14, WOODC) + box(dx + .45, y + .35, .45, .12, 30, DARKC);
        const sc = [P(dx + .45, y + .47, 29), P(dx + .9, y + .47, 29), P(dx + .9, y + .47, 17), P(dx + .45, y + .47, 17)];
        s += poly(sc, '#79e0b0');
      }
      s += box(x + 4.1, y + 1.2, .5, .5, 10, tone('#7fb86f', '#5f9a52', '#4f8645'));
      break;
    case 'server':
      for (let k = 0; k < 3; k++) {
        const dx = x + .3 + k * 1.2;
        s += box(dx, y + .2, .9, .8, 52, DARKC);
        for (let l = 0; l < 6; l++) {
          const z = 6 + l * 7.5, [lx, ly] = P(dx + .15, y + 1.0, z);
          s += `<rect x="${lx}" y="${ly - 3}" width="19" height="4" fill="#2c323a"/><circle cx="${lx + 4}" cy="${ly - 1}" r="1.4" fill="${(k + l) % 3 ? '#5be37d' : '#ffb347'}"/>`;
        }
      }
      break;
    case 'search':
      s += box(x + .4, y + .25, 2.2, .8, 13, WOODC) + box(x + .7, y + .4, .5, .35, 15, WHITEC) + box(x + 1.5, y + .45, .5, .3, 14, WHITEC);
      s += poly([P(x + 2.7, y, 14), P(x + 3.8, y, 14), P(x + 3.8, y, 33), P(x + 2.7, y, 33)], '#fbfaf6', 'stroke="#9aa" stroke-width="1"');
      s += `<polyline points="${pts([P(x + 2.85, y, 28), P(x + 3.2, y, 24), P(x + 3.4, y, 28), P(x + 3.7, y, 20)])}" fill="none" stroke="#4f8fd9" stroke-width="2"/>`;
      s += ellipse(x + 3.3, y + 1.3, 0, .22, '#4f8fd9') + ellipse(x + 3.3, y + 1.3, 12, .22, '#79b3ee');
      break;
    case 'meeting':
      s += ellipse(x + 2.5, y + 1.7, 0, 2.3, '#b9a2d6') + ellipse(x + 2.5, y + 1.7, 0, 2.0, '#caa8ec', 'stroke="#9d7cc4" stroke-width="2"');
      s += cyl(x + 2.5, y + 1.55, 15, .95, '#f0dfc4', '#c9ae86');
      for (const [dx, dy] of [[-1.3, 1.3], [1.3, 1.3], [-0.4, 2.0], [2.5, 1.9], [-0.1, 0.6]]) s += ellipse(x + 2.5 + dx - .15, y + 1.55 + dy - .5, 0, .28, '#8f7bb0');
      break;
    case 'ceo':
      s += box(x + .35, y + .3, 2, .9, 15, tone('#8a6a4f', '#6d523c', '#5c452f')) + box(x + 1.0, y + .45, .5, .12, 30, DARKC);
      s += poly([P(x + 1.0, y + .57, 29), P(x + 1.5, y + .57, 29), P(x + 1.5, y + .57, 17), P(x + 1.0, y + .57, 17)], '#9fd3ff');
      s += box(x + 3.0, y + .25, .8, .9, 38, tone('#c5ccd3', '#a2abb4', '#8c959e'));
      for (let d = 0; d < 3; d++) { const [fx, fy] = P(x + 3.0 + 0.1, y + 1.15, 30 - d * 11); s += `<rect x="${fx}" y="${fy}" width="26" height="8" fill="#9aa3ac"/><rect x="${fx + 9}" y="${fy + 3}" width="8" height="2" fill="#555"/>`; }
      s += ellipse(x + 3.4, y + 2.3, 0, .26, '#b8714a') + ellipse(x + 3.4, y + 2.3, 18, .45, '#5fae6a');
      break;
  }
  return s;
}


const trunc = (t, n) => { const a = [...String(t ?? '')]; return a.length > n ? a.slice(0, n - 1).join('') + '…' : a.join(''); };

// ---------- layouts ----------
function actSlots(room) {
  if (room === 'lobby') return [[80, 548], [160, 548], [240, 548], [320, 548], [400, 548]];
  const r = ROOMS[room];
  return [[0.28, 0.42], [0.74, 0.42], [0.28, 0.78], [0.74, 0.78]].map(([u, v]) => P(r.x + u * r.w, r.y + v * r.h));
}
export function buildActivityLayout() {
  setPJ({ ox: 380, oy: 70, tw: 40, th: 20 });
  const VH = 600;
  const sceneSvg = buildActivitySVG(VH);
  const zones = {};
  for (const k of ROOM_ORDER) {
    const r = ROOMS[k];
    const door = k === 'lobby' ? P(0.3, 4.5) : P(r.x + r.w / 2, 4.5);
    const chip = k === 'lobby' ? [40, 462] : P(r.x + r.w / 2, r.y, WALL / 2);
    const more = k === 'lobby' ? [462, 520] : P(r.x + r.w * 0.9, r.y + r.h * 0.14);
    zones[k] = { name: r.name, purpose: r.purpose, chip, chipLeft: k === 'lobby', slots: actSlots(k), door, more };
  }
  return { mode: 'activity', VH, svg: sceneSvg, zones, order: ROOM_ORDER, scale: 1, key: 'activity' };
}
function buildActivitySVG(VH) {
  let s = `<svg viewBox="0 0 ${VW} ${VH}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="아이소메트릭 사무실 지도" preserveAspectRatio="xMidYMid meet">`;
  const m = .4, W = 15, H = 9;
  s += slab(W, H, m);
  s += corridorMats();
  for (const k of ['library', 'dev', 'search', 'server', 'meeting', 'ceo']) {
    const r = ROOMS[k];
    s += `<g data-room="${k}">` + roomShell(r) + furniture(k, r) + '</g>';
  }
  s += `<g data-room="lobby"><rect x="24" y="446" width="448" height="146" rx="18" fill="#ece6d6" stroke="#cfc6ae" stroke-dasharray="6 5"/></g>`;
  return s + '</svg>';
}
function slab(W, H, m) {
  const sl = [P(-m, -m), P(W + m, -m), P(W + m, H + m), P(-m, H + m)];
  const down = (p) => [p[0], p[1] + 16];
  let s = poly([sl[3], sl[2], down(sl[2]), down(sl[3])], '#c9bfa6') + poly([sl[2], sl[1], down(sl[1]), down(sl[2])], '#b3a98f');
  s += poly(sl, '#f1ead9', 'stroke="#d8cfb8" stroke-width="1.5"');
  for (let i = 0; i < W; i++) for (let j = 0; j < H; j++) s += poly([P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)], 'none', 'stroke="rgba(120,100,60,.07)"');
  return s;
}
function corridorMats() {
  const mat = (a) => poly(a, 'rgba(138,176,128,.16)');
  return mat([P(0, 4.15), P(15, 4.15), P(15, 4.85), P(0, 4.85)]) + mat([P(4.15, 0), P(4.85, 0), P(4.85, 9), P(4.15, 9)]) + mat([P(10.15, 0), P(10.85, 0), P(10.85, 9), P(10.15, 9)]) +
    `<text x="${P(7.4, 4.5)[0]}" y="${P(7.4, 4.5)[1] + 4}" font-size="11" fill="#7d8a6f" text-anchor="middle" opacity=".7">통로</text>`;
}
function roomShell(r) {
  const edge = [P(r.x, r.y), P(r.x + r.w, r.y), P(r.x + r.w, r.y + r.h), P(r.x, r.y + r.h)];
  return poly(edge, 'none', 'stroke="#fff" stroke-width="6" opacity=".55"') + floorTiles(r) + poly(edge, 'none', 'stroke="#8a9a7c" stroke-width="1.6"') + glass(r);
}

// ---------- employee layer ----------
export const FRAMES = [6, 8, 8, 4, 5, 8, 6, 6, 6];
export const ACTION_ROW = { idle: 0, wave: 3, joy: 4, think: 5, clipboard: 6, laptop: 7, memo: 8, present: 8, explain: 8 };
export const ACTION_N = { think: 4 };

export function createOffice(root, { onSelect, onMore }) {
  const el = (tag, cls) => { const e = document.createElement(tag); e.className = cls; return e; };
  const sceneHost = el('div', 'scene'); const linesSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); linesSvg.setAttribute('class', 'lines'); linesSvg.setAttribute('aria-hidden', 'true');
  const layer = el('div', 'emps'); const labels = el('div', 'labels'); const bubble = el('div', 'bubble'); bubble.setAttribute('role', 'tooltip'); bubble.hidden = true;
  const pop = el('div', 'morepop'); pop.hidden = true;
  root.append(sceneHost, linesSvg, layer, labels, bubble, pop);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const nodes = new Map(); const moreBtns = new Map(); const internEls = []; const linkEls = [];
  let L = null; let chips = {}; let order = []; let hoverId = null; let focusId = null; let popRoom = null; let lastOverflow = {};
  const pct = (x, y) => [x / VW * 100 + '%', y / L.VH * 100 + '%'];

  function setLayout(layout) {
    if (L && L.key === layout.key) return false;
    for (const n of nodes.values()) { n.token++; n.anim?.cancel(); n.btn.remove(); }
    nodes.clear(); linkEls.splice(0).forEach((e) => e.remove()); for (const b of moreBtns.values()) b.remove(); moreBtns.clear(); internEls.splice(0).forEach((e) => e.remove());
    closePop(); hideBubble();
    L = layout;
    sceneHost.innerHTML = layout.svg;
    root.style.aspectRatio = `${VW} / ${layout.VH}`;
    root.style.setProperty('--cw0', `${6.4 * layout.scale}cqw`);
    root.dataset.mode = layout.mode;
    linesSvg.setAttribute('viewBox', `0 0 ${VW} ${layout.VH}`);
    labels.innerHTML = ''; chips = {};
    for (const k of layout.order) {
      const z = layout.zones[k]; const c = el('div', 'chip room-chip'); c.dataset.room = k;
      if (z.dept) { c.classList.add('dept'); }
      c.title = z.full || `${z.name} · ${z.purpose}`;
      c.innerHTML = `<b>${esc(trunc(z.name, 14))}</b>${z.custom ? '<em class="ed" title="직접 지은 이름">✎</em>' : ''}${z.purpose ? `<span>${esc(z.purpose)}</span>` : ''}${layout.multi && z.floorName ? `<small class="fl">${esc(trunc(z.floorName, 14))}</small>` : ''}<i class="cnt" hidden></i>`;
      const [l, t] = pct(z.chip[0], z.chip[1]); c.style.left = l; c.style.top = t;
      if (z.chipLeft) c.style.transform = 'translate(0,-50%)';
      labels.append(c); chips[k] = c;
    }
    for (const h of layout.headers || []) {
      const c = el('div', 'chip floorhdr'); c.innerHTML = `<b>${esc(trunc(h.name, 24))}</b><span>층</span>`;
      const [l, t] = pct(h.pos[0], h.pos[1]); c.style.left = l; c.style.top = t; c.style.transform = 'translate(0,-50%)'; labels.append(c);
    }
    return true;
  }

  function place(n, x, y) { const [l, t] = pct(x, y); n.btn.style.left = l; n.btn.style.top = t; n.pos = [x, y]; }
  function setSprite(n, model, row, nFrames) {
    const b = n.btn; b.dataset.model = model;
    b.style.setProperty('--row', row); b.style.setProperty('--n', nFrames); b.style.setProperty('--dur', (nFrames * 0.16).toFixed(2) + 's');
  }
  async function walk(n, model, fromRoom, toRoom, to, finalSetter) {
    const token = ++n.token; const from = n.pos; const path = [from];
    const zf = L.zones[fromRoom], zt = L.zones[toRoom];
    if (zf && zt && fromRoom !== toRoom) path.push(zf.door, zt.door);
    path.push(to);
    const clean = path.filter((p, i) => i === 0 || Math.hypot(p[0] - path[i - 1][0], p[1] - path[i - 1][1]) > 1);
    if (reduce.matches || clean.length < 2 || !n.btn.isConnected) { place(n, to[0], to[1]); finalSetter(); return; }
    n.btn.classList.add('walking');
    for (let i = 1; i < clean.length; i++) {
      if (token !== n.token) return;
      const a = clean[i - 1], b = clean[i];
      setSprite(n, model, b[0] >= a[0] ? 1 : 2, 8);
      const dur = Math.max(250, Math.hypot(b[0] - a[0], b[1] - a[1]) * 5.5);
      const [l0, t0] = pct(a[0], a[1]), [l1, t1] = pct(b[0], b[1]);
      const anim = n.btn.animate([{ left: l0, top: t0 }, { left: l1, top: t1 }], { duration: dur, easing: 'linear', fill: 'forwards' });
      n.anim = anim;
      try { await anim.finished; } catch { return; }
      if (token !== n.token) return;
      place(n, b[0], b[1]); anim.cancel();
    }
    n.btn.classList.remove('walking'); finalSetter();
  }

  function render(items, selectedId, links = []) {
    const byRoom = {};
    for (const it of items) if (L.zones[it.room]) (byRoom[it.room] ||= []).push(it);
    const seen = new Set(); const nextOrder = []; const overflow = {};
    for (const k of L.order) {
      const z = L.zones[k]; const cap = z.slots.length;
      const list = (byRoom[k] || []).sort((a, b) => (b.lead ? 1 : 0) - (a.lead ? 1 : 0) || (a.order - b.order) || (a.id < b.id ? -1 : 1));
      let vis = list.slice(0, cap);
      const sel = list.find((i) => i.id === selectedId);
      if (sel && !vis.includes(sel)) vis = [...vis.slice(0, cap - 1), sel];
      const hidden = list.filter((i) => !vis.includes(i));
      if (hidden.length) overflow[k] = hidden;
      const taken = new Set(); const slotOf = new Map(); const isDept = k.startsWith('dept:');
      const cand = isDept ? [2, 3, 4, 5, 0, 1].filter((x) => x < cap) : [...Array(cap).keys()];
      if (isDept) { let li = 0; for (const it of vis) if (it.lead && li < 2) { slotOf.set(it.id, li); taken.add(li++); } }
      for (const it of vis) { if (slotOf.has(it.id)) continue; const n = nodes.get(it.id); if (n && n.room === k && n.slot != null && !taken.has(n.slot) && !(isDept && n.slot < 2 && cand.some((c2) => !taken.has(c2) && c2 >= 2))) { slotOf.set(it.id, n.slot); taken.add(n.slot); } }
      for (const it of vis) if (!slotOf.has(it.id)) { const s2 = cand.find((c2) => !taken.has(c2)); slotOf.set(it.id, s2); taken.add(s2); }
      for (const it of vis) { nextOrder.push(it.id); seen.add(it.id); upsert(it, k, slotOf.get(it.id), it.id === selectedId); }
      const cnt = chips[k].querySelector('.cnt'); cnt.hidden = !list.length; cnt.textContent = list.length;
    }
    for (const [id, n] of nodes) if (!seen.has(id)) { n.token++; n.anim?.cancel(); n.btn.remove(); nodes.delete(id); if (hoverId === id || focusId === id) hideBubble(); }
    order = nextOrder; lastOverflow = overflow;
    for (const [k, b] of moreBtns) if (!overflow[k]) { b.remove(); moreBtns.delete(k); }
    for (const k of Object.keys(overflow)) {
      let b = moreBtns.get(k);
      if (!b) { b = el('button', 'more'); b.type = 'button'; b.addEventListener('click', (e) => { e.stopPropagation(); togglePop(k, b); }); layer.append(b); moreBtns.set(k, b); }
      b.textContent = '+' + overflow[k].length; b.setAttribute('aria-label', `${L.zones[k].name} 외 ${overflow[k].length}명 더 보기`);
      const [l, t] = pct(L.zones[k].more[0], L.zones[k].more[1]); b.style.left = l; b.style.top = t;
    }
    if (popRoom) { if (overflow[popRoom]) fillPop(popRoom); else closePop(); }
    decorate(items, links);
    refreshBubble();
  }

  // interns + instruction lines (department view only)
  function decorate(items, links) {
    internEls.splice(0).forEach((e) => e.remove());
    linkEls.splice(0).forEach((e) => e.remove());
    linesSvg.innerHTML = '<defs><marker id="ah" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#7a8f84"/></marker><marker id="ahh" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#1f8a4c"/></marker></defs>';
    if (L.mode !== 'dept') return;
    const sc = L.scale;
    for (const it of items) {
      const n = nodes.get(it.id); if (!n || !it.interns?.length) continue;
      it.interns.slice(0, 3).forEach((iv, j) => {
        const e = el('div', 'intern'); e.tabIndex = 0; e.setAttribute('role', 'img');
        const tip = `인턴 · ${iv.description || '(설명 없음)'}${iv.subagentType ? ` (${iv.subagentType})` : ''}`;
        e.title = tip; e.setAttribute('aria-label', `${it.title}의 ${tip}`); e.dataset.model = it.model;
        e.innerHTML = '<span class="spr"></span><span class="tg">인턴</span>';
        e.style.setProperty('--row', 7); e.style.setProperty('--n', 6); e.style.setProperty('--dur', '0.96s');
        const off = [[38, 3], [-38, 3], [56, 5]][j];
        const [l, t] = pct(n.target[0] + off[0] * sc, n.target[1] + off[1] * sc); e.style.left = l; e.style.top = t; e.style.zIndex = String(10 + Math.round(n.target[1]) + 1);
        layer.append(e); internEls.push(e);
      });
      if (it.interns.length > 3) { const e = el('div', 'intern more3'); e.title = it.interns.slice(3).map((x) => x.description).join(' / '); e.textContent = `+${it.interns.length - 3}`; const [l, t] = pct(n.target[0] + 74 * sc, n.target[1]); e.style.left = l; e.style.top = t; layer.append(e); internEls.push(e); }
    }
    const NS = 'http://www.w3.org/2000/svg';
    const tw = L.tw || 40;
    for (const lk of links || []) {
      const za = L.zones[lk.fromZone], zb = L.zones[lk.toZone]; if (!za || !zb || za === zb) continue;
      let [x1, y1] = za.center, [x2, y2] = zb.center;
      const dx = x2 - x1, dy = y2 - y1, dist = Math.hypot(dx, dy) || 1; const ux = dx / dist, uy = dy / dist;
      const cut = Math.min(dist * 0.32, tw * 2.7);
      const nx = -uy * 7, ny = ux * 7; // separate A->B and B->A
      x1 += ux * cut + nx; y1 += uy * cut + ny; x2 -= ux * cut - nx; y2 -= uy * cut - ny;
      const hot = lk.lastAt && Date.now() - lk.lastAt < 600000;
      const ln = document.createElementNS(NS, 'line');
      ln.setAttribute('x1', x1); ln.setAttribute('y1', y1); ln.setAttribute('x2', x2); ln.setAttribute('y2', y2);
      ln.setAttribute('class', 'arrow' + (hot ? ' hot' : '')); ln.setAttribute('marker-end', hot ? 'url(#ahh)' : 'url(#ah)');
      ln.setAttribute('stroke-width', String(Math.min(7, 2.5 + Math.log2(1 + (lk.count || 1)))));
      linesSvg.append(ln);
      const c = el('div', 'chip arrowchip' + (hot ? ' hot' : '')); c.tabIndex = 0;
      c.textContent = `${lk.rel || ''}${lk.count > 1 ? ` ×${lk.count}` : ''}`.trim() || '지시';
      c.title = `${lk.fromName} → ${lk.toName}\n지시 ${lk.count || 1}회${lk.preview ? `\n마지막: ${lk.preview}` : ''}`;
      c.setAttribute('aria-label', c.title.replace(/\n/g, ', '));
      const [l, t] = pct((x1 + x2) / 2, (y1 + y2) / 2); c.style.left = l; c.style.top = t;
      labels.append(c); linkEls.push(c);
    }
    for (const it of items) {
      if (!it.parentId) continue;
      const c = nodes.get(it.id), p = nodes.get(it.parentId);
      if (!c || !p || c.room !== p.room) continue;
      const hot = it.instrAt && Date.now() - it.instrAt < 600000;
      const ln = document.createElementNS(NS, 'line');
      ln.setAttribute('x1', p.target[0]); ln.setAttribute('y1', p.target[1] - 4); ln.setAttribute('x2', c.target[0]); ln.setAttribute('y2', c.target[1] - 4);
      ln.setAttribute('class', hot ? 'ln hot' : 'ln');
      const t = document.createElementNS(NS, 'title'); t.textContent = hot ? '최근 10분 내 지시' : (it.instrAt ? '지시 이력 있음' : '지시 이력 없음'); ln.append(t);
      linesSvg.append(ln);
    }
  }

  function upsert(it, room, slot, selected) {
    let n = nodes.get(it.id);
    const target = L.zones[room].slots[slot];
    const isNew = !n;
    if (isNew) {
      const btn = el('button', 'emp'); btn.type = 'button'; btn.dataset.id = it.id;
      btn.innerHTML = '<span class="spr" aria-hidden="true"></span><span class="nm"></span><span class="wsn" hidden></span><span class="row2"><span class="rl" hidden>지시</span><span class="bd" hidden></span></span>';
      btn.addEventListener('click', (e) => { e.stopPropagation(); onSelect(it.id); });
      btn.addEventListener('pointerenter', () => { hoverId = it.id; showBubble(it.id); });
      btn.addEventListener('pointerleave', () => { hoverId = null; focusId ? showBubble(focusId) : hideBubble(); });
      btn.addEventListener('focus', () => { focusId = it.id; showBubble(it.id); });
      btn.addEventListener('blur', () => { if (focusId === it.id) focusId = null; if (!hoverId) hideBubble(); });
      btn.addEventListener('keydown', (e) => arrowNav(e, it.id));
      layer.append(btn);
      n = { btn, room: null, slot: null, pos: target, target, token: 0, data: it };
      nodes.set(it.id, n); place(n, target[0], target[1]);
    }
    n.data = it;
    const b = n.btn;
    b.classList.toggle('selected', !!selected); b.classList.toggle('dim', !!it.dim);
    b.dataset.model = it.model; b.dataset.state = it.state;
    b.style.zIndex = String(10 + Math.round(n.pos[1]));
    b.setAttribute('aria-label', `${it.title}, ${it.modelLabel}, ${L.zones[room].name}, ${it.activity}, ${it.sourceText}`);
    b.setAttribute('aria-pressed', selected ? 'true' : 'false');
    b.querySelector('.nm').textContent = trunc(it.title, L.mode === 'dept' ? 10 : 14);
    const bd = b.querySelector('.bd'); bd.hidden = !it.badge; bd.textContent = it.badge || ''; bd.dataset.kind = it.badgeKind || '';
    const rl = b.querySelector('.rl'); rl.hidden = !it.lead;
    const wsn = b.querySelector('.wsn'); wsn.hidden = !it.ws || L.mode !== 'activity'; wsn.textContent = it.ws ? trunc(it.ws, 12) : '';
    const row = ACTION_ROW[it.action] ?? 0; const nF = ACTION_N[it.action] ?? FRAMES[row];
    const moving = !isNew && (n.target[0] !== target[0] || n.target[1] !== target[1]);
    n.target = target;
    const prevRoom = n.room; n.room = room; n.slot = slot;
    if (isNew) setSprite(n, it.model, row, nF);
    else if (moving) walk(n, it.model, prevRoom, room, target, () => { const r2 = ACTION_ROW[n.data.action] ?? 0; setSprite(n, it.model, r2, ACTION_N[n.data.action] ?? FRAMES[r2]); b.style.zIndex = String(10 + Math.round(n.pos[1])); });
    else if (!b.classList.contains('walking')) setSprite(n, it.model, row, nF);
    if (it.id === hoverId || it.id === focusId) refreshBubble();
  }

  function showBubble(id) {
    const n = nodes.get(id); if (!n) return; const d = n.data;
    bubble.innerHTML = `<b>${esc(d.title)}</b><span>${esc(d.activity)}</span><em data-src="${esc(d.sourceKind)}">${esc(d.sourceText)}</em>`;
    bubble.hidden = false; bubble.dataset.for = id;
    const mr = root.getBoundingClientRect(); const br = n.btn.querySelector('.spr').getBoundingClientRect();
    const w = bubble.offsetWidth, h = bubble.offsetHeight; const cx = br.left + br.width / 2 - mr.left;
    const left = Math.min(Math.max(cx - w / 2, 6), mr.width - w - 6);
    let top = br.top - mr.top - h - 8 + br.height * 0.12; let below = false;
    if (top < 6) { top = br.bottom - mr.top + 30; below = true; }
    top = Math.min(top, mr.height - h - 6);
    bubble.style.left = left + 'px'; bubble.style.top = top + 'px';
    bubble.style.setProperty('--tail', Math.min(Math.max(cx - left, 14), w - 14) + 'px');
    bubble.classList.toggle('below', below);
  }
  function hideBubble() { bubble.hidden = true; bubble.dataset.for = ''; }
  function refreshBubble() { const id = bubble.dataset.for; if (!bubble.hidden && id && nodes.has(id)) showBubble(id); else if (!bubble.hidden) hideBubble(); }
  function arrowNav(e, id) {
    const k = e.key; if (!['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(k)) return;
    const i = order.indexOf(id); if (i < 0) return;
    const j = (k === 'ArrowRight' || k === 'ArrowDown') ? Math.min(order.length - 1, i + 1) : Math.max(0, i - 1);
    e.preventDefault(); nodes.get(order[j])?.btn.focus();
  }
  function fillPop(room) {
    pop.innerHTML = `<h4>${esc(L.zones[room].name)} 외 ${lastOverflow[room].length}명</h4>`;
    for (const it of lastOverflow[room]) {
      const b = el('button', 'row'); b.type = 'button'; b.dataset.model = it.model; b.title = it.title;
      b.innerHTML = `<i></i><span>${esc(trunc(it.title, 28))}</span><em>${esc(it.activity)}</em>`;
      b.addEventListener('click', () => { closePop(); onSelect(it.id); });
      pop.append(b);
    }
  }
  function togglePop(room, anchor) {
    if (popRoom === room) { closePop(); return; }
    popRoom = room; fillPop(room); pop.hidden = false;
    const mr = root.getBoundingClientRect(), ar = anchor.getBoundingClientRect();
    const w = pop.offsetWidth, h = pop.offsetHeight;
    pop.style.left = Math.min(Math.max(ar.left - mr.left - w / 2, 6), mr.width - w - 6) + 'px';
    pop.style.top = Math.min(ar.bottom - mr.top + 6, Math.max(6, mr.height - h - 6)) + 'px';
    onMore?.(room);
  }
  function closePop() { popRoom = null; pop.hidden = true; }
  root.addEventListener('click', (e) => { if (!pop.contains(e.target)) closePop(); });

  return { render, setLayout, closePop, isPopOpen: () => !!popRoom, hideBubble, focusEmployee: (id) => nodes.get(id)?.btn.focus(), relayout: refreshBubble, layoutKey: () => L?.key };
}
