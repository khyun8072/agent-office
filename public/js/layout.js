// Pure layout for the office floor. One wide room: floors (projects) are wings side by side; inside a wing the
// departments keep a fixed place: left -> right in the order they were created (instruction arrows may point either way);
// desks sit in a compact grid. The room is laid out at many candidate scales and the biggest one that fits the box wins,
// so the whole office is always visible. No DOM here.
export const SIGN_H = 44, ZPADT = 8, ZPADB = 8, MARGIN = 10, GAPX = 14, WING_GAP = 34, BANNER_H = 28, LANE_H = 18, LOUNGE_W = 200, LOUNGE_H0 = 330;

// everything that depends on the art-pixel scale u (u = on-screen px per art px; employee sprites are 24u x 26u)
export function sizes(u, sl = 1) {
  const deskW = Math.round(38 * u), deskH = Math.round(22 * u);
  const deskTop = Math.round(50 * u / 3);
  const leadTop = deskTop - Math.round(2 * u), leadH = Math.round(24 * u), leadW = Math.round(44 * u);
  const statH = 9 + 13 * sl; // name tag: 1..3 lines of 12px text
  const statTop = deskTop + deskH + 2, leadStat = leadTop + leadH + 2;
  const iw = Math.round(16 * u);
  return {
    u, sl, statH, colw: Math.round(deskW + 20 * u / 3), deskW, deskH, deskTop, leadTop, leadH, leadW, statTop, leadStat,
    rowh: statTop + statH + 3, leadRowh: leadStat + statH + 3, sprW: Math.round(24 * u), sprH: Math.round(26 * u), sprTop: Math.round(12 * Math.min(1, u / 2)),
    sprDx: Math.round(8 * u / 3), leadSprDx: Math.round(32 * u / 3), iw, ih: Math.round(iw * 208 / 192), irow: Math.round(iw * 208 / 192) + 6,
    padX: Math.max(6, Math.round(10 * u / 3)), zmin: Math.round(34 * u) + 40, zempty: 136, compact: u < 1.8,
  };
}
const internsH = (n, z) => (n ? z.irow * Math.min(n, 2) + (n > 2 ? 16 : 0) : 0);

function planZone(entries, z, R, extraW = 0) {
  const leads = entries.filter((e) => e.lead), mem = entries.filter((e) => !e.lead);
  if (!entries.length) return { cells: [], empty: true, w: z.zempty, h: SIGN_H + 46, nRows: 0 };
  let cols = entries.length;
  for (let c = 1; c <= entries.length; c++) { if (Math.ceil(leads.length / c) + Math.ceil(mem.length / c) <= R) { cols = c; break; } }
  const cells = []; let y = 0, ri = 0;
  const flow = (list, lead) => {
    for (let i = 0; i < list.length; i += cols) {
      const chunk = list.slice(i, i + cols);
      const base = lead ? z.leadRowh : z.rowh;
      const h = Math.max(...chunk.map((e) => base + internsH((e.interns || []).length, z)));
      chunk.forEach((e, j) => cells.push({ item: e, lead, r: ri, x: z.padX + Math.round(extraW / 2) + j * z.colw, y, w: z.colw, h }));
      y += h; ri++;
    }
  };
  flow(leads, true); flow(mem, false);
  return { cells, empty: false, nRows: ri, cols, w: Math.max(z.zmin, cols * z.colw + 2 * z.padX) + extraW, h: SIGN_H + ZPADT + y + ZPADB };
}

// the lounge: sitters in a grid filling the floor height. It may take at most maxW (~30% of the room), so when many
// rest the sitters get smaller instead of the departments. extraW = spare room width that widens the cells so names show
function loungeBox(items, z, roomH, maxW, extraW = 0) {
  const f = Math.max(0.6, Math.min(1.5, z.u / 3)); // furniture scale (art is drawn at u=3)
  const top = SIGN_H + 12 + Math.round(70 * f); // sign + sofa strip
  let sw = z.sprW, sh, cellW, cellH, rows, cols;
  for (;;) {
    sh = Math.round(sw * 26 / 24); cellW = Math.max(sw + 18, 78); cellH = sh + 22;
    rows = Math.max(1, Math.floor((roomH - top - 16 - Math.round(76 * f)) / cellH)); cols = Math.max(1, Math.ceil(items.length / rows)); // keep the plant/aquarium row free
    if (cols * cellW + 24 <= maxW || sw <= 26) break;
    sw -= 2;
  }
  cellW += Math.max(0, Math.min(170 - cellW, Math.floor(extraW / cols)));
  const w = Math.max(Math.round(LOUNGE_W * f), cols * cellW + 24);
  return { x: 0, y: 6, w, h: Math.max(roomH, top + Math.min(rows, items.length || 1) * cellH + 16), f, items, sw, sh, cellW, cellH, cols, rows, top };
}

