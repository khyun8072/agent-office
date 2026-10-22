// Deterministic synthetic data for ?demo=1. Never touches real data. All links are null.
import { REPORT_WINDOW_MS } from './util.js';

const CYCLE = 30000; // demo "reporting" replays every 30s so the sequence can be seen
const MIN = 60000;

const FLOORS = [
  { key: 'demo-proj-a', name: '체험 · 쇼핑 분석', kind: 'project', path: '/demo/shopping-analysis' },
  { key: 'demo-proj-b', name: '체험 · 문서 자동화', kind: 'project', path: '/demo/doc-automation' },
];
// workspaces (= departments): id -> [floor, name, branch]
const WS = {
  'demo-ws-a1': ['demo-proj-a', '체험 개발', 'demo/dev'],
  'demo-ws-a2': ['demo-proj-a', '체험 검수', 'demo/review'],
  'demo-ws-a3': ['demo-proj-a', '체험 실험', 'demo/lab'],
  'demo-ws-b1': ['demo-proj-b', '체험 문서', 'demo/docs'],
  'demo-ws-b2': ['demo-proj-b', '체험 연구', 'demo/research'],
};

// [id, floor, model, title, kind]
const EMP = [
  ['demo-t1', 'demo-proj-a', 'claude', '체험: 상품 키 추출 스크립트 수정', 'working'],
  ['demo-t2', 'demo-proj-a', 'codex', '체험: 검수 화면 버튼 정리', 'working'],
  ['demo-t3', 'demo-proj-a', 'claude', '체험: 삭제 명령 실행 승인 요청', 'approval'],
  ['demo-t4', 'demo-proj-b', 'codex', '체험: 주간 보고서 초안 완료', 'reporting'],
  ['demo-t5', 'demo-proj-b', 'claude', '체험: 응답 대기 중인 세션', 'idle'],
  ['demo-t6', 'demo-proj-a', 'unknown', '체험: 알 수 없는 도구 세션', 'unknown'],
  ['demo-t7', 'demo-proj-a', 'claude', '체험: 오래 조용한 작업 (추정)', 'stale'],
  ['demo-t8', 'demo-proj-a', 'codex', '체험: 실패 이벤트 확인 필요', 'failed'],
  ['demo-t9', 'demo-proj-b', 'claude', '체험: 어제 퇴근한 세션', 'offline'],
  ['demo-t10', 'demo-proj-b', 'claude', '체험: 설계를 고민하는 세션', 'working'],
  ['demo-t11', 'demo-proj-b', 'codex', '체험: 조사를 맡기는 세션', 'working'],
];
// current tool per employee: [tool, target, verb] (null = nothing in flight)
const ACT = {
  'demo-t1': ['Edit', 'lib/extract.js', 'typing'],
  'demo-t2': ['Bash', 'npm test -- --coverage', 'running'],
  'demo-t3': ['Bash', 'rm -rf ./build', 'running'],
  'demo-t7': ['Read', 'README.md', 'reading'],
  'demo-t10': ['', '', 'thinking'],
  'demo-t11': ['Agent', '탐색 subagent', 'delegating'],
};

const EMP_WS = { 'demo-t1': 'demo-ws-a1', 'demo-t2': 'demo-ws-a1', 'demo-t3': 'demo-ws-a2', 'demo-t6': 'demo-ws-a2', 'demo-t7': 'demo-ws-a3', 'demo-t8': 'demo-ws-a3', 'demo-t4': 'demo-ws-b1', 'demo-t5': 'demo-ws-b1', 'demo-t9': 'demo-ws-b1', 'demo-t10': 'demo-ws-b2', 'demo-t11': 'demo-ws-b2' };

const REPORT_ROWS = [ // [terminalId, fixedTs, minutesAgo]
  ['demo-t4', 1700000000001, 0],
  ['demo-t5', 1700000000002, 12],
  ['demo-t1', 1700000000003, 95],
  ['demo-t2', 1700000000004, 300],
];

