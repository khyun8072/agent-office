// Read-only transcript tail parsing (Claude Code + Codex). Reads at most the last 2MB (24MB for the chat view).
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { HOME, clip } from './util.js';
import { openCodeChat, openCodeReport } from './opencode.js';

const MAX_TAIL = 2 * 1024 * 1024, CHAT_TAIL = 24 * 1024 * 1024; // chat may look further back: screenshots fill 2MB in one turn
const SLACK_MS = 5000;
const cache = new Map(); // path|mtime|size -> parsed
const CACHE_MAX = 12;

// async: this runs for every transcript each second (org scan), so a slow or blocked file must not stop the server
let homeReal = null;
export async function resolveSafe(p) {
  if (!p || typeof p !== 'string') throw new Error('transcript 경로 없음');
  let real;
  try { real = await fsp.realpath(p); } catch { throw new Error('transcript 파일을 찾을 수 없음'); }
  homeReal = homeReal || await fsp.realpath(HOME);
  if (!real.startsWith(homeReal + path.sep)) throw new Error('홈 폴더 밖 경로는 읽지 않음');
  if (!real.endsWith('.jsonl')) throw new Error('jsonl 이 아닌 파일은 읽지 않음');
  const st = await fsp.stat(real);
  if (!st.isFile()) throw new Error('일반 파일이 아님');
  return { real, st };
}