// dotted instruction lines run in lanes above the zones; interval packing incl. the label width. Returns the lane count.
function packLanes(edges) {
  const lanes = [];
  for (const e of edges.sort((p, q) => Math.abs(p.c.x - p.a.x) - Math.abs(q.c.x - q.a.x))) {
    const right = e.c.x > e.a.x; // arrow from the instructing zone to the instructed one, whichever side it is on
    const xa = right ? e.a.x + e.a.w - 16 : e.a.x + 16, xb = right ? e.c.x + 16 : e.c.x + e.c.w - 16; const mid = (xa + xb) / 2;
    const lo = Math.min(xa, mid - 48), hi = Math.max(xb, mid + 48);
    let k = lanes.findIndex((ls) => ls.every(([l, h]) => hi < l - 4 || lo > h + 4));
    if (k < 0) { k = lanes.length; lanes.push([]); }
    lanes[k].push([lo, hi]); Object.assign(e, { lane: k, xa, xb, mid });
  }
  return lanes.length;
}
// tall, narrow box (e.g. the detail panel is open): departments wrap onto several rows and the lounge becomes a strip
// below them, so the height is used instead of shrinking one long row. A floor split over rows gets a band per row;
// instruction lines are drawn only between departments on the same row.
function wrapPlace(L, z, availW, offline) {
  const rows = []; let cur = null;
  for (const w of L.wings) {
    let seg = null;
    for (const zn of w.zones) {
      const gap = seg ? GAPX : cur && cur.segs.length ? WING_GAP : 0;
      if (!cur || (cur.segs.length && cur.x + gap + zn.w > availW - MARGIN)) { cur = { segs: [], x: MARGIN }; rows.push(cur); seg = null; }
      if (!seg) { if (cur.segs.length) cur.x += WING_GAP; seg = { w, zones: [], x: cur.x }; cur.segs.push(seg); } else cur.x += GAPX;
      zn.x = cur.x; cur.x += zn.w; seg.zones.push(zn);
    }
  }
  const bands = []; let y = 6, right = MARGIN;
  for (const row of rows) {
    let lanes = 0; const edges = [];
    for (const sg of row.segs) { const es = sg.w.edges.filter((e) => sg.zones.includes(e.a) && sg.zones.includes(e.c)); lanes = Math.max(lanes, packLanes(es)); edges.push(...es); }
    const top = y - 6 + BANNER_H + 14 + lanes * LANE_H; let h = 0;
    for (const sg of row.segs) {
      const end = sg.zones.at(-1).x + sg.zones.at(-1).w;
      bands.push({ x: sg.x, w: end - sg.x, y, h: BANNER_H, name: sg.w.name, path: sg.w.path });
      for (const zn of sg.zones) { zn.y = top; h = Math.max(h, zn.h); L.zones.push(zn); }
    }
    for (const e of edges) { e.laneY = top - 8 - e.lane * LANE_H; L.edges.push(e); }
    right = Math.max(right, row.x); y = top + h + 14;
  }
  L.wings = bands; L.lanes = 0;
  const lw = Math.max(right - MARGIN, LOUNGE_W), f = Math.max(0.6, Math.min(1.5, z.u / 3));
  const cellH = Math.round(z.sprW * 26 / 24) + 22, cols = Math.max(1, Math.floor((lw - 24) / Math.max(z.sprW + 18, 78)));
  const roomH = SIGN_H + 12 + Math.round(70 * f) + 16 + Math.round(76 * f) + Math.max(1, Math.ceil(offline.length / cols)) * cellH;
  const lg = loungeBox(offline, z, roomH, lw);
  Object.assign(lg, { x: MARGIN, y, w: Math.max(lg.w, lw) });
  L.lounge = lg; L.zonesEnd = right;
  L.W = Math.max(right, lg.x + lg.w) + MARGIN;
  L.height = lg.y + lg.h + 14;
  return L;
}
export function computeLayout(model, u, R, availW, opts = {}) {
  const z = sizes(u, opts.sl || 1);
  const online = model.items.filter((i) => i.state !== 'offline' && !i.rest);
  // the lounge: resting (idle 30+ min) first, then the ones who left
  const offline = [...model.items.filter((i) => i.rest && i.state !== 'offline'), ...model.items.filter((i) => i.state === 'offline')];
  const byDept = new Map(model.depts.map((d) => [d.id, []]));
  const unassigned = [];
  for (const it of online) { if (it.deptId && byDept.has(it.deptId)) byDept.get(it.deptId).push(it); else unassigned.push(it); }
  const wingsIn = model.floors.filter((f) => model.depts.some((d) => d.floorKey === f.key)).map((f) => ({ f, depts: model.depts.filter((d) => d.floorKey === f.key) }));
  if (unassigned.length) wingsIn.push({ f: { key: '__un', name: '소속 미확인', path: '워크스페이스 정보 없음' }, depts: [{ id: '__un', name: '소속 미확인', custom: false, branch: '', floorKey: '__un', _items: unassigned }] });
  const L = { cfg: z, R, wings: [], zones: [], edges: [], dividers: [], lounge: null, W: 0, height: 0, lanes: 0 };
  // lounge sitters wear their department's carpet colour and sit together by department (same order the zones get pal++ below)
  const palOfDept = new Map(wingsIn.flatMap((b) => b.depts).map((d, i) => [d.id, i]));
  const nameOfDept = new Map(wingsIn.flatMap((b) => b.depts).map((d) => [d.id, d.name]));
  L.ldept = new Map(offline.map((it) => [it.id, nameOfDept.get(it.deptId) || '']));
  L.lpal = new Map(offline.map((it) => [it.id, it.deptId && palOfDept.has(it.deptId) ? palOfDept.get(it.deptId) : palOfDept.get('__un')]));
  const pk = (it) => L.lpal.get(it.id) ?? 1e9;
  offline.sort((a, b) => pk(a) - pk(b) || (b.rest ? 1 : 0) - (a.rest ? 1 : 0));
  let x = MARGIN, pal = 0;
  for (const b of wingsIn) {
    const zones = new Map();
    for (const d of b.depts) {
      const ents = d._items || byDept.get(d.id) || [];
      const plan = planZone(ents, z, R, opts.extraW || 0);
      zones.set(d.id, { id: d.id, title: d.name, custom: d.custom, branch: d.branch, count: ents.length, pal: pal++, plan, w: plan.w, h: plan.h, x: 0, y: 0 });
    }
    // fixed order (creation time, then name): who instructed whom must not reshuffle the room
    const order = [...b.depts].sort((p, q) => (p.createdAt || 0) - (q.createdAt || 0) || String(p.name).localeCompare(String(q.name), 'ko')).map((d) => zones.get(d.id));
    const edges = model.links.filter((l) => l.from !== l.to && zones.has(l.from) && zones.has(l.to));
    const x0 = x;
    order.forEach((zn, i) => { zn.x = x; x += zn.w + (i < order.length - 1 ? GAPX : 0); });
    const wing = { x: x0, w: x - x0, name: b.f.name, path: b.f.path || '', zones: order, edges: [] };
    for (const e of edges) wing.edges.push({ a: zones.get(e.from), c: zones.get(e.to), link: e });
    L.lanes = Math.max(L.lanes, packLanes(wing.edges));
    L.wings.push(wing);
    x += WING_GAP;
  }
  x = Math.max(MARGIN, x - WING_GAP);
  if (opts.wrap) return wrapPlace(L, z, availW, offline);
  const zonesTop = BANNER_H + 14 + L.lanes * LANE_H;
  let maxH = 0;
  const fillZ = opts.fillH ? opts.fillH - zonesTop - 14 : 0; // zones grow to the floor height; desk rows spread (capped) over the extra
  for (const w of L.wings) {
    if (fillZ) for (const zn of w.zones) {
      const extra = fillZ - zn.plan.h; if (extra <= 0 || !zn.plan.nRows) { zn.h = Math.max(zn.h, fillZ); continue; }
      const pitch = Math.min(extra / zn.plan.nRows, 30);
      for (const c of zn.plan.cells) c.y += Math.round((c.r + 0.5) * pitch);
      zn.h = fillZ;
    }
    for (const zn of w.zones) { zn.y = zonesTop; maxH = Math.max(maxH, zn.h); L.zones.push(zn); }
    for (const e of w.edges) { e.laneY = zonesTop - 8 - e.lane * LANE_H; L.edges.push(e); }
    w.y = 6; w.h = BANNER_H;
  }
  for (let i = 0; i < L.wings.length - 1; i++) { const a = L.wings[i]; L.dividers.push({ x: a.x + a.w + WING_GAP / 2 - 5, y: zonesTop - 4, h: maxH + 8 }); }
  L.zonesEnd = x;
  // the lounge may be as tall as the whole box (opts.H), so with few or empty departments the sitters stack down instead of in one long row
  const lg = loungeBox(offline, z, Math.max(LOUNGE_H0 * 0.6, zonesTop + maxH - 6, (opts.H || 0) - 20), Math.max(LOUNGE_W, availW * 0.3), opts.lgExtraW || 0);
  lg.x = Math.max(x + WING_GAP, availW - MARGIN - lg.w);
  L.lounge = lg;
  L.W = lg.x + lg.w + MARGIN;
  L.height = Math.max(zonesTop + maxH + 14, lg.y + lg.h + 14);
  return L;
}

