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

// ---- is a PermissionRequest still waiting for a person? (the server reads the screen of each such employee every tick)
// host.db keeps saying PermissionRequest until the turn's Stop, also when nobody needs to answer any more: the person already
// answered and the tool runs on, or (bypass-permissions session) Claude Code's own safety check raised a request that was refused
// at once with nobody asked and the session works on. The screen tells them apart:
// a real one shows numbered options (or a picker footer) at the bottom; a refused one shows the busy footer ("esc to interrupt").
// The option rules are the same as public/js/approval.js parseChoices + menuOpen (the browser cannot import lib/).
const OPT_RE = /^\s*[›>❯▶●○◉*↑↓]?\s*(\d{1,2})[.)]\s+\S/;
const AFTER_OPTS_RE = /^\s*[❯›]\s*(?!\d)|^\s*─{8,}/; // an input prompt or a rule after the options = they were part of a reply
const PICKER_FOOT_RE = /\besc to (cancel|go back|exit|close)\b/i;
// -> 'approval' (options or a picker are open) | 'working' (busy footer, no options) | null (cannot tell: keep the event's word)
export function approvalVerdict(text) {
  const L = lines(text); while (L.length && !L[L.length - 1].trim()) L.pop();
  const tail = L.slice(-8).join('\n');
  const o = L.findLastIndex((l) => OPT_RE.test(l));
  const opts = o >= 0 && o >= L.length - 8 && !L.slice(o + 1).some((l) => AFTER_OPTS_RE.test(l))
    && L.slice(Math.max(0, o - 30), o + 1).some((l) => OPT_RE.exec(l)?.[1] === '1');
  if (opts || PICKER_FOOT_RE.test(tail)) return 'approval';
  if (BUSY_RE.test(tail)) return 'working';
  return null;
}
