// lib/stop-after: 「이번 일 끝나고 멈춤」 (결정 카드 K3 ⓐ) — a per-session mark; once the turn that was running ends (Stop/Failed after
// the switch went on) the session is 「멈춤」 and this app sends it nothing until the switch goes off. The session itself is not touched.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempDir, sleep } from './helpers.js';

const home = tempDir('stop'); const DATA = path.join(home, 'data'); let st;
before(async () => { process.env.HOME = home; process.env.AO_DATA_DIR = DATA; st = await import('../lib/stop-after.js'); await st.loaded; });
const emp = (id, state, lastEventType, lastEventAt) => ({ id, state, lastEventType, lastEventAt });

test('일하는 중에 켜면 armed, 그 턴의 Stop 이 오면 stopped', async () => {
  const e = emp('w1', 'working', 'Start', 100);
  assert.equal(st.setStopAfter(e, true), 'armed');
  st.advance([e]); assert.equal(st.stopState('w1'), 'armed');
  st.advance([emp('w1', 'approval', 'PermissionRequest', 150)]); assert.equal(st.stopState('w1'), 'armed');
  st.advance([emp('w1', 'reporting', 'Stop', 200)]); assert.equal(st.stopState('w1'), 'stopped');
  assert.equal(st.isStopped('w1'), true);
});

test('쉬는 중(대기 · 완료 보고)에 켜면 바로 stopped', () => {
  assert.equal(st.setStopAfter(emp('i1', 'idle', 'Stop', 50), true), 'stopped');
  assert.equal(st.setStopAfter(emp('i2', 'reporting', 'Stop', 50), true), 'stopped');
});

test('Failed 도 턴 끝, 끄면 풀림', () => {
  st.setStopAfter(emp('f1', 'working', 'Start', 10), true);
  st.advance([emp('f1', 'unknown', 'Failed', 20)]); assert.equal(st.stopState('f1'), 'stopped');
  assert.equal(st.setStopAfter(emp('f1', 'unknown', 'Failed', 20), false), null);
  assert.equal(st.stopState('f1'), null); assert.equal(st.isStopped('f1'), false);
});

test('켠 뒤 끝난 턴만: 켜기 전 이벤트 시각과 같은 Stop 은 무시', () => {
  st.setStopAfter(emp('s1', 'working', 'Start', 300), true);
  st.advance([emp('s1', 'working', 'Stop', 300)]); assert.equal(st.stopState('s1'), 'armed');
});

test('파일에 남아 다시 읽힘(data 폴더 안)', async () => {
  await sleep(50);
  const j = JSON.parse(fs.readFileSync(path.join(DATA, 'stop-after.json'), 'utf8'));
  assert.equal(typeof j.w1.stoppedAt, 'number'); assert.equal(j.f1, undefined);
});