export const DEMO_MARKDOWN = `# 체험 보고서: 주간 정리

이 문서는 **가상 데이터**입니다. 실제 에이전트 결과가 아닙니다.

## 요약

- 상품 키 추출: 120개 카테고리 중 97개 완료
- 검수 화면: 버튼 3개 정리
- 남은 일: 승인 대기 1건

## 결과 표

| 카테고리 | 완료 | 남음 | 비고 |
|---|---:|---:|---|
| 노트북 | 40 | 2 | 정상 |
| 세탁기 | 31 | 0 | 정상 |
| 디지털TV | 26 | 5 | 재검수 |

> 인용: 확인된 이벤트와 추정 상태는 구분해서 보여줍니다.

1. 첫째 단계
2. 둘째 단계

\`\`\`js
// 코드 블록 예시
function hello(name) {
  return \`안녕, \${name}\`;
}
\`\`\`

## 보안 시험용 (프런트에서 차단되어야 함)

<script>alert('xss-demo')</script>

[위험 링크](javascript:alert(1))

[정상 링크](https://example.com/)

![외부 이미지](https://example.com/tracker.png)
`;

const anchor = (now) => Math.floor(now / MIN) * MIN;

export function buildDemoSnapshot(now, infoStore, deptStore) {
  const a = anchor(now);
  const cycleStart = Math.floor(now / CYCLE) * CYCLE;
  const inReport = now - cycleStart < REPORT_WINDOW_MS;
  const employees = EMP.map(([id, floorKey, model, title, kind], i) => {
    let state = kind; let stale = false; let lastEventType = 'Start'; let lastEventAt = a - (i + 1) * MIN;
    let activityLabel = '작업 중';
    switch (kind) {
      case 'stale': state = 'working'; stale = true; lastEventAt = a - 45 * MIN; activityLabel = '추정: 작업 중 (30분+ 이벤트 없음)'; break;
      case 'approval': lastEventType = 'PermissionRequest'; activityLabel = '승인 대기 (대표 결재)'; break;
      case 'reporting':
        lastEventType = 'Stop'; lastEventAt = cycleStart;
        if (inReport) activityLabel = '완료 보고 중';
        else { state = 'idle'; activityLabel = '응답 대기'; }
        break;
      case 'idle': lastEventType = 'Attached'; activityLabel = '응답 대기'; break;
      case 'unknown': lastEventType = 'Unknown'; activityLabel = '상태 확인 필요'; break;
      case 'failed': state = 'unknown'; lastEventType = 'Failed'; activityLabel = '상태 확인 필요'; break;
      case 'offline': lastEventType = 'Stop'; lastEventAt = a - 20 * 3600000; activityLabel = '퇴근'; break;
      default: break;
    }
    const ta = ACT[id];
    const activity = state === 'offline' ? null
      : state === 'idle' || state === 'reporting' ? { tool: '', target: '', verb: 'waiting', at: lastEventAt }
      : ta ? { tool: ta[0], target: ta[1], verb: ta[2], at: a - 20000 } : null;
    return {
      id, workspaceId: EMP_WS[id], workspaceName: WS[EMP_WS[id]][1], branch: WS[EMP_WS[id]][2], worktreePath: `/demo/${EMP_WS[id]}`,
      floorKey, model, agentId: model === 'unknown' ? 'other' : model, title, state,
      stateSource: stale ? 'inferred' : 'event', stale, lastEventType, lastEventAt, startedAt: a - 3 * 3600000,
      activityLabel, activity, reportSeq: state === 'reporting' ? `${id}:${lastEventAt}` : null,
      links: { superset: null, codex: null },
    };
  });
  const floors = FLOORS.map((f) => {
    const es = employees.filter((e) => e.floorKey === f.key);
    return { ...f, employeeCount: es.length, doing: es.filter((e) => ['working', 'approval', 'reporting'].includes(e.state)).map((e) => e.title), info: infoStore.get(f.key) };
  });
  const waiting = employees.filter((e) => e.state === 'approval').map((e) => ({
    id: `${e.id}:${e.lastEventAt}`, employeeId: e.id, kind: 'approval', since: e.lastEventAt, title: e.title, floorKey: e.floorKey,
  }));
  const reports = REPORT_ROWS.map(([tid, ts, ago]) => {
    const e = employees.find((x) => x.id === tid);
    return { id: `${tid}:${ts}`, employeeId: tid, model: e.model, title: e.title, at: a - ago * MIN, floorKey: e.floorKey };
  });
  // synthetic org: t1 (a1) -> t3 (a2), t2 (a1) -> t7 (a3), t3 (a2) -> t4 (b1); t4 -> t5 (same workspace); t3 has 2 interns
  const parent = { 'demo-t3': 'demo-t1', 'demo-t7': 'demo-t2', 'demo-t4': 'demo-t3', 'demo-t5': 'demo-t4' };
  const lastAt = a - 4 * MIN;
  for (const e of employees) {
    const kids = Object.keys(parent).filter((k) => parent[k] === e.id);
    e.titleSource = 'ai';
    e.org = {
      parentId: parent[e.id] || null, childIds: kids, lastInstructionAt: kids.length ? lastAt : null,
      lastInstructionPreview: kids.length ? '체험: 이 작업을 이어서 진행해줘' : '',
      interns: e.id === 'demo-t11' ? [{ id: 'demo-intern-3', description: '체험: 자료 조사', subagentType: 'Explore', startedAt: a - MIN }] : e.id === 'demo-t3' ? [
        { id: 'demo-intern-1', description: '체험: 코드베이스 탐색', subagentType: 'Explore', startedAt: a - 2 * MIN },
        { id: 'demo-intern-2', description: '체험: 테스트 실행', subagentType: 'general-purpose', startedAt: a - MIN },
      ] : [],
      recentDone: e.id === 'demo-t3' ? 1 : 0,
    };
  }
  const leads = { 'demo-ws-a1': ['demo-t1', 'demo-t2'], 'demo-ws-a2': ['demo-t3'], 'demo-ws-b2': ['demo-t11'] };
  const departments = Object.entries(WS).map(([id, [floorKey, , branch]]) => {
    const info = deptStore.get(id);
    return {
      id, key: id, name: info.name || WS[id][1], nameSource: info.name ? 'custom' : 'workspace', floorKey, branch, worktreePath: `/demo/${id}`,
      memberIds: employees.filter((e) => e.workspaceId === id).map((e) => e.id), memberCount: employees.filter((e) => e.workspaceId === id).length, lastActivityAt: a - MIN, leadIds: leads[id] || [], info,
    };
  });
  const departmentLinks = [
    { from: 'demo-ws-a1', to: 'demo-ws-a2', count: 1, lastAt, lastPreview: '체험: 이 작업을 이어서 진행해줘', fromEmployeeIds: ['demo-t1'], toEmployeeIds: ['demo-t3'] },
    { from: 'demo-ws-a1', to: 'demo-ws-a3', count: 1, lastAt: lastAt - MIN, lastPreview: '체험: 실험을 시작해줘', fromEmployeeIds: ['demo-t2'], toEmployeeIds: ['demo-t7'] },
    { from: 'demo-ws-a2', to: 'demo-ws-b1', count: 1, lastAt: lastAt - 2 * MIN, lastPreview: '체험: 문서에 반영해줘', fromEmployeeIds: ['demo-t3'], toEmployeeIds: ['demo-t4'] },
  ];
  return {
    departments, departmentLinks, orgScan: { firstScanCapBytes: 0, partialFiles: [], filesTracked: 0 },
    observedAt: now, connectedAt: a, observationModelCalls: 0, demo: true,
    source: { hostDb: '(체험 모드 · 가상 데이터)', ok: true, error: null },
    floors, employees, waiting, reports,
  };
}

export function demoReport(id) {
  const row = REPORT_ROWS.find(([t, ts]) => `${t}:${ts}` === id);
  if (!row) return null;
  return { ok: true, markdown: DEMO_MARKDOWN, source: 'transcript', at: anchor(Date.now()) - row[2] * MIN, demo: true };
}

export function demoRecent(id) {
  if (!EMP.some((e) => e[0] === id)) return null;
  const t = anchor(Date.now());
  return [
    { at: t - 9 * MIN, kind: 'user', text: '체험: 이 스크립트를 정리해줘' },
    { at: t - 8 * MIN, kind: 'tool', text: 'Read lib/extract.js' },
    { at: t - 6 * MIN, kind: 'tool', text: 'Edit lib/extract.js' },
    { at: t - 3 * MIN, kind: 'assistant', text: '체험: 정리를 마쳤고 테스트를 실행합니다.' },
    { at: t - 2 * MIN, kind: 'tool', text: 'Bash npm test' },
  ];
}
