import { approvalHtml, answerKey, parseChoices, parseDialog, refreshApprovalScreens } from './approval.js';
import { decSideOn, empById, layout, openDetail, trunc } from './chat.js';
import { $, S, allEmployees, api, askConfirm, changed, floorName, fmtTime, pad, post, rel, toast } from './common.js';
import { uploadFiles } from './composer.js';
import { fitDetail, office, refreshState, setView } from './main.js';
import { esc, renderMarkdown } from './md.js';
import { showInOffice } from './newtask.js';

// ================= 「결정」 view =================
// data: S.data.decisions from the server; an answer goes to the terminal of the session that posted the card
export const DEC_OPEN = new Set(['답 필요', '검수뷰 확인']);
export const decIsOpen = (i) => DEC_OPEN.has(i.status);
// 「가정하고 진행」 (must:false): the session goes on with the recommended option. Still answerable, but out of every count and urgency,
// and shown in its own group at the bottom of 「답할 것」
export const decIsAssumed = (i) => decIsOpen(i) && i.must === false;
export const decCounts = (i) => decIsOpen(i) && i.must !== false;
export const decIsHeld = (i) => i.status === '보류'; // set aside by the user (or the session): its own tab, not counted as 「답할 것」
export const decRank = (i) => (decIsOpen(i) ? (i.urgent ? 0 : 1) : 2);
export const decCards = () => S.data?.decisions?.items || [];
export const decProjects = () => [...new Set(decCards().map((i) => i.project || 'NER'))];
// which review files the server will open (it re-checks): .html in Ego, table/markdown files in the default app; others stay a plain path
export const decOpenLabel = (p) => {
  const x = (/\.[^./]+$/.exec(p.toLowerCase()) || [''])[0];
  return x === '.html' ? '검수뷰 열기 (Ego)' : ['.tsv', '.csv', '.md'].includes(x) ? '파일 열기' : '';
};
export const hhmm = (ms) => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
// the recommendation belongs to the option whose mark it starts with (「ⓐ — 근거」); unmatched recommendations stay a separate line
export function decRec(i) {
  const r = (i.recommend || '').trim(); const o = i.options.find((x) => x.key && r.startsWith(x.key));
  return o ? { key: o.key, why: r.slice(o.key.length).replace(/^[\s—–:·-]+/, '') } : { key: null, why: r };
}
// 「바뀜」: the card changed (options · recommendation · question) after it was last opened here; 「안 ⓒ 추가」 marks that option new
export const decUnseen = (i) => !!(i.changed && i.changed.at > (i.seenAt || 0));
export const decNewKeys = (i) => new Set((i.changed?.what || []).map((w) => /^안\s*(\S+?)\s*추가/.exec(w)?.[1]).filter(Boolean));

// ---- 결재: a session waiting on a permission dialog is the first, urgent card of 「답할 것」. Its buttons send keys to that
// session's terminal (/api/key, as the detail panel's box does); the card goes away once the server sees the dialog closed.
export const apprCards = () => (S.data?.waiting || []).filter((w) => w.kind === 'approval' && (!S.decEmp || w.employeeId === S.decEmp))
  .sort((a, b) => a.since - b.since).map((w) => ({ id: 'appr:' + w.id, appr: true, empId: w.employeeId, title: w.title, since: w.since, floorKey: w.floorKey }));
export const apprCount = () => (S.data?.waiting || []).filter((w) => w.kind === 'approval').length;
// what the dialog asks, in one line (the list shows it under the session title); '' until its screen is read
export function apprWhat(i) {
  const L = S.screens.get(i.empId)?.lines; if (!L) return '';
  const d = parseDialog(L); if (d) return `${d.kind || d.titleEn}${d.target ? ' · ' + d.target : ''}`;
  return parseChoices(L).length ? '선택지가 떠 있어요' : '';
}
// the session that posted a card = the employee on its reply terminal (the desk 「결정 N」 tag matches the same way);
// gone or 퇴근 = not found, the same condition under which an answer is not sent
export const decPoster = (i) => allEmployees().find((e) => e.id === i.term && e.state !== 'offline') || null;
export const decCanSide = () => $('#main').clientWidth >= DEC_SIDE_MIN;
export const DEC_SIDE_MIN = 800; // px of #main below which a card and a session panel do not fit side by side
// 「올린 세션 →」: that session's detail panel opens beside the card, which stays (with the answer being written).
// Too narrow for both: the office's own detail panel, which then shows 「← 결정 <id>」 to come back.
export function openDecPoster(cardId) {
  const card = decOrderAll().find((x) => x.id === cardId); const emp = card && (card.appr ? empById(card.empId) : decPoster(card)); if (!emp) return;
  if (decCanSide()) { S.decSide = true; S.decReturn = null; S.decSel = cardId; S.decPane = 'detail'; openDetail(emp.id); rerenderDec(); return; }
  S.decReturn = { id: cardId, emp: emp.id, mode: S.decMode, only: S.decEmp };
  setView('office'); showInOffice(emp.id); openDetail(emp.id);
  $('#detail').scrollIntoView({ block: 'start' });
}
export function backToDecision() {
  const r = S.decReturn; if (!r) return;
  S.decReturn = null; S.decEmp = r.only; S.decMode = r.mode; S.decSel = r.id; S.decPane = 'detail';
  setView('decisions'); $('#viewDecisions .ddet .dq')?.focus({ preventScroll: true });
}

