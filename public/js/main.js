import { esc, renderMarkdown } from './md.js';
import { createOffice, buildActivityLayout, ROOMS } from './office.js';
import { createDeptView } from './deptview.js';

// ================= state =================
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const MODEL_LABEL = { claude: 'Claude', codex: 'Codex', unknown: '알 수 없음' };
const S = {
  demo: new URLSearchParams(location.search).get('demo') === '1',
  data: null, conn: 'connecting', connErr: null, gen: 0,
  models: { claude: true, codex: true }, floor: null, recent: false, q: '',
  selectedId: null, view: 'office', mapMode: 'activity',
  waitFilter: 'all', modalOpen: false,
  acceptMode: 'auto', acks: {},
  seqs: new Map(), played: new Set(),
  detail: { id: null, key: '', recent: null, error: null, loading: false },
  editors: new Map(),
  reportUI: new Map(), reportCache: new Map(), reportFilter: 'all',
};
const lsKey = (k) => (S.demo ? k + '.demo' : k);
function lsGet(k) { try { return localStorage.getItem(lsKey(k)); } catch { return null; } }
function lsSet(k, v) { try { localStorage.setItem(lsKey(k), v); } catch { /* ignore */ } }
function loadPrefs() {
  try { S.acks = JSON.parse(lsGet('ao.acks.v1') || '{}') || {}; } catch { S.acks = {}; }
  S.acceptMode = lsGet('ao.accept.v1') === 'manual' ? 'manual' : 'auto';
}
function loadMapMode() { try { S.mapMode = localStorage.getItem('ao.mapmode.v1') === 'dept' ? 'dept' : 'activity'; } catch { S.mapMode = 'activity'; } }
function saveMapMode() { try { localStorage.setItem('ao.mapmode.v1', S.mapMode); } catch { /* ignore */ } }
function saveAcks() {
  const cut = Date.now() - 3 * 864e5;
  for (const k of Object.keys(S.acks)) if (S.acks[k] < cut) delete S.acks[k];
  lsSet('ao.acks.v1', JSON.stringify(S.acks));
}

