import { empById, openDetail } from './chat.js';
import { $, MODEL_LABEL, S, api, askConfirm, floorName, lsGet, lsSet, post, toast, visibleEmployees } from './common.js';
import { isEnterSend, uploadFiles } from './composer.js';
import { depts, office, renderAll, setView } from './main.js';
import { esc } from './md.js';
import { BEEP_KEY, beep, saveNotifyPref, toggleNotify } from './notify.js';

// ================= 새 일 시키기 =================
export const NEW_MAX = 8000;
export const nd = {};
export const newAgent = () => $('input[name=newAgent]:checked', $('#newForm'))?.value || 'claude';
// model / effort pickers: choices come from the server (lib/agent-options.js = what Paradev accepts); the last pick per agent is remembered
export let AGENT_OPTS = null;
// fetched on every open: the account list follows config dirs added since the page loaded
export async function loadAgentOpts() { try { const b = await (await fetch(api('/api/agent-options'))).json(); if (b.ok) AGENT_OPTS = b.options; } catch { /* pickers stay on default */ } }
export function renderModelPick(keep) {
  const o = AGENT_OPTS?.[newAgent()]; const ms = $('#newModel'); const ef = $('#newEffort');
  if (!o) { ms.innerHTML = '<option value="">기본값</option>'; ef.innerHTML = '<option value="">기본값</option>'; ms.disabled = ef.disabled = true; renderAccountPick(); return; }
  const m0 = keep ? ms.value : lsGet(`ao.model.${newAgent()}`);
  ms.innerHTML = o.models.map(([id, l]) => `<option value="${esc(id)}">${esc(l)}</option>`).join(''); ms.disabled = false;
  ms.value = o.models.some(([id]) => id === m0) ? m0 : '';
  const list = o.effortsByModel[ms.value] || []; const e0 = keep ? ef.value : lsGet(`ao.effort.${newAgent()}`);
  ef.innerHTML = '<option value="">기본값</option>' + list.map((e) => `<option value="${e}">${e}</option>`).join('');
  ef.value = list.includes(e0) ? e0 : ''; ef.disabled = !list.length;
  ef.title = list.length ? '' : (o.effortNeedsModel ? '모델을 고르면 effort 도 고를 수 있어요' : '');
  if (!keep) renderAccountPick();
}
// account picker: the config dirs the server found signed in (default first); shown only when there is a choice
export function renderAccountPick() {
  const acc = AGENT_OPTS?.[newAgent()]?.accounts || []; const sel = $('#newAccount');
  // weekly use per account from the usage panel's data (same account split as the server's /api/usage)
  const wk = (dir) => { const w = S.usage?.claude?.accounts?.find((x) => x.dir === dir)?.week; return newAgent() === 'claude' && w && !(w.resetsAt && w.resetsAt < Date.now()) ? ` — 주간 ${w.pct}%` : ''; };
  sel.innerHTML = acc.map((a) => `<option value="${esc(a.dir)}" data-name="${esc(a.label.replace(/^기본값 \((.+)\)$/, '$1'))}">${esc(a.label + wk(a.dir))}</option>`).join('');
  const a0 = lsGet(`ao.account.${newAgent()}`);
  sel.value = acc.some((a) => a.dir === a0) ? a0 : '';
  $('#newAccountFld').hidden = acc.length < 2; sel.disabled = acc.length < 2;
}
export function newWsLabel(d) { return d.name + (d.branch ? ` · ${d.branch}` : ''); }
export function openNew(preset) {
  if (S.demo) return;
  if (preset && typeof preset !== 'object') preset = null;
  const list = depts().slice().sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  if (!list.length) { toast('부서(워크스페이스) 정보를 아직 받지 못했어요'); return; }
  const sel = (S.selectedId && empById(S.selectedId)) || null;
  const def = preset?.ws && list.some((d) => d.id === preset.ws) ? preset.ws : sel && list.some((d) => d.id === sel.workspaceId) ? sel.workspaceId : list[0].id;
  nd.from = document.activeElement;
  // grouped by floor (project) so NER's workspaces are not mixed with the personal ones
  const groups = new Map(); for (const d of list) { const k = floorName(d.floorKey) || '기타'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(d); }
  nd.ws.innerHTML = [...groups].map(([g, ds]) => `<optgroup label="${esc(g)}">${ds.map((d) => `<option value="${esc(d.id)}"${d.id === def ? ' selected' : ''}>${esc(newWsLabel(d))} (${d.memberCount || 0}명)</option>`).join('')}</optgroup>`).join('');
  $(`input[name=newAgent][value=${['codex', 'agy', 'opencode'].includes(preset?.agent) ? preset.agent : 'claude'}]`).checked = true;
  loadAgentOpts().then(() => { renderModelPick(false); renderNew(); });
  nd.prompt.value = ''; nd.err.textContent = ''; nd.busy = false; nd.submit.disabled = false;
  renderNew(); $('#newDlg').hidden = false; nd.prompt.focus();
}
export function closeNew() { $('#newDlg').hidden = true; (nd.from && document.contains(nd.from) ? nd.from : $('#newBtn')).focus?.(); }
export function renderNew() {
  const len = nd.prompt.value.length; $('#newCount').textContent = `${len} / ${NEW_MAX}`;
  const name = nd.ws.selectedOptions[0]?.textContent.replace(/ \(\d+명\)$/, '').split(' · ')[0] || '';
  const ml = $('#newModel').selectedOptions[0]?.textContent || '기본값'; const ev = $('#newEffort').value;
  const ac = $('#newAccountFld').hidden ? '' : $('#newAccount').selectedOptions[0]?.dataset.name || '';
  $('#newWill').textContent = `${name} 워크스페이스에 새 ${MODEL_LABEL[newAgent()] || newAgent()} 세션(${ac ? `${ac} · ` : ''}${ml}${ev ? ` · effort ${ev}` : ''})을 만들고 이 지시로 시작해요`;
}
export async function submitNew() {
  if (nd.busy) return;
  const prompt = nd.prompt.value;
  if (!prompt.trim()) { nd.err.textContent = '지시문을 적어야 시작돼요'; nd.prompt.focus(); return; }
  if (prompt.length > NEW_MAX) { nd.err.textContent = `지시문이 너무 길어요 (최대 ${NEW_MAX}자)`; return; }
  nd.busy = true; nd.submit.disabled = true; nd.submit.textContent = '만드는 중…'; nd.err.textContent = '';
  try {
    const model = $('#newModel').value; const effort = $('#newEffort').value; const account = $('#newAccount').disabled ? '' : $('#newAccount').value;
    const r = await post('/api/create', { workspaceId: nd.ws.value, agent: newAgent(), model, effort, account, prompt });
    lsSet(`ao.model.${newAgent()}`, model); lsSet(`ao.effort.${newAgent()}`, effort); lsSet(`ao.account.${newAgent()}`, account);
    S.newWait = { id: r.terminalId, until: Date.now() + 30000 };
    closeNew(); toast('새 세션을 만들었어요 — 곧 사무실에 출근해요');
    setTimeout(() => { if (S.newWait?.id === r.terminalId && Date.now() >= S.newWait.until) { S.newWait = null; toast('새 직원이 아직 보이지 않아요 — 잠시 뒤 지도를 확인하세요'); } }, 30100);
    checkNewArrival();
  } catch (err) { nd.err.textContent = `만들지 못했어요: ${err.message}`; }
  nd.busy = false; nd.submit.disabled = false; nd.submit.textContent = '만들기';
}
// an employee hidden by the floor · model · search filters: clear them so the office shows that desk
export function showInOffice(id) {
  if (visibleEmployees().some((x) => x.id === id)) return;
  S.floor = null; S.q = ''; $('#q').value = '';
  S.models.claude = S.models.codex = S.models.agy = S.models.opencode = true;
  $('#fClaude').checked = $('#fCodex').checked = $('#fAgy').checked = $('#fOc').checked = true;
  renderAll(false);
}
export function checkNewArrival() {
  const w = S.newWait; if (!w) return;
  if (Date.now() > w.until) { S.newWait = null; return; }
  const e = empById(w.id); if (!e) return;
  S.newWait = null;
  if (S.view !== 'office') setView('office');
  showInOffice(e.id);
  openDetail(e.id);
  toast(`${e.title || e.workspaceName} 가 출근했어요`);
}
export function initNew() {
  Object.assign(nd, { ws: $('#newWs'), prompt: $('#newPrompt'), err: $('#newErr'), submit: $('#newSubmit'), busy: false });
  $('#newBtn').addEventListener('click', () => openNew());
  $('#newClose').addEventListener('click', closeNew); $('#newCancel').addEventListener('click', closeNew);
  $('#newDlg').addEventListener('mousedown', (e) => { if (e.target.id === 'newDlg') closeNew(); });
  $('#newForm').addEventListener('input', renderNew); $('#newForm').addEventListener('change', (e) => { if (e.target.name === 'newAgent') renderModelPick(false); else if (e.target.id === 'newModel') renderModelPick(true); renderNew(); });
  $('#newForm').addEventListener('submit', (e) => { e.preventDefault(); submitNew(); });
  $('#newAttach').addEventListener('click', () => $('#newFile').click());
  $('#newFile').addEventListener('change', () => { const l = [...$('#newFile').files]; $('#newFile').value = ''; if (l.length) uploadFiles(nd.prompt, nd.err, l); });
  nd.prompt.addEventListener('paste', (ev) => { const l = [...(ev.clipboardData?.files || [])]; if (!l.length) return; ev.preventDefault(); uploadFiles(nd.prompt, nd.err, l); });
  nd.prompt.addEventListener('keydown', (ev) => { if ((ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey) && !ev.isComposing) || isEnterSend(ev)) { ev.preventDefault(); if (nd.prompt.value.trim()) submitNew(); } });
  $('#notifyBtn').addEventListener('click', toggleNotify);
  $('#beepToggle').addEventListener('change', (e) => { S.notify.beep = e.target.checked; saveNotifyPref(BEEP_KEY, S.notify.beep); if (S.notify.beep) beep(); });
}
// ---- 부서 지우기: show what would be lost (server reads git status read-only), refuse while sessions still run
export async function deleteDept(id) {
  if (!id || S.demo) return;
  let c; try { const r = await fetch(api('/api/workspaces/check', { id })); const b = await r.json(); if (!b.ok) throw new Error(b.error); c = b.check; }
  catch (err) { toast(`부서 정보를 읽지 못했어요: ${err.message}`); return; }
  if (c.active.length) { await askConfirm({ title: '부서 지우기', lines: [`<b>${esc(c.name)}</b>`, `아직 일하는 세션이 ${c.active.length}개 있어요: ${esc(c.active.slice(0, 3).join(', '))}${c.active.length > 3 ? ' 외' : ''}`, '세션을 먼저 닫은 뒤 지울 수 있어요.'], ok: '확인' }); return; }
  const risks = [];
  if (c.changes?.length) risks.push(`커밋 안 된 파일 ${c.changes.length}개: ${c.changes.slice(0, 4).join(', ')}${c.changes.length > 4 ? ' …' : ''}`);
  if (c.branch && c.path && !c.upstream && c.floorKey !== 'personal') risks.push(`브랜치 ${c.branch} 는 원격 저장소에 올라간 적이 없어요`);
  if (c.unpushed) risks.push(`원격에 안 올린 커밋 ${c.unpushed}개`);
  const ok = await askConfirm({ title: '부서 지우기',
      lines: [`<b>${esc(c.name)}</b>${c.branch ? ` <code>${esc(c.branch)}</code>` : ''}`, `<small>${esc(c.path)}</small>`, 'Superset 에서 이 워크스페이스를 지워요. 작업 폴더도 함께 지워질 수 있어요.',
        ...risks.map((x) => `⚠ ${esc(x)}`)],
      warn: risks.length ? '위 내용이 사라질 수 있어요. 필요하면 먼저 옮기거나 커밋하세요.' : '', ok: '지우기', danger: true });
  if (!ok) return;
  try { await post('/api/workspaces/delete', { id }); toast(`부서 「${c.name}」를 지웠어요`); }
  catch (err) { toast(`지우지 못했어요: ${err.message}`); }
}
// ---- 새 부서 (= a new Superset workspace)
export const DD = {};
export function openDeptNew(floorKey) {
  if (S.demo) return;
  const fl = (S.data?.floors || []).filter((f) => f.kind === 'project' || f.key === 'personal');
  if (!fl.some((f) => f.key === 'personal')) fl.push({ key: 'personal', name: '개인 작업', kind: 'personal' });
  DD.floor.innerHTML = fl.map((f) => `<option value="${esc(f.key)}"${f.key === floorKey ? ' selected' : ''}>${esc(f.name)}${f.kind === 'personal' ? ' (프로젝트 없는 폴더)' : ''}</option>`).join('');
  DD.name.value = ''; DD.branch.value = ''; DD.branchTouched = false; DD.err.textContent = ''; syncDeptForm();
  $('#newDlg').hidden = true; DD.dlg.hidden = false; DD.name.focus();
}
export function syncDeptForm() {
  const personal = DD.floor.value === 'personal'; DD.proj.hidden = personal;
  const fl = (S.data?.floors || []).find((f) => f.key === DD.floor.value);
  DD.note.textContent = personal ? `~/.superset/sessions/ 아래에 새 폴더가 생겨요.` : `${fl?.name || ''} 저장소(${fl?.path || ''})에 브랜치를 만들어 부서로 써요.`;
}
export async function submitDept(e) {
  e.preventDefault(); if (DD.busy) return;
  const body = { floorKey: DD.floor.value, name: DD.name.value.trim(), branch: DD.branch.value.trim(), checkout: $('input[name=deptCheckout]:checked')?.value };
  if (!body.name) { DD.err.textContent = '부서 이름을 적어 주세요'; DD.name.focus(); return; }
  if (body.floorKey !== 'personal' && !body.branch) { DD.err.textContent = '브랜치 이름을 적어 주세요'; DD.branch.focus(); return; }
  DD.busy = true; DD.submit.disabled = true; DD.err.textContent = '만드는 중…';
  try {
    const b = await post('/api/workspaces/create', body); const id = b.workspace.id;
    DD.dlg.hidden = true; toast(`새 부서 「${b.workspace.name}」를 만들었어요`);
    if ($('#deptThen').checked) { for (let i = 0; i < 20 && !depts().some((d) => d.id === id); i++) await new Promise((r) => setTimeout(r, 300)); openNew({ ws: id }); }
  } catch (err) { DD.err.textContent = `만들지 못했어요: ${err.message}`; }
  DD.busy = false; DD.submit.disabled = false;
}
export function wireDept() {
  Object.assign(DD, { dlg: $('#deptDlg'), floor: $('#deptFloor'), name: $('#deptName'), branch: $('#deptBranch'), proj: $('#deptProj'), note: $('#deptNote'), err: $('#deptErr'), submit: $('#deptSubmit') });
  DD.floor.addEventListener('change', syncDeptForm);
  // branch follows the name until typed by hand (Korean names give no usable slug, so it then stays empty)
  DD.name.addEventListener('input', () => { if (!DD.branchTouched) DD.branch.value = DD.name.value.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60); });
  DD.branch.addEventListener('input', () => { DD.branchTouched = true; });
  $('#deptForm').addEventListener('submit', submitDept);
  for (const id of ['#deptClose', '#deptCancel']) $(id).addEventListener('click', () => { DD.dlg.hidden = true; });
  DD.dlg.addEventListener('mousedown', (e) => { if (e.target === DD.dlg) DD.dlg.hidden = true; });
  DD.dlg.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); DD.dlg.hidden = true; } });
  $('#deptNewBtn').addEventListener('click', () => openDeptNew(S.floor || ''));
  $('#newDeptLink').addEventListener('click', () => openDeptNew(depts().find((d) => d.id === $('#newWs').value)?.floorKey || ''));
}
