// Department view: flat org-chart office (top-down). Rooms are axis-aligned boxes that never overlap.
import { esc } from './md.js';
import { ACTION_ROW, ACTION_N, FRAMES } from './office.js';

const COLW = 128, ROWH = 124, REST_ROWH = 128, PAD = 14, TOPPAD = 24, HDR = 38, GAP = 28, VGAP = 52, BAND_H = 40, SUB_H = 30, SPR = 60;
const CH = SPR * 208 / 192;
const trunc = (t, n) => { const a = [...String(t ?? '')]; return a.length > n ? a.slice(0, n - 1).join('') + '…' : a.join(''); };
const PALS = [['#a9d29b', '#9fca90', '#5f8f55'], ['#cfe3a6', '#c3d998', '#8aa05a'], ['#a8d5cf', '#9bcbc4', '#5a9a92'], ['#c9c0e6', '#bdb3de', '#8478b5'], ['#f0cfa6', '#e8c299', '#b58a55'], ['#bcd2f0', '#afc8ea', '#5f84b8']];

// ---------- room planning ----------
function planRoom(entries, maxCols, rowH = ROWH) {
  const byId = new Map(entries.map((e) => [e.it.id, e]));
  const kids = new Map();
  for (const e of entries) { const p = e.it.parentId; if (p && p !== e.it.id && byId.has(p)) (kids.get(p) || kids.set(p, []).get(p)).push(e); }
  const isRoot = (e) => !(e.it.parentId && e.it.parentId !== e.it.id && byId.has(e.it.parentId));
  const roots = entries.filter(isRoot); const leadRoots = roots.filter((e) => e.it.lead); const otherRoots = roots.filter((e) => !e.it.lead);
  const seen = new Set();
  const width = (e) => { if (seen.has(e)) return 1; seen.add(e); const k = kids.get(e.it.id) || []; const w = k.reduce((n, c) => n + width(c), 0); return Math.max(1, w); };
  const placed = new Set();
  const cells = []; let cursor = 0; let maxRow = -1;
  const place = (e, col, row) => {
    if (placed.has(e)) return; placed.add(e); e.col = col; e.row = row; cells.push(e); maxRow = Math.max(maxRow, row);
    let c = col; for (const k of kids.get(e.it.id) || []) { const w = widthOf.get(k) ?? 1; place(k, c, row + 1); c += w; }
  };
  const widthOf = new Map(); entries.forEach((e) => { seen.clear(); widthOf.set(e, width(e)); });
  for (const e of leadRoots) { place(e, cursor, 0); cursor += widthOf.get(e); }
  const leadCols = cursor; const rootRow = leadRoots.length ? maxRow + 1 : 0; let cur2 = 0;
  for (const e of otherRoots) { place(e, cur2, rootRow); cur2 += widthOf.get(e); }
  for (const e of entries) if (!placed.has(e)) { place(e, cur2++, rootRow); } // cycles
  cursor = Math.max(leadCols, cur2);
  let cols = Math.max(cursor, 1); let rows = maxRow + 1;
  let flat = false;
  if (cols > maxCols) { // fall back to a plain grid: leads first
    flat = true; const sorted = [...entries].sort((a, b) => (b.it.lead ? 1 : 0) - (a.it.lead ? 1 : 0) || a.it.order - b.it.order);
    const lc = sorted.filter((e) => e.it.lead).length; cols = Math.min(maxCols, Math.max(1, entries.length)); let r0 = 0, c0 = 0;
    sorted.forEach((e, i) => { if (i === lc && lc && c0 !== 0) { r0++; c0 = 0; } e.col = c0; e.row = r0; if (++c0 >= cols) { c0 = 0; r0++; } });
    rows = Math.max(...sorted.map((e) => e.row)) + 1;
  }
  const hasLead = entries.some((e) => e.it.lead);
  const empty = entries.length === 0;
  return { cells: entries, cols, rows, flat, hasLead, empty, w: empty ? 230 : Math.max(240, cols * COLW + 2 * PAD), h: empty ? 70 : rows * rowH + TOPPAD + PAD, rowH };
}

