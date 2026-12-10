// The office in the 「스케치」 theme: the same model main.js buildModel() gives the pixel office, drawn as pencil-sketch cards.
// work folder (부서) blocks → session cards (title · status circle · model · context bar · sub-agent line · ★ lead · the card you are viewing)
// → 「쉬는 중 N ▸」 folded row per block → 「읽는 법 ▸」. The box scrolls when there are many sessions; nothing animates in a loop.
// Same contract as createOffice(): render(model, selectedId), hideBubble(), relayout(), focusEmployee(id).
import { esc } from './md.js';
import { describe } from './office.js';

const trunc = (t, n) => { const a = [...String(t ?? '')]; return a.length > n ? a.slice(0, n - 1).join('') + '…' : a.join(''); };
const rel = (ms) => { const s = Math.max(0, (Date.now() - ms) / 1000); return s < 60 ? '방금' : s < 3600 ? `${Math.floor(s / 60)}분 전` : s < 86400 ? `${Math.floor(s / 3600)}시간 전` : `${Math.floor(s / 86400)}일 전`; };
const AGENT = { claude: 'Claude', codex: 'Codex', agy: 'Antigravity', opencode: 'OpenCode' };
// the model line on a card: the agent name is the coloured dot (and the tooltip), so a run label drops it
const modelShort = (it) => { const a = AGENT[it.model]; const l = it.modelLabel || a || it.model; return a && l.startsWith(a + ' · ') ? l.slice(a.length + 3) : l; };
// status mark text per describe().kind (colours live in sketch.css by data-k)
const MARK = { alert: '! ', unknown: '? ', stopped: '■ ', done: '✔ ', report: '✔ ' };
// MCP tools read 「mcp__server__tool」: the card keeps the tool part (the whole name is in the tooltip)
const shortTool = (t) => String(t || '').replace(/^mcp__[^_]+(?:_[^_]+)*?__/, '');
function statusText(d, it) {
  if (d.kind === 'alert') return '결재 대기';
  if (d.kind === 'work') return it.activity?.tool ? `작업 중 · ${trunc(shortTool(it.activity.tool), 14)}` : '작업 중';
  return { unknown: '확인 필요', stopped: '중단됨', stale: '작업 중?', done: '완료!', report: '완료 보고', idle: '대기', off: '퇴근' }[d.kind] || d.tag;
}
const ELL = 'M4 14 C2 5 40 1 70 4 C100 7 99 22 60 25 C25 28 3 24 4 14 Z';
const STICK = '<svg viewBox="0 0 56 18" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="8" cy="5" r="3"/><path d="M8 8 v5 M4 10 h8 M8 13 l-3 4 M8 13 l3 4"/><circle cx="28" cy="5" r="3"/><path d="M28 8 v5 M24 10 h8 M28 13 l-3 4 M28 13 l3 4"/><circle cx="48" cy="5" r="3" stroke-dasharray="2 2"/><path d="M48 8 v5 M44 10 h8" stroke-dasharray="2 2"/></g></svg>';
const OPEN_KEY = 'ao.sketch.open.v1';
const HOT_MS = 600000; // a link used in the last 10 minutes is marked (no moving dashes)