// ================= utils =================
const pad = (n) => String(n).padStart(2, '0');
function fmtTime(ms) {
  if (!ms) return '—';
  const d = new Date(ms), t = new Date();
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  return d.toDateString() === t.toDateString() ? hm : `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}
function rel(ms) {
  if (!ms) return '';
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return '방금';
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  return `${Math.floor(s / 86400)}일 전`;
}
const safeHref = (u) => (typeof u === 'string' && /^(superset|codex):\/\/[^\s"'<>]+$/i.test(u) ? u : null);
const api = (path, extra = {}) => {
  const q = new URLSearchParams(extra);
  if (S.demo) q.set('demo', '1');
  const qs = q.toString();
  return path + (qs ? (path.includes('?') ? '&' : '?') + qs : '');
};
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; }, 3200);
}
const floorsMap = () => new Map((S.data?.floors || []).map((f) => [f.key, f]));
const floorName = (k) => floorsMap().get(k)?.name || k || '—';
const sigCache = {};
function changed(name, sig) { const s = typeof sig === 'string' ? sig : JSON.stringify(sig); if (sigCache[name] === s) return false; sigCache[name] = s; return true; }

// ================= derived =================
function sourceOf(e) {
  if (e.state === 'offline') return { text: '퇴근 · 최근 기록', kind: 'offline' };
  if (e.state === 'unknown') return { text: '상태 확인 필요', kind: 'unknown' };
  if (e.stateSource === 'inferred') return { text: '추정', kind: 'inferred' };
  return { text: '확인됨 · 이벤트', kind: 'event' };
}
function allEmployees() { return S.data?.employees || []; }
function baseFiltered() { // model + recent filters (no floor / search)
  return allEmployees().filter((e) => {
    if (e.state === 'offline' && !S.recent) return false;
    if ((e.model === 'claude' && !S.models.claude) || (e.model === 'codex' && !S.models.codex)) return false;
    return true;
  });
}
function visibleEmployees() {
  const q = S.q.trim().toLowerCase();
  return baseFiltered().filter((e) => {
    if (S.floor && e.floorKey !== S.floor) return false;
    if (q && !`${e.title} ${e.workspaceName} ${e.branch} ${e.activity}`.toLowerCase().includes(q)) return false;
    return true;
  });
}
function reportsList() { const cut = Date.now() - 864e5; return (S.data?.reports || []).filter((r) => r.at >= cut).sort((a, b) => b.at - a.at); }
const isAcked = (id) => !!S.acks[id];
const unackedCount = () => reportsList().filter((r) => !isAcked(r.id)).length;
function waitingFor(id) { return (S.data?.waiting || []).find((w) => w.employeeId === id); }

function effective(e) {
  let room = e.room || 'meeting', action = e.action || 'idle', badge = null, badgeKind = null, dim = false;
  const seq = S.seqs.get(e.id);
  const w = waitingFor(e.id);
  if (e.state === 'offline') { room = 'lobby'; action = 'idle'; dim = true; }
  else if (seq) { room = 'ceo'; action = seq.action; badge = '보고'; badgeKind = 'report'; }
  else if (e.state === 'reporting') { room = 'lobby'; action = 'wave'; }
  else if (e.state === 'idle' && room === 'meeting') room = 'lobby';
  if (e.state !== 'offline' && !seq && S.acceptMode === 'manual' && e.lastEventType === 'Stop' && (S.data.reports || []).some((r) => r.id === `${e.id}:${e.lastEventAt}`) && !isAcked(`${e.id}:${e.lastEventAt}`)) {
    room = 'ceo'; action = 'clipboard'; badge = '보고'; badgeKind = 'report';
  }
  if (!badge) {
    if (w?.kind === 'approval' || (e.state === 'approval' && !w)) { badge = '결재'; badgeKind = 'approval'; }
    else if (w?.kind === 'answer') { badge = '응답'; badgeKind = 'answer'; }
    else if (e.state === 'unknown') { badge = '확인 필요'; badgeKind = 'unknown'; }
  }
  const src = sourceOf(e);
  return { room, action, badge, badgeKind, dim, src, toCeo: room === 'ceo' };
}

// ================= reporting animation =================
const PHASES = [['clipboard', 3000], ['explain', 3000], ['joy', 2000]];
function checkSequences() {
  for (const e of allEmployees()) {
    if (e.state !== 'reporting' || !e.reportSeq) continue;
    const key = String(e.reportSeq);
    if (S.played.has(key)) continue;
    S.played.add(key);
    const seq = { key, i: 0, action: PHASES[0][0] };
    S.seqs.set(e.id, seq);
    const step = () => {
      if (S.seqs.get(e.id) !== seq) return;
      seq.i++;
      if (seq.i >= PHASES.length) { S.seqs.delete(e.id); } else seq.action = PHASES[seq.i][0];
      renderOffice();
      if (S.seqs.get(e.id) === seq) seq.t = setTimeout(step, PHASES[seq.i][1]);
    };
    seq.t = setTimeout(step, PHASES[0][1]);
  }
}
function clearSequences() { for (const s of S.seqs.values()) clearTimeout(s.t); S.seqs.clear(); }

// ================= office =================
const depts = () => (Array.isArray(S.data?.departments) ? S.data.departments : []);
const leadIdsOf = (d) => d.leadIds || (d.leadId ? [d.leadId] : []);
function deptIndex() { // employee id -> department
  const m = new Map(); const byId = new Map(depts().map((d) => [d.id, d]));
  for (const d of depts()) for (const id of [...leadIdsOf(d), ...(d.memberIds || [])]) if (!m.has(id)) m.set(id, d);
  for (const e of allEmployees()) if (!m.has(e.id) && byId.has(e.workspaceId)) m.set(e.id, byId.get(e.workspaceId));
  return m;
}
const deptCustom = (d) => d.nameSource === 'custom';
let office, deptView;
function baseItem(e, ef) {
  const org = e.org || {};
  return {
    id: e.id, title: e.title || e.workspaceName || e.id, model: e.model, modelLabel: MODEL_LABEL[e.model] || e.model, state: e.state,
    action: ef.action, badge: ef.badge, badgeKind: ef.badgeKind, dim: ef.dim,
    activity: e.activity || '—', sourceText: ef.src.text, sourceKind: ef.src.kind, order: e.startedAt || 0,
    ws: e.workspaceName || '', parentId: org.parentId || null, instrAt: org.lastInstructionAt || 0, interns: Array.isArray(org.interns) ? org.interns : [],
  };
}
function officeItems() {
  return visibleEmployees().map((e) => { const ef = effective(e); return { ...baseItem(e, ef), room: ROOMS[ef.room] ? ef.room : 'meeting', lead: false }; });
}
function deptModel() {
  const idx = deptIndex(); const leads = new Set(depts().flatMap(leadIdsOf));
  const items = visibleEmployees().map((e) => {
    const ef = effective(e); const d = idx.get(e.id);
    const it = baseItem(e, ef); const zone = ef.toCeo ? 'ceo' : e.state === 'offline' ? 'rest' : 'dept';
    if (zone === 'dept' && e.state === 'idle') { it.dim = true; if (!it.badge) { it.badge = '대기'; it.badgeKind = 'wait'; } }
    return { ...it, zone, home: d ? d.id : null, lead: !!d && leads.has(e.id) };
  });
  const fl = S.data?.floors || [];
  const floors = fl.filter((f) => !S.floor || f.key === S.floor).map((f) => ({ key: f.key, name: f.name, path: f.path || '' }));
  const dl = depts().filter((d) => !S.floor || d.floorKey === S.floor).map((d) => ({ id: d.id, name: d.name || d.id, custom: deptCustom(d), branch: d.branch || '', floorKey: d.floorKey }));
  const links = (S.data?.departmentLinks || []).map((l) => ({ from: l.from, to: l.to, count: l.count, lastAt: l.lastAt, lastPreview: l.lastPreview, rel: l.lastAt ? rel(l.lastAt) : '' }));
  return { items, floors, depts: dl, links };
}
function focusEmp(id) { (S.mapMode === 'dept' ? deptView : office).focusEmployee(id); }
function renderOffice() {
  if (!S.data) return;
  const dept = S.mapMode === 'dept';
  $('#map').hidden = dept; $('#deptmap').hidden = !dept; $('.mapscroll').classList.toggle('deptmode', dept);
  if (dept) deptView.render(deptModel(), S.selectedId);
  else { office.setLayout(buildActivityLayout()); office.render(officeItems(), S.selectedId, []); }
  const note = $('#mapNote');
  note.textContent = dept ? (depts().length ? '부서 = Superset 워크스페이스 · 위 → 아래 화살표 = 지시 방향' : '부서 정보를 아직 받지 못했어요') : '';
  $$('[data-mm]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.mm === S.mapMode));
}

// ================= sidebar / topbar =================
function renderSidebar() {
  const base = baseFiltered();
  const n = { claude: 0, codex: 0 };
  for (const e of allEmployees()) if ((e.state !== 'offline' || S.recent) && n[e.model] != null) n[e.model]++;
  $('#nClaude').textContent = n.claude; $('#nCodex').textContent = n.codex;
  const un = unackedCount(); const b = $('#unackBadge'); b.hidden = !un; b.textContent = un; b.setAttribute('aria-label', `미확인 ${un}건`);
  const cnt = new Map(); for (const e of base) cnt.set(e.floorKey, (cnt.get(e.floorKey) || 0) + 1);
  const fl = S.data?.floors || [];
  const sig = [S.floor, base.length, fl.map((f) => [f.key, f.name, cnt.get(f.key) || 0])];
  if (changed('floors', sig)) {
    $('#floorList').innerHTML = `<button type="button" class="floorbtn" data-floor="" aria-pressed="${!S.floor}"><span>전체 오피스</span><i>${base.length}</i></button>` +
      fl.map((f) => `<button type="button" class="floorbtn" data-floor="${esc(f.key)}" aria-pressed="${S.floor === f.key}" title="${esc(f.path || '')}"><span>${esc(f.name)}</span><i>${cnt.get(f.key) || 0}</i></button>`).join('');
  }
  $$('.navbtn[data-nav]').forEach((b2) => b2.toggleAttribute('aria-current', b2.dataset.nav === S.view));
}
function renderTop() {
  const d = S.data;
  $('#callsChip').textContent = `관측 모델 호출 ${d?.observationModelCalls ?? 0}회`;
  const w = d?.waiting?.length || 0; $('#waitCount').textContent = w; $('#waitChip').classList.toggle('has', w > 0);
  $('#waitChip').setAttribute('aria-label', `대기 ${w}건, 목록 열기`);
  $('#times').innerHTML = d ? `<span title="가장 최근 관측 시각">관측 ${fmtTime(d.observedAt)}</span><span title="이 화면이 서버에 연결된 시각">연결 ${fmtTime(d.connectedAt)}</span>` : '';
  const c = $('#connChip'); c.dataset.s = S.conn;
  c.textContent = { live: '실시간 연결됨', connecting: '연결 중…', error: '연결 끊김 · 재연결 중' }[S.conn];
  $('#crumbView').textContent = S.view === 'reports' ? '완료 보고' : '오피스';
  $('#crumbFloor').textContent = S.view === 'reports' ? '최근 24시간' : (S.floor ? floorName(S.floor) : '전체 오피스');
  $('#banner').hidden = !S.demo;
  const eb = $('#errbar'); const msgs = [];
  if (S.conn === 'error') msgs.push(`서버와 연결이 끊겼어요${S.connErr ? ` (${S.connErr})` : ''}. 마지막으로 받은 상태를 보여주고 자동으로 다시 연결해요.`);
  if (d && d.source && d.source.ok === false) msgs.push(`관측 소스를 읽지 못했어요: ${d.source.error || '알 수 없는 오류'}. 마지막 상태를 보여줘요.`);
  eb.hidden = !msgs.length; eb.innerHTML = msgs.map(esc).join('<br>');
  $('#demoToggle').checked = S.demo;
  document.title = (S.demo ? '[체험] ' : '') + 'agentoffice';
}

// ================= below-map =================
function renderBelow() {
  const vis = visibleEmployees();
  const w = S.data?.waiting || [];
  const cards = [
    ['작업 중', vis.filter((e) => e.state === 'working').length, 'work', '코드를 고치고 있어요'],
    ['결재 대기', w.filter((x) => x.kind === 'approval').length, 'approval', '권한 승인이 필요해요'],
    ['응답 대기', w.filter((x) => x.kind === 'answer').length, 'answer', '답변을 기다려요'],
    ['완료 보고', unackedCount(), 'report', '미확인 보고'],
    ['확인 필요', vis.filter((e) => e.state === 'unknown' || e.stateSource === 'inferred').length, 'unknown', '상태가 불확실해요'],
  ];
  if (changed('summary', cards)) $('#summary').innerHTML = cards.map(([l, n, k, s]) => `<div class="card sum" data-k="${k}"><span>${esc(l)}</span><b>${n}</b><small>${esc(s)}</small></div>`).join('');
  if (changed('legend', 'v1')) {
    const sw = { library: '#d4ad7c', dev: '#9fca90', server: '#a9c9ea', search: '#d4ad7c', meeting: '#caa8ec', ceo: '#ecdcab' };
    $('#legend').innerHTML = ['library', 'dev', 'server', 'search', 'meeting', 'ceo'].map((k) => `<div class="lg"><i style="background:${sw[k]}"></i><b>${ROOMS[k].name}</b><span>${ROOMS[k].purpose}</span></div>`).join('') + '<div class="lg"><i style="background:#ece6d6"></i><b>휴게실</b><span>대기 · 퇴근</span></div>';
  }
  renderDeptCards();
  renderFloorCards();
}
function floorCardHtml(f) {
  const info = f.info || {}; const doing = (f.doing || []).slice(0, 5);
  const emps = allEmployees().filter((e) => e.floorKey === f.key && (e.state !== 'offline' || S.recent)).length;
  return `<header><h3>${esc(f.name)}</h3><span class="kind">${{ project: '프로젝트', personal: '개인 작업', folder: '폴더' }[f.kind] || ''}</span><span class="cnt">${emps}명</span></header>
  <p class="path" title="${esc(f.path || '')}">${esc(f.path || '')}</p>
  <dl><dt>소개</dt><dd class="${info.intro ? '' : 'empty'}">${info.intro ? esc(info.intro) : '소개 미등록'}</dd>
  <dt>목표</dt><dd class="${info.goal ? '' : 'empty'}">${info.goal ? esc(info.goal) : '목표 미등록'}</dd>
  <dt>현재 하는 일</dt><dd>${doing.length ? `<ul>${doing.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>` : '<span class="empty">지금 하는 일이 없어요</span>'}</dd></dl>
  <div class="fact"><button type="button" class="btn ghost" data-act="edit-info" data-key="${esc(f.key)}">정보 등록</button>${info.updatedAt ? `<small>수정 ${fmtTime(info.updatedAt)}</small>` : ''}</div>`;
}
const cardEls = new Map();
function renderFloorCards() {
  const box = $('#floorCards');
  const list = (S.data?.floors || []).filter((f) => !S.floor || f.key === S.floor);
  const keys = new Set(list.map((f) => f.key));
  for (const [k, c] of cardEls) if (!keys.has(k) && !S.editors.has(k)) { c.el.remove(); cardEls.delete(k); }
  list.forEach((f, i) => {
    let c = cardEls.get(f.key);
    if (!c) { const el = document.createElement('article'); el.className = 'card fcard'; el.dataset.key = f.key; c = { el, sig: '' }; cardEls.set(f.key, c); }
    if (!S.editors.has(f.key)) {
      const sig = JSON.stringify([f, S.recent, allEmployees().filter((e) => e.floorKey === f.key).length]);
      if (sig !== c.sig) { c.sig = sig; c.el.innerHTML = floorCardHtml(f); }
    }
    if (box.children[i] !== c.el) box.insertBefore(c.el, box.children[i] || null);
  });
  box.classList.toggle('empty', !list.length);
  if (!list.length) { if (!box.querySelector('.noflr')) box.insertAdjacentHTML('beforeend', '<p class="noflr">표시할 층이 없어요.</p>'); } else box.querySelector('.noflr')?.remove();
}
function editorHtml(f, ed) {
  return `<header><h3>${esc(f.name)}</h3><span class="kind">정보 등록</span></header>
  <label class="fld">소개<textarea rows="3" data-f="intro" maxlength="2000" placeholder="이 프로젝트는 무엇인가요?">${esc(ed.intro)}</textarea></label>
  <label class="fld">목표<textarea rows="3" data-f="goal" maxlength="2000" placeholder="이 프로젝트의 목표는 무엇인가요?">${esc(ed.goal)}</textarea></label>
  ${ed.conflict ? `<div class="conflict" role="alert"><b>다른 창에서 먼저 수정됨</b> — 덮어쓰지 않았어요. 현재 저장된 값:<dl><dt>소개</dt><dd>${esc(ed.conflict.intro || '소개 미등록')}</dd><dt>목표</dt><dd>${esc(ed.conflict.goal || '목표 미등록')}</dd></dl><button type="button" class="btn ghost" data-act="take-current" data-key="${esc(f.key)}">현재 값 불러와서 다시 편집</button></div>` : ''}
  ${ed.error ? `<p class="errtxt" role="alert">${esc(ed.error)}</p>` : ''}
  <div class="fact"><button type="button" class="btn" data-act="save-info" data-key="${esc(f.key)}" ${ed.saving ? 'disabled' : ''}>${ed.saving ? '저장 중…' : '저장'}</button><button type="button" class="btn ghost" data-act="cancel-info" data-key="${esc(f.key)}">취소</button></div>`;
}
function openEditor(key) {
  const f = floorsMap().get(key); if (!f) return;
  const ed = { intro: f.info?.intro || '', goal: f.info?.goal || '', base: f.info?.updatedAt || 0, saving: false, conflict: null, error: null };
  S.editors.set(key, ed);
  const c = cardEls.get(key); c.el.classList.add('editing'); c.el.innerHTML = editorHtml(f, ed);
  c.el.querySelector('textarea')?.focus();
}
function closeEditor(key) {
  S.editors.delete(key); const c = cardEls.get(key); if (c) { c.el.classList.remove('editing'); c.sig = ''; }
  renderFloorCards();
}
async function saveEditor(key) {
  const ed = S.editors.get(key); const c = cardEls.get(key); if (!ed || !c) return;
  ed.intro = c.el.querySelector('[data-f=intro]').value; ed.goal = c.el.querySelector('[data-f=goal]').value;
  ed.saving = true; ed.error = null; c.el.innerHTML = editorHtml(floorsMap().get(key) || { name: key, key }, ed);
  try {
    const res = await fetch(api('/api/projects/info'), { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key, intro: ed.intro, goal: ed.goal, baseUpdatedAt: ed.base }) });
    const body = await res.json().catch(() => ({}));
    if (res.status === 409) { ed.saving = false; ed.conflict = body.current || {}; ed.conflictAt = body.current?.updatedAt || 0; }
    else if (!res.ok || body.ok === false) { ed.saving = false; ed.error = body.error || `저장하지 못했어요 (${res.status})`; }
    else {
      const f = floorsMap().get(key); if (f) f.info = body.info || { intro: ed.intro, goal: ed.goal, updatedAt: Date.now() };
      S.editors.delete(key); c.el.classList.remove('editing'); c.sig = ''; toast('저장했어요'); renderFloorCards(); refreshState(); return;
    }
  } catch (err) { ed.saving = false; ed.error = `저장하지 못했어요: ${err.message}`; }
  c.el.innerHTML = editorHtml(floorsMap().get(key) || { name: key, key }, ed);
}

// ---- department cards (name/intro editor, same conflict UX as floors)
const deptCards = new Map(); const deptEditors = new Map();
function deptCardHtml(d) {
  const info = d.info || {}; const emps = new Map(allEmployees().map((x) => [x.id, x]));
  const pick = (id) => { const x = emps.get(id); return x ? `<button type="button" class="orgbtn" data-select="${esc(id)}" title="${esc(x.title)}">${esc(trunc(x.title, 18))}</button>` : ''; };
  const leads = leadIdsOf(d).map(pick).join(''); const mem = (d.memberIds || []).filter((id) => !leadIdsOf(d).includes(id));
  const nm = new Map(depts().map((x) => [x.id, x.name])); const links = S.data?.departmentLinks || [];
  const out = links.filter((l) => l.from === d.id).map((l) => `→ ${esc(nm.get(l.to) || l.to)} <small>${l.count}회 · ${rel(l.lastAt)}</small>`);
  const inn = links.filter((l) => l.to === d.id).map((l) => `← ${esc(nm.get(l.from) || l.from)} <small>${l.count}회 · ${rel(l.lastAt)}</small>`);
  return `<header><h3>${esc(d.name)}${deptCustom(d) ? ' <em class="ed" title="직접 지은 이름">✎</em>' : ''}</h3><span class="kind">${esc(floorName(d.floorKey))}</span><span class="cnt">${(d.memberIds || []).length}명</span></header>
  <p class="path" title="${esc(d.worktreePath || '')}">${d.branch ? `<code>${esc(d.branch)}</code> ` : ''}${esc(d.worktreePath || '')}</p>
  <dl><dt>지시 담당</dt><dd>${leads || '<span class="empty">없음</span>'}</dd>
  <dt>구성원</dt><dd>${mem.length ? `<span class="orglist">${mem.slice(0, 6).map(pick).join('')}${mem.length > 6 ? `<small>외 ${mem.length - 6}명</small>` : ''}</span>` : '<span class="empty">없음</span>'}</dd>
  ${out.length || inn.length ? `<dt>다른 부서와의 지시</dt><dd class="lk">${[...out, ...inn].map((x) => `<div>${x}</div>`).join('')}</dd>` : ''}
  <dt>소개</dt><dd class="${info.intro ? '' : 'empty'}">${info.intro ? esc(info.intro) : '소개 미등록'}</dd></dl>
  <div class="fact"><button type="button" class="btn ghost" data-dact="edit" data-key="${esc(d.key)}">이름·소개 편집</button></div>`;
}
function deptEditorHtml(d, ed) {
  return `<header><h3>${esc(d.name)}</h3><span class="kind">이름·소개 편집</span></header>
  <label class="fld">이름<input type="text" data-f="name" maxlength="60" value="${esc(ed.name)}" placeholder="비우면 워크스페이스 이름을 써요"></label>
  <label class="fld">소개<textarea rows="3" data-f="intro" maxlength="2000" placeholder="이 부서는 무엇을 하나요?">${esc(ed.intro)}</textarea></label>
  ${ed.conflict ? `<div class="conflict" role="alert"><b>다른 창에서 먼저 수정됨</b> — 덮어쓰지 않았어요. 현재 저장된 값:<dl><dt>이름</dt><dd>${esc(ed.conflict.name || '(워크스페이스 이름)')}</dd><dt>소개</dt><dd>${esc(ed.conflict.intro || '소개 미등록')}</dd></dl><button type="button" class="btn ghost" data-dact="take" data-key="${esc(d.key)}">현재 값 불러와서 다시 편집</button></div>` : ''}
  ${ed.error ? `<p class="errtxt" role="alert">${esc(ed.error)}</p>` : ''}
  <div class="fact"><button type="button" class="btn" data-dact="save" data-key="${esc(d.key)}" ${ed.saving ? 'disabled' : ''}>${ed.saving ? '저장 중…' : '저장'}</button><button type="button" class="btn ghost" data-dact="cancel" data-key="${esc(d.key)}">취소</button></div>`;
}
const deptByKey = (k) => depts().find((d) => d.key === k);
function renderDeptCards() {
  const box = $('#deptCards'); const list = depts().filter((d) => !S.floor || d.floorKey === S.floor);
  $('#deptSec').hidden = !list.length && !deptEditors.size; box.hidden = $('#deptSec').hidden;
  const keys = new Set(list.map((d) => d.key));
  for (const [k, c] of deptCards) if (!keys.has(k) && !deptEditors.has(k)) { c.el.remove(); deptCards.delete(k); }
  list.forEach((d, i) => {
    let c = deptCards.get(d.key);
    if (!c) { const el = document.createElement('article'); el.className = 'card fcard dcard'; c = { el, sig: '' }; deptCards.set(d.key, c); }
    if (!deptEditors.has(d.key)) { const sig = JSON.stringify([d, S.data?.departmentLinks, allEmployees().map((e) => e.title), Math.floor(Date.now() / 30000)]); if (sig !== c.sig) { c.sig = sig; c.el.innerHTML = deptCardHtml(d); } }
    if (box.children[i] !== c.el) box.insertBefore(c.el, box.children[i] || null);
  });
}
function openDeptEditor(key) {
  const d = deptByKey(key); if (!d) return;
  const ed = { name: d.nameSource === 'custom' ? d.name : (d.info?.name || ''), intro: d.info?.intro || '', base: d.info?.updatedAt || 0, saving: false, conflict: null, error: null };
  deptEditors.set(key, ed); const c = deptCards.get(key); c.el.classList.add('editing'); c.el.innerHTML = deptEditorHtml(d, ed); c.el.querySelector('input')?.focus();
}
function closeDeptEditor(key) { deptEditors.delete(key); const c = deptCards.get(key); if (c) { c.el.classList.remove('editing'); c.sig = ''; } renderDeptCards(); }
async function saveDeptEditor(key) {
  const ed = deptEditors.get(key); const c = deptCards.get(key); const d = deptByKey(key); if (!ed || !c || !d) return;
  ed.name = c.el.querySelector('[data-f=name]').value; ed.intro = c.el.querySelector('[data-f=intro]').value;
  ed.saving = true; ed.error = null; c.el.innerHTML = deptEditorHtml(d, ed);
  try {
    const res = await fetch(api('/api/departments/info'), { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key, name: ed.name, intro: ed.intro, baseUpdatedAt: ed.base }) });
    const body = await res.json().catch(() => ({}));
    if (res.status === 409) { ed.saving = false; ed.conflict = body.current || {}; }
    else if (!res.ok || body.ok === false) { ed.saving = false; ed.error = body.error || `저장하지 못했어요 (${res.status})`; }
    else { deptEditors.delete(key); c.el.classList.remove('editing'); c.sig = ''; toast('저장했어요'); renderDeptCards(); refreshState(); return; }
  } catch (err) { ed.saving = false; ed.error = `저장하지 못했어요: ${err.message}`; }
  c.el.innerHTML = deptEditorHtml(d, ed);
}

// ================= detail =================
function openDetail(id, fromKeyboard) {
  S.selectedId = id; S.lastFocus = id;
  S.detail = { id, key: '', recent: null, error: null, loading: false };
  layout(); renderOffice(); renderDetail(true); loadDetail();
  $('#detail h2')?.focus({ preventScroll: false });
  void fromKeyboard;
}
function closeDetail(focusBack = true) {
  const id = S.selectedId; S.selectedId = null; S.detail = { id: null, key: '', recent: null, error: null, loading: false };
  layout(); renderOffice(); renderDetail(true);
  if (focusBack && id) focusEmp(id);
}
function layout() {
  const open = !!S.selectedId && S.view === 'office';
  $('#stage').classList.toggle('has-detail', open); $('#detail').hidden = !open;
  requestAnimationFrame(() => { office.relayout(); deptView.relayout(); });
}
async function loadDetail() {
  const id = S.selectedId; if (!id) return;
  const myGen = S.gen;
  S.detail.loading = true;
  try {
    const res = await fetch(api('/api/employee', { id }));
    const body = await res.json();
    if (S.selectedId !== id || S.gen !== myGen) return;
    if (!res.ok || body.ok === false) throw new Error(body.error || res.status);
    S.detail.recent = Array.isArray(body.recent) ? body.recent : []; S.detail.error = null;
  } catch (err) { if (S.selectedId !== id) return; S.detail.error = String(err.message || err); S.detail.recent = null; }
  S.detail.loading = false; renderDetail(true);
}
function linkHtml(label, href) {
  if (S.demo) return `<span class="link disabled" title="체험 모드에서는 실제 채팅을 열지 않아요">${esc(label)} <small>(체험 모드: 열 수 없음)</small></span>`;
  const h = safeHref(href);
  return h ? `<a class="link" href="${esc(h)}" rel="noopener">${esc(label)}</a>` : '';
}
const trunc = (t, n) => { const a = [...String(t ?? '')]; return a.length > n ? a.slice(0, n - 1).join('') + '…' : a.join(''); };
function orgHtml(e) {
  const o = e.org;
  if (!o) return '<section><h3>조직</h3><p class="muted">조직 정보가 없어요.</p></section>';
  const d = deptIndex().get(e.id); const emps = new Map(allEmployees().map((x) => [x.id, x]));
  const pick = (id) => { const x = emps.get(id); return x ? `<button type="button" class="orgbtn" data-select="${esc(id)}" title="${esc(x.title)}">${esc(trunc(x.title, 24))}</button>` : `<span class="muted">${esc(String(id).slice(0, 8))} (표시 범위 밖)</span>`; };
  const isLead = d && leadIdsOf(d).includes(e.id);
  const interns = Array.isArray(o.interns) ? o.interns : [];
  return `<section><h3>조직</h3><dl class="kv">
    <dt>부서</dt><dd>${d ? `${esc(d.name)}${d.branch ? ` <code>${esc(d.branch)}</code>` : ''}${isLead ? ' <span class="tag">지시 담당</span>' : ''}` : '<span class="muted">소속 미확인</span>'}</dd>
    <dt>상위</dt><dd>${o.parentId ? pick(o.parentId) : '<span class="muted">없음</span>'}</dd>
    <dt>하위</dt><dd>${(o.childIds || []).length ? `<span class="orglist">${o.childIds.map(pick).join('')}</span>` : '<span class="muted">없음</span>'}</dd>
    <dt>마지막 지시</dt><dd>${o.lastInstructionAt ? `${fmtTime(o.lastInstructionAt)} (${rel(o.lastInstructionAt)})${o.lastInstructionPreview ? `<p class="preview">${esc(trunc(o.lastInstructionPreview, 200))}</p>` : ''}` : '<span class="muted">기록 없음</span>'}</dd>
    <dt>인턴</dt><dd>${interns.length ? `<ul class="interns">${interns.map((i) => `<li><b>${esc(i.description || '(설명 없음)')}</b>${i.subagentType ? ` <code>${esc(i.subagentType)}</code>` : ''}${i.startedAt ? ` <small>${rel(i.startedAt)} 시작</small>` : ''}</li>`).join('')}</ul>` : '<span class="muted">실행 중인 인턴 없음</span>'}</dd></dl></section>`;
}
function renderDetail(force) {
  const box = $('#detail');
  const e = allEmployees().find((x) => x.id === S.selectedId);
  if (!e) { box.innerHTML = ''; return; }
  const ef = effective(e);
  const key = JSON.stringify([e, ef.room, ef.action, S.detail.recent, S.detail.error, S.detail.loading, S.demo]);
  if (!force && !changed('detail', key)) return;
  changed('detail', key);
  const fl = floorsMap().get(e.floorKey);
  const links = [linkHtml('Superset에서 보기 (링크)', e.links?.superset), linkHtml('Codex 스레드 열기', e.links?.codex)].filter(Boolean);
  const rec = S.detail.error ? `<p class="errtxt">최근 기록을 읽지 못했어요: ${esc(S.detail.error)}<br><small>Superset에서 원래 터미널을 열어 확인하세요.</small></p>`
    : S.detail.recent == null ? '<p class="muted">불러오는 중…</p>'
    : S.detail.recent.length === 0 ? '<p class="muted">표시할 기록이 없어요.</p>'
    : `<ol class="recs">${S.detail.recent.map((r) => `<li data-k="${esc(r.kind)}"><span class="rk">${{ user: '요청', assistant: '답변', tool: '도구' }[r.kind] || esc(r.kind)}</span><time>${fmtTime(r.at)}</time><p>${esc(String(r.text || '').slice(0, 300))}</p></li>`).join('')}</ol>`;
  box.innerHTML = `
  <header class="dh"><div><h2 tabindex="-1">${esc(e.title || e.workspaceName)}</h2><div class="tags"><span class="model" data-model="${esc(e.model)}">${esc(MODEL_LABEL[e.model] || e.model)}</span><span class="tag">${esc(fl?.name || e.floorKey || '')}</span><span class="tag">${esc(ROOMS[ef.room]?.name || '')}</span></div></div>
  <button type="button" class="x" id="detailClose" aria-label="상세 닫기 (Esc)">✕</button></header>
  <section><h3>현재 활동</h3><p class="act">${esc(e.activity || '—')}</p><p class="srcline"><span class="src" data-src="${ef.src.kind}">${esc(ef.src.text)}</span><small>마지막 이벤트 ${esc(e.lastEventType || '—')} · ${fmtTime(e.lastEventAt)} (${rel(e.lastEventAt)})</small></p></section>
  <section><h3>실행 환경</h3><dl class="kv"><dt>워크스페이스</dt><dd>${esc(e.workspaceName || '—')}</dd><dt>브랜치</dt><dd><code>${esc(e.branch || '—')}</code></dd><dt>워크트리 경로</dt><dd><code class="wrap">${esc(e.worktreePath || '—')}</code></dd><dt>에이전트 ID</dt><dd><code>${esc(e.agentId || '—')}</code></dd></dl></section>
  ${orgHtml(e)}
  <section><h3>원래 채팅으로 이동</h3><div class="links">${links.join('') || '<p class="muted">연결된 링크 정보가 없어요. Superset 앱에서 직접 열어주세요.</p>'}${S.demo ? '' : '<button type="button" class="btn" id="openSuperset">Superset에서 열기</button>'}</div></section>
  <section><h3>최근 기록</h3>${rec}</section>
  <section><h3>메시지 보내기 (준비 중)</h3><textarea disabled rows="2" aria-label="메시지 보내기 (준비 중)" placeholder="다음 버전에서 지원할 예정이에요"></textarea></section>`;
}

// ================= waiting modal =================
function renderModal() {
  const m = $('#modal'); m.hidden = !S.modalOpen;
  if (!S.modalOpen) return;
  const all = S.data?.waiting || [];
  const f = S.waitFilter;
  const cnt = { all: all.length, answer: all.filter((w) => w.kind === 'answer').length, approval: all.filter((w) => w.kind === 'approval').length };
  $('#waitSeg').innerHTML = [['all', '전체'], ['answer', '응답'], ['approval', '결재']].map(([k, l]) => `<button type="button" aria-pressed="${f === k}" data-wf="${k}">${l} <i>${cnt[k]}</i></button>`).join('');
  const list = all.filter((w) => f === 'all' || w.kind === f).sort((a, b) => a.since - b.since);
  const emps = new Map(allEmployees().map((e) => [e.id, e]));
  $('#waitList').innerHTML = list.length ? list.map((w) => {
    const e = emps.get(w.employeeId);
    const lk = e ? [linkHtml('원래 채팅 열기', e.links?.superset || e.links?.codex)].filter(Boolean)[0] : '';
    const inView = visibleEmployees().some((x) => x.id === w.employeeId);
    return `<article class="witem" data-kind="${esc(w.kind)}"><header><span class="kindchip" data-kind="${esc(w.kind)}">${w.kind === 'approval' ? '결재' : '응답'}</span><h3>${esc(w.title || e?.title || '(제목 없음)')}</h3></header>
      <dl><dt>요청 시각</dt><dd>${fmtTime(w.since)} · ${rel(w.since)}</dd><dt>층</dt><dd>${esc(floorName(w.floorKey))}</dd></dl>
      <div class="links">${lk || '<span class="muted">원래 링크 정보 없음</span>'}${inView ? `<button type="button" class="btn ghost" data-pick="${esc(w.employeeId)}">직원 보기</button>` : ''}</div></article>`;
  }).join('') : '<p class="muted pad">대기 중인 항목이 없어요.</p>';
}
function openModal() { S.modalOpen = true; S.modalFrom = document.activeElement; renderModal(); $('#modalClose').focus(); }
function closeModal() { S.modalOpen = false; $('#modal').hidden = true; $('#waitChip').focus(); }

// ================= reports view =================
async function fetchReport(id) {
  if (S.reportCache.has(id)) return;
  S.reportCache.set(id, { status: 'loading' }); renderReports(true);
  const gen = S.gen;
  try {
    const res = await fetch(api('/api/report', { id }));
    const body = await res.json();
    if (gen !== S.gen) return;
    S.reportCache.set(id, body.ok === false || !res.ok ? { status: 'err', error: body.error || String(res.status), hint: body.hint || 'Superset에서 원래 터미널을 열어 확인하세요' } : { status: 'ok', md: String(body.markdown ?? ''), at: body.at });
  } catch (err) { if (gen !== S.gen) return; S.reportCache.set(id, { status: 'err', error: err.message, hint: 'Superset에서 원래 터미널을 열어 확인하세요' }); }
  renderReports(true);
}
function renderReports(force) {
  if (S.view !== 'reports') return;
  const list = reportsList();
  const un = list.filter((r) => !isAcked(r.id)).length;
  const sig = [list, S.acks, S.reportFilter, S.acceptMode, [...S.reportUI], [...S.reportCache].map(([k, v]) => [k, v.status]), S.demo, Math.floor(Date.now() / 30000)];
  if (!force && !changed('reports', sig)) return;
  changed('reports', sig);
  const f = S.reportFilter;
  const shown = list.filter((r) => f === 'all' || (f === 'unacked' ? !isAcked(r.id) : isAcked(r.id)));
  const emps = new Map(allEmployees().map((e) => [e.id, e]));
  const box = $('#viewReports');
  const keep = box.scrollTop;
  box.innerHTML = `<div class="rhead"><div><h1>완료 보고함</h1><p class="muted">최근 24시간 동안 끝난 작업의 최종 답변이에요. 본문은 열 때만 읽어와요.</p></div>
    <div class="accept" role="radiogroup" aria-label="보고 접수 방식"><label><input type="radio" name="accept" value="auto" ${S.acceptMode === 'auto' ? 'checked' : ''}> 자동 접수</label><label><input type="radio" name="accept" value="manual" ${S.acceptMode === 'manual' ? 'checked' : ''}> 수동 접수</label>
    <small>${S.acceptMode === 'auto' ? '완료되면 대표실에서 보고 후 자리로 돌아가요. (자동 접수 ≠ 확인 완료)' : '확인할 때까지 직원이 대표실에서 클립보드를 들고 기다려요.'}</small></div></div>
    <div class="rtools"><div class="seg" role="group" aria-label="보고 필터">${[['all', '전체', list.length], ['unacked', '미확인', un], ['acked', '확인 완료', list.length - un]].map(([k, l, n]) => `<button type="button" data-rf="${k}" aria-pressed="${f === k}">${l} <i>${n}</i></button>`).join('')}</div>
    <button type="button" class="btn ghost" data-ra="all" ${un ? '' : 'disabled'}>전체 확인</button></div>
    <div class="rlist">${shown.length ? shown.map((r) => reportItemHtml(r, emps.get(r.employeeId))).join('') : `<p class="muted pad">${list.length ? '이 필터에 해당하는 보고가 없어요.' : '최근 24시간 동안 완료 보고가 없어요.'}</p>`}</div>`;
  box.scrollTop = keep;
}
function reportItemHtml(r, e) {
  const ui = S.reportUI.get(r.id) || {}; const ack = isAcked(r.id);
  const c = S.reportCache.get(r.id);
  let body = '';
  if (ui.open) {
    if (!c || c.status === 'loading') body = '<p class="muted">본문을 불러오는 중…</p>';
    else if (c.status === 'err') body = `<p class="errtxt">보고 본문을 읽지 못했어요: ${esc(c.error)}<br><small>${esc(c.hint)}</small></p>`;
    else {
      const mode = ui.mode || 'md';
      body = `<div class="seg small" role="group" aria-label="보기 방식"><button type="button" data-rm="md" data-id="${esc(r.id)}" aria-pressed="${mode === 'md'}">마크다운</button><button type="button" data-rm="raw" data-id="${esc(r.id)}" aria-pressed="${mode === 'raw'}">원문</button></div>` +
        (mode === 'md' ? renderMarkdown(c.md) : `<pre class="md-raw">${esc(c.md)}</pre>`);
    }
  }
  const lk = e ? linkHtml('원래 채팅 열기', e.links?.superset || e.links?.codex) : '';
  return `<article class="ritem ${ack ? 'acked' : ''}" data-id="${esc(r.id)}"><header><span class="dot ${esc(r.model)}"></span><h3>${esc(r.title || '(제목 없음)')}</h3>${ack ? '<span class="pill ok">확인 완료</span>' : '<span class="pill new">미확인</span>'}</header>
  <p class="meta">${esc(MODEL_LABEL[r.model] || r.model)} · ${esc(floorName(r.floorKey))} · ${fmtTime(r.at)} (${rel(r.at)})</p>
  <div class="ract"><button type="button" class="btn ghost" data-ro="${esc(r.id)}" aria-expanded="${!!ui.open}">${ui.open ? '접기' : '본문 열기'}</button>${ack ? '' : `<button type="button" class="btn" data-rack="${esc(r.id)}">보고 확인</button>`}${lk}</div>
  ${ui.open ? `<div class="rbody">${body}</div>` : ''}</article>`;
}

// ================= view switching =================
function setView(v) {
  S.view = v; $('#viewOffice').hidden = v !== 'office'; $('#viewReports').hidden = v !== 'reports';
  layout(); renderAll(true);
}

// ================= global render =================
let rafPending = false;
function renderAll(force) {
  if (!S.data) return;
  if (S.selectedId && !visibleEmployees().some((e) => e.id === S.selectedId)) { S.selectedId = null; S.detail = { id: null, key: '', recent: null, error: null, loading: false }; layout(); }
  renderTop(); renderSidebar(); renderOffice();
  if (S.view === 'office') { renderBelow(); if (S.selectedId) renderDetail(force); }
  renderReports(force);
  if (S.modalOpen) renderModal();
}

// ================= data / SSE =================
let es = null, retryT = null, retryN = 0;
function applyState(d) {
  const prev = S.data; S.data = d; S.conn = 'live'; S.connErr = null;
  checkSequences();
  // refresh detail records when the selected employee got a new event
  const sel = S.selectedId && allEmployees().find((e) => e.id === S.selectedId);
  const old = prev?.employees?.find((e) => e.id === S.selectedId);
  renderAll(false);
  if (sel && old && sel.lastEventAt !== old.lastEventAt) loadDetail();
}
async function refreshState() { try { const r = await fetch(api('/api/state', S.recent ? { recent: 1 } : {})); if (r.ok) applyState(await r.json()); } catch { /* SSE will recover */ } }
function connect() {
  const gen = ++S.gen; clearTimeout(retryT); es?.close(); es = null;
  S.conn = 'connecting'; renderTop();
  const extra = S.recent ? { recent: 1 } : {};
  fetch(api('/api/state', extra)).then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then((d) => {
    if (gen !== S.gen) return;
    applyState(d); openStream(gen);
  }).catch((err) => {
    if (gen !== S.gen) return;
    S.conn = 'error'; S.connErr = err.message; renderTop();
    retryT = setTimeout(() => { if (gen === S.gen) connect(); }, Math.min(15000, 2000 * ++retryN));
  });
}
function openStream(gen) {
  es?.close();
  es = new EventSource(api('/api/events', S.recent ? { recent: 1 } : {}));
  es.addEventListener('state', (ev) => { if (gen !== S.gen) return; try { retryN = 0; applyState(JSON.parse(ev.data)); } catch (err) { console.error('bad state event', err); } });
  es.onopen = () => { if (gen !== S.gen) return; S.conn = 'live'; S.connErr = null; renderTop(); };
  es.onerror = () => {
    if (gen !== S.gen) return;
    S.conn = 'error'; S.connErr = '이벤트 스트림 오류'; renderTop();
    if (es.readyState === 2) { clearTimeout(retryT); retryT = setTimeout(() => { if (gen === S.gen) openStream(gen); }, Math.min(15000, 2000 * ++retryN)); }
  };
}

function setDemo(on) {
  if (S.demo === on) return;
  S.demo = on;
  const u = new URL(location.href); if (on) u.searchParams.set('demo', '1'); else u.searchParams.delete('demo');
  history.replaceState(null, '', u);
  S.selectedId = null; S.detail = { id: null, key: '', recent: null, error: null, loading: false };
  S.editors.clear(); cardEls.forEach((c) => c.el.remove()); cardEls.clear(); deptEditors.clear(); deptCards.forEach((c) => c.el.remove()); deptCards.clear();
  S.modalOpen = false; S.q = ''; $('#q').value = ''; S.floor = null; S.reportUI.clear(); S.reportCache.clear(); S.waitFilter = 'all'; S.reportFilter = 'all';
  clearSequences(); office.closePop(); office.hideBubble(); deptView.hideBubble();
  for (const k of Object.keys(sigCache)) delete sigCache[k];
  S.data = null; loadPrefs(); layout(); $('#modal').hidden = true;
  $('#detail').innerHTML = ''; $('#floorCards').innerHTML = ''; $('#summary').innerHTML = '';
  connect();
}

// ================= wiring =================
function init() {
  loadPrefs();
  const onPick = (id) => (S.selectedId === id ? renderDetail(true) : openDetail(id));
  office = createOffice($('#map'), { onSelect: onPick });
  deptView = createDeptView($('#deptmap'), { onSelect: onPick });
  loadMapMode();
  $$('[data-mm]').forEach((b) => b.addEventListener('click', () => { S.mapMode = b.dataset.mm; saveMapMode(); office.closePop(); renderOffice(); }));
  const pickEmp = (id) => { if (!visibleEmployees().some((x) => x.id === id)) { toast('지금 필터에서 보이지 않는 직원이에요'); return; } openDetail(id); };
  $('#detail').addEventListener('click', (e) => { const b = e.target.closest('[data-select]'); if (b) pickEmp(b.dataset.select); });
  $('#deptCards').addEventListener('click', (e) => {
    const sel = e.target.closest('[data-select]'); if (sel) return pickEmp(sel.dataset.select);
    const b = e.target.closest('[data-dact]'); if (!b) return; const key = b.dataset.key;
    if (b.dataset.dact === 'edit') openDeptEditor(key); else if (b.dataset.dact === 'cancel') closeDeptEditor(key); else if (b.dataset.dact === 'save') saveDeptEditor(key);
    else if (b.dataset.dact === 'take') { const ed = deptEditors.get(key); if (ed?.conflict) { ed.name = ed.conflict.name || ''; ed.intro = ed.conflict.intro || ''; ed.base = ed.conflict.updatedAt || 0; ed.conflict = null; deptCards.get(key).el.innerHTML = deptEditorHtml(deptByKey(key), ed); } }
  });
  $('#fClaude').addEventListener('change', (e) => { S.models.claude = e.target.checked; renderAll(false); });
  $('#fCodex').addEventListener('change', (e) => { S.models.codex = e.target.checked; renderAll(false); });
  $('#fRecent').addEventListener('change', (e) => { S.recent = e.target.checked; renderAll(false); connect(); });
  $('#q').addEventListener('input', (e) => { S.q = e.target.value; renderAll(false); });
  $('#demoToggle').addEventListener('change', (e) => setDemo(e.target.checked));
  $('#backReal').addEventListener('click', () => setDemo(false));
  $('#waitChip').addEventListener('click', openModal);
  $('#modalClose').addEventListener('click', closeModal);
  $('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); const wf = e.target.closest('[data-wf]'); if (wf) { S.waitFilter = wf.dataset.wf; renderModal(); } const p = e.target.closest('[data-pick]'); if (p) { closeModal(); setView('office'); openDetail(p.dataset.pick); } });
  $('#sideToggle').addEventListener('click', (e) => { const o = document.body.classList.toggle('side-open'); e.currentTarget.setAttribute('aria-expanded', o); });
  $('#floorList').addEventListener('click', (e) => { const b = e.target.closest('[data-floor]'); if (!b) return; S.floor = b.dataset.floor || null; changed('floors', 'x'); setView('office'); });
  $$('.navbtn[data-nav]').forEach((b) => b.addEventListener('click', () => setView(b.dataset.nav)));
  $('#detail').addEventListener('click', async (e) => {
    if (e.target.closest('#detailClose')) return closeDetail();
    if (e.target.closest('#openSuperset')) {
      const btn = e.target.closest('#openSuperset'); btn.disabled = true;
      try { const r = await fetch(api('/api/open'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ employeeId: S.selectedId }) }); const b = await r.json().catch(() => ({})); toast(r.ok && b.ok !== false ? 'Superset에서 열었어요' : `열지 못했어요: ${b.error || r.status}`); } catch (err) { toast('열지 못했어요: ' + err.message); }
      btn.disabled = false;
    }
  });
  $('#floorCards').addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return; const key = b.dataset.key;
    if (b.dataset.act === 'edit-info') openEditor(key);
    else if (b.dataset.act === 'cancel-info') closeEditor(key);
    else if (b.dataset.act === 'save-info') saveEditor(key);
    else if (b.dataset.act === 'take-current') { const ed = S.editors.get(key); if (ed?.conflict) { ed.intro = ed.conflict.intro || ''; ed.goal = ed.conflict.goal || ''; ed.base = ed.conflict.updatedAt || 0; ed.conflict = null; cardEls.get(key).el.innerHTML = editorHtml(floorsMap().get(key), ed); } }
  });
  $('#viewReports').addEventListener('click', (e) => {
    const t = e.target;
    const rf = t.closest('[data-rf]'); if (rf) { S.reportFilter = rf.dataset.rf; return renderReports(true); }
    if (t.closest('[data-ra]')) { const now = Date.now(); reportsList().forEach((r) => { S.acks[r.id] ||= now; }); saveAcks(); return renderAll(true); }
    const ro = t.closest('[data-ro]'); if (ro) { const id = ro.dataset.ro; const ui = S.reportUI.get(id) || {}; ui.open = !ui.open; S.reportUI.set(id, ui); if (ui.open) fetchReport(id); return renderReports(true); }
    const ak = t.closest('[data-rack]'); if (ak) { S.acks[ak.dataset.rack] = Date.now(); saveAcks(); return renderAll(true); }
    const rm = t.closest('[data-rm]'); if (rm) { const ui = S.reportUI.get(rm.dataset.id) || {}; ui.mode = rm.dataset.rm; S.reportUI.set(rm.dataset.id, ui); return renderReports(true); }
  });
  $('#viewReports').addEventListener('change', (e) => { if (e.target.name === 'accept') { S.acceptMode = e.target.value; lsSet('ao.accept.v1', S.acceptMode); renderAll(true); } });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (S.modalOpen) return closeModal();
    if (office.isPopOpen()) return office.closePop();
    if (S.selectedId && !/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName)) closeDetail();
    else if (S.selectedId && document.activeElement?.id === 'q') closeDetail(false);
  });
  window.addEventListener('resize', () => office.relayout());
  let rz = 0; new ResizeObserver(() => { if (S.mapMode !== 'dept' || !S.data) return; cancelAnimationFrame(rz); rz = requestAnimationFrame(renderOffice); }).observe($('.mapscroll'));
  setInterval(() => { if (S.data) { renderTop(); if (S.view === 'reports') renderReports(false); if (S.modalOpen) renderModal(); if (S.selectedId) renderDetail(false); renderBelow(); } }, 30000);
  $('#demoToggle').checked = S.demo;
  connect();
}
init();
