// Pure layout for the office floor. One wide room: floors (projects) are wings side by side; inside a wing the
// departments run left -> right by instruction hierarchy (the instructing one on the left, unlinked ones at the right end);
// desks sit in a compact grid. The room is laid out at many candidate scales and the biggest one that fits the box wins,
// so the whole office is always visible. No DOM here.
export const SIGN_H = 36, ZPADT = 10, ZPADB = 10, MARGIN = 12, GAPX = 18, WING_GAP = 40, BANNER_H = 32, LANE_H = 20, LOUNGE_W = 200, LOUNGE_H0 = 330;

// everything that depends on the art-pixel scale u (u = on-screen px per art px; employee sprites are 24u x 26u)
export function sizes(u) {
  const deskW = Math.round(38 * u), deskH = Math.round(22 * u);
  const deskTop = Math.round(50 * u / 3);
  const leadTop = deskTop - Math.round(2 * u), leadH = Math.round(24 * u), leadW = Math.round(44 * u);
  const statTop = deskTop + deskH + 2, leadStat = leadTop + leadH + 2;
  const iw = Math.round(16 * u);
  return {
    u, colw: Math.round(deskW + 14 * u / 3), deskW, deskH, deskTop, leadTop, leadH, leadW, statTop, leadStat,
    rowh: statTop + 24, leadRowh: leadStat + 24, sprW: Math.round(24 * u), sprH: Math.round(26 * u), sprTop: Math.round(12 * Math.min(1, u / 2)),
    sprDx: Math.round(8 * u / 3), leadSprDx: Math.round(32 * u / 3), iw, ih: Math.round(iw * 208 / 192), irow: Math.round(iw * 208 / 192) + 6,
    padX: Math.max(6, Math.round(14 * u / 3)), zmin: Math.round(34 * u) + 64, compact: u < 1.8, lk: Math.min(1, Math.max(0.62, u / 2.4)),
  };
}
const internsH = (n, z) => (n ? z.irow * Math.min(n, 2) + (n > 2 ? 16 : 0) : 0);

function planZone(entries, z, R) {
  const leads = entries.filter((e) => e.lead), mem = entries.filter((e) => !e.lead);
  if (!entries.length) return { cells: [], empty: true, w: z.zmin, h: SIGN_H + 46 };
  let cols = entries.length;
  for (let c = 1; c <= entries.length; c++) { if (Math.ceil(leads.length / c) + Math.ceil(mem.length / c) <= R) { cols = c; break; } }
  const cells = []; let y = 0;
  const flow = (list, lead) => {
    for (let i = 0; i < list.length; i += cols) {
      const chunk = list.slice(i, i + cols);
      const base = lead ? z.leadRowh : z.rowh;
      const h = Math.max(...chunk.map((e) => base + internsH((e.interns || []).length, z)));
      chunk.forEach((e, j) => cells.push({ item: e, lead, x: z.padX + j * z.colw, y, w: z.colw, h }));
      y += h;
    }
  };
  flow(leads, true); flow(mem, false);
  return { cells, empty: false, w: Math.max(z.zmin, cols * z.colw + 2 * z.padX), h: SIGN_H + ZPADT + y + ZPADB };
}

// department order inside one floor: BFS levels over departmentLinks (parent left of child), unlinked ones at the right end
function orderDepts(ids, links) {
  const edges = links.filter((l) => ids.has(l.from) && ids.has(l.to) && l.from !== l.to);
  const touched = new Set(); edges.forEach((e) => { touched.add(e.from); touched.add(e.to); });
  const out = new Map(), inn = new Map();
  edges.forEach((e) => { (out.get(e.from) || out.set(e.from, []).get(e.from)).push(e); inn.set(e.to, (inn.get(e.to) || 0) + 1); });
  const level = new Map();
  const start = (id) => { if (level.has(id)) return; level.set(id, 0); const q = [id]; while (q.length) { const a = q.shift(); for (const e of out.get(a) || []) if (!level.has(e.to)) { level.set(e.to, level.get(a) + 1); q.push(e.to); } } };
  [...touched].filter((id) => !inn.get(id)).sort().forEach(start);
  [...touched].filter((id) => !level.has(id)).sort((a, b) => (out.get(b)?.length || 0) - (out.get(a)?.length || 0)).forEach(start);
  return { edges: edges.filter((e) => level.get(e.to) > level.get(e.from)), linked: [...level].sort((a, b) => a[1] - b[1]).map(([id]) => id), standalone: [...ids].filter((id) => !touched.has(id)) };
}

// the lounge is drawn at its natural size and scaled by k (CSS transform) so it shrinks with the room
function loungeBox(offline, k, x) {
  const per = 3, rest = Math.max(0, offline.length - 3);
  const rugRows = Math.min(Math.ceil(rest / per), 2);
  const seated = Math.min(offline.length, 3 + rugRows * per);
  const rugH = rugRows ? rugRows * 70 + 8 : 0;
  const listY = SIGN_H + 18 + 96 + rugH;
  const h = LOUNGE_H0 + rugH;
  return { x, y: 6, w: LOUNGE_W, h, k, per, items: offline, seated, sofaY: SIGN_H + 22, rugY: SIGN_H + 18 + 96, listY, listH: Math.max(0, h - listY - 118) };
}

