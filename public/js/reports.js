import { linkHtml, renderDetail } from './chat.js';
import { $, MODEL_LABEL, S, allEmployees, api, changed, floorName, fmtTime, isAcked, isLatestReport, pad, rel, reportsList, saveAcks, toast } from './common.js';
import { renderAll } from './main.js';
import { esc, renderMarkdown } from './md.js';

// ================= reports view =================
export async function fetchReport(id) {
  if (S.reportCache.has(id)) return;
  S.reportCache.set(id, { status: 'loading' }); renderReports(true);
  const gen = S.gen;
  try {
    const res = await fetch(api('/api/report', { id }));
    const body = await res.json();
    if (gen !== S.gen) return;
    S.reportCache.set(id, body.ok === false || !res.ok ? { status: 'err', error: body.error || String(res.status), hint: body.hint || 'Superset에서 원래 터미널을 열어 확인하세요' } : { status: 'ok', md: String(body.markdown ?? ''), at: body.at, lines: body.lines || null });
  } catch (err) { if (gen !== S.gen) return; S.reportCache.set(id, { status: 'err', error: err.message, hint: 'Superset에서 원래 터미널을 열어 확인하세요' }); }
  renderReports(true); renderDetail();
}
// 「무엇이 달라졌나 / 직접 확인하는 법」: the two lines the server took from a set form in the report (none = nothing shown)
export function reportLinesHtml(l, cls = '') {
  if (!l || !(l.changed || l.how)) return '';
  return `<div class="rlines${cls ? ' ' + cls : ''}">${l.changed ? `<p><b>무엇이 달라졌나</b><span>${esc(l.changed)}</span></p>` : ''}${l.how ? `<p><b>직접 확인하는 법</b><span>${esc(l.how)}</span></p>` : ''}</div>`;
}
// 봤음/안 봄: S.acks[id] = time marked seen (absent = 안 봄). Every bulk action keeps the previous set for 「되돌리기」.
export function toastUndo(msg, undo) {
  const t = $('#toast'); t.textContent = msg + ' '; const b = document.createElement('button'); b.type = 'button'; b.className = 'toastbtn'; b.textContent = '되돌리기';
  b.addEventListener('click', () => { undo(); t.hidden = true; clearTimeout(toast._t); }); t.appendChild(b); t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; }, 9000);
}
export function setSeen(ids, seen, label) {
  const prev = { ...S.acks }; const now = Date.now(); let n = 0;
  for (const id of ids) { if (seen && !S.acks[id]) { S.acks[id] = now; n++; } else if (!seen && S.acks[id]) { delete S.acks[id]; n++; } }
  if (!n) return;
  saveAcks(); renderAll(true);
  if (label) toastUndo(`${label} (${n}개)`, () => { S.acks = prev; saveAcks(); renderAll(true); });
}
export const reportsShown = () => { const f = S.reportFilter; return reportsList().filter((r) => f === 'all' || (f === 'unacked' ? !isAcked(r.id) : isAcked(r.id))); };
export function renderReports(force) {
  if (S.view !== 'reports') return;
  const list = reportsList();
  const un = list.filter((r) => !isAcked(r.id)).length;
  const sig = [list, S.acks, S.reportFilter, S.acceptMode, [...S.reportUI], [...S.reportCache].map(([k, v]) => [k, v.status]), S.demo, Math.floor(Date.now() / 30000), [...S.reportSel], S.reportGroup, [...S.reportCollapsed], S.reportFocus];
  if (!force && !changed('reports', sig)) return;
  changed('reports', sig);
  const f = S.reportFilter;
  const shown = reportsShown();
  const ids = new Set(shown.map((r) => r.id)); for (const id of [...S.reportSel]) if (!ids.has(id)) S.reportSel.delete(id);
  const emps = new Map(allEmployees().map((e) => [e.id, e]));
  const box = $('#viewReports');
  const keep = window.scrollY; const keepBox = box.scrollTop;
  const nSel = S.reportSel.size; const shownUn = shown.filter((r) => !isAcked(r.id)).length;
  const today0 = new Date().setHours(0, 0, 0, 0); const beforeToday = shown.filter((r) => !isAcked(r.id) && r.at < today0).length;
  let body;
  if (!shown.length) body = `<p class="muted pad">${list.length ? '이 필터에 해당하는 보고가 없어요.' : '최근 24시간 동안 완료 보고가 없어요.'}</p>`;
  else if (!S.reportGroup) body = shown.map((r) => reportItemHtml(r, emps.get(r.employeeId))).join('');
  else {
    const groups = new Map(); for (const r of shown) { if (!groups.has(r.employeeId)) groups.set(r.employeeId, []); groups.get(r.employeeId).push(r); }
    body = [...groups].map(([eid, rs]) => {
      const e = emps.get(eid); const gu = rs.filter((r) => !isAcked(r.id)).length; const col = S.reportCollapsed.has(eid);
      return `<section class="rgroup"><header class="rghead"><button type="button" class="rgtoggle" data-rgc="${esc(eid)}" aria-expanded="${!col}"><span class="car">${col ? '▸' : '▾'}</span><span class="dot ${esc(rs[0].model)}"></span><b>${esc(e?.title || rs[0].title || '(제목 없음)')}</b><small>안 봄 ${gu} / ${rs.length}</small></button><button type="button" class="btn ghost small" data-rgall="${esc(eid)}" ${gu ? '' : 'disabled'}>이 직원 모두 봤음</button></header>${col ? '' : `<div class="rgbody">${rs.map((r) => reportItemHtml(r, e)).join('')}</div>`}</section>`;
    }).join('');
  }
  box.innerHTML = `<div class="rhead"><div><h1>완료 보고함</h1><p class="muted">최근 24시간 동안 끝난 작업의 최종 답변이에요. 본문을 열어도 자동으로 「봤음」이 되지 않아요 — 줄의 「안 봄/봤음」 칩을 눌러 바꿔요.</p></div>
    <div class="accept" role="radiogroup" aria-label="보고 접수 방식"><label><input type="radio" name="accept" value="auto" ${S.acceptMode === 'auto' ? 'checked' : ''}> 자동 접수</label><label><input type="radio" name="accept" value="manual" ${S.acceptMode === 'manual' ? 'checked' : ''}> 수동 접수</label>
    <small>${S.acceptMode === 'auto' ? '완료되면 자리에서 보고 동작을 한 번 하고 원래대로 돌아가요. (자동 접수 ≠ 봤음)' : '봤음 처리할 때까지 직원이 자리에서 클립보드를 들고 기다려요.'}</small></div></div>
    <div class="rbar" role="toolbar" aria-label="보고 일괄 처리">
      <label class="rall"><input type="checkbox" data-rselall ${shown.length && nSel === shown.length ? 'checked' : ''} ${shown.length ? '' : 'disabled'}> 전체 선택${nSel ? ` <b>${nSel}</b>` : ''}</label>
      <button type="button" class="btn small" data-rbulk="seen" ${nSel ? '' : 'disabled'}>선택 항목 봤음</button>
      <button type="button" class="btn ghost small" data-rbulk="unseen" ${nSel ? '' : 'disabled'}>선택 항목 안 봄</button>
      <button type="button" class="btn small" data-rbulk="all" ${shownUn ? '' : 'disabled'}>모두 봤음</button>
      <button type="button" class="btn ghost small" data-rbulk="old" ${beforeToday ? '' : 'disabled'} title="오늘 0시 이전에 끝난 안 본 보고">오늘 이전 모두 봤음</button>
      <span class="sp"></span>
      <label class="rgrp"><input type="checkbox" data-rgroup ${S.reportGroup ? 'checked' : ''}> 직원별 묶기</label>
      <div class="seg" role="group" aria-label="보고 필터">${[['all', '전체', list.length], ['unacked', '안 봄', un], ['acked', '봤음', list.length - un]].map(([k, l, n]) => `<button type="button" data-rf="${k}" aria-pressed="${f === k}">${l} <i>${n}</i></button>`).join('')}</div>
      <small class="muted rkeys">j/k·↑↓ 이동 · x 선택 · e 봤음/안 봄 · Enter 열기</small>
    </div>
    <div class="rlist">${body}</div>`;
  const sa = box.querySelector('[data-rselall]'); if (sa) sa.indeterminate = nSel > 0 && nSel < shown.length;
  window.scrollTo(0, keep); box.scrollTop = keepBox;
  const kf = S.reportFocus && box.querySelector(`.ritem[data-id="${CSS.escape(S.reportFocus)}"]`); if (kf) kf.classList.add('kf');
}
export function reportItemHtml(r, e) {
  const ui = S.reportUI.get(r.id) || {}; const ack = isAcked(r.id);
  const c = S.reportCache.get(r.id);
  let body = '';
  if (ui.open) {
    if (!c || c.status === 'loading') body = '<p class="muted">본문을 불러오는 중…</p>';
    else if (c.status === 'err') body = `<p class="errtxt">보고 본문을 읽지 못했어요: ${esc(c.error)}<br><small>${esc(c.hint)}</small></p>`;
    else {
      const mode = ui.mode || 'md';
      body = reportLinesHtml(c.lines) + `<div class="seg small" role="group" aria-label="보기 방식"><button type="button" data-rm="md" data-id="${esc(r.id)}" aria-pressed="${mode === 'md'}">마크다운</button><button type="button" data-rm="raw" data-id="${esc(r.id)}" aria-pressed="${mode === 'raw'}">원문</button></div>` +
        (mode === 'md' ? renderMarkdown(c.md) : `<pre class="md-raw">${esc(c.md)}</pre>`);
    }
  }
  const lk = e ? linkHtml('원래 채팅 열기', e.links?.superset || e.links?.codex) : '';
  return `<article class="ritem ${ack ? 'acked' : 'unseen'}" data-id="${esc(r.id)}"><header><input type="checkbox" class="rsel" data-rsel="${esc(r.id)}" aria-label="이 보고 선택" ${S.reportSel.has(r.id) ? 'checked' : ''}><span class="dot ${esc(r.model)}"></span><h3>${esc(r.title || '(제목 없음)')}</h3>
  ${isLatestReport(r.id) ? `<button type="button" class="rchip ${ack ? 'seen' : 'new'}" data-rtog="${esc(r.id)}" title="${ack ? '눌러서 안 봄으로 되돌리기' : '눌러서 봤음으로 표시'}">${ack ? '봤음' : '안 봄'}</button>` : '<button type="button" class="rchip seen" disabled title="새 보고가 왔거나 세션이 다시 일하거나 떠나서 읽은 것으로 침">봤음</button>'}</header>
  <p class="meta">${esc(MODEL_LABEL[r.model] || r.model)} · ${esc(floorName(r.floorKey))} · ${fmtTime(r.at)} (${rel(r.at)})</p>
  <div class="ract"><button type="button" class="btn ghost" data-ro="${esc(r.id)}" aria-expanded="${!!ui.open}">${ui.open ? '접기' : '본문 열기'}</button>${lk}</div>
  ${ui.open ? `<div class="rbody">${body}</div>` : ''}</article>`;
}
export function reportsKey(ev) {
  if (S.view !== 'reports' || ev.metaKey || ev.ctrlKey || ev.altKey || !$('#guide').hidden || !$('#newDlg').hidden || $('#confirmDlg')) return;
  const tag = document.activeElement?.tagName; if (/^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(tag) && !(tag === 'INPUT' && document.activeElement.type === 'checkbox' && ev.key !== ' ')) { if (tag !== 'INPUT') return; }
  const k = ev.key; if (!['j', 'k', 'ArrowDown', 'ArrowUp', 'x', 'e', 'Enter'].includes(k)) return;
  const rows = [...$('#viewReports').querySelectorAll('.ritem[data-id]')]; if (!rows.length) return;
  let i = rows.findIndex((r) => r.dataset.id === S.reportFocus);
  if (i < 0) i = S.reportFocusIdx != null ? Math.min(S.reportFocusIdx, rows.length - 1) : -1;
  ev.preventDefault();
  if (k === 'j' || k === 'ArrowDown' || k === 'k' || k === 'ArrowUp') i = k === 'j' || k === 'ArrowDown' ? Math.min(i + 1, rows.length - 1) : Math.max(i - 1, 0);
  else if (i < 0) i = 0;
  const id = rows[i].dataset.id; S.reportFocus = id; S.reportFocusIdx = i;
  if (k === 'x') { if (S.reportSel.has(id)) S.reportSel.delete(id); else S.reportSel.add(id); }
  else if (k === 'e') {
    const wasSeen = isAcked(id); const nextRow = rows[i + 1] || rows[i - 1]; if (S.reportFilter !== 'all' && nextRow) { S.reportFocus = nextRow.dataset.id; S.reportFocusIdx = Math.min(i, rows.length - 2); }
    return setSeen([id], !wasSeen, null);
  } else if (k === 'Enter') { const ui = S.reportUI.get(id) || {}; ui.open = !ui.open; S.reportUI.set(id, ui); if (ui.open) fetchReport(id); }
  renderReports(true);
  $('#viewReports').querySelector('.ritem.kf')?.scrollIntoView({ block: 'nearest' });
}
