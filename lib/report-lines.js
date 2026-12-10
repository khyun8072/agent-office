// The two lines on top of a report — 「무엇이 달라졌나 / 직접 확인하는 법」 — taken only from a set form in the session's last
// answer (결정 카드 K2 ⓐ): a JSON line {"changed", "how_to_see"}, label lines (달라진 것: · 확인하는 법: …), or the
// 「요청 N개 중 N개 완료 — 근거」 line. No form = null: the app does not guess a summary (the report body shows as it is).
const CHANGED = '무엇이 달라졌나|달라진 것|바뀐 것';
const HOW = '직접 확인하는 법|확인하는 법|확인 방법';
const label = (names) => new RegExp(`^\\s*(?:[-*•]\\s+)?(?:\\*\\*)?(?:${names})(?:\\*\\*)?\\s*[:：](?:\\*\\*)?\\s*(.+?)\\s*$`);
const CHANGED_RE = label(CHANGED); const HOW_RE = label(HOW);
const DONE_RE = /^\s*(?:[-*•]\s+)?(?:\*\*)?(요청 \d+개 중 \d+개 완료)(?:\*\*)?\s*(.*?)\s*$/;
const unbold = (t) => t.replace(/\*\*/g, '').trim();

export function reportLines(md) {
  const lines = String(md || '').split('\n');
  let json = null; let changed = ''; let how = ''; let done = '';
  for (const l of lines) {
    const t = l.trim();
    if (t.startsWith('{') && t.endsWith('}')) {
      try { const j = JSON.parse(t); if (j && (typeof j.changed === 'string' || typeof j.how_to_see === 'string')) json = { changed: String(j.changed || '').trim(), how: String(j.how_to_see || '').trim() }; } catch { /* not JSON */ }
      continue;
    }
    let m;
    if ((m = CHANGED_RE.exec(l))) changed = unbold(m[1]);
    else if ((m = HOW_RE.exec(l))) how = unbold(m[1]);
    else if ((m = DONE_RE.exec(l))) done = unbold(`${m[1]} ${m[2]}`);
  }
  const out = { changed: json?.changed || changed || done, how: json?.how || how };
  return out.changed || out.how ? out : null;
}

// one line for 「최근 한 일」: what changed when the report says it, else its first line of text (headings, the 「이해한 요청:」
// line and markdown marks dropped), at most 60 characters
export function reportHeadline(md) {
  const l = reportLines(md);
  let t = l?.changed || '';
  if (!t) {
    for (const raw of String(md || '').split('\n')) {
      const s = raw.trim();
      if (!s || /^(#|```|\||>|---|이해한 요청\s*:)/.test(s)) continue;
      t = s; break;
    }
  }
  t = t.replace(/^[-*•]\s+/, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*\*|`/g, '').replace(/\s+/g, ' ').trim();
  return t.length > 60 ? t.slice(0, 60) : t;
}