export function createSketchOffice(root, { onSelect, onBoard, onNewIn, onCtx, onDecision }) {
  root.innerHTML = '<div class="skwrap"></div><div class="skbubble" role="tooltip" hidden></div><div class="skmenu" role="menu" hidden></div>';
  const wrap = root.querySelector('.skwrap'), bubble = root.querySelector('.skbubble'), zmenu = root.querySelector('.skmenu');
  let model = null, selectedId = null, lastSig = '', hoverEl = null, focusEl = null;
  const open = new Set(); try { for (const k of JSON.parse(localStorage.getItem(OPEN_KEY) || '[]')) open.add(k); } catch { /* ignore */ }
  const flashed = new Set(); // done marks already shown once (the short 「완료!」 flash plays one time per finished turn)

  function statusHtml(it, d) {
    const fresh = d.kind === 'done' && Date.now() - it.lastEventAt < 10000 && !flashed.has(`${it.id}:${it.lastEventAt}`);
    if (fresh) flashed.add(`${it.id}:${it.lastEventAt}`);
    const under = d.kind === 'alert' || d.kind === 'stopped' ? '<path d="M6 17 C40 23 70 23 96 11" opacity=".7"/>' : '';
    return `<span class="sts${fresh ? ' flash' : ''}" data-k="${esc(d.kind)}" title="${esc(d.tip)}"><span class="hl">${MARK[d.kind] || ''}${esc(statusText(d, it))}</span><svg viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true"><path d="${ELL}"/>${under}</svg></span>`;
  }
  function cardHtml(it, zoneName) {
    const d = describe(it); const sel = it.id === selectedId;
    const label = `${it.title}, ${it.modelLabel}, ${zoneName}, ${d.full}, ${d.verb}, ${it.sourceText}${it.lead ? ', 지시 담당' : ''}`;
    const ints = it.interns || []; const run = ints.filter((x) => !x.doneAt).length;
    const ctx = it.ctxPct;
    const badges = [
      it.badge && it.badgeKind !== 'approval' ? `<span class="skbd" data-kind="${esc(it.badgeKind || '')}">${esc(it.badge)}</span>` : '',
      it.stop ? `<span class="sksa" data-v="${esc(it.stop)}" title="${it.stop === 'stopped' ? '멈춤 — 이 앱은 이 세션에 보내지 않아요' : '이번 일이 끝나면 멈춰요'}">${it.stop === 'stopped' ? '멈춤' : '끝나면 멈춤'}</span>` : '',
      it.decN ? `<span class="skq" title="${esc(`이 세션이 올린 결정 카드 ${it.decN}장 — 누르면 그 카드들을 열어요`)}">결정 ${it.decN}</span>` : '',
    ].join('');
    return `<button type="button" class="skc${sel ? ' sel' : ''}${it.lead ? ' lead' : ''}" data-id="${esc(it.id)}" data-model="${esc(it.model)}" data-state="${esc(it.state)}" data-bk="${esc(d.kind)}" aria-pressed="${sel}" aria-label="${esc(label)}">
      <span class="bdr" aria-hidden="true"></span>${it.lead ? '<span class="skstar" title="지시 담당(팀장)" aria-hidden="true">★</span>' : ''}${sel ? '<span class="sknote" aria-hidden="true">지금 보는 중! ↓</span>' : ''}
      <span class="skt">${esc(it.title)}</span>
      <span class="skrow">${statusHtml(it, d)}<span class="skm" title="${esc(it.modelLabel)}"><i class="skdot" data-model="${esc(it.model)}"></i>${esc(modelShort(it))}</span></span>
      ${ctx != null ? `<span class="skcx" data-lv="${ctx > 80 ? 'hi' : ctx >= 60 ? 'mid' : 'lo'}" title="${esc(`문맥 ${ctx}% 사용${ctx > 80 ? ' — /clear 를 고려해 보세요' : ''}`)}">문맥 ${ctx}%<span class="skbar"><b style="width:${Math.max(0, Math.min(100, ctx))}%"></b></span></span>` : ''}
      ${ints.length ? `<span class="sksub">${STICK}하위 에이전트 ${ints.length} · 일하는 중 ${run}</span>` : ''}
      ${badges ? `<span class="skbds">${badges}</span>` : ''}
    </button>`;
  }
  function chipHtml(it, zoneName) {
    const sel = it.id === selectedId; const what = it.state === 'offline' ? '퇴근' : '쉬는 중';
    return `<button type="button" class="skchip${sel ? ' sel' : ''}" data-id="${esc(it.id)}" data-model="${esc(it.model)}" data-state="${esc(it.state)}" aria-pressed="${sel}" aria-label="${esc(`${it.title}, ${it.modelLabel}, ${zoneName}, ${what}, ${rel(it.lastEventAt)}`)}" title="${esc(`[${zoneName}] ${it.title} · ${what} · ${rel(it.lastEventAt)}`)}"><span class="bdr" aria-hidden="true"></span><b>${esc(trunc(it.title, 18))}</b><small><i class="skdot" data-model="${esc(it.model)}"></i>${esc(modelShort(it))}${it.ctxPct != null ? ` · 문맥 ${it.ctxPct}%` : ''}</small><small class="skwhen" data-off="${it.state === 'offline'}">${what} · ${rel(it.lastEventAt)}</small></button>`;
  }
  function linksHtml(z, names) {
    const now = Date.now();
    const out = model.links.filter((l) => l.from === z.id && l.to !== z.id && names.has(l.to)).map((l) => ({ l, dir: '→', other: names.get(l.to), a: z.name, b: names.get(l.to) }));
    const inn = model.links.filter((l) => l.to === z.id && l.from !== z.id && names.has(l.from)).map((l) => ({ l, dir: '←', other: names.get(l.from), a: names.get(l.from), b: z.name }));
    if (!out.length && !inn.length) return '';
    return `<div class="sklinks" aria-label="부서 간 지시">${[...out, ...inn].map(({ l, dir, other, a, b }) => {
      const hot = l.lastAt && now - l.lastAt < HOT_MS;
      const tip = `${a} → ${b}\n지시 ${l.count || 1}회${l.lastPreview ? `\n마지막: ${l.lastPreview}` : ''}`;
      return `<span class="sklink${hot ? ' hot' : ''}" tabindex="0" title="${esc(tip)}" aria-label="${esc(tip.replace(/\n/g, ', '))}">${dir} ${esc(trunc(other, 16))} <small>${l.lastAt ? rel(l.lastAt) : '지시'}${l.count > 1 ? ` ×${l.count}` : ''}</small></span>`;
    }).join('')}</div>`;
  }
  function zoneHtml(z, pal, names) {
    const cards = z.items.filter((i) => i.state !== 'offline' && !i.rest);
    const rest = z.items.filter((i) => i.state === 'offline' || i.rest);
    cards.sort((a, b) => (b.lead ? 1 : 0) - (a.lead ? 1 : 0));
    rest.sort((a, b) => (a.state === 'offline' ? 1 : 0) - (b.state === 'offline' ? 1 : 0));
    const nRest = rest.filter((i) => i.state !== 'offline').length, nOff = rest.length - nRest;
    const fk = `r:${z.id}`; const isOpen = open.has(fk); const rid = `skr-${pal}`;
    const restLabel = [nRest && `쉬는 중 ${nRest}`, nOff && `퇴근 ${nOff}`].filter(Boolean).join(' · ');
    return `<section class="skzone${cards.length >= 3 ? ' wide' : ''}" data-dp="${pal % 6}" aria-label="${esc(`${z.name} 부서, ${z.items.length}명`)}">
      <span class="bdr" aria-hidden="true"></span>
      <header class="skzl"><b class="hl" title="${esc(`${z.name}${z.branch ? ' · ' + z.branch : ''}`)}">${esc(z.name)}</b>${z.custom ? '<em class="ed" title="직접 지은 이름">✎</em>' : ''}${z.branch ? `<code title="${esc(z.branch)}">${esc(trunc(z.branch, 28))}</code>` : ''}<em class="skn">세션 ${z.items.length}</em>${z.id !== '__un' ? `<button type="button" class="skadd" data-zmenu="${esc(z.id)}" aria-haspopup="menu" aria-expanded="${!zmenu.hidden && zmenu.dataset.for === z.id}" aria-label="${esc(`${z.name}에 새 세션 · 터미널 열기`)}" title="새 세션 · 터미널 · 부서 지우기">⊕</button>` : ''}</header>
      ${linksHtml(z, names)}
      ${cards.length ? `<div class="skcards">${cards.map((i) => cardHtml(i, z.name)).join('')}</div>` : rest.length ? '' : '<p class="skempty">출근자 없음</p>'}
      ${rest.length ? `<div class="skrest"><button type="button" class="skfold" data-fold="${esc(fk)}" aria-expanded="${isOpen}" aria-controls="${rid}"><span class="bdr" aria-hidden="true"></span>${restLabel} ${isOpen ? '▾' : '▸'}</button><div class="skchips" id="${rid}"${isOpen ? '' : ' hidden'}>${rest.map((i) => chipHtml(i, z.name)).join('')}</div></div>` : ''}
    </section>`;
  }
  function legendHtml() {
    const isOpen = open.has('legend');
    const kinds = [['work', '작업 중 · 도구'], ['stale', '작업 중?'], ['alert', '결재 대기'], ['unknown', '확인 필요'], ['stopped', '중단됨'], ['done', '완료!'], ['report', '완료 보고'], ['idle', '대기'], ['off', '퇴근']];
    const help = { work: '지금 쓰는 도구', stale: '30분 넘게 소식 없음(추정)', alert: '허락을 기다려요', unknown: '상태를 모름', stopped: 'Esc 로 멈춤', done: '안 본 보고 — 누르면 대화', report: '보고 중(수동 접수)', idle: '다음 지시를 기다려요', off: '24시간 안에 퇴근' };
    return `<div class="sklegend"><button type="button" class="skfold" data-fold="legend" aria-expanded="${isOpen}" aria-controls="sklg"><span class="bdr" aria-hidden="true"></span>읽는 법 ${isOpen ? '▾' : '▸'}</button>
      <div class="sklgbody" id="sklg"${isOpen ? '' : ' hidden'}>
        <div class="sklgrow">${kinds.map(([k, t]) => `<span class="sklgi"><span class="sts" data-k="${k}"><span class="hl">${MARK[k] || ''}${t}</span><svg viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true"><path d="${ELL}"/></svg></span><small>${help[k]}</small></span>`).join('')}</div>
        <div class="sklgrow2"><span><i class="skdot" data-model="claude"></i>Claude</span><span><i class="skdot" data-model="codex"></i>Codex</span><span><i class="skdot" data-model="agy"></i>Antigravity</span><span><i class="skdot" data-model="opencode"></i>OpenCode</span>
          <span>부서 이름의 형광펜 색 = 부서 색(6가지)</span><span>★ 지시 담당(팀장)</span><span class="hl sel">노란 카드 = 지금 보는 세션</span><span><b class="skq">결정 N</b> 이 세션이 올린 결정</span>
          <span>문맥 막대: 60% 주황 · 80% 넘으면 빨강</span><span>하위 에이전트 = 인턴(서브에이전트)</span><span>→ ← 부서 간 지시 · <b class="hl hot">초록 = 10분 안</b></span><span>쉬는 중 = 30분 넘게 대기 · 퇴근 = 「최근 기록 포함」을 켰을 때</span></div>
      </div></div>`;
  }

  function render(m, selId) {
    model = m; selectedId = selId;
    const sig = JSON.stringify([m, selId, [...open], Math.floor(Date.now() / 30000)]);
    if (sig === lastSig) return; lastSig = sig;
    const ae = document.activeElement; const keep = root.contains(ae) ? keyOf(ae) : null;
    // zones in the pixel office's order: floors, then each floor's departments; colour index the same way (pal++)
    const known = new Set(m.depts.map((d) => d.id));
    const wings = m.floors.map((f) => ({ f, depts: m.depts.filter((d) => d.floorKey === f.key) })).filter((w) => w.depts.length);
    const un = m.items.filter((i) => !i.deptId || !known.has(i.deptId));
    if (un.length) wings.push({ f: { key: '__un', name: '소속 미확인', path: '워크스페이스 정보 없음' }, depts: [{ id: '__un', name: '소속 미확인', custom: false, branch: '', createdAt: 0 }] });
    const pal = new Map(); let p = 0; for (const w of wings) for (const d of w.depts) pal.set(d.id, p++);
    const names = new Map(m.depts.map((d) => [d.id, d.name]));
    const multi = wings.length > 1 || !m.floors.length || m.floors.length > 1;
    const s = m.stats; const unread = m.items.filter((i) => describe(i).kind === 'done').length;
    const online = m.items.filter((i) => i.state !== 'offline').length;
    const head = m.floors.length === 1 ? m.floors[0] : null;
    let h = `<header class="skhead"><h2${head?.path ? ` title="${esc(head.path)}"` : ''}><span class="hl">${esc(head ? head.name : '전체 오피스')}</span></h2>
      <span class="skch"><span class="bdr" aria-hidden="true"></span>작업 폴더 ${m.depts.length} · 세션 ${online}</span>
      <button type="button" class="skch q${s.decision ? '' : ' zero'}" data-bo="decision" title="결정 대기 카드 열기"><span class="bdr" aria-hidden="true"></span>결정 대기 <b>${s.decision}</b>${s.decUrgent ? ` <em>급함 ${s.decUrgent}</em>` : ''}</button>
      ${s.approval ? `<button type="button" class="skch a" data-bo="approval" title="결재 카드 열기 (결정 화면 맨 위)"><span class="bdr" aria-hidden="true"></span>결재 대기 <b>${s.approval}</b></button>` : ''}
      <button type="button" class="skch d${unread ? ' has' : ''}" data-cyc="done" title="안 본 완료 보고가 있는 세션 — 누를 때마다 다음 세션으로 이동"><span class="bdr" aria-hidden="true"></span>안 본 완료 <b>${unread}</b></button>
      ${s.demo ? '<span class="skch demo">DEMO</span>' : ''}</header>`;
    for (const w of wings) {
      const zs = [...w.depts].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0) || String(a.name).localeCompare(String(b.name), 'ko'))
        .map((d) => ({ ...d, items: d.id === '__un' ? un : m.items.filter((i) => i.deptId === d.id) }));
      h += `<section class="skfloor" aria-label="${esc(`${w.f.name} 층`)}">${multi ? `<h3 class="skfl"><span class="hl">${esc(w.f.name)}</span>${w.f.path ? `<small title="${esc(w.f.path)}">${esc(w.f.path)}</small>` : ''}</h3>` : ''}<div class="skzones">${zs.map((z) => zoneHtml(z, pal.get(z.id), names)).join('')}</div></section>`;
    }
    if (!m.items.length) h += '<p class="sknobody">지금 보이는 직원이 없어요. 필터나 검색을 확인해 보세요.</p>';
    h += legendHtml();
    wrap.innerHTML = h;
    if (keep) root.querySelector(keep)?.focus({ preventScroll: true });
    refreshBubble();
  }
  // the same control after a redraw (cards by id, folds/buttons by their data key)
  function keyOf(el) {
    const c = el.closest?.('[data-id],[data-fold],[data-bo],[data-cyc],[data-zmenu]'); if (!c || !wrap.contains(c)) return null;
    for (const a of ['data-id', 'data-fold', 'data-bo', 'data-cyc', 'data-zmenu']) if (c.hasAttribute(a)) return `.skwrap [${a}="${CSS.escape(c.getAttribute(a))}"]`;
    return null;
  }

  // ---------- hover / focus bubble: the full text the card shortens ----------
  function bubbleFor(el) {
    const it = model?.items.find((x) => x.id === el.dataset.id); if (!it) return null;
    const d = describe(it); const a = it.activity; const ints = it.interns || [];
    return `<b>${esc(it.title)}</b><code>${esc(d.full)}</code><span>${esc(it.activityLabel || '')} · ${esc(d.verb)}${a?.at && it.state !== 'offline' ? ` · ${rel(a.at)}` : ''}</span><span>${esc(it.modelLabel)}</span>`
      + (ints.length ? ints.map((x) => `<span>${x.doneAt ? '✓' : '↳'} ${esc(x.description || '(설명 없음)')}</span>`).join('') : '')
      + `<em data-src="${esc(it.sourceKind)}">${esc(it.sourceText)}</em>`;
  }
  function showBubble(el) {
    const html = el && bubbleFor(el); if (!html) return;
    bubble.innerHTML = html; bubble.hidden = false; bubble.dataset.for = el.dataset.id;
    const r = el.getBoundingClientRect(); const w = bubble.offsetWidth, hh = bubble.offsetHeight;
    const left = Math.min(Math.max(r.left + r.width / 2 - w / 2, 6), window.innerWidth - w - 6);
    let top = r.top - hh - 10; if (top < 4) top = r.bottom + 10;
    bubble.style.left = left + 'px'; bubble.style.top = top + 'px';
  }
  function hideBubble() { bubble.hidden = true; bubble.dataset.for = ''; }
  function refreshBubble() {
    if (bubble.hidden || !bubble.dataset.for) return;
    const el = wrap.querySelector(`[data-id="${CSS.escape(bubble.dataset.for)}"]`); if (el && el.offsetParent) showBubble(el); else hideBubble();
  }
  const pick = (t) => t.closest?.('.skc[data-id], .skchip[data-id]');
  root.addEventListener('pointerover', (e) => { const el = pick(e.target); if (el && el !== hoverEl) { hoverEl = el; showBubble(el); } });
  root.addEventListener('pointerout', (e) => { const el = pick(e.target); if (el && el === hoverEl && !el.contains(e.relatedTarget)) { hoverEl = null; if (focusEl && wrap.contains(focusEl)) showBubble(focusEl); else hideBubble(); } });
  root.addEventListener('focusin', (e) => { const el = pick(e.target); if (el) { focusEl = el; showBubble(el); } });
  root.addEventListener('focusout', (e) => { if (pick(e.target) === focusEl) { focusEl = null; if (!hoverEl) hideBubble(); } });
  root.addEventListener('scroll', () => { hideBubble(); closeZMenu(); }, { passive: true });

  // ---------- clicks ----------
  const cyc = { done: 0 };
  root.addEventListener('click', (e) => {
    const t = e.target;
    const bo = t.closest('[data-bo]'); if (bo) return onBoard?.(bo.dataset.bo);
    const fo = t.closest('[data-fold]');
    if (fo) {
      const k = fo.dataset.fold; if (open.has(k)) open.delete(k); else open.add(k);
      try { localStorage.setItem(OPEN_KEY, JSON.stringify([...open])); } catch { /* ignore */ }
      lastSig = ''; if (model) render(model, selectedId); return;
    }
    if (t.closest('[data-cyc]')) {
      const els = [...wrap.querySelectorAll('.skc[data-bk="done"]')]; if (!els.length) return;
      const el = els[cyc.done++ % els.length]; el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.focus({ preventScroll: true });
      el.classList.add('hl2'); setTimeout(() => el.classList.remove('hl2'), 2200); return;
    }
    const zm = t.closest('[data-zmenu]'); if (zm) return openZMenu(zm);
    const add = t.closest('.skmenu button[data-newws]'); if (add) { closeZMenu(); return onNewIn?.(add.dataset.newws, add.dataset.newagent); }
    const q = t.closest('.skq'); if (q && q.closest('.skc[data-id]')) return onDecision?.(q.closest('.skc[data-id]').dataset.id);
    const el = t.closest('.skc[data-id], .skchip[data-id]'); if (el) onSelect(el.dataset.id, { badge: !!t.closest('.sts') });
  });
  root.addEventListener('contextmenu', (e) => { const el = e.target.closest('.skc[data-id], .skchip[data-id]'); if (el && onCtx) { e.preventDefault(); onCtx(el.dataset.id, e.clientX, e.clientY); } });

  // ---------- ⊕ menu: new Claude / Codex / Antigravity / OpenCode session, a plain terminal, delete the department ----------
  function closeZMenu() { zmenu.hidden = true; root.querySelector('[data-zmenu][aria-expanded="true"]')?.setAttribute('aria-expanded', 'false'); }
  function openZMenu(btn) {
    if (!zmenu.hidden && zmenu.dataset.for === btn.dataset.zmenu) { closeZMenu(); return; }
    const ws = btn.dataset.zmenu; zmenu.dataset.for = ws;
    zmenu.innerHTML = ['claude', 'codex', 'agy', 'opencode'].map((a) => `<button type="button" role="menuitem" data-newws="${esc(ws)}" data-newagent="${a}" data-model="${a}"><i class="skdot" data-model="${a}"></i>+ ${AGENT[a]}</button>`).join('')
      + `<button type="button" role="menuitem" data-newws="${esc(ws)}" data-newagent="shell">&gt;_ 터미널</button><button type="button" role="menuitem" class="zdel" data-newws="${esc(ws)}" data-newagent="delete">부서 지우기…</button>`;
    const br = btn.getBoundingClientRect(); zmenu.hidden = false; btn.setAttribute('aria-expanded', 'true');
    zmenu.style.left = Math.max(4, Math.min(br.left, window.innerWidth - zmenu.offsetWidth - 8)) + 'px';
    zmenu.style.top = Math.min(br.bottom + 6, window.innerHeight - zmenu.offsetHeight - 8) + 'px';
    zmenu.querySelector('button')?.focus();
  }
  document.addEventListener('mousedown', (e) => { if (!zmenu.hidden && !e.target.closest?.('.skmenu, [data-zmenu]')) closeZMenu(); });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || zmenu.hidden || !root.isConnected) return;
    const btn = root.querySelector(`[data-zmenu="${CSS.escape(zmenu.dataset.for || '')}"]`); closeZMenu(); btn?.focus(); e.stopPropagation();
  }, true);
  zmenu.addEventListener('keydown', (e) => { // ↑↓ inside the menu
    if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return; const bs = [...zmenu.querySelectorAll('button')]; const i = bs.indexOf(document.activeElement);
    e.preventDefault(); bs[(i + (e.key === 'ArrowDown' ? 1 : -1) + bs.length) % bs.length].focus();
  });

  // ---------- keyboard: arrows move between cards by on-screen position ----------
  root.addEventListener('keydown', (e) => {
    const cur = e.target.closest?.('.skc[data-id], .skchip[data-id]'); if (!cur || !['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(e.key)) return;
    const rc = (n) => { const r = n.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
    const [cx, cy] = rc(cur); const dir = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.key];
    let best = null, bs = Infinity;
    for (const n of wrap.querySelectorAll('.skc[data-id], .skchip[data-id]')) {
      if (n === cur || !n.offsetParent) continue; const [x, y] = rc(n); const dx = x - cx, dy = y - cy; const along = dx * dir[0] + dy * dir[1];
      if (along <= 4) continue; const sc = along + Math.abs(dx * dir[1] + dy * dir[0]) * 2.5; if (sc < bs) { bs = sc; best = n; }
    }
    e.preventDefault(); (best || cur).focus(); (best || cur).scrollIntoView({ block: 'nearest' });
  });

  return {
    render, hideBubble,
    relayout: () => { lastSig = ''; if (model) render(model, selectedId); },
    focusEmployee: (id) => { const el = wrap.querySelector(`[data-id="${CSS.escape(id)}"]`); if (el && el.offsetParent) el.focus(); },
  };
}