// ---------- full layout ----------
export function computeLayout(model, W) {
  const maxCols = Math.max(1, Math.min(5, Math.floor((W - 2 * PAD) / COLW)));
  const items = model.items; const byId = new Map(items.map((i) => [i.id, i]));
  const L = { W, rooms: [], bands: [], subs: [], edges: [], empEdges: [], height: 0 };
  const mkRoom = (kind, id, title, sub, entries, extra = {}) => {
    const plan = planRoom(entries, maxCols, kind === 'dept' ? ROWH : REST_ROWH);
    return { kind, id, rowH: plan.rowH, title, sub, count: extra.count ?? entries.filter((e) => !e.ghost).length, custom: !!extra.custom, plan, w: plan.w, h: plan.h, pal: extra.pal ?? 0, x: 0, y: 0 };
  };
  // top row: ceo + rest
  const real = (z) => items.filter((i) => i.zone === z).map((i) => ({ it: { ...i, lead: false, parentId: null }, ghost: false }));
  const ceo = mkRoom('ceo', 'ceo', '대표실', '응답·결재·보고', real('ceo'));
  ceo.plan.empty = false; if (!ceo.plan.cells.length) { ceo.w = 230; ceo.h = 70; ceo.plan.empty = true; ceo.emptyText = '대기·보고 없음'; }
  const restN = items.filter((i) => i.zone === 'rest').length;
  const restCols = Math.max(1, Math.min(restN || 1, Math.floor((W - ceo.w - GAP - 2 * PAD) / COLW), 8));
  const rest = mkRoom('rest', 'rest', '휴게실', '대기 · 퇴근', real('rest'));
  if (restN) { const p = planRoom(real('rest').map((e) => e), restCols); // plan flat with the width that fits
    const cells = real('rest'); cells.forEach((e, i) => { e.col = i % restCols; e.row = Math.floor(i / restCols); });
    rest.plan = { cells, cols: Math.min(restCols, restN), rows: Math.ceil(restN / restCols), flat: true, hasLead: false, empty: false }; rest.plan.w = rest.plan.cols * COLW + 2 * PAD; rest.plan.h = rest.plan.rows * REST_ROWH + TOPPAD + PAD; rest.w = rest.plan.w; rest.h = rest.plan.h; void p; }
  else { rest.emptyText = '퇴근한 직원 없음'; rest.w = 230; rest.h = 70; rest.plan.empty = true; }
  let y = 0;
  if (ceo.w + rest.w + GAP <= W) {
    const left = W - rest.w - GAP; ceo.x = Math.max(0, Math.round((left - ceo.w) / 2)); rest.x = W - rest.w; ceo.y = rest.y = y;
    y += HDR + Math.max(ceo.h, rest.h) + VGAP * 0.6;
  } else { ceo.x = 0; ceo.y = y; y += HDR + ceo.h + 30; rest.x = 0; rest.y = y; y += HDR + rest.h + VGAP * 0.6; }
  L.rooms.push(ceo, rest);

  // department rooms per floor band
  const deptEntries = new Map(); // deptId -> entries
  for (const d of model.depts) deptEntries.set(d.id, []);
  const unassigned = [];
  for (const it of items) {
    const home = it.home; const away = it.zone === 'ceo' ? '대표실' : it.zone === 'rest' ? '휴게 중' : '';
    const entry = { it: away ? { ...it } : it, ghost: !!away, tag: away };
    if (home && deptEntries.has(home)) deptEntries.get(home).push(entry);
    else if (!home && !away) unassigned.push({ it, ghost: false });
  }
  const floors = model.floors.filter((f) => model.depts.some((d) => d.floorKey === f.key));
  let pal = 0;
  const bands = floors.map((f) => ({ f, depts: model.depts.filter((d) => d.floorKey === f.key) }));
  if (unassigned.length) bands.push({ f: { key: '__un', name: '소속 미확인', path: '워크스페이스 정보 없음' }, depts: [{ id: '__un', name: '소속 미확인', branch: '', custom: false, floorKey: '__un', _entries: unassigned }] });
  for (const b of bands) {
    L.bands.push({ x: 0, y, w: W, h: BAND_H, name: `${b.f.name} 층`, path: b.f.path || '' });
    y += BAND_H + 12;
    const rooms = new Map();
    for (const d of b.depts) {
      const ents = d._entries || deptEntries.get(d.id) || [];
      const r = mkRoom('dept', d.id, d.name, d.branch, ents, { custom: d.custom, pal: pal++ % PALS.length, count: ents.length });
      r.dept = d; if (!ents.length) r.emptyText = '출근자 없음'; rooms.set(d.id, r);
    }
    // tree from departmentLinks inside this band
    const ids = new Set(rooms.keys()); const edges = model.links.filter((l) => ids.has(l.from) && ids.has(l.to) && l.from !== l.to);
    const touched = new Set(); edges.forEach((e) => { touched.add(e.from); touched.add(e.to); });
    const out = new Map(), inn = new Map(); edges.forEach((e) => { (out.get(e.from) || out.set(e.from, []).get(e.from)).push(e); inn.set(e.to, (inn.get(e.to) || 0) + 1); });
    const level = new Map(); let queue = [];
    const startFrom = (id) => { if (level.has(id)) return; level.set(id, 0); queue = [id]; while (queue.length) { const a = queue.shift(); for (const e of out.get(a) || []) if (!level.has(e.to)) { level.set(e.to, level.get(a) + 1); queue.push(e.to); } } };
    [...touched].filter((id) => !inn.get(id)).sort().forEach(startFrom);
    [...touched].filter((id) => !level.has(id)).sort((a, b) => (out.get(b)?.length || 0) - (out.get(a)?.length || 0)).forEach(startFrom);
    const standalone = [...ids].filter((id) => !touched.has(id)).sort((a, b) => rooms.get(a).title.localeCompare(rooms.get(b).title, 'ko'));
    const maxLevel = Math.max(-1, ...level.values());
    const cx = (r) => r.x + r.w / 2;
    for (let lv = 0; lv <= maxLevel; lv++) {
      const row = [...level].filter(([, v]) => v === lv).map(([id]) => rooms.get(id));
      if (lv === 0) row.sort((a, b) => a.title.localeCompare(b.title, 'ko'));
      else { const par = (r) => { const ps = edges.filter((e) => e.to === r.id && level.get(e.from) < lv).map((e) => rooms.get(e.from)); return ps.length ? ps.reduce((n, p) => n + cx(p), 0) / ps.length : W / 2; }; row.forEach((r) => { r._t = par(r); }); row.sort((a, b) => a._t - b._t); }
      y = packRow(row, y, W, lv === 0);
    }
    if (standalone.length) {
      L.subs.push({ x: 0, y, text: '독립 부서', hint: '지시 관계가 없는 부서' }); y += SUB_H;
      y = packRow(standalone.map((id) => rooms.get(id)), y, W, false, true);
    }
    for (const e of edges) {
      const a = rooms.get(e.from), c = rooms.get(e.to); if (level.get(e.to) <= level.get(e.from)) continue;
      L.edges.push({ a, c, link: e });
    }
    rooms.forEach((r) => L.rooms.push(r));
    y += 10;
  }
  L.height = y;

  // cells -> absolute positions
  for (const r of L.rooms) {
    r.boxY = r.y + HDR;
    for (const e of r.plan.cells || []) { e.x = r.x + PAD + e.col * COLW + COLW / 2; e.y0 = r.boxY + TOPPAD + e.row * r.rowH; e.room = r; }
  }
  // employee-level edges (same room) and cross-room markers
  const cellOf = new Map(); for (const r of L.rooms) for (const e of r.plan.cells || []) if (!e.ghost || r.kind === 'dept') cellOf.set(e.it.id + '|' + r.id, e);
  for (const r of L.rooms) if (r.kind === 'dept') for (const e of r.plan.cells) {
    const pid = e.it.parentId; if (!pid) continue;
    const pe = cellOf.get(pid + '|' + r.id);
    if (pe && !r.plan.flat) L.empEdges.push({ p: pe, c: e });
    else { const par = byId.get(pid); if (par) e.cross = `← ${trunc(par.ws || '', 14)}/${trunc(par.title, 14)} 지시`; }
  }
  return L;
}
function packRow(rooms, y, W, center, left) {
  if (!rooms.length) return y;
  // wrap into visual rows
  const rows = []; let cur = []; let w = 0;
  for (const r of rooms) { if (cur.length && w + GAP + r.w > W) { rows.push(cur); cur = []; w = 0; } cur.push(r); w += (cur.length > 1 ? GAP : 0) + r.w; }
  rows.push(cur);
  for (const row of rows) {
    const total = row.reduce((n, r) => n + r.w, 0) + GAP * (row.length - 1);
    let cursor;
    if (center) cursor = Math.max(0, (W - total) / 2);
    else if (left) cursor = 0;
    else { const ts = row.map((r) => r._t).filter((t) => t != null); const avg = ts.length ? ts.reduce((a, b) => a + b, 0) / ts.length : W / 2; cursor = Math.max(0, Math.min(avg - total / 2, W - total)); }
    for (const r of row) { r.x = Math.round(cursor); r.y = y; cursor = r.x + r.w + GAP; }
    y += HDR + Math.max(...row.map((r) => r.h)) + VGAP;
  }
  return y;
}