// ---- files into an answer (paste · drop · 📎): the same upload as a session's composer (uploadFiles), the path goes into the answer.
// The answer box is re-drawn whenever a card changes, so the upload does not hold on to elements: it writes to whichever box shows
// this card at that moment and always to the card's draft; its progress · error line is kept in S.decUp for the same reason.
// answer box height: grows with the text (min = its two rows, max = half the screen), and a height the user dragged is remembered
const DANS_KEY = 'ao.dansH';
const dansSaved = () => { try { return Number(localStorage.getItem(DANS_KEY)) || 0; } catch { return 0; } };
export function growDans(t) {
  if (!t || !t.clientHeight) return;
  const top = t.scrollTop; // height:auto below drops the box's own scroll — keep it, or a long answer jumps to its first line
  t.style.height = 'auto'; t.style.overflowY = 'hidden';
  const cap = Math.round(innerHeight * 0.5); const need = t.scrollHeight + (t.offsetHeight - t.clientHeight);
  const h = Math.min(Math.max(need, dansSaved()), cap);
  t.style.height = h + 'px'; t.style.overflowY = need > cap ? 'auto' : 'hidden'; t._auto = t.offsetHeight; t.scrollTop = top;
}
function dansDragged(t) {
  if (!t._auto || Math.abs(t.offsetHeight - t._auto) < 3) return;
  t._auto = t.offsetHeight; try { localStorage.setItem(DANS_KEY, String(t.offsetHeight)); } catch { /* ignore */ }
}
export function decUploader(id) {
  const live = () => $(`#viewDecisions [data-dans="${CSS.escape(id)}"]`);
  const draft = () => S.drafts.get('dec:' + id) || '';
  const text = {
    get value() { return live()?.value ?? draft(); }, set value(v) { const t = live(); if (t) { t.value = v; growDans(t); } setDecDraft(id, v); },
    get selectionStart() { return live()?.selectionStart ?? draft().length; }, set selectionStart(n) { const t = live(); if (t) t.selectionStart = n; },
    get selectionEnd() { return live()?.selectionEnd ?? draft().length; }, set selectionEnd(n) { const t = live(); if (t) t.selectionEnd = n; },
    dispatchEvent() {}, focus() { live()?.focus(); },
  };
  const err = { set textContent(v) { if (v) S.decUp.set(id, v); else S.decUp.delete(id); const p = $(`#viewDecisions [data-dupl="${CSS.escape(id)}"]`); if (p) p.textContent = v; } };
  return (files) => uploadFiles(text, err, files);
}

// ---- 「쓰는 동안 바뀌었어요」: what the card looked like when the user started typing its answer
export const decSig = (i) => ({ at: i.changed?.at || 0, ask: i.ask, rec: i.recommend, opts: i.options.map((o) => [o.key, `${o.text}\n${o.effect || ''}`]) });
export function setDecDraft(id, v) {
  S.drafts.set('dec:' + id, v);
  if (!v.trim()) S.decBase.delete(id);
  else if (!S.decBase.has(id)) { const c = decCards().find((x) => x.id === id); if (c) S.decBase.set(id, decSig(c)); }
}
// what moved on the card since then (null = nothing, or no answer being written)
export function decDrift(i) {
  const b = S.decBase.get(i.id); if (!b || !(S.drafts.get('dec:' + i.id) || '').trim()) return null;
  const n = decSig(i); const what = []; const old = new Map(b.opts); const now = new Set(n.opts.map(([k]) => k));
  for (const [k, t] of n.opts) { if (!old.has(k)) what.push(`안 ${k} 추가`); else if (old.get(k) !== t) what.push(`안 ${k} 바뀜`); }
  for (const [k] of b.opts) if (!now.has(k)) what.push(`안 ${k} 빠짐`);
  if (n.rec !== b.rec) what.push('추천 바뀜');
  if (n.ask !== b.ask) what.push('정할 것 바뀜');
  if (!what.length && n.at === b.at) return null;
  return what.length ? what : (i.changed?.what?.length ? i.changed.what : ['내용 바뀜']);
}

// ---- which cards are on screen, in list order
// several projects post cards: group by project, then category (one project: category only); urgent cards first inside a group
export function decGroups(items) {
  const multi = decProjects().length > 1; const gk = (it) => (multi ? `${it.project} · ${it.category}` : it.category);
  const groups = new Map();
  for (const it of items) { if (!groups.has(gk(it))) groups.set(gk(it), []); groups.get(gk(it)).push(it); }
  return [...groups.entries()]
    .map(([c, l]) => ({ c, p: l[0].project, l: l.sort((a, b) => decRank(a) - decRank(b) || b.updated - a.updated) }))
    .sort((a, b) => (multi ? a.p.localeCompare(b.p, 'ko') : 0) || Math.min(...a.l.map(decRank)) - Math.min(...b.l.map(decRank)) || a.c.localeCompare(b.c, 'ko'));
}
export const decMine = () => (S.decEmp ? decCards().filter((i) => i.term === S.decEmp) : decCards());
// 「답할 것」 = open cards; 「보류」 = set aside; 「지난 결정」 = 전달됨 · 끝, narrowed by project · category · text (question, detail, thread)
export function decShown() {
  if (S.decMode === 'held') return decGroups(decMine().filter(decIsHeld));
  if (S.decMode !== 'past') {
    const a = apprCards(); const asm = decMine().filter(decIsAssumed).sort((x, y) => y.updated - x.updated);
    return [...(a.length ? [{ c: '결재', l: a, appr: true }] : []), ...decGroups(decMine().filter(decCounts)), ...(asm.length ? [{ c: '가정하고 진행 중', l: asm, asm: true }] : [])];
  }
  const { proj, cat, q } = S.decPast; const needle = q.trim().toLowerCase();
  return decGroups(decMine().filter((i) => !decIsOpen(i) && !decIsHeld(i) && (!proj || i.project === proj) && (!cat || i.category === cat)
    && (!needle || [i.ask, i.detail, ...i.thread.map((t) => t.text)].join('\n').toLowerCase().includes(needle))));
}
export const decOrder = () => decShown().flatMap(({ l }) => l);
const decOrderAll = () => [...apprCards(), ...decCards()];
// after an answer: another 결재 first, then an urgent card, else the next card down the list (wrapping to the top)
export function decNext(id) {
  // a 가정 card is next only while answering 가정 cards: the last 꼭 정할 card answered = done
  const cur = decCards().find((i) => i.id === id); const asm = !!cur && decIsAssumed(cur);
  const open = decOrder().filter((i) => i.appr || decCounts(i) || (asm && decIsAssumed(i)) || i.id === id); const at = open.findIndex((i) => i.id === id); const rest = open.filter((i) => i.id !== id);
  return rest.find((i) => i.appr) || rest.find((i) => i.urgent) || (at >= 0 ? open.slice(at + 1).concat(open.slice(0, at))[0] : rest[0]) || null;
}

