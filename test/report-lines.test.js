// lib/report-lines: the two lines on top of a report — 「무엇이 달라졌나 / 직접 확인하는 법」 — only from a set form (결정 카드 K2 ⓐ).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reportLines, reportHeadline } from '../lib/report-lines.js';

test('라벨 줄: 달라진 것 · 확인하는 법 (굵게 · 목록 · 전각 콜론도)', () => {
  assert.deepEqual(reportLines('끝났습니다.\n\n**달라진 것:** 결정 카드에 가정 묶음이 생겼다\n- 확인하는 법: 결정 화면 맨 아래를 본다'),
    { changed: '결정 카드에 가정 묶음이 생겼다', how: '결정 화면 맨 아래를 본다' });
  assert.deepEqual(reportLines('무엇이 달라졌나： 버튼 색\n직접 확인하는 법 — 없음'), { changed: '버튼 색', how: '' });
  assert.deepEqual(reportLines('**바뀐 것**: 로그 7일\n**확인 방법**: `ls logs`'), { changed: '로그 7일', how: '`ls logs`' });
});

test('JSON 한 줄 {changed, how_to_see}: 라벨보다 먼저', () => {
  const md = '달라진 것: 옛 줄\n\n{"changed": "새 줄", "how_to_see": "앱에서 본다"}';
  assert.deepEqual(reportLines(md), { changed: '새 줄', how: '앱에서 본다' });
  assert.deepEqual(reportLines('```json\n{"changed":"a"}\n```'), { changed: 'a', how: '' });
});

test('「요청 N개 중 N개 완료 — 근거」 줄은 달라진 것으로', () => {
  assert.deepEqual(reportLines('작업 끝.\n\n요청 3개 중 3개 완료 — pytest 81 통과'), { changed: '요청 3개 중 3개 완료 — pytest 81 통과', how: '' });
  assert.deepEqual(reportLines('**요청 2개 중 1개 완료** — 하나는 막힘\n확인하는 법: 화면'), { changed: '요청 2개 중 1개 완료 — 하나는 막힘', how: '화면' });
});

test('꼴이 없으면 null (짐작으로 채우지 않음)', () => {
  assert.equal(reportLines('수정했습니다. 결과는 좋습니다.\n\n- 파일 3개'), null);
  assert.equal(reportLines(''), null);
  assert.equal(reportLines('확인했습니다: 문제 없음'), null); // 「확인」 alone is not the label
  assert.equal(reportLines('{"other": 1}'), null);
});

test('여러 번 나오면 마지막 것', () => {
  assert.deepEqual(reportLines('달라진 것: 하나\n…\n달라진 것: 둘'), { changed: '둘', how: '' });
});

test('제목 한 줄(최근 한 일): 달라진 것, 없으면 첫 글 줄(머리 · 꾸밈 벗김 · 60자)', () => {
  assert.equal(reportHeadline('## 끝\n\n달라진 것: 가정 묶음'), '가정 묶음');
  assert.equal(reportHeadline('## 결과\n\n**결재 상자**를 고쳤습니다. 이제 `Esc` 가 됩니다.'), '결재 상자를 고쳤습니다. 이제 Esc 가 됩니다.');
  assert.equal(reportHeadline('이해한 요청: 무엇\n\n고쳤습니다'), '고쳤습니다');
  assert.equal(reportHeadline('가'.repeat(80)).length, 60);
  assert.equal(reportHeadline(''), '');
});