// ---------- view ----------
export function createDeptView(root, { onSelect }) {
  const mk = (tag, cls) => { const e = document.createElement(tag); e.className = cls; return e; };
  const NS = 'http://www.w3.org/2000/svg';
  const stat = mk('div', 'dstatic'); const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', 'dlines'); svg.setAttribute('aria-hidden', 'true');
  const layer = mk('div', 'demps'); const chips = mk('div', 'dchips'); const bubble = mk('div', 'bubble'); bubble.hidden = true; bubble.setAttribute('role', 'tooltip');
  root.append(stat, svg, layer, chips, bubble);
  root.style.setProperty('--cw0', SPR + 'px'); root.style.setProperty('--cw', SPR + 'px'); root.style.setProperty('--ch', CH + 'px');
  const nodes = new Map(); const dyn = []; let order = []; let hoverId = null, focusId = null; let last = null;

  function render(model, selectedId) {
    const W = Math.max(330, root.clientWidth || 800);
    const L = computeLayout(model, W); last = L;
    root.style.height = L.height + 'px';
    svg.setAttribute('width', W); svg.setAttribute('height', L.height); svg.setAttribute('viewBox', `0 0 ${W} ${L.height}`);
    // static layer
    let h = '';
    for (const b of L.bands) h += `<div class="dband" style="left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px"><b>${esc(b.name)}</b><span title="${esc(b.path)}">${esc(b.path)}</span></div>`;
    for (const s of L.subs) h += `<div class="dsub" style="left:${s.x}px;top:${s.y}px" title="${esc(s.hint)}">${esc(s.text)}</div>`;
    for (const r of L.rooms) {
      const pal = r.kind === 'dept' ? PALS[r.pal] : null;
      const style = `left:${r.x}px;top:${r.boxY}px;width:${r.w}px;height:${r.h}px;` + (pal ? `--fl:${pal[0]};--fl2:${pal[1]};--bd:${pal[2]};` : '');
      h += `<div class="dhead" style="left:${r.x}px;top:${r.y}px;max-width:${r.w}px" data-kind="${r.kind}" title="${esc(r.title + (r.sub ? ' · ' + r.sub : ''))}"><b>${esc(trunc(r.title, 18))}</b>${r.custom ? '<em class="ed" title="직접 지은 이름">✎</em>' : ''}${r.sub ? `<span>${esc(trunc(r.sub, 22))}</span>` : ''}<i>${r.count}명</i></div>`;
      h += `<div class="droom" data-kind="${r.kind}" style="${style}">`;
      if (r.plan.empty) h += `<p class="dempty">${esc(r.emptyText || '출근자 없음')}</p>`;
      else if (r.plan.hasLead && !r.plan.flat || r.plan.hasLead) h += '<span class="rowcap">팀장석</span>';
      h += '</div>';
      for (const e of r.plan.cells || []) {
        if (r.plan.empty) break;
        const lead = e.it.lead && r.kind === 'dept';
        const dw = lead ? 116 : 96, dy = e.y0 + 70 - 12;
        h += r.kind === 'rest' ? `<div class="stool" style="left:${e.x - 28}px;top:${e.y0 + 62}px"></div>` : `<div class="desk${lead ? ' lead' : ''}" style="left:${e.x - dw / 2}px;top:${dy}px;width:${dw}px"></div>`;
      }
    }
    stat.innerHTML = h;
    // lines
    let s = '<defs><marker id="dah" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#6f8479"/></marker><marker id="dahh" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#1f8a4c"/></marker></defs>';
    let c = '';
    const now = Date.now();
    for (const e of L.edges) {
      const a = e.a, d = e.c; const x1 = a.x + a.w / 2, y1 = a.boxY + a.h, x2 = d.x + d.w / 2, y2 = d.y; if (y2 <= y1 + 6) continue;
      const midY = y2 - 46; const hot = e.link.lastAt && now - e.link.lastAt < 600000;
      s += `<path d="M${x1},${y1} V${midY} H${x2} V${y2 - 2}" class="edge${hot ? ' hot' : ''}" marker-end="url(#${hot ? 'dahh' : 'dah'})"/>`;
      const rel = e.link.rel || ''; const lab = `${rel}${e.link.count > 1 ? ` ×${e.link.count}` : ''}`.trim() || '지시';
      const tip = `${a.title} → ${d.title}\n지시 ${e.link.count || 1}회${e.link.lastPreview ? `\n마지막: ${e.link.lastPreview}` : ''}`;
      c += `<div class="edgechip${hot ? ' hot' : ''}" tabindex="0" style="left:${x2}px;top:${y2 - 24}px" title="${esc(tip)}" aria-label="${esc(tip.replace(/\n/g, ', '))}">${esc(lab)}</div>`;
    }
    for (const e of L.empEdges) {
      const x1 = e.p.x, y1 = e.p.y0 + ROWH - 8, x2 = e.c.x, y2 = e.c.y0 + 4; const mid = y2 - 5; const hot = e.c.it.instrAt && now - e.c.it.instrAt < 600000;
      s += `<path d="M${x1},${y1} V${mid} H${x2} V${y2}" class="eedge${hot ? ' hot' : ''}"/>`;
    }
    svg.innerHTML = s; chips.innerHTML = c;
    // employees
    dyn.splice(0).forEach((n) => n.remove());
    const seen = new Set(); const nextOrder = [];
    for (const r of L.rooms) for (const e of r.plan.cells || []) {
      if (r.plan.empty) break;
      if (e.ghost) { // empty chair for someone who is away
        const g = mk('div', 'ghost'); g.style.left = e.x + 'px'; g.style.top = (e.y0 + 70) + 'px';
        g.innerHTML = `<span class="chair"></span><span class="gn">${esc(trunc(e.it.title, 12))}</span><span class="gt">${esc(e.tag)}</span>`;
        g.title = `${e.it.title} — ${e.tag}`; layer.append(g); dyn.push(g); continue;
      }
      const it = e.it; seen.add(it.id); nextOrder.push(it.id);
      upsert(it, e, r, it.id === selectedId);
      (it.interns || []).slice(0, 3).forEach((iv, j) => {
        const el = mk('div', 'intern'); el.tabIndex = 0; el.setAttribute('role', 'img'); el.dataset.model = it.model;
        const tip = `인턴 · ${iv.description || '(설명 없음)'}${iv.subagentType ? ` (${iv.subagentType})` : ''}`; el.title = tip; el.setAttribute('aria-label', `${it.title}의 ${tip}`);
        el.innerHTML = '<span class="spr"></span><span class="tg">인턴</span>'; el.style.setProperty('--row', 7); el.style.setProperty('--n', 6); el.style.setProperty('--dur', '.96s');
        el.style.left = (e.x + 50 + j * 16) + 'px'; el.style.top = (e.y0 + 70 + 2) + 'px'; el.style.zIndex = String(10 + Math.round(e.y0 + 72));
        layer.append(el); dyn.push(el);
      });
    }
    for (const [id, n] of nodes) if (!seen.has(id)) { n.btn.remove(); nodes.delete(id); if (hoverId === id || focusId === id) hideBubble(); }
    order = nextOrder;
    refreshBubble();
  }

  function upsert(it, cell, room, selected) {
    let n = nodes.get(it.id);
    if (!n) {
      const btn = mk('button', 'emp'); btn.type = 'button'; btn.dataset.id = it.id;
      btn.innerHTML = '<span class="spr" aria-hidden="true"></span><span class="nm"></span><span class="wsn" hidden></span><span class="row2"><span class="rl" hidden>지시</span><span class="bd" hidden></span></span><span class="xp" hidden></span>';
      btn.addEventListener('click', (e) => { e.stopPropagation(); onSelect(it.id); });
      btn.addEventListener('pointerenter', () => { hoverId = it.id; showBubble(it.id); });
      btn.addEventListener('pointerleave', () => { hoverId = null; focusId ? showBubble(focusId) : hideBubble(); });
      btn.addEventListener('focus', () => { focusId = it.id; showBubble(it.id); });
      btn.addEventListener('blur', () => { if (focusId === it.id) focusId = null; if (!hoverId) hideBubble(); });
      btn.addEventListener('keydown', (e) => arrowNav(e, it.id));
      layer.append(btn); n = { btn, data: it }; nodes.set(it.id, n);
    }
    n.data = it; const b = n.btn;
    b.style.left = cell.x + 'px'; b.style.top = (cell.y0 + 70) + 'px'; b.style.zIndex = String(10 + Math.round(cell.y0 + 70));
    b.classList.toggle('selected', !!selected); b.classList.toggle('dim', !!it.dim);
    b.dataset.model = it.model; b.dataset.state = it.state;
    b.setAttribute('aria-label', `${it.title}, ${it.modelLabel}, ${room.title}, ${it.activity}, ${it.sourceText}`); b.setAttribute('aria-pressed', selected ? 'true' : 'false');
    b.querySelector('.nm').textContent = trunc(it.title, 12);
    const wsn = b.querySelector('.wsn'); const showWs = room.kind !== 'dept' && it.ws; wsn.hidden = !showWs; wsn.textContent = showWs ? trunc(it.ws, 12) : '';
    const bd = b.querySelector('.bd'); bd.hidden = !it.badge; bd.textContent = it.badge || ''; bd.dataset.kind = it.badgeKind || '';
    b.querySelector('.rl').hidden = !(it.lead && room.kind === 'dept');
    const xp = b.querySelector('.xp'); xp.hidden = !cell.cross || room.kind !== 'dept'; xp.textContent = cell.cross || ''; xp.title = cell.cross || '';
    const row = ACTION_ROW[it.action] ?? 0; const nF = ACTION_N[it.action] ?? FRAMES[row];
    b.style.setProperty('--row', row); b.style.setProperty('--n', nF); b.style.setProperty('--dur', (nF * 0.16).toFixed(2) + 's');
  }

  function showBubble(id) {
    const n = nodes.get(id); if (!n) return; const d = n.data;
    bubble.innerHTML = `<b>${esc(d.title)}</b><span>${esc(d.activity)}</span><em data-src="${esc(d.sourceKind)}">${esc(d.sourceText)}</em>`;
    bubble.hidden = false; bubble.dataset.for = id;
    const mr = root.getBoundingClientRect(); const br = n.btn.querySelector('.spr').getBoundingClientRect();
    const w = bubble.offsetWidth, h = bubble.offsetHeight; const cx = br.left + br.width / 2 - mr.left;
    const left = Math.min(Math.max(cx - w / 2, 6), mr.width - w - 6);
    let top = br.top - mr.top - h - 8; let below = false;
    if (top < 4) { top = br.bottom - mr.top + 70; below = true; }
    bubble.style.left = left + 'px'; bubble.style.top = top + 'px'; bubble.style.setProperty('--tail', Math.min(Math.max(cx - left, 14), w - 14) + 'px'); bubble.classList.toggle('below', below);
  }
  function hideBubble() { bubble.hidden = true; bubble.dataset.for = ''; }
  function refreshBubble() { const id = bubble.dataset.for; if (!bubble.hidden && id && nodes.has(id)) showBubble(id); else if (!bubble.hidden) hideBubble(); }
  function arrowNav(e, id) {
    const k = e.key; if (!['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(k)) return;
    const i = order.indexOf(id); if (i < 0) return;
    const j = (k === 'ArrowRight' || k === 'ArrowDown') ? Math.min(order.length - 1, i + 1) : Math.max(0, i - 1);
    e.preventDefault(); nodes.get(order[j])?.btn.focus();
  }
  return { render, hideBubble, focusEmployee: (id) => nodes.get(id)?.btn.focus(), relayout: refreshBubble, layout: () => last };
}
