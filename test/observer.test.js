// lib/observer + org: state from host.db rows and transcripts — 중단됨 (Esc in the transcript), 분리됨 (detached but still running),
// 휴게실 (ended within 24h, only with 「최근 기록 포함」), 결재 대기, and the 24h completion-report list.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { tempDir, makeHostDb, writeTranscript, iso, sleep } from './helpers.js';

const home = tempDir('obs'); const now = Date.now(); let obs;
const id = (n) => `0000000${n}-0000-4000-8000-000000000000`;
before(async () => {
  process.env.HOME = home; process.env.AO_DATA_DIR = path.join(home, 'data');
  const tWork = writeTranscript(home, 'work', [
    { type: 'user', timestamp: iso(now - 60e3), message: { role: 'user', content: '일해 줘' } },
    { type: 'user', timestamp: iso(now - 30e3), message: { role: 'user', content: [{ type: 'text', text: '[Request interrupted by user]' }] } },
  ]);
  const tDet = writeTranscript(home, 'det', [{ type: 'system', subtype: 'turn_duration', timestamp: iso(now - 120e3) }]);
  const tDetBusy = writeTranscript(home, 'detbusy', [{ type: 'assistant', timestamp: iso(now - 5e3), message: { role: 'assistant', content: [{ type: 'text', text: '하는 중' }] } }]);
  const tStop = writeTranscript(home, 'stop', [{ type: 'ai-title', aiTitle: '보고하는 직원' }]);
  makeHostDb(home, [
    { id: id(1), lastAt: now - 90e3, lastType: 'Start', transcript: tWork }, // Esc after the last Start -> 중단됨
    { id: id(2), lastAt: now - 3600e3, lastType: 'Start', endedAt: now - 3000e3, endReason: 'detached', transcript: tDet }, // detached, turn ended -> 대기
    { id: id(3), lastAt: now - 3600e3, lastType: 'Start', endedAt: now - 3000e3, endReason: 'detached', transcript: tDetBusy }, // detached, still writing -> 작업 중
    { id: id(4), lastAt: now - 7200e3, lastType: 'Stop', endedAt: now - 3600e3, endReason: 'exited', status: 'exited' }, // left 1h ago -> 휴게실
    { id: id(5), lastAt: now - 50 * 3600e3, lastType: 'Stop', endedAt: now - 48 * 3600e3, endReason: 'exited', status: 'exited' }, // left 2 days ago
    { id: id(6), lastAt: now - 10e3, lastType: 'PermissionRequest' },
    { id: id(7), lastAt: now - 20e3, lastType: 'Stop', transcript: tStop },
    { id: id(8), lastAt: now - 15e3, lastType: 'Start', agent: 'agy' }, // Antigravity: only ever Start, also in its permission dialog
  ]);
  obs = await import('../lib/observer.js');
  const store = await import('../lib/store.js');
  obs.setInfoStore(store.createProjectsStore({ persist: false }), store.createDepartmentsStore({ persist: false }));
  // the transcript scan and the detached tails are read in the background: poll until they are in
  for (let i = 0; i < 40; i++) {
    await obs.pollDb(); await sleep(50);
    const s = obs.buildSnapshot({ recent: true }); const by = (n) => s.employees.find((e) => e.id === id(n));
    if (by(1)?.interrupted && by(2)?.state !== 'offline' && by(3)?.state !== 'offline' && by(7)?.title === '보고하는 직원') break;
  }
});
const emp = (s, n) => s.employees.find((e) => e.id === id(n));

test('중단됨: 마지막 Start 뒤 transcript 에 Esc 줄이 있으면 작업 중이 아니라 중단됨', () => {
  const e = emp(obs.buildSnapshot(), 1);
  assert.equal(e.state, 'idle'); assert.equal(e.interrupted, true); assert.equal(e.activityLabel, '중단됨 (Esc)');
});