// how many characters of a name fit in a tag of `lines` lines (Hangul/CJK ~12px wide, others ~6.8px at 12px font)
const cw = (ch) => (ch.charCodeAt(0) > 0x2e80 ? 12.2 : ch === ' ' ? 3.6 : 6.9);
export function tagInnerW(z) { return z.colw - 4 - 10 - (z.colw >= 120 ? 14 : 0); }
export function visibleChars(title, w, lines) {
  let n = 0, line = 1, x = 0;
  for (const ch of String(title || '')) { const c = cw(ch); if (x + c > w) { if (line >= lines) break; line++; x = 0; } x += c; n++; }
  return n;
}
function nameScore(model, z) {
  const t = model.items.filter((i) => i.state !== 'offline').map((i) => Math.min(10, visibleChars(i.title, tagInnerW(z) - (i.lead ? 14 : 0), z.sl)));
  return t.length ? t.reduce((a, b) => a + b, 0) / t.length : 10;
}
// Tries many desk scales u, max desk rows R per zone (=> columns per zone: fewer columns with bigger desks when a zone is narrow)
// and 1- or 2-line name tags; the biggest u at which the whole room fits W x H wins (a 2-line name tag is preferred while it
// costs < 15% of the scale). The winner is laid out again with the leftover width/height spread over the zones.
function search(model, W, H, sl) {
  let best = null;
  for (let u = 3.6; u >= 0.8; u -= 0.05) {
    for (let R = 1; R <= 10; R++) {
      // wrapped rows may also be laid out wider than the box and scaled down as a whole (that shrinks the fixed-size signs too)
      for (const [wrap, k] of H > W * 0.9 ? [[false, 1], [true, 1], [true, 1.5], [true, 2], [true, 3]] : [[false, 1]]) {
        const L = computeLayout(model, u, R, W * k, { sl, H: H * k, wrap });
        if (L.W <= W && L.height <= H) return { fit: true, u, R, sl, L, wrap, score: u * Math.min(1, nameScore(model, L.cfg) / 8) };
        const eff = u * Math.min(1, W / L.W, H / L.height);
        if (!best || eff > best.eff) best = { eff, fit: false, u, R, sl, L, score: 0 };
      }
    }
  }
  return best;
}
export function fitLayout(model, W, H) {
  const cands = [1, 2, 3].map((sl) => search(model, W, H, sl));
  const fits = cands.filter((c) => c.fit);
  const pick = fits.length ? fits.reduce((a, b) => (b.score > a.score ? b : a)) : cands.reduce((a, b) => (b.eff > a.eff ? b : a));
  if (!pick.fit) return pick.L;
  if (pick.wrap) return pick.L;
  const nz = pick.L.zones.length || 1;
  const slack = pick.L.lounge.x - WING_GAP - pick.L.zonesEnd; // free width between the last wing and the lounge
  const extraW = Math.max(0, Math.min(46, Math.floor(slack / nz) - 2));
  return computeLayout(model, pick.u, pick.R, W, { sl: pick.sl, extraW, fillH: H, H, lgExtraW: Math.max(0, slack - nz * (extraW + 2)) });
}
