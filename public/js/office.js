// The office: one wide dark pixel-art room that always fits its box. Back wall along the top, wooden floor, floors (projects)
// as wings side by side, a carpet zone per department (Superset workspace), a desk per employee, a lounge at the far right.
// Employees are the Codex-pet sprite sheets (CSS stepping).
import { esc } from './md.js';
import { desk, windowArt, doorArt, shelfArt, coolerArt, plantArt, lampArt, sofaArt, tankArt, alertArt, plankTile, carpetTile, wallTile, drawClock } from './pixelart.js';
import { fitLayout, SIGN_H, ZPADT } from './layout.js';

const U3 = 3; // lounge + wall furniture are drawn at u=3 and scaled as a whole
// sprite sheet contract: pose -> [row, frames]
export const POSES = { idle: [0, 6], wave: [3, 4], jump: [4, 5], failed: [5, 8], waiting: [6, 6], working: [7, 6], review: [8, 6] };
const SCREEN = { working: 'work', waiting: 'alert', idle: 'idle', failed: 'unknown', review: 'report', jump: 'report', wave: 'idle' };
const trunc = (t, n) => { const a = [...String(t ?? '')]; return a.length > n ? a.slice(0, n - 1).join('') + '…' : a.join(''); };
const hash = (s) => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const url = (a) => `url(${a.url})`;
const rel = (ms) => { const s = Math.max(0, (Date.now() - ms) / 1000); return s < 60 ? '방금' : s < 3600 ? `${Math.floor(s / 60)}분 전` : s < 86400 ? `${Math.floor(s / 3600)}시간 전` : `${Math.floor(s / 86400)}일 전`; };

// what the tag above a desk says, and the verb on the status line
// priority: Needs you! > 확인 필요 > 작업 중 > 완료! > 대기. short = icon + 2 chars for narrow desks; tip = full text for the tooltip.
export function describe(it) {
  const a = it.activity; const full = a && a.tool ? `${a.tool}${a.target ? ' ' + a.target : ''}` : '';
  const mk = (tag, kind, verb, fullT, short, tip) => ({ tag, kind, verb, full: fullT, short: short || tag, tip: tip || fullT });
  if (it.state === 'offline') return mk('퇴근', 'off', '퇴근', '퇴근', '퇴근');
  if (it.state === 'approval') { const t = full ? `Needs you! ${full}` : 'Needs you!'; return mk(t, 'alert', 'waiting for you', t, '! 결재', `결재 대기${full ? ' · ' + full : ''}`); }
  if (it.state === 'unknown') return mk('확인 필요', 'unknown', 'unknown', '상태 확인 필요', '? 확인', '상태 확인 필요');
  if (it.state === 'working') {
    const since = it.lastEventAt ? `${it.lastEventType === 'Start' ? '시작' : '마지막 이벤트'} ${rel(it.lastEventAt)}` : '';
    if (it.interrupted) return mk('중단됨', 'stopped', 'interrupted', '중단됨 (Esc 보냄)', '■ 중단', '중단 신호(Esc)를 보냈어요 — 다음 이벤트가 오면 바뀌어요');
    if (it.stale) return mk('작업 중?', 'stale', 'working?', full || '작업 중?', '⚙ 작업?', '30분 넘게 이벤트 없음 (추정)');
    const tool = a && a.tool ? ` · ${a.tool}` : '';
    return mk(`작업 중${tool}`, 'work', a?.verb || 'working', full || '작업 중', '⚙ 작업', `${full ? full + ' — ' : ''}${since}`);
  }
  if (it.interrupted) return mk('중단됨', 'stopped', 'interrupted', '중단됨 (Esc)', '■ 중단', 'Esc 로 멈췄어요 — 다음 지시를 기다려요');
  if (it.unread) return mk('완료!', 'done', 'done', '완료 — 안 본 보고', '✓ 완료', `${it.lastEventAt ? rel(it.lastEventAt) + ' 끝남 · ' : ''}눌러서 대화 읽기`);
  if (it.pose === 'review' || it.pose === 'jump') return mk('완료 보고', 'report', 'reporting', '완료 보고', '✓ 보고');
  return mk('대기', 'idle', 'waiting', '대기', '… 대기');
}