test('분리됨: detached 로 끝났어도 세션이 살아 있으면 transcript 꼬리로 대기 / 작업 중', () => {
  const s = obs.buildSnapshot();
  assert.equal(emp(s, 2).state, 'idle'); assert.equal(emp(s, 2).lastEventType, 'Stop');
  assert.equal(emp(s, 3).state, 'working'); assert.equal(emp(s, 3).lastEventType, 'Start');
});

test('휴게실: 24시간 안에 퇴근한 직원은 「최근 기록 포함」일 때만, 그보다 오래면 안 보임', () => {
  assert.equal(emp(obs.buildSnapshot({ recent: false }), 4), undefined);
  assert.equal(emp(obs.buildSnapshot({ recent: true }), 4).state, 'offline');
  assert.equal(emp(obs.buildSnapshot({ recent: true }), 5), undefined);
});

test('결재 대기와 완료 보고: PermissionRequest 는 waiting 에, Stop 은 보고 목록에(퇴근한 직원 것은 안 넣음)', () => {
  const s = obs.buildSnapshot();
  assert.equal(emp(s, 6).state, 'approval');
  assert.deepEqual(s.waiting.map((w) => w.employeeId), [id(6)]);
  const r = s.reports.find((x) => x.employeeId === id(7));
  assert.equal(r.id, `${id(7)}:${now - 20e3}`); assert.equal(r.title, '보고하는 직원');
  assert.equal(s.reports.some((x) => x.employeeId === id(4)), false);
});

test('거짓 결재: 같은 이벤트에 화면이 working 이면 작업 중(stateSource screen) · waiting 에서 빠짐, 다른 이벤트 · null 이면 결재 그대로', () => {
  const at = now - 10e3;
  assert.deepEqual(obs.approvalTargets().map((t) => t.id), [id(6), id(8)]);
  obs.noteApprovalScreen(id(6), at, 'working');
  let s = obs.buildSnapshot();
  assert.equal(emp(s, 6).state, 'working'); assert.equal(emp(s, 6).stateSource, 'screen'); assert.deepEqual(s.waiting, []);
  obs.noteApprovalScreen(id(6), at - 1, 'working'); // the verdict of an older event
  assert.equal(emp(obs.buildSnapshot(), 6).state, 'approval');
  obs.noteApprovalScreen(id(6), at, null);
  s = obs.buildSnapshot(); assert.equal(emp(s, 6).state, 'approval'); assert.deepEqual(s.waiting.map((w) => w.employeeId), [id(6)]);
  obs.noteApprovalScreen(id(6), at, 'approval');
  assert.equal(emp(obs.buildSnapshot(), 6).state, 'approval');
});

test('Antigravity 결재: 일하는(Start) agy 화면도 읽어 번호 결재 창이면 결재 대기(waiting) · 일하는 화면 · 못 읽음 · 옛 이벤트면 작업 중', () => {
  const at = now - 15e3;
  assert.ok(obs.approvalTargets().some((t) => t.id === id(8) && t.at === at));
  assert.equal(emp(obs.buildSnapshot(), 8).state, 'working');
  obs.noteApprovalScreen(id(8), at, 'approval');
  let s = obs.buildSnapshot();
  assert.equal(emp(s, 8).state, 'approval'); assert.equal(emp(s, 8).stateSource, 'screen');
  assert.ok(s.waiting.some((w) => w.employeeId === id(8)));
  obs.noteApprovalScreen(id(8), at, 'working');
  s = obs.buildSnapshot(); assert.equal(emp(s, 8).state, 'working'); assert.equal(s.waiting.some((w) => w.employeeId === id(8)), false);
  obs.noteApprovalScreen(id(8), at, null);
  assert.equal(emp(obs.buildSnapshot(), 8).state, 'working');
  obs.noteApprovalScreen(id(8), at - 1, 'approval'); // the verdict of an older Start
  assert.equal(emp(obs.buildSnapshot(), 8).state, 'working');
});