async function readTail(p, max = MAX_TAIL) {
  const { real, st } = await resolveSafe(p);
  const key = `${real}|${st.mtimeMs}|${st.size}|${max}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const len = Math.min(st.size, max);
  const offset = st.size - len;
  const fh = await fsp.open(real, 'r');
  let buf;
  try {
    buf = Buffer.alloc(len);
    await fh.read(buf, 0, len, offset);
  } finally { await fh.close(); }
  let text = buf.toString('utf8');
  if (offset > 0) { const i = text.indexOf('\n'); text = i >= 0 ? text.slice(i + 1) : ''; } // skip partial first line
  const objs = [];
  for (const line of text.split('\n')) {
    if (!line) continue;
    try { objs.push(JSON.parse(line)); } catch { /* partial/garbled line */ }
  }
  const res = { objs, truncated: offset > 0 };
  cache.set(key, res);
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
  return res;
}

const tsOf = (o) => { const t = Date.parse(o?.timestamp); return Number.isNaN(t) ? null : t; };
const withinLimit = (o, lim) => { const t = tsOf(o); return t === null || t <= lim; };

// ---------- Claude ----------
function claudeLines(objs, lim) {
  return objs.filter((o) => (o.type === 'user' || o.type === 'assistant') && !o.isSidechain && !o.isMeta && o.message && withinLimit(o, lim));
}
function blocks(o) {
  const c = o.message?.content;
  if (typeof c === 'string') return [{ type: 'text', text: c }];
  return Array.isArray(c) ? c : [];
}
function isSystemNoise(t) {
  return /^\s*<(system-reminder|environment_context|user_instructions|permissions|turn_aborted|local-command|command-name|command-message|task-notification)/.test(t);
}

function claudeReport(objs, at) {
  const L = claudeLines(objs, at + SLACK_MS);
  let i = L.length - 1;
  const hasText = (o) => o.type === 'assistant' && blocks(o).some((b) => b.type === 'text' && b.text && b.text.trim());
  while (i >= 0 && !hasText(L[i])) {
    if (L[i].type === 'user') return null; // turn ended with no assistant text
    i--;
  }
  if (i < 0) return null;
  const parts = [];
  const lastAt = tsOf(L[i]);
  for (; i >= 0 && L[i].type === 'assistant'; i--) {
    const t = blocks(L[i]).filter((b) => b.type === 'text' && b.text && b.text.trim()).map((b) => b.text.trim()).join('\n\n');
    if (t) parts.unshift(t);
  }
  return parts.length ? { markdown: parts.join('\n\n'), at: lastAt } : null;
}

function claudeRecent(objs) {
  const out = [];
  for (const o of claudeLines(objs, Infinity)) {
    const at = tsOf(o);
    for (const b of blocks(o)) {
      if (o.type === 'user' && b.type === 'text' && b.text && !isSystemNoise(b.text)) out.push({ at, kind: 'user', text: clip(b.text.trim(), 300) });
      else if (o.type === 'assistant' && b.type === 'text' && b.text?.trim()) out.push({ at, kind: 'assistant', text: clip(b.text.trim(), 300) });
      else if (o.type === 'assistant' && b.type === 'tool_use') {
        const i = b.input || {};
        const s = i.file_path || i.command || i.pattern || i.description || i.url || i.query || i.path || '';
        out.push({ at, kind: 'tool', text: clip(`${b.name} ${typeof s === 'string' ? s : ''}`.trim(), 300) });
      }
    }
  }
  return out.slice(-12);
}

// ---------- Codex ----------
function codexText(content) {
  if (!Array.isArray(content)) return '';
  return content.map((c) => c?.text || '').filter(Boolean).join('\n').trim();
}
function codexReport(objs, at) {
  const lim = at + SLACK_MS;
  const L = objs.filter((o) => withinLimit(o, lim));
  for (let i = L.length - 1; i >= 0; i--) {
    const p = L[i].payload;
    if (L[i].type === 'event_msg' && p?.type === 'task_complete') {
      if (p.last_agent_message && String(p.last_agent_message).trim()) return { markdown: String(p.last_agent_message).trim(), at: tsOf(L[i]) };
      break; // empty completion: fall back to last assistant message before it
    }
  }
  for (let i = L.length - 1; i >= 0; i--) {
    const p = L[i].payload;
    if (L[i].type === 'response_item' && p?.type === 'message' && p.role === 'assistant') {
      const t = codexText(p.content);
      if (t) return { markdown: t, at: tsOf(L[i]) };
    }
  }
  return null;
}
function codexRecent(objs) {
  const out = [];
  for (const o of objs) {
    if (o.type !== 'response_item') continue;
    const p = o.payload || {};
    const at = tsOf(o);
    if (p.type === 'message' && (p.role === 'user' || p.role === 'assistant')) {
      const t = codexText(p.content);
      if (t && !isSystemNoise(t)) out.push({ at, kind: p.role, text: clip(t, 300) });
    } else if (p.type === 'function_call' || p.type === 'custom_tool_call') {
      let s = '';
      try { const a = JSON.parse(p.arguments || p.input || '{}'); s = a.cmd || a.command || a.path || ''; if (Array.isArray(s)) s = s.join(' '); } catch { s = ''; }
      out.push({ at, kind: 'tool', text: clip(`${p.name || 'tool'} ${s}`.trim(), 300) });
    }
  }
  return out.slice(-12);
}

const isCodex = (agentId) => agentId === 'codex';

// ---------- Antigravity (agy) ----------
// brain/<id>/.system_generated/logs/transcript_full.jsonl: one step per line. USER_INPUT (content wrapped in <USER_REQUEST>),
// PLANNER_RESPONSE (content = the text shown to the user; tool_calls when it is a step before tools), GENERIC (tool output).
const agyAt = (o) => { const t = Date.parse(o?.created_at); return Number.isNaN(t) ? null : t; };
function agyMessages(objs) {
  const out = [];
  for (const o of objs) {
    const text = typeof o.content === 'string' ? o.content.trim() : '';
    if (o.type === 'USER_INPUT' && text) out.push({ role: 'user', at: agyAt(o), text: ((/<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/.exec(text) || [])[1] ?? text).trim() }); // drop what Antigravity appends after the request (ADDITIONAL_METADATA, USER_SETTINGS_CHANGE)
    else if (o.type === 'PLANNER_RESPONSE' && text) out.push({ role: 'assistant', at: agyAt(o), text, mid: Array.isArray(o.tool_calls) && o.tool_calls.length > 0 });
  }
  return out;
}
function agyReport(objs, at) {
  const m = agyMessages(objs.filter((o) => { const t = agyAt(o); return t === null || t <= at + SLACK_MS; })).filter((x) => x.role === 'assistant');
  const last = m[m.length - 1]; return last ? { markdown: last.text, at: last.at } : null;
}

export async function readReport({ agentId, sessionId, transcriptPath, at }) {
  if (agentId === 'opencode') return openCodeReport(sessionId, at);
  const { objs, truncated } = await readTail(transcriptPath);
  const r = agentId === 'agy' ? agyReport(objs, at) : isCodex(agentId) ? codexReport(objs, at) : claudeReport(objs, at);
  if (!r) throw new Error(truncated ? '최근 2MB 안에서 해당 턴의 최종 답변을 찾지 못함' : '해당 턴의 최종 답변을 찾지 못함');
  return r;
}

export async function readRecent({ agentId, sessionId, transcriptPath }) {
  if (agentId === 'opencode') return openCodeChat(sessionId).messages.slice(-12)
    .map(({ role, at, text }) => ({ kind: role, at, text: clip(text, 300) }));
  const { objs } = await readTail(transcriptPath);
  return isCodex(agentId) ? codexRecent(objs) : claudeRecent(objs);
}

// ---------- chat (user prompts + final assistant text per turn; no tools / thinking) ----------
const isNoisePrompt = (t) => isSystemNoise(t) || /^\s*#\s*AGENTS\.md instructions/.test(t) || /^\s*<INSTRUCTIONS>/.test(t);
// Claude Code logs pasted text (which is how this app's sends arrive) wrapped in <pasted_content id="…"> tags
const unwrapPaste = (t) => t.replace(/<\/?pasted_content(?:\s[^>]*)?>\n?/g, '')
  // an image path in the prompt is logged as an attachment: "[Image #2]text" + a separate "[Image: source: <path>]" line
  .replace(/\[Image #\d+\]/g, '🖼 ').replace(/^\s*\[Image: source: ([^\]]+)\]\s*$/gm, '🖼 $1').trim();
// a message another session sent can also arrive as a plain or queued user line: show it as that session's message
const CROSS_RE = /<cross-session-message[^>]*?from-name="([^"]*)"[^>]*>([\s\S]*?)(?:<\/cross-session-message>|$)/;
function peerOr(m) { const x = CROSS_RE.exec(m.text); return x && x[2].trim() ? { role: 'peer', from: x[1], at: m.at, text: x[2].trim() } : m; }
// Claude Code shell mode: a prompt starting with "!" runs in the shell and is logged as a <bash-input> user line, then a user line
// with <bash-stdout>…</bash-stdout><bash-stderr>…</bash-stderr>. Shown as the user's 「!명령」 with that output on it.
const BASH_IN_RE = /^<bash-input>([\s\S]*?)<\/bash-input>$/;
const BASH_OUT_RE = /^<bash-stdout>([\s\S]*?)<\/bash-stdout>\s*(?:<bash-stderr>([\s\S]*?)<\/bash-stderr>)?$/;
function claudeMessages(objs) {
  const out = [];
  for (const o of claudeLines(objs, Infinity)) {
    const at = tsOf(o);
    const text = blocks(o).filter((b) => b.type === 'text' && b.text && b.text.trim()).map((b) => b.text.trim()).join('\n\n');
    if (!text) continue;
    const bin = o.type === 'user' && BASH_IN_RE.exec(text); const bout = o.type === 'user' && !bin && BASH_OUT_RE.exec(text);
    if (bin) out.push({ role: 'user', at, text: `!${bin[1]}`, shell: { cmd: bin[1], stdout: '', stderr: '' } });
    else if (bout) { // the output belongs to the shell command right before it
      const last = out[out.length - 1]; const res = { stdout: bout[1].trimEnd(), stderr: (bout[2] || '').trimEnd() };
      if (last?.shell && !last.shell.done) Object.assign(last.shell, res, { done: true });
      else out.push({ role: 'user', at, text: '!', shell: { cmd: '', ...res, done: true } });
    } else if (o.type === 'user' && !isNoisePrompt(text)) out.push(peerOr({ role: 'user', at, text: unwrapPaste(text) }));
    else if (o.type === 'assistant') out.push({ role: 'assistant', at, text, mid: o.message.stop_reason === 'tool_use' }); // mid = progress note written before a tool call
  }
  // messages from another session arrive as meta user lines; without them two replies merge into one turn
  for (const o of objs) {
    if (o.type !== 'user' || !o.isMeta || o.isSidechain) continue;
    const t = blocks(o).map((b) => b.text || '').join('\n');
    const m = /<cross-session-message[^>]*?from-name="([^"]*)"[^>]*>([\s\S]*?)(?:<\/cross-session-message>|$)/.exec(t);
    if (m && m[2].trim()) out.push({ role: 'peer', from: m[1], at: tsOf(o), text: m[2].trim() });
  }
  // prompts typed while the agent was busy are queued and logged as attachments, not user lines
  for (const o of objs) {
    const a = o.type === 'attachment' && o.attachment;
    if (a?.type === 'queued_command' && typeof a.prompt === 'string' && a.prompt.trim() && !isNoisePrompt(a.prompt)) {
      out.push(peerOr({ role: 'user', at: tsOf(o), text: unwrapPaste(a.prompt), queued: true }));
    }
  }
  for (const m of out) if (m.shell) delete m.shell.done;
  return out.sort((x, y) => x.at - y.at);
}
// Codex runs "!cmd" in the shell too: one user message <user_shell_command><command>…</command><result>Exit code: N … Output: …</result>.
// A non-zero exit code shows the output as 오류 (Codex does not split stdout and stderr).
const CX_SHELL_RE = /^<user_shell_command>\s*<command>\n?([\s\S]*?)\n?<\/command>\s*<result>([\s\S]*?)<\/result>\s*<\/user_shell_command>$/;
function codexShell(text) {
  const m = CX_SHELL_RE.exec(text); if (!m) return null;
  const code = Number(/Exit code:\s*(-?\d+)/.exec(m[2])?.[1] ?? 0); const o = /Output:\n?([\s\S]*)$/.exec(m[2])?.[1].trimEnd() || '';
  return { cmd: m[1], stdout: code ? '' : o, stderr: code ? o || `종료 코드 ${code}` : '' };
}
function codexMessages(objs) {
  const out = [];
  for (const o of objs) {
    if (o.type !== 'response_item') continue;
    const p = o.payload || {};
    if (p.type !== 'message' || (p.role !== 'user' && p.role !== 'assistant')) continue;
    const text = codexText(p.content);
    if (!text || (p.role === 'user' && isNoisePrompt(text))) continue;
    const sh = p.role === 'user' && codexShell(text);
    out.push(sh ? { role: 'user', at: tsOf(o), text: `!${sh.cmd}`, shell: sh } : { role: p.role, at: tsOf(o), text });
  }
  return out;
}
export async function readChat({ agentId, sessionId, transcriptPath }, maxTurns = 20) {
  let msgs, truncated;
  if (agentId === 'opencode') {
    ({ messages: msgs, truncated } = openCodeChat(sessionId));
  } else {
    let objs;
    ({ objs, truncated } = await readTail(transcriptPath));
    const parse = (o) => (agentId === 'agy' ? agyMessages(o) : isCodex(agentId) ? codexMessages(o) : claudeMessages(o));
    msgs = parse(objs);
    if (truncated && msgs.filter((m) => m.role === 'user').length < maxTurns) {
      ({ objs, truncated } = await readTail(transcriptPath, CHAT_TAIL));
      msgs = parse(objs);
    }
  }
  const out = msgs; // keep every assistant text: replacing earlier ones made the answer being read vanish
  const turns = []; let n = 0;
  for (let i = out.length - 1; i >= 0 && n < maxTurns; i--) { turns.unshift({ ...out[i], text: clip(out[i].text, 60000) }); if (out[i].role === 'user') n++; }
  return { messages: turns, truncated };
}