function spriteStyle(pose, id) {
  const [row, n] = POSES[pose] || POSES.idle;
  return `--row:${row};--n:${n};--dur:${(n * 0.16).toFixed(2)}s;animation-delay:-${hash(id) % 900}ms`;
}

export function createOffice(root, { onSelect, onGuide, onNew, onBoard, onNewIn, onCtx, onDecision }) {
  root.innerHTML = '<div class="wall"></div><div class="boardov" role="group" aria-label="오늘 현황판"><button type="button" class="bo a" data-bo="approval" title="결재 카드 열기 (결정 화면 맨 위)" hidden><span>결재 대기</span><b id="bdAppr">0</b></button><button type="button" class="bo q" data-bo="decision" title="결정 대기 카드 열기"><span>결정 대기</span><span class="bon"><b id="bdDec">0</b><em id="bdUrg" hidden></em></span></button></div><div class="world"><div class="scaler"></div></div><div class="hud" role="toolbar" aria-label="오피스 현황"></div>';
  const wall = root.querySelector('.wall'), world = root.querySelector('.world'), scaler = root.querySelector('.scaler'), hud = root.querySelector('.hud');
  root.style.setProperty('--plank', url(plankTile())); root.style.setProperty('--wallt', url(wallTile()));
  let model = null, selectedId = null, lastSig = '', hoverEl = null, focusEl = null, bubble = null;

  // ---------- back wall (drawn once; its height follows the box) ----------
  const A = { win: windowArt(), door: doorArt(), shelf: shelfArt(), cooler: coolerArt(), plant: plantArt(true) };
  const art = (a, cls) => `<span class="px ${cls}" style="width:${a.w * U3}px;height:${a.h * U3}px;background-image:${url(a)}"></span>`;
  wall.innerHTML = `<div class="wallrow">
    ${art(A.door, 'door')}
    <div class="board" aria-hidden="true"></div>
    ${art(A.win, 'win w1')}${art(A.win, 'win w2')}${art(A.win, 'win w3')}
    <div class="clockbox"><canvas id="clockCv" width="18" height="18" style="width:${18 * U3}px;height:${18 * U3}px" aria-hidden="true"></canvas><b id="clockTx" class="led" aria-label="현재 시각">--:--</b></div>
    ${art(A.shelf, 'shelf')}${art(A.cooler, 'cooler')}${art(A.plant, 'wplant')}
  </div><div class="baseboard"></div>`;
  const wallrow = wall.querySelector('.wallrow'), spacer = wall.querySelector('.board'), ov = root.querySelector('.boardov');
  const BOARD_W = 336, BOARD_H = 52;
  const cv = wall.querySelector('#clockCv'), clockTx = wall.querySelector('#clockTx');
  const tick = () => { const d = new Date(); drawClock(cv, d); clockTx.textContent = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  tick(); setInterval(tick, 10000);

  // ---------- floor ----------
  function cellHtml(c, zone, z) {
    const it = c.item; const d = describe(it); const lead = c.lead;
    const dk = desk({ screen: SCREEN[it.pose] || 'idle', set: hash(it.id) >> 3, lead });
    const sel = it.id === selectedId;
    const deskW = lead ? z.leadW : z.deskW, deskH = lead ? z.leadH : z.deskH;
    const deskX = Math.round((z.colw - deskW) / 2), deskTop = lead ? z.leadTop : z.deskTop;
    const rowH = lead ? z.leadRowh : z.rowh, statTop = lead ? z.leadStat : z.statTop;
    const sprX = deskX + (lead ? z.leadSprDx : z.sprDx);
    const aw = Math.round(8 * z.u), ah = Math.round(10.67 * z.u);
    const label = `${it.title}, ${it.modelLabel}, ${zone.title}, ${d.full}, ${d.verb}, ${it.sourceText}`;
    const ints = it.interns || []; const nRun = ints.filter((x) => !x.doneAt).length;
    const ihtml = ints.slice(0, 2).map((iv, j) => `<div class="intern${iv.doneAt ? ' done' : ''}" tabindex="0" role="img" data-iid="${esc(iv.id)}" data-model="${esc(it.model)}" style="top:${rowH + j * z.irow}px;--cw:${z.iw}px;--ch:${z.ih}px;height:${z.irow - 2}px" aria-label="${esc(`${it.title}의 인턴: ${iv.description || '설명 없음'}${iv.doneAt ? ' (끝남)' : ''}`)}"><span class="ispr" style="--row:7;--n:6;--dur:.96s;animation-delay:-${hash(iv.id) % 900}ms"></span><span class="itag">${iv.doneAt ? '✓' : '↳'} ${esc(trunc(iv.description || '(설명 없음)', 24))}</span></div>`).join('')
      + (ints.length > 2 ? `<div class="intern more" style="top:${rowH + 2 * z.irow}px" data-more="${esc(it.id)}" tabindex="0" role="img" aria-label="인턴 ${ints.length - 2}명 더">+${ints.length - 2}</div>` : '');
    return `<div class="cell${sel ? ' sel' : ''}${lead ? ' lead' : ''}" data-state="${esc(it.state)}" style="left:${c.x}px;top:${c.y}px;width:${z.colw}px;height:${c.h}px">
      <button type="button" class="emp" data-id="${esc(it.id)}" data-model="${esc(it.model)}" data-state="${esc(it.state)}" data-bk="${esc(d.kind)}" data-pose="${esc(it.pose)}" aria-pressed="${sel}" aria-label="${esc(label)}" style="height:${rowH}px">
        <span class="glow" style="top:${z.sprTop}px;height:${deskTop + deskH - z.sprTop}px"></span>
        <span class="otag k-${d.kind}${d.kind === 'done' && Date.now() - it.lastEventAt < 10000 ? ' fresh' : ''}" title="${esc(d.tip)}" style="max-width:${z.colw - 6}px">${esc(z.colw < 112 ? d.short : d.tag)}</span>
        ${it.state === 'approval' ? `<span class="alert" style="left:${sprX + Math.round(z.sprW * 0.5)}px;top:${z.sprTop + Math.round(z.u * 2)}px;width:${aw}px;height:${ah}px;background-image:${url(alertArt())}"></span>` : ''}
        <span class="spr" style="--cw:${z.sprW}px;--ch:${z.sprH}px;left:${sprX}px;top:${z.sprTop}px;${spriteStyle(it.pose, it.id)}"></span>
        <span class="desk" style="width:${deskW}px;height:${deskH}px;left:${deskX}px;top:${deskTop}px;background-image:${url(dk)}"></span>
        <span class="stat${z.sl >= 2 ? ' two' : ''}${z.colw >= 120 ? ' dot' : ''}${z.colw >= 170 && z.sl === 1 ? ' verb' : ''}" style="top:${statTop}px;height:${z.statH}px;--lines:${z.sl}" data-k="${esc(d.kind)}"><i class="mdot" data-model="${esc(it.model)}"></i>${lead ? '<i class="star" aria-label="팀장">★</i>' : ''}<b>${esc(it.title)}</b><em>${esc(d.verb)}</em></span>
        ${it.ctxPct != null && it.ctxPct >= 60 ? `<span class="ctxbar" data-lv="${it.ctxPct > 80 ? 'hi' : 'mid'}" title="문맥 ${it.ctxPct}% 사용${it.ctxPct > 80 ? ' — /clear 를 고려해 보세요' : ''}" style="left:${deskX + 4}px;width:${z.colw - 2 * deskX - 8 > 20 ? z.colw - 2 * deskX - 8 : z.colw - 8}px;top:${statTop + z.statH - 3}px"><i class="on"></i><i${it.ctxPct >= 70 ? ' class="on"' : ''}></i><i${it.ctxPct > 80 ? ' class="on"' : ''}></i></span>` : ''}
        ${it.badge ? `<span class="bd" data-kind="${esc(it.badgeKind || '')}" style="top:${z.sprTop + 10}px">${esc(it.badge)}</span>` : ''}
        ${it.decN ? `<span class="qbd" title="${esc(`이 세션이 올린 결정 카드 ${it.decN}장 — 누르면 그 카드들을 열어요`)}" style="top:${z.sprTop + 10 + (it.badge ? 22 : 0) + (nRun ? 22 : 0)}px">결정 ${it.decN}</span>` : ''}${it.stop ? `<span class="sabd" data-v="${esc(it.stop)}" title="${it.stop === 'stopped' ? '멈춤 — 이 앱은 이 세션에 보내지 않아요' : '이번 일이 끝나면 멈춰요'}" style="top:${z.sprTop + 10 + (it.badge ? 22 : 0) + (nRun ? 22 : 0) + (it.decN ? 22 : 0)}px">${it.stop === 'stopped' ? '멈춤' : z.colw < 112 ? '⏸' : '끝나면 멈춤'}</span>` : ''}
        ${nRun ? `<span class="ibd" title="${esc(`인턴(subagent) ${nRun}명 작업 중`)}" style="top:${z.sprTop + (it.badge ? 32 : 10)}px">🐥${nRun}</span>` : ''}
      </button>${ihtml}</div>`;
  }
  function zoneHtml(zn, z) {
    let h = `<section class="zone" data-pal="${zn.pal % 6}" style="left:${zn.x}px;top:${zn.y}px;width:${zn.w}px;height:${zn.h}px;--carpet:${url(carpetTile(zn.pal))}" aria-label="${esc(`${zn.title} 부서, ${zn.count}명`)}">
      <div class="carpet"></div>
      <div class="sign${zn.w < 150 ? ' tight' : ''}${zn.w < 130 ? ' tiny' : ''}" title="${esc(`${zn.title}${zn.branch ? ' · ' + zn.branch : ''}`)}"><b title="${esc(zn.title)}">${esc(zn.title)}</b>${zn.custom ? '<em class="ed" title="직접 지은 이름">✎</em>' : ''}${zn.branch ? `${zn.w >= 240 ? `<code>${esc(zn.branch)}</code>` : ''}` : ''}<i>${zn.count}</i><span class="zadd">${zn.w >= 330 ? ['claude', 'codex', 'agy', 'opencode'].map((a) => `<button type="button" data-newws="${esc(zn.id)}" data-newagent="${a}" data-model="${a}" title="${esc(zn.title)} 에 새 ${({ claude: 'Claude', codex: 'Codex', agy: 'Antigravity', opencode: 'OpenCode' })[a]} 세션 만들기" aria-label="${esc(zn.title)} 에 새 ${({ claude: 'Claude', codex: 'Codex', agy: 'Antigravity', opencode: 'OpenCode' })[a]} 세션"><span class="pl">+</span><span class="lg"> ${({ claude: 'Claude', codex: 'Codex', agy: 'Antigravity', opencode: 'OpenCode' })[a]}</span></button>`).join('') + `<button type="button" data-newws="${esc(zn.id)}" data-newagent="shell" data-model="shell" title="${esc(zn.title)} 에 일반 터미널 열기" aria-label="${esc(zn.title)} 에 터미널 열기"><span class="pl">&gt;_</span></button>` : `<button type="button" class="zplus" data-zmenu="${esc(zn.id)}" aria-haspopup="menu" title="${esc(zn.title)} 에 새 세션 만들기" aria-label="${esc(zn.title)} 에 새 세션 만들기">+</button>`}</span></div>`;
    if (zn.plan.empty) h += '<p class="zempty">출근자 없음</p>';
    for (const c of zn.plan.cells) h += cellHtml({ ...c, y: c.y + SIGN_H + ZPADT }, zn, z);
    return h + '</section>';
  }
  function loungeHtml(L) {
    const lg = L.lounge; const sofa = sofaArt(); const lamp = lampArt(); const tank = tankArt(); const plant = plantArt(false);
    const k = U3 * lg.f; const sofaW = Math.round(sofa.w * k), sofaX = Math.round((lg.w - sofaW) / 2);
    const px = (a, cls, pos) => `<span class="px ${cls}" style="${pos};width:${Math.round(a.w * k)}px;height:${Math.round(a.h * k)}px;background-image:${url(a)}"></span>`;
    const nRest = lg.items.filter((x) => x.rest).length, nOff = lg.items.length - nRest;
    const sit = lg.items.map((it, i) => {
      const c = Math.floor(i / lg.rows), r = i % lg.rows; // fill column by column, top to bottom
      const x = 12 + c * lg.cellW + Math.round((lg.cellW - lg.sw) / 2), y = lg.top + r * lg.cellH;
      return `<button type="button" class="emp sit" data-id="${esc(it.id)}" data-model="${esc(it.model)}" data-state="${it.rest ? 'idle' : 'offline'}" data-pose="idle" aria-pressed="${it.id === selectedId}" aria-label="${esc(`${it.title}, ${it.modelLabel}, 휴게실, ${it.rest ? '쉬는 중' : '퇴근'}, ${rel(it.lastEventAt)}`)}" title="${esc(`${L.ldept?.get(it.id) ? `[${L.ldept.get(it.id)}] ` : ''}${it.title} · ${it.rest ? '쉬는 중' : '퇴근'} · ${rel(it.lastEventAt)}`)}" style="left:${x}px;top:${y}px;width:${lg.sw}px;height:${lg.cellH - 4}px"><span class="spr" style="--cw:${lg.sw}px;--ch:${lg.sh}px;${spriteStyle('idle', it.id)}"></span><span class="ltag"${L.lpal?.get(it.id) != null ? ` data-dp="${L.lpal.get(it.id) % 6}"` : ''} style="top:${lg.sh}px;max-width:${lg.cellW - 8}px">${L.ldept?.get(it.id) && (i === 0 || L.ldept.get(lg.items[i - 1].id) !== L.ldept.get(it.id)) ? `<u class="ldept">${esc(trunc(L.ldept.get(it.id), 8))}</u>` : ''}${esc(it.title)}</span></button>`;
    }).join('');
    return `<section class="lounge" style="left:${lg.x}px;top:${lg.y}px;width:${lg.w}px;height:${lg.h}px" aria-label="휴게실, 쉬는 직원 ${nRest}명, 퇴근한 직원 ${nOff}명">
      <div class="rug"></div>
      <div class="sign"><b>휴게실</b><i>${lg.items.length ? [nRest && `${nRest}명 쉬는 중`, nOff && `${nOff}명 퇴근`].filter(Boolean).join(' · ') : '비어 있음'}</i></div>
      ${px(lamp, 'lamp', `left:${Math.max(4, sofaX - Math.round(34 * lg.f))}px;top:${SIGN_H + 4}px`)}
      ${px(sofa, 'sofa', `left:${sofaX}px;top:${SIGN_H + 8}px`)}
      ${sit}
      <span class="px tank" style="left:${lg.w - Math.round(tank.w * k) - 10}px;bottom:10px;width:${Math.round(tank.w * k)}px;height:${Math.round(tank.h * k)}px;background-image:${url(tank)}"><span class="fish f1"></span><span class="fish f2"></span></span>
      ${px(plant, 'lplant', 'left:10px;bottom:10px')}
    </section>`;
  }
  function edgesSvg(L) {
    const now = Date.now(); let s = '';
    for (const e of L.edges) {
      const hot = e.link.lastAt && now - e.link.lastAt < 600000; const top = e.c.y;
      s += `<path d="M${e.xa},${e.a.y} V${e.laneY} H${e.xb} V${top - 3}" class="edge${hot ? ' hot' : ''}"/><path d="M${e.xb - 5},${top - 10} L${e.xb},${top - 3} L${e.xb + 5},${top - 10}" class="edgehead${hot ? ' hot' : ''}"/>`;
    }
    return `<svg class="edges" width="${L.W}" height="${L.height}" viewBox="0 0 ${L.W} ${L.height}" aria-hidden="true" shape-rendering="crispEdges">${s}</svg>`;
  }
  function chipsHtml(L) {
    const now = Date.now();
    return L.edges.map((e) => {
      const hot = e.link.lastAt && now - e.link.lastAt < 600000;
      const lab = `${e.link.lastAt ? rel(e.link.lastAt) : '지시'}${e.link.count > 1 ? ` ×${e.link.count}` : ''}`;
      const tip = `${e.a.title} → ${e.c.title}\n지시 ${e.link.count || 1}회${e.link.lastPreview ? `\n마지막: ${e.link.lastPreview}` : ''}`;
      return `<div class="echip${hot ? ' hot' : ''}" tabindex="0" style="left:${e.mid}px;top:${e.laneY}px" title="${esc(tip)}" aria-label="${esc(tip.replace(/\n/g, ', '))}">${esc(lab)}</div>`;
    }).join('');
  }

  function render(m, selId) {
    model = m; selectedId = selId;
    const W = Math.floor(root.clientWidth), rootH = Math.floor(root.clientHeight);
    updateBoard(m.stats);
    if (W < 40 || rootH < 80) return;
    const wallH = Math.round(Math.min(104, Math.max(72, rootH * 0.1)));
    const sig = JSON.stringify([m, selId, W, rootH, Math.floor(world.clientHeight), Math.floor(Date.now() / 30000)]);
    if (sig === lastSig) return; lastSig = sig;
    const zoom = wallH / 156;
    wall.style.height = wallH + 'px'; wallrow.style.zoom = zoom.toFixed(3);
    wall.classList.toggle('narrow', W < 700 * 1); wall.classList.toggle('mid', W >= 700 && W < 1000);
    // the scoreboard is a real-size HTML overlay (labels >= 12px, numbers >= 22px at any scale); the zoomed wall keeps an invisible slot for it
    spacer.style.width = (BOARD_W / zoom).toFixed(1) + 'px';
    { const rr = root.getBoundingClientRect(), sr = spacer.getBoundingClientRect(); ov.style.left = Math.max(4, Math.min(Math.round(sr.left - rr.left), W - BOARD_W - 4)) + 'px'; ov.style.top = Math.max(2, Math.round((wallH - 12 - BOARD_H) / 2)) + 'px'; }
    renderHud(m.stats);
    const keep = document.activeElement?.closest?.('.emp[data-id]')?.dataset.id || null;
    const H = Math.floor(world.clientHeight);
    const L = fitLayout({ floors: m.floors, depts: m.depts, items: m.items, links: m.links }, W, H);
    const s = Math.min(1, W / L.W, H / L.height); // only if even the smallest layout does not fit
    const z = L.cfg;
    root.classList.toggle('compact', z.compact);
    let h = edgesSvg(L);
    for (const b of L.wings) h += `<div class="band" style="left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px"><b>${esc(b.name)}</b><span title="${esc(b.path)}">${esc(b.path)}</span></div>`;
    for (const d of L.dividers) h += `<div class="divider" style="left:${d.x}px;top:${d.y}px;height:${d.h}px" aria-hidden="true"></div>`;
    for (const zn of L.zones) h += zoneHtml(zn, z);
    h += loungeHtml(L) + `<div class="echips">${chipsHtml(L)}</div>`;
    if (!m.items.length) h += '<p class="nobody">지금 보이는 직원이 없어요. 필터나 검색을 확인해 보세요.</p>';
    h += '<div class="bubble" role="tooltip" hidden></div>';
    scaler.style.width = L.W + 'px'; scaler.style.height = L.height + 'px'; scaler.style.transform = s < 1 ? `translate(${Math.round((W - L.W * s) / 2)}px,${Math.round((H - L.height * s) / 2)}px) scale(${s})` : '';
    scaler.innerHTML = h; bubble = scaler.querySelector('.bubble');
    if (keep) scaler.querySelector(`.emp[data-id="${CSS.escape(keep)}"]`)?.focus({ preventScroll: true });
    refreshBubble();
  }
  const board = { a: ov.querySelector('#bdAppr'), q: ov.querySelector('#bdDec'), u: ov.querySelector('#bdUrg') };
  ov.addEventListener('click', (e) => { const b = e.target.closest('[data-bo]'); if (b) onBoard?.(b.dataset.bo); });
  // 작업 중 count: pulse the working employees (and dim the rest) for a few seconds; click again to clear
  // board: 결정 대기 always (quiet at 0, small 「급함 N」 beside the number); 결재 대기 only while someone waits
  function updateBoard(s) { board.a.textContent = s.approval; board.a.parentElement.hidden = !s.approval; board.q.textContent = s.decision; board.q.parentElement.parentElement.classList.toggle('zero', !s.decision); board.u.hidden = !s.decUrgent; board.u.textContent = `급함 ${s.decUrgent}`; }
  let hudHtml = '';
  function renderHud(s) {
    s = { ...s, unread: model ? model.items.filter((i) => describe(i).kind === 'done').length : 0 };
    // counts live on the whiteboard; the bar keeps only what is not shown there (unread reports) and the actions
    const html = `<button type="button" class="hi cyc done${s.unread ? ' has' : ''}" data-cyc="done" title="안 본 완료 보고가 있는 직원 — 누를 때마다 다음 직원으로 이동"><i class="ic d"></i>안 본 완료 <b>${s.unread}</b></button>
      ${s.demo ? '<span class="hi demo">DEMO</span>' : '<button type="button" class="hi newjob" id="hudNew" title="새 세션을 만들어 일을 시켜요">+ 새 일 시키기</button>'}<span class="sp"></span>
      <button type="button" class="hi help" id="hudHelp" aria-label="사용법" title="사용법">?</button>`;
    if (html !== hudHtml) { hudHtml = html; hud.innerHTML = html; }
  }
  const cyc = { done: 0 };
  hud.addEventListener('click', (e) => {
    const c = e.target.closest('[data-cyc]');
    if (c) {
      const k = c.dataset.cyc; const els = [...scaler.querySelectorAll('.emp[data-bk="done"]')]; if (!els.length) return;
      const el = els[cyc[k]++ % els.length]; el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' }); el.focus({ preventScroll: true });
      el.classList.add('hl'); setTimeout(() => el.classList.remove('hl'), 2200); return;
    }
    if (e.target.closest('#hudHelp')) onGuide(); else if (e.target.closest('#hudNew')) onNew?.();
  });

  // ---------- hover bubble (full text of anything truncated) ----------
  function bubbleFor(el) {
    if (el.matches('.emp')) {
      const it = model?.items.find((x) => x.id === el.dataset.id); if (!it) return null;
      const d = describe(it); const a = it.activity;
      return { html: `<b>${esc(it.title)}</b><code>${esc(d.full)}</code><span>${esc(it.activityLabel || '')} · ${esc(d.verb)}${a?.at && it.state !== 'offline' ? ` · ${rel(a.at)}` : ''}</span><em data-src="${esc(it.sourceKind)}">${esc(it.sourceText)}</em>`, anchor: el.querySelector('.spr') || el };
    }
    if (el.matches('.intern.more')) {
      const it = model?.items.find((x) => x.id === el.dataset.more); if (!it) return null;
      return { html: `<b>더 있는 인턴</b>${it.interns.slice(2).map((x) => `<span>↳ ${esc(x.description || '(설명 없음)')}</span>`).join('')}`, anchor: el };
    }
    const iv = model?.items.flatMap((x) => x.interns || []).find((x) => x.id === el.dataset.iid); if (!iv) return null;
    return { html: `<b>인턴 · ${esc(iv.description || '(설명 없음)')}</b><span>${esc(iv.subagentType || '서브에이전트')}${iv.startedAt ? ` · ${rel(iv.startedAt)} 시작` : ''}</span>`, anchor: el.querySelector('.ispr') };
  }
  const keyOf = (el) => el.dataset.id || el.dataset.iid || el.dataset.more;
  function showBubble(el) {
    const b = el && bubbleFor(el); if (!b || !bubble) return;
    bubble.innerHTML = b.html; bubble.hidden = false; bubble.dataset.for = keyOf(el);
    // bubble lives in the (possibly scaled) scaler: position in its own coordinates
    const sr = scaler.getBoundingClientRect(), k = sr.width / scaler.offsetWidth || 1, ar = b.anchor.getBoundingClientRect();
    const w = bubble.offsetWidth, h = bubble.offsetHeight; const cx = (ar.left + ar.width / 2 - sr.left) / k;
    const left = Math.min(Math.max(cx - w / 2, 6), scaler.offsetWidth - w - 6);
    let top = (ar.top - sr.top) / k - h - 14, below = false;
    if (top < 4) { top = (ar.bottom - sr.top) / k + 10; below = true; }
    bubble.style.left = left + 'px'; bubble.style.top = top + 'px'; bubble.style.setProperty('--tail', Math.min(Math.max(cx - left, 14), w - 14) + 'px'); bubble.classList.toggle('below', below);
    bubble.style.transform = k < 1 ? `scale(${1 / k})` : ''; bubble.style.transformOrigin = '0 0';
  }
  function hideBubble() { if (bubble) { bubble.hidden = true; bubble.dataset.for = ''; } }
  function refreshBubble() {
    if (!bubble || bubble.hidden || !bubble.dataset.for) return;
    const k = CSS.escape(bubble.dataset.for);
    const el = scaler.querySelector(`.emp[data-id="${k}"], .intern[data-iid="${k}"], .intern[data-more="${k}"]`);
    if (el) showBubble(el); else hideBubble();
  }
  const pick = (t) => t.closest?.('.emp[data-id], .intern');
  root.addEventListener('pointerover', (e) => { const el = pick(e.target); if (el && el !== hoverEl) { hoverEl = el; showBubble(el); } });
  root.addEventListener('pointerout', (e) => { const el = pick(e.target); if (el && el === hoverEl && !el.contains(e.relatedTarget)) { hoverEl = null; if (focusEl && scaler.contains(focusEl)) showBubble(focusEl); else hideBubble(); } });
  root.addEventListener('focusin', (e) => { const el = pick(e.target); if (el) { focusEl = el; showBubble(el); } });
  root.addEventListener('focusout', (e) => { if (pick(e.target) === focusEl) { focusEl = null; if (!hoverEl) hideBubble(); } });
  root.addEventListener('click', (e) => {
    const zm = e.target.closest('[data-zmenu]');
    if (zm) { openZMenu(zm); return; }
    const add = e.target.closest('.zadd button[data-newws], .zmenu button[data-newws]'); if (add) { closeZMenu(); onNewIn?.(add.dataset.newws, add.dataset.newagent); return; }
    const qb = e.target.closest('.qbd'); if (qb) return onDecision?.(qb.closest('.emp[data-id]').dataset.id);
    const el = e.target.closest('.emp[data-id], .lrow[data-id]'); if (el) onSelect(el.dataset.id, { badge: !!e.target.closest('.otag') });
  });
  // narrow zones: one compact + that opens a tiny Claude/Codex menu (lives in root, so the scaled floor cannot clip it)
  const zmenu = document.createElement('div'); zmenu.className = 'zmenu'; zmenu.setAttribute('role', 'menu'); zmenu.hidden = true; root.appendChild(zmenu);
  function closeZMenu() { zmenu.hidden = true; }
  function openZMenu(btn) {
    if (!zmenu.hidden && zmenu.dataset.for === btn.dataset.zmenu) { closeZMenu(); return; }
    const ws = btn.dataset.zmenu; zmenu.dataset.for = ws;
    zmenu.innerHTML = ['claude', 'codex', 'agy', 'opencode'].map((a) => `<button type="button" role="menuitem" data-newws="${esc(ws)}" data-newagent="${a}" data-model="${a}">+ ${({ claude: 'Claude', codex: 'Codex', agy: 'Antigravity', opencode: 'OpenCode' })[a]}</button>`).join('') + `<button type="button" role="menuitem" data-newws="${esc(ws)}" data-newagent="shell">+ 터미널</button><button type="button" role="menuitem" class="zdel" data-newws="${esc(ws)}" data-newagent="delete">부서 지우기…</button>`;
    const rr = root.getBoundingClientRect(), br = btn.getBoundingClientRect();
    zmenu.hidden = false; zmenu.style.left = Math.max(4, Math.min(br.left - rr.left, rr.width - zmenu.offsetWidth - 4)) + 'px'; zmenu.style.top = Math.round(br.bottom - rr.top + 4) + 'px';
  }
  document.addEventListener('mousedown', (e) => { if (!zmenu.hidden && !e.target.closest?.('.zmenu, [data-zmenu]')) closeZMenu(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !zmenu.hidden) { closeZMenu(); e.stopPropagation(); } }, true);
  root.addEventListener('contextmenu', (e) => { const el = e.target.closest('.emp[data-id]'); if (el && onCtx) { e.preventDefault(); onCtx(el.dataset.id, e.clientX, e.clientY); } });

  // ---------- keyboard: arrows move between desks by on-screen position ----------
  root.addEventListener('keydown', (e) => {
    const cur = e.target.closest?.('.emp[data-id]'); if (!cur || !['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(e.key)) return;
    const rc = (n) => { const r = n.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
    const [cx, cy] = rc(cur); const dir = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.key];
    let best = null, bs = Infinity;
    for (const n of scaler.querySelectorAll('.emp[data-id]')) {
      if (n === cur) continue; const [x, y] = rc(n); const dx = x - cx, dy = y - cy; const along = dx * dir[0] + dy * dir[1];
      if (along <= 4) continue; const s = along + Math.abs(dx * dir[1] + dy * dir[0]) * 2.5; if (s < bs) { bs = s; best = n; }
    }
    e.preventDefault(); (best || cur).focus();
  });

  new ResizeObserver(() => { if (model) render(model, selectedId); }).observe(root);
  new ResizeObserver(() => { if (model) render(model, selectedId); }).observe(world); // the docked composer appearing/growing changes the floor height
  return {
    render, hideBubble,
    relayout: () => { lastSig = ''; if (model) render(model, selectedId); },
    focusEmployee: (id) => scaler.querySelector(`.emp[data-id="${CSS.escape(id)}"]`)?.focus(),
  };
}
