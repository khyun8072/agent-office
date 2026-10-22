// Heuristics on `superset terminals read` text: is the agent's input prompt idle and empty, and did the conversation part change?
// Claude Code: prompt line "❯ " between two ─ rules. Codex: "› " line (placeholder text may follow), no rules.
const PROMPT_RE = /^\s*[❯›>]\s?(.*)$/;
const RULE_RE = /^[\s─━—-]{8,}$/;
const BUSY_RE = /esc to interrupt|ctrl\+c to interrupt|Working \(\d/i;
const lines = (text) => String(text ?? '').split('\n').map((l) => l.replace(/\s+$/, ''));

// -> { promptIdx, promptEmpty, busy, convo: string, rest: text after the prompt glyph } ; promptIdx -1 when no prompt line is on screen
export function analyzeScreen(text, model) {
  const ls = lines(text);
  let promptIdx = -1;
  for (let i = ls.length - 1; i >= 0; i--) { if (PROMPT_RE.test(ls[i]) && !/^\s*\d[.)]/.test(ls[i].replace(PROMPT_RE, '$1'))) { promptIdx = i; break; } }
  const rest = promptIdx >= 0 ? PROMPT_RE.exec(ls[promptIdx])[1].trim() : '';
  // Codex shows a dim placeholder after the glyph, so any text there counts as empty for it
  const promptEmpty = promptIdx >= 0 && (rest === '' || model === 'codex');
  const busy = BUSY_RE.test(ls.join('\n'));
  // conversation part = non-empty, non-rule lines above the input prompt (status footer lines below it carry clocks and are ignored)
  const convo = (promptIdx >= 0 ? ls.slice(0, promptIdx) : ls).filter((l) => l.trim() && !RULE_RE.test(l)).join('\n');
  return { promptIdx, promptEmpty, busy, convo, rest };
}
// cleared = prompt is idle and empty again AND the conversation part differs from before the /clear
export function clearDone(before, now) { return now.promptEmpty && !now.busy && now.convo !== before.convo; }