// list (left): one line per card — status dot · id · the question clamped to two lines
export function decItem(i) {
  if (i.appr) {
    const what = apprWhat(i);
    return `<button type="button" class="ditem dappri" data-dsel="${esc(i.id)}" data-st="결재" aria-current="${i.id === S.decSel}"><span class="ddot" title="결재"></span>`
      + `<span class="dit"><span class="ditop"><b class="did">결재</b><span class="durg">급함</span><small class="muted">${esc(rel(i.since))}</small></span><span class="dask">${esc(i.title || '(제목 없음)')}${what ? ` — ${esc(what)}` : ''}</span></span></button>`;
  }
  const open = decIsOpen(i);
  const asm = decIsAssumed(i) ? `<span class="dasm" title="세션이 이 안으로 가정하고 일을 계속하고 있어요 — 다른 안이면 답해 주세요">가정 ${esc(decRec(i).key || '')}</span>` : '';
  const tags = `${asm}${i.urgent && open ? '<span class="durg">급함</span>' : ''}${decUnseen(i) ? '<span class="dchg">바뀜</span>' : ''}${open ? '' : `<span class="dstx">${esc(i.status)}</span>`}`;
  return `<button type="button" class="ditem" data-dsel="${esc(i.id)}" data-st="${esc(i.status)}" aria-current="${i.id === S.decSel}"><span class="ddot" title="${esc(i.status)}"></span>`
    + `<span class="dit"><span class="ditop"><b class="did">${esc(i.id)}</b>${tags}</span><span class="dask">${esc(i.ask || '(정할 것 없음)')}</span></span></button>`;
}
// one option: its mark, its name and (new cards) what picking it does; the recommended one carries the tag and the reason under it
export function decOptionHtml(i, o, rec, nk, ro) {
  const isRec = o.key === rec.key;
  const inner = `<b class="dk">${esc(o.key)}</b><span class="dotx"><span class="dname${o.effect ? ' big' : ''}">${esc(o.text)}</span>${o.effect ? `<span class="deff">${esc(o.effect)}</span>` : ''}</span>`
    + `${nk.has(o.key) ? '<span class="dtag new">새 안</span>' : ''}${isRec ? '<span class="dtag">추천</span>' : ''}`;
  const btn = ro ? `<div class="dopt ro">${inner}</div>` : `<button type="button" class="dopt" data-dopt="${esc(i.id)}" data-k="${esc(o.key)}">${inner}</button>`;
  return `<div class="doptw${isRec ? ' rec' : ''}">${btn}${isRec && rec.why ? `<p class="dwhy">${esc(rec.why)}</p>` : ''}</div>`;
}
// 예시: one row per example — 「지금」 and 「맞는 값」 in different colours; the last two columns only when some row has them
export function decExamplesHtml(i) {
  const cols = [['name', '예시'], ['now', '지금'], ['want', '맞는 값'], ['why', '왜']].filter(([k], n) => n < 2 || i.examples.some((e) => e[k]));
  return `<section class="dsec dkey"><h4>예시</h4><table class="dex"><thead><tr>${cols.map(([, l]) => `<th>${l}</th>`).join('')}</tr></thead>`
    + `<tbody>${i.examples.map((e) => `<tr>${cols.map(([k, l]) => `<td class="dex-${k}" data-l="${l}">${esc(e[k])}</td>`).join('')}</tr>`).join('')}</tbody></table></section>`;
}
export const decThreadHtml = (t) => `<li class="${t.who === '사용자' ? 'me' : 'ai'}${t.local ? ' local' : ''}"><small>${esc(t.who || '?')}${t.at ? ' · ' + hhmm(t.at) : ''}${t.local ? ' · 전달됨 (결정목록이 아직 기록하기 전)' : ''}</small><div>${esc(t.text).replace(/\n/g, '<br>')}</div></li>`;
// detail (right). New cards (problem · examples): meta · question · 뭐가 문제인지 · 예시 · 어떻게 할지 · review file · detail folded under 「더 보기」 · thread.
// Older cards (neither): meta · question · detail · review file · names · options · thread, as before. The answer bar sits below the scroller.
// ro (보류 · 지난 결정): the same card, read only — options are not buttons and there is no answer bar
// the user's own moves: an open card has 「보류」 (a reason line is optional) and 「대화에서 정함(닫기)」 under the answer box,
// a held one 「다시 꺼내기」 and the same close, a card closed here 「다시 열기」
export function decMovesHtml(i, ro) {
  const id = esc(i.id); const dis = S.decSending.has(i.id) ? 'disabled' : '';
  const close = `<button type="button" class="btn ghost small" data-dmove="close" data-id="${id}" ${dis} title="대화로 이미 정한 카드를 끝내요 — 세션에는 아무것도 보내지 않고, 「지난 결정」에서 다시 열 수 있어요">대화에서 정함(닫기)</button>`;
  if (ro) {
    const btns = decIsHeld(i) ? `<button type="button" class="btn" data-dmove="unhold" data-id="${id}" ${dis} title="「답할 것」으로 돌려요">다시 꺼내기</button>${close}`
      : i.closedByUser ? `<button type="button" class="btn ghost" data-dmove="reopen" data-id="${id}" ${dis} title="화면에서 닫은 카드를 닫기 전 상태로 돌려요">다시 열기</button>` : '';
    return btns ? `<div class="dmovebar">${S.decErr.get(i.id) ? `<p class="errtxt">${esc(S.decErr.get(i.id))}</p>` : ''}<div class="dmoves">${btns}</div></div>` : '';
  }
  if (S.decHoldFor === i.id) return `<div class="dmoves"><input type="text" data-dhold="${id}" maxlength="200" aria-label="${id} 보류 사유" placeholder="보류 사유 한 줄 (안 써도 돼요) — Enter 보류" autocomplete="off">`
    + `<button type="button" class="btn small" data-dmove="hold" data-id="${id}" ${dis}>보류하기</button><button type="button" class="btn ghost small" data-dholdno>취소</button></div>`;
  return `<div class="dmoves"><button type="button" class="btn ghost small" data-dholdask="${id}" ${dis} title="지금은 답하지 않고 「보류」 탭으로 치워요 — 올린 세션에 한 줄 알려요">보류</button>${close}</div>`;
}
// 가정 카드: which option the session went on with (its name too), and that an answer will change it
export function decAssumedLine(i) {
  const k = decRec(i).key; const o = i.options.find((x) => x.key === k);
  return `<p class="dchgline dasmline"><b>가정:</b> ${esc(k || '추천 안')}${o ? ' ' + esc(o.text) : ''} 로 진행 중 — 다른 안이면 답해 주세요. 꼭 정할 카드가 아니라 수에 들지 않아요.</p>`;
}
export function decDetail(i, ro) {
  const err = S.decErr.get(i.id); const sending = S.decSending.has(i.id); const rec = decRec(i); const lab = i.review ? decOpenLabel(i.review) : ''; const nk = decNewKeys(i);
  const drift = ro ? null : decDrift(i);
  const fresh = !!(i.problem || i.examples.length);
  const poster = decPoster(i);
  const from = poster ? `<button type="button" class="dfrom" data-dfrom="${esc(i.id)}" title="이 카드를 올린 세션의 대화를 옆에 열어요">올린 세션: ${esc(trunc(poster.title || poster.workspaceName || '(제목 없음)', 30))} →</button>`
    : ro ? '' : '<span class="dnofrom">올린 세션을 찾지 못함</span>';
  const meta = `${decProjects().length > 1 ? `<span>${esc(i.project)}</span>` : ''}<span>${esc(i.category)}</span><b class="did">${esc(i.id)}</b><span class="dst" data-st="${esc(i.status)}">${esc(i.status)}</span>`
    + `${i.urgent && decIsOpen(i) ? '<span class="durg">급함</span>' : ''}${i.bet ? `<span>벌 ${esc(i.bet)}</span>` : ''}${from}`;
  const problem = i.problem ? `<section class="dsec dkey"><h4>뭐가 문제인지</h4><ul class="dprob">${i.problem.split('\n').filter((l) => l.trim()).map((l) => `<li>${esc(l)}</li>`).join('')}</ul></section>` : '';
  const review = i.review
    ? `<p class="drev">${lab ? `<button type="button" class="btn" data-dreview="${esc(i.id)}">${lab}</button> ` : '<span class="muted">검수 파일</span> '}<code title="${esc(i.review)}">${esc(lab ? i.review.split('/').pop() : i.review)}</code></p>`
    : '';
  // a name already shown as an example is not repeated here (all of them: no box)
  const exNames = new Set(i.examples.map((e) => e.name.trim())); const nameList = i.names.filter((n) => !exNames.has(n.trim()));
  const names = nameList.length ? `<section class="dsec"><h4>상품명 원문 ${nameList.length}줄</h4><ol class="dnames">${nameList.map((n) => `<li>${esc(n)}</li>`).join('')}</ol></section>` : '';
  const hint = ro ? '' : ' <small>누르면 답 칸에 들어가요 (키 a · b · c…)</small>';
  const options = (i.options.length ? `<section class="dsec${fresh ? ' dkey' : ''}"><h4>${fresh ? '어떻게 할지' : '안'}${hint}</h4><div class="dopts">${i.options.map((o) => decOptionHtml(i, o, rec, nk, ro)).join('')}</div></section>` : '')
    + (!rec.key && rec.why ? `<p class="drec"><b>추천</b> ${esc(rec.why)}</p>` : '');
  const detail = i.detail ? `<div class="ddetail md">${renderMarkdown(i.detail)}</div>` : '';
  const more = detail ? `<details class="dmore" data-dmore="${esc(i.id)}" ${S.decMore.has(i.id) ? 'open' : ''}><summary>더 보기</summary>${detail}</details>` : '';
  const thread = i.thread.length ? `<section class="dsec"><h4>주고받은 말</h4><ol class="dthread">${i.thread.map(decThreadHtml).join('')}</ol></section>` : '';
  const answer = ro ? '' : `<div class="dans">${drift ? `<p class="ddrift" role="status">쓰는 동안 바뀌었어요 — ${esc(drift.join(' · '))}</p>` : ''}${err ? `<p class="errtxt">${esc(err)}</p>` : ''}<div class="dansrow">`
    + `<textarea data-dans="${esc(i.id)}" rows="2" aria-label="${esc(i.id)} 답" placeholder="답 — Enter 보내기 · Shift+Enter 줄바꿈 (줄바꿈은 「 / 」로 바뀌어 한 줄로 가요)"></textarea>`
    + `<div class="dansbtns"><button type="button" class="btn ghost small" data-dattach="${esc(i.id)}" title="파일을 올려 경로를 답에 넣어요 — 답 칸에 끌어다 놓거나 붙여넣어도 돼요">📎 파일</button>`
    + `<button type="button" class="btn" data-dsend="${esc(i.id)}" ${sending ? 'disabled' : ''}>${sending ? '보내는 중…' : '보내기'}</button></div></div>`
    + `<p class="errtxt dupl" data-dupl="${esc(i.id)}" role="status">${esc(S.decUp.get(i.id) || '')}</p>${decMovesHtml(i, false)}</div>`;
  const body = fresh ? [problem, i.examples.length ? decExamplesHtml(i) : '', names, options, review, more, thread] : [detail, review, names, options, thread];
  return `<div class="ddet" data-did="${esc(i.id)}"><div class="ddscroll"><div class="ddin">
    <button type="button" class="dback" data-dback>← 목록</button>
    <p class="dmeta">${meta}</p>
    ${i.badStatus ? '<p class="dwarn">상태 값 이상 — 「답 필요」로 봤어요</p>' : ''}
    ${decIsAssumed(i) ? decAssumedLine(i) : ''}${i.held ? `<p class="dchgline dheld">보류${i.held.at ? ' ' + hhmm(i.held.at) : ''}${i.held.reason ? ' — ' + esc(i.held.reason) : ''}</p>` : ''}
    ${i.changed ? `<p class="dchgline"><span class="dchg">바뀜</span> ${hhmm(i.changed.at)}${i.changed.what.length ? ' — ' + esc(i.changed.what.join(' · ')) : ''}</p>` : ''}
    <h3 class="dq" tabindex="-1">${esc(i.ask || '(정할 것 없음)')}</h3>
    ${body.filter(Boolean).join('\n    ')}
  </div></div>
  ${answer}${ro ? decMovesHtml(i, true) : ''}</div>`;
}
// a 결재 card: the session, when it asked, and its permission dialog as the detail panel shows it (buttons = keys to that terminal)
export function apprDetail(i) {
  const e = empById(i.empId); const lines = S.screens.get(i.empId)?.lines;
  const from = e ? `<button type="button" class="dfrom" data-dfrom="${esc(i.id)}" title="이 세션의 대화를 옆에 열어요">세션: ${esc(trunc(e.title || e.workspaceName || '(제목 없음)', 30))} →</button>` : '';
  const meta = `<span>결재</span><span class="durg">급함</span><span>${esc(floorName(i.floorKey))}</span><span>요청 ${fmtTime(i.since)} · ${esc(rel(i.since))}</span>${from}`;
  const box = S.demo ? '<p class="muted">체험 모드에서는 답할 수 없어요.</p>'
    : lines ? approvalHtml(i.empId, lines, `data-emp="${esc(i.empId)}"`) : '<p class="muted">화면을 불러오는 중…</p>';
  return `<div class="ddet dapprd" data-did="${esc(i.id)}"><div class="ddscroll"><div class="ddin">
    <button type="button" class="dback" data-dback>← 목록</button>
    <p class="dmeta">${meta}</p>
    <h3 class="dq" tabindex="-1">${esc(i.title || '(제목 없음)')} — 허락을 기다려요</h3>
    ${box}
  </div></div></div>`;
}
// 지난 결정: project (only when several) · category pickers and a text box
export function decPastTools() {
  const done = decMine().filter((i) => !decIsOpen(i) && !decIsHeld(i)); const P = S.decPast; const ko = (a, b) => a.localeCompare(b, 'ko');
  const projs = [...new Set(done.map((i) => i.project))].sort(ko);
  if (P.proj && !projs.includes(P.proj)) P.proj = '';
  const cats = [...new Set(done.filter((i) => !P.proj || i.project === P.proj).map((i) => i.category))].sort(ko);
  if (P.cat && !cats.includes(P.cat)) P.cat = '';
  const opts = (l, cur) => l.map((v) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(v)}</option>`).join('');
  return `<div class="dpast">${projs.length > 1 ? `<label><span class="sr">부서</span><select data-dpf="proj"><option value="">부서 전체</option>${opts(projs, P.proj)}</select></label>` : ''}`
    + `<label><span class="sr">카테고리</span><select data-dpf="cat"><option value="">카테고리 전체</option>${opts(cats, P.cat)}</select></label>`
    + '<label><span class="sr">지난 결정에서 찾기</span><input type="search" data-dpq placeholder="정할 것 · 내용 · 대화에서 찾기" autocomplete="off"></label></div>';
}
// the view fills what is left of the window, so the list and the card scroll on their own
export function fitDecBox() {
  const box = $('#viewDecisions'); if (!box || box.hidden) return;
  const top = box.getBoundingClientRect().top + window.scrollY;
  const padB = parseFloat(getComputedStyle($('.main')).paddingBottom) || 0;
  const h = Math.max(360, window.innerHeight - top - padB - 4) + 'px';
  if (box.style.height !== h) box.style.height = h;
  // one pane at a time when the view itself is narrow: a small window, or the session panel open beside it
  box.toggleAttribute('data-narrow', box.clientWidth <= DEC_NARROW);
  if (decSideOn()) fitDetail();
}
export const DEC_NARROW = 728; // = a 760px window minus the page padding
export function renderDecisions(force) {
  if (S.view !== 'decisions') return;
  const box = $('#viewDecisions');
  fitDecBox();
  if (S.decComposing) { S.decHeld = true; return; } // re-rendering mid-syllable would break the Korean IME
  const mine = decMine(); const mode = ['held', 'past'].includes(S.decMode) ? S.decMode : 'open'; const past = mode === 'past';
  const nDec = mine.filter(decCounts).length; const nOpen = nDec + apprCards().length; const nHeld = mine.filter(decIsHeld).length; const nPast = mine.length - mine.filter(decIsOpen).length - nHeld;
  if (nOpen) S.decAllDone = false;
  const tools = past ? decPastTools() : ''; // also drops a picked project · category that no longer exists
  const gl = decShown(); const order = gl.flatMap(({ l }) => l);
  if (!order.some((i) => i.id === S.decSel)) S.decSel = order[0]?.id || null; // opening picks the urgent (else first) card
  const sel = order.find((i) => i.id === S.decSel);
  if (!sel) S.decPane = 'list';
  const seg = [['open', '답할 것', nOpen], ['held', '보류', nHeld], ['past', '지난 결정', nPast]].map(([k, l, n]) => `<button type="button" data-dmode="${k}" aria-pressed="${mode === k}">${l} <i>${n}</i></button>`).join('');
  const keys = mode !== 'open' ? 'j/k·↑↓ 카드 이동' : sel?.appr ? 'j/k·↑↓ 카드 이동 · Enter 선택지로 (버튼을 눌러야 답이 가요)' : 'a b c… 안 고르기 · j/k·↑↓ 카드 이동 · Enter 답 쓰기';
  const filt = S.decEmp ? `<p class="dfilt">${esc(allEmployees().find((e) => e.id === S.decEmp)?.title || '이 세션')} 카드만 <button type="button" class="btn ghost small" data-dall>전체 보기</button></p>` : '';
  const none = past ? (nPast ? '찾는 카드가 없어요.' : '지난 결정이 아직 없어요.') : mode === 'held' ? '보류한 카드가 없어요.' : (S.decAllDone ? '모두 답했어요.' : '답할 카드가 없어요.');
  const list = gl.map(({ c, l, appr, asm }) => `<section class="dgrp${appr ? ' dapprg' : ''}${asm ? ' dasmg' : ''}"><h3 class="dcat">${esc(c)}${past ? '' : ` <i>${l.length}</i>`}</h3>${l.map(decItem).join('')}</section>`).join('');
  const html = `<div class="dhead"><h1>결정</h1><div class="seg" role="group" aria-label="카드 종류">${seg}</div><small class="muted dkeys">${keys}</small></div>
    <div class="declay" data-pane="${S.decPane}"><nav class="dlist" aria-label="결정 카드 목록">${filt}${tools}${list || `<p class="muted pad dnonel">${none}</p>`}</nav>${sel ? (sel.appr ? apprDetail(sel) : decDetail(sel, mode !== 'open')) : `<div class="ddet dnone"><p>${none}</p></div>`}</div>`;
  if (!force && box.dataset.dh === html) return;
  const ae = document.activeElement; const inBox = ae && box.contains(ae);
  const foc = inBox && ae.dataset.dans ? { sel: `[data-dans="${CSS.escape(ae.dataset.dans)}"]`, s: ae.selectionStart, e: ae.selectionEnd }
    : inBox && ae.dataset.dhold ? { sel: `[data-dhold="${CSS.escape(ae.dataset.dhold)}"]`, s: ae.selectionStart, e: ae.selectionEnd }
    : inBox && ae.matches('[data-dpq]') ? { sel: '[data-dpq]', s: ae.selectionStart, e: ae.selectionEnd }
    : inBox && ae.dataset.akey && ae.dataset.emp ? { sel: `[data-emp="${CSS.escape(ae.dataset.emp)}"][data-akey="${CSS.escape(ae.dataset.akey)}"]` } : null;
  const aTop = new Map([...box.querySelectorAll('[data-dans]')].map((t) => [t.dataset.dans, t.scrollTop])); // each answer box's own scroll
  const ls = box.querySelector('.dlist')?.scrollTop || 0; const ds = box.querySelector('.ddscroll'); const dTop = ds && ds.closest('.ddet').dataset.did === S.decSel ? ds.scrollTop : 0;
  box.dataset.dh = html; box.innerHTML = html;
  const nl = box.querySelector('.dlist'); if (nl) nl.scrollTop = ls;
  const nd2 = box.querySelector('.ddscroll'); if (nd2) nd2.scrollTop = dTop;
  for (const t of box.querySelectorAll('[data-dans]')) { t.value = S.drafts.get('dec:' + t.dataset.dans) || ''; growDans(t); }
  for (const t of box.querySelectorAll('[data-dhold]')) t.value = S.drafts.get('hold:' + t.dataset.dhold) || '';
  const pq = box.querySelector('[data-dpq]'); if (pq) pq.value = S.decPast.q;
  if (foc) { const t = box.querySelector(foc.sel); if (t) { t.focus({ preventScroll: true }); if (foc.s != null) t.setSelectionRange(foc.s, foc.e); } }
  for (const t of box.querySelectorAll('[data-dans]')) if (aTop.has(t.dataset.dans)) t.scrollTop = aTop.get(t.dataset.dans);
  if (sel?.appr && !S.screens.has(sel.empId)) refreshApprovalScreens([sel.empId]).then(() => renderDecisions());
  // the card on screen counts as opened (narrow: only once its detail pane shows)
  if (sel && decUnseen(sel) && (S.decPane === 'detail' || !box.hasAttribute('data-narrow'))) {
    const k = `${sel.id}:${sel.changed.at}`;
    if (!S.decSeenPosted.has(k)) { S.decSeenPosted.add(k); post('/api/decisions/seen', { id: sel.id }).then(refreshState).catch(() => S.decSeenPosted.delete(k)); }
  }
}
export const rerenderDec = () => renderDecisions(true);
// go to the 「결정」 view: one card (notification), one session's cards (desk · detail 「결정 N」), or all of them (whiteboard · menu)
export function openDecisions({ id = null, emp = null } = {}) {
  S.decEmp = emp; S.decMode = 'open';
  if (id) { S.decSel = id; S.decPane = 'detail'; } else { S.decPane = 'list'; if (emp) S.decSel = null; }
  if (S.view !== 'decisions') setView('decisions'); else rerenderDec();
}
export async function sendDecision(id) {
  if (S.decSending.has(id)) return;
  const text = (S.drafts.get('dec:' + id) || '').trim();
  if (!text) { S.decErr.set(id, '답을 적어 주세요'); rerenderDec(); return; }
  // the card moved while the answer was being written: ask once before it goes (the typed answer stays either way)
  const card = decCards().find((x) => x.id === id); const drift = card && decDrift(card);
  if (drift && !(await askConfirm({ title: '쓰는 동안 카드가 바뀌었어요', lines: [esc(drift.join(' · ')), '쓴 답은 그대로 있어요.'], ok: '그래도 보내기', cancel: '다시 보기' }))) return;
  const next = decNext(id); // what comes after this card
  S.decSending.add(id); S.decErr.delete(id); rerenderDec();
  let sent = false;
  try {
    const r = await post('/api/decisions/send', { id, text });
    sent = true; S.drafts.delete('dec:' + id); S.decBase.delete(id);
    if (S.decSel === id) { S.decSel = next?.id || null; S.decPane = next ? 'detail' : 'list'; if (!next) S.decAllDone = true; }
    toast(r.clearedLine ? `결정목록 입력줄에 있던 「${trunc(r.clearedLine, 40)}」를 비우고 보냈어요` : '결정목록 세션에 보냈어요');
    await refreshState();
  } catch (err) { if (!sent) S.decErr.set(id, err.message); } // the typed answer stays in the box
  finally { S.decSending.delete(id); rerenderDec(); if (sent) $('#viewDecisions .ddet .dq')?.focus({ preventScroll: true }); }
}
// 보류 · 다시 꺼내기 · 닫기 · 다시 열기: the server changes the card (and, for 보류, tells the posting session); then on to the next card
export async function moveDecision(id, action) {
  if (S.decSending.has(id)) return;
  const reason = action === 'hold' ? (S.drafts.get('hold:' + id) || '').trim() : '';
  const order = decOrder(); const at = order.findIndex((c) => c.id === id);
  const next = S.decMode === 'open' ? decNext(id) : order[at + 1] || order[at - 1] || null;
  S.decSending.add(id); S.decErr.delete(id); rerenderDec();
  try {
    const r = await post('/api/decisions/move', { id, action, reason });
    S.drafts.delete('hold:' + id); if (S.decHoldFor === id) S.decHoldFor = null;
    if (S.decSel === id) { S.decSel = next?.id || null; S.decPane = next ? 'detail' : 'list'; }
    toast({ hold: r.notified ? '보류했어요 — 올린 세션에 알렸어요' : '보류했어요 — 올린 세션을 찾지 못해 알리지는 못했어요', unhold: '「답할 것」으로 다시 꺼냈어요',
      close: '닫았어요 — 「지난 결정」에서 다시 열 수 있어요', reopen: `다시 열었어요 — 「${r.status === '보류' ? '보류' : '답할 것'}」에 있어요` }[action]);
    await refreshState();
  } catch (err) { S.decErr.set(id, err.message); }
  finally { S.decSending.delete(id); rerenderDec(); }
}
// an option's mark goes to the front of the answer (replacing another option's mark), then the answer box takes the focus
export function pickDecOption(id, k) {
  const box = $('#viewDecisions'); const card = decCards().find((x) => x.id === id);
  const v = S.drafts.get('dec:' + id) || ''; const cur = (card?.options || []).map((o) => o.key).find((x) => v.startsWith(x));
  const nv = cur ? k + v.slice(cur.length) : k + (v ? ' ' + v : ' ');
  setDecDraft(id, nv); S.decPane = 'detail'; rerenderDec();
  const t = box.querySelector(`[data-dans="${CSS.escape(id)}"]`); if (t) { growDans(t); t.focus({ preventScroll: true }); t.setSelectionRange(nv.length, nv.length); }
}
// keys outside any input: a b c… = that option, j/k · ↑↓ = previous/next card, Enter = the answer box.
// Letters are read from the physical key (ev.code) so they also work while the Korean keyboard is on.
export function decKey(ev) {
  if (S.view !== 'decisions' || ev.metaKey || ev.ctrlKey || ev.altKey || ev.shiftKey || ev.isComposing) return;
  if (!$('#guide').hidden || !$('#newDlg').hidden || !$('#deptDlg').hidden || !$('#shellWin').hidden || $('#confirmDlg')) return;
  const ae = document.activeElement; const tag = ae?.tagName; if (/^(INPUT|TEXTAREA|SELECT)$/.test(tag)) return;
  const box = $('#viewDecisions'); const order = decOrder(); const letter = /^Key([A-K])$/.exec(ev.code)?.[1].toLowerCase();
  const step = letter === 'j' || ev.key === 'ArrowDown' ? 1 : letter === 'k' || ev.key === 'ArrowUp' ? -1 : 0;
  if (step) {
    if (!order.length) return;
    ev.preventDefault();
    const i = order.findIndex((c) => c.id === S.decSel);
    S.decSel = order[Math.min(Math.max(i + step, 0), order.length - 1)].id; rerenderDec();
    box.querySelector('.ditem[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
    return;
  }
  const card = order.find((c) => c.id === S.decSel); if (!card || S.decMode !== 'open') return;
  // a 결재 card: Enter only moves the focus to its highlighted option (a key never answers a permission dialog by itself)
  if (card.appr) {
    if (ev.key !== 'Enter' || /^(BUTTON|A|SUMMARY)$/.test(tag)) return;
    const b = box.querySelector('.dapprd .dlgopts .cur, .dapprd [data-akey="1"], .dapprd [data-akey]'); if (!b) return;
    ev.preventDefault(); S.decPane = 'detail'; b.focus(); return;
  }
  if (ev.key === 'Enter') {
    if (/^(BUTTON|A|SUMMARY)$/.test(tag)) return; // Enter on a focused button presses that button
    ev.preventDefault(); S.decPane = 'detail'; rerenderDec();
    box.querySelector(`[data-dans="${CSS.escape(card.id)}"]`)?.focus();
    return;
  }
  if (!letter) return;
  // ⓐ ⓑ ⓒ (or a b c) marks are matched by letter; cards with other marks (1 2 3 …) go by position
  const n = letter.charCodeAt(0) - 97; const circ = (x) => String.fromCodePoint(0x24d0 + x);
  const lettered = card.options.some((o) => /^[ⓐ-ⓩa-z]$/i.test(o.key));
  const o = lettered ? card.options.find((x) => x.key === circ(n) || x.key.toLowerCase() === letter) : card.options[n];
  if (!o) return;
  ev.preventDefault(); pickDecOption(card.id, o.key);
}
// a key on a 결재 card goes to that session; an answer (a number, Enter, Esc) moves on to the next card as a sent decision does
export async function answerApproval(empId, key) {
  const card = apprCards().find((x) => x.empId === empId);
  if (card && /^(\d|enter|esc)$/.test(key) && S.decSel === card.id) { const n = decNext(card.id); S.decSel = n?.id || null; S.decPane = n ? 'detail' : 'list'; if (!n) S.decAllDone = true; }
  await answerKey(empId, key);
  await refreshApprovalScreens([empId]); rerenderDec();
}
export function wireDecisions() {
  const box = $('#viewDecisions');
  box.addEventListener('input', (e) => {
    const t = e.target.closest('[data-dans]');
    if (t) { setDecDraft(t.dataset.dans, t.value); growDans(t); if (!t.value.trim() && box.querySelector('.ddrift')) rerenderDec(); return; }
    const h = e.target.closest('[data-dhold]'); if (h) { S.drafts.set('hold:' + h.dataset.dhold, h.value); return; }
    if (e.target.matches('[data-dpq]')) { S.decPast.q = e.target.value; rerenderDec(); }
  });
  box.addEventListener('change', (e) => {
    const f = e.target.closest('[data-dpf]'); if (!f) return;
    S.decPast[f.dataset.dpf] = f.value; if (f.dataset.dpf === 'proj') S.decPast.cat = '';
    rerenderDec();
  });
  document.addEventListener('mouseup', () => { for (const t of box.querySelectorAll('[data-dans]')) dansDragged(t); });
  box.addEventListener('compositionstart', (e) => { if (e.target.closest('[data-dans],[data-dhold],[data-dpq]')) S.decComposing = true; });
  box.addEventListener('compositionend', () => { S.decComposing = false; if (S.decHeld) { S.decHeld = false; setTimeout(rerenderDec, 0); } });
  box.addEventListener('keydown', (e) => {
    const t = e.target.closest('[data-dans]');
    if (t && e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); sendDecision(t.dataset.dans); }
    const h = e.target.closest('[data-dhold]'); if (!h || e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter') { e.preventDefault(); moveDecision(h.dataset.dhold, 'hold'); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); S.decHoldFor = null; rerenderDec(); }
  });
  // pasted files · images, and the 📎 picker (one file input outside the re-drawn html)
  box.addEventListener('paste', (e) => {
    const t = e.target.closest('[data-dans]'); const l = [...(e.clipboardData?.files || [])]; if (!t || !l.length) return;
    e.preventDefault(); decUploader(t.dataset.dans)(l);
  });
  const file = Object.assign(document.createElement('input'), { type: 'file', multiple: true, hidden: true, id: 'decFile' }); let fileFor = null;
  document.body.appendChild(file);
  file.addEventListener('change', () => { const l = [...file.files]; file.value = ''; if (l.length && fileFor) decUploader(fileFor)(l); });
  box.addEventListener('toggle', (e) => { const d = e.target.closest?.('[data-dmore]'); if (d) S.decMore[d.open ? 'add' : 'delete'](d.dataset.dmore); }, true);
  box.addEventListener('click', async (e) => {
    const md = e.target.closest('[data-dmode]'); if (md) { S.decMode = md.dataset.dmode; S.decPane = 'list'; S.decSel = null; rerenderDec(); return; }
    const sl = e.target.closest('[data-dsel]'); if (sl) { S.decSel = sl.dataset.dsel; S.decPane = 'detail'; rerenderDec(); box.querySelector('.ddet .dq')?.focus?.({ preventScroll: true }); return; }
    if (e.target.closest('[data-dall]')) { S.decEmp = null; rerenderDec(); return; }
    if (e.target.closest('[data-dback]')) { S.decPane = 'list'; rerenderDec(); box.querySelector('.ditem[aria-current="true"]')?.focus(); return; }
    const fr = e.target.closest('[data-dfrom]'); if (fr) return openDecPoster(fr.dataset.dfrom);
    const at = e.target.closest('[data-dattach]'); if (at) { fileFor = at.dataset.dattach; file.click(); return; }
    const op = e.target.closest('[data-dopt]'); if (op) return pickDecOption(op.dataset.dopt, op.dataset.k);
    const ak = e.target.closest('[data-akey][data-emp]'); if (ak) return answerApproval(ak.dataset.emp, ak.dataset.akey);
    const rv = e.target.closest('[data-dreview]');
    if (rv) { try { await post('/api/decisions/open', { id: rv.dataset.dreview }); toast('열었어요'); } catch (err) { toast(`열지 못했어요: ${err.message}`); } return; }
    const ha = e.target.closest('[data-dholdask]'); if (ha) { S.decHoldFor = ha.dataset.dholdask; rerenderDec(); box.querySelector('[data-dhold]')?.focus(); return; }
    if (e.target.closest('[data-dholdno]')) { S.decHoldFor = null; rerenderDec(); return; }
    const mv = e.target.closest('[data-dmove]'); if (mv) return moveDecision(mv.dataset.id, mv.dataset.dmove);
    const sd = e.target.closest('[data-dsend]'); if (sd) sendDecision(sd.dataset.dsend);
  });
  document.addEventListener('keydown', decKey);
  // the 결재 cards' screens: the one on screen every 2s while this view is open (the list line reads them too)
  setInterval(() => {
    if (S.view !== 'decisions' || S.demo || document.visibilityState !== 'visible') return;
    const ids = apprCards().map((i) => i.empId); if (ids.length) refreshApprovalScreens(ids).then(() => renderDecisions()); // redraws only when something changed
  }, 2000);
  // the window shrank under the open session panel: move on to the office detail, as a narrow screen does from the start
  window.addEventListener('resize', () => { if (decSideOn() && S.selectedId && S.decSel && !decCanSide()) { S.decSide = false; layout(); openDecPoster(S.decSel); } else fitDecBox(); });
}