export function computeLayout(model, u, R, availW) {
  const z = sizes(u);
  const online = model.items.filter((i) => i.state !== 'offline');
  const offline = model.items.filter((i) => i.state === 'offline');
  const byDept = new Map(model.depts.map((d) => [d.id, []]));
  const unassigned = [];
  for (const it of online) { if (it.deptId && byDept.has(it.deptId)) byDept.get(it.deptId).push(it); else unassigned.push(it); }
  const wingsIn = model.floors.filter((f) => model.depts.some((d) => d.floorKey === f.key)).map((f) => ({ f, depts: model.depts.filter((d) => d.floorKey === f.key) }));
  if (unassigned.length) wingsIn.push({ f: { key: '__un', name: '소속 미확인', path: '워크스페이스 정보 없음' }, depts: [{ id: '__un', name: '소속 미확인', custom: false, branch: '', floorKey: '__un', _items: unassigned }] });
  const L = { cfg: z, R, wings: [], zones: [], edges: [], dividers: [], lounge: null, W: 0, height: 0, lanes: 0 };
  let x = MARGIN, pal = 0;
  for (const b of wingsIn) {
    const zones = new Map();
    for (const d of b.depts) {
      const ents = d._items || byDept.get(d.id) || [];
      const plan = planZone(ents, z, R);
      zones.set(d.id, { id: d.id, title: d.name, custom: d.custom, branch: d.branch, count: ents.length, pal: pal++, plan, w: plan.w, h: plan.h, x: 0, y: 0 });
    }
    const { edges, linked, standalone } = orderDepts(new Set(zones.keys()), model.links);
    const order = [...linked, ...standalone.sort((a, c) => zones.get(a).title.localeCompare(zones.get(c).title, 'ko'))].map((id) => zones.get(id));
    const x0 = x;
    order.forEach((zn, i) => { zn.x = x; x += zn.w + (i < order.length - 1 ? GAPX : 0); });
    const wing = { x: x0, w: x - x0, name: b.f.name, path: b.f.path || '', zones: order, edges: [] };
    for (const e of edges) wing.edges.push({ a: zones.get(e.from), c: zones.get(e.to), link: e });
    const lanes = []; // dotted lines run in lanes above the zones; interval packing incl. the label width
    for (const e of wing.edges.sort((p, q) => (p.c.x - p.a.x) - (q.c.x - q.a.x))) {
      const xa = e.a.x + e.a.w - 16, xb = e.c.x + 16; const mid = (xa + xb) / 2;
      const lo = Math.min(xa, mid - 48), hi = Math.max(xb, mid + 48);
      let k = lanes.findIndex((ls) => ls.every(([l, h]) => hi < l - 4 || lo > h + 4));
      if (k < 0) { k = lanes.length; lanes.push([]); }
      lanes[k].push([lo, hi]); Object.assign(e, { lane: k, xa, xb, mid });
    }
    L.lanes = Math.max(L.lanes, lanes.length);
    L.wings.push(wing);
    x += WING_GAP;
  }
  x = Math.max(MARGIN, x - WING_GAP);
  const zonesTop = BANNER_H + 14 + L.lanes * LANE_H;
  let maxH = 0;
  for (const w of L.wings) {
    for (const zn of w.zones) { zn.y = zonesTop; maxH = Math.max(maxH, zn.h); L.zones.push(zn); }
    for (const e of w.edges) { e.laneY = zonesTop - 8 - e.lane * LANE_H; L.edges.push(e); }
    w.y = 6; w.h = BANNER_H;
  }
  for (let i = 0; i < L.wings.length - 1; i++) { const a = L.wings[i]; L.dividers.push({ x: a.x + a.w + WING_GAP / 2 - 5, y: zonesTop - 4, h: maxH + 8 }); }
  const lk = z.lk, lw = LOUNGE_W * lk;
  const loungeX = Math.max(x + WING_GAP, availW - MARGIN - lw);
  L.lounge = loungeBox(offline, lk, loungeX);
  L.W = loungeX + lw + MARGIN;
  L.height = Math.max(zonesTop + maxH + 14, L.lounge.y + L.lounge.h * lk + 14);
  return L;
}

// biggest scale (and fewest desk rows) at which the whole room fits W x H; if nothing fits, the candidate that looks
// biggest after the caller shrinks it uniformly (effective scale = u * s)
export function fitLayout(model, W, H) {
  let best = null;
  for (let u = 3; u >= 0.8; u -= 0.1) {
    for (const R of [1, 2, 3, 4]) {
      const L = computeLayout(model, u, R, W);
      if (L.W <= W && L.height <= H) return L;
      const eff = u * Math.min(1, W / L.W, H / L.height);
      if (!best || eff > best.eff) best = { eff, L };
    }
  }
  return best.L;
}
