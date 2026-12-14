import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
// Model / effort choices for a new session. Paradev's `agents create --model/--effort` rejects anything outside its own
// curated lists (AGENT_MODEL_SUPPORT / AGENT_EFFORT_SUPPORT in the Paradev app), so these follow them, trimmed to what this
// account can run (`agy models` for Antigravity). '' = the agent's own default.
const E5 = ['low', 'medium', 'high', 'xhigh', 'max'];
export const AGENT_OPTIONS = {
  claude: {
    label: 'Claude',
    models: [['', '기본값'], ['fable', 'Fable (최신)'], ['opus', 'Opus (최신)'], ['sonnet', 'Sonnet (최신)'], ['haiku', 'Haiku (최신)'], ['claude-opus-5-5', 'Opus 5.5'], ['claude-sonnet-5-5', 'Sonnet 5.5'], ['claude-fable-5-1', 'Fable 5.1']],
    efforts: E5,
  },
  codex: {
    label: 'Codex',
    models: [['', '기본값'], ['gpt-6.1-sol', 'GPT-6.1 Sol'], ['gpt-6-astra', 'GPT-6 Astra'], ['gpt-6.1-terra', 'GPT-6.1 Terra'], ['gpt-6-sol', 'GPT-6 Sol'], ['gpt-6-luna', 'GPT-6 Luna'], ['gpt-5.6-sol', 'GPT-5.6 Sol'], ['gpt-5.6-terra', 'GPT-5.6 Terra'], ['gpt-5.6-luna', 'GPT-5.6 Luna']],
    efforts: [...E5, 'ultra'],
    effortOnly: { ultra: ['gpt-6.1-sol', 'gpt-6-astra', 'gpt-6.1-terra', 'gpt-6-sol', 'gpt-5.6-sol', 'gpt-5.6-terra'] }, // Luna stops at max
  },
  opencode: {
    label: 'OpenCode',
    // Paradev's list (provider/model). These need that provider signed in inside OpenCode (`opencode auth login`);
    // without one only OpenCode's own free models run, and those are reachable only as '기본값'.
    models: [['', '기본값'], ['anthropic/claude-opus-5-5', 'Claude Opus 5.5'], ['anthropic/claude-sonnet-5-5', 'Claude Sonnet 5.5'], ['anthropic/claude-fable-5-1', 'Claude Fable 5.1'], ['google/gemini-3.8-flash', 'Gemini 3.8 Flash'], ['openai/gpt-6-astra', 'GPT-6 Astra'], ['openai/gpt-6-sol', 'GPT-6 Sol'], ['openai/gpt-6-luna', 'GPT-6 Luna'], ['openai/gpt-5.6-sol', 'GPT-5.6 Sol'], ['openai/gpt-5.6-terra', 'GPT-5.6 Terra'], ['openai/gpt-5.6-luna', 'GPT-5.6 Luna']],
    efforts: [], // Paradev has no effort override for OpenCode
  },
  agy: {
    label: 'Antigravity',
    // Gemini 4 Neon (agy's default) is not in Paradev's list, so it is only reachable as '기본값'
    models: [['', '기본값 (Gemini 4 Neon · High)'], ['gemini-4-argon', 'Gemini 4 Argon'], ['gemini-3.8-flash', 'Gemini 3.8 Flash']],
    efforts: ['low', 'medium', 'high'],
    effortNeedsModel: true, // Paradev: agy effort only together with a model
  },
};
export function effortsFor(agent, model) {
  const o = AGENT_OPTIONS[agent]; if (!o) return [];
  if (o.effortNeedsModel && !model) return [];
  return o.efforts.filter((e) => !o.effortOnly?.[e] || (model && o.effortOnly[e].includes(model)));
}

// ---- 계정(config dir) 고르기. Claude = CLAUDE_CONFIG_DIR, Codex = CODEX_HOME. '' = the agent's own default
// (no env var: ~/.claude + ~/.claude.json, ~/.codex). Only folders that hold a signed-in account are offered, one per email.

const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
function claudeAccount(file) {
  const o = readJson(file)?.oauthAccount;
  return o?.emailAddress ? { email: String(o.emailAddress), org: String(o.organizationName || '') } : null;
}
function codexAccount(dir) {
  const t = readJson(path.join(dir, 'auth.json'))?.tokens?.id_token;
  if (typeof t !== 'string') return null;
  try {
    const c = JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString('utf8'));
    return c.email ? { email: String(c.email), org: '' } : null;
  } catch { return null; }
}
// ~/<prefix>-* folders (not files such as ~/.claude.json, not symlinks to elsewhere), sorted
function siblingDirs(home, prefix) {
  let names = []; try { names = fs.readdirSync(home); } catch { return []; }
  return names.filter((n) => n.startsWith(prefix + '-')).sort()
    .map((n) => path.join(home, n)).filter((d) => { try { return fs.lstatSync(d).isDirectory(); } catch { return false; } });
}
// -> { claude: [{ dir, email, org, label }], codex: [...], agy: [], opencode: [] }; the first entry is always the default ('')
export function scanAccounts(home = os.homedir()) {
  const pick = (def, dirs, read) => {
    const out = [{ dir: '', ...(def || { email: '', org: '' }) }]; const seen = new Set(def ? [def.email.toLowerCase()] : []);
    for (const d of dirs) {
      const a = read(d); if (!a || seen.has(a.email.toLowerCase())) continue;
      seen.add(a.email.toLowerCase()); out.push({ dir: d, ...a });
    }
    return out.map((a) => ({ ...a, label: a.dir ? a.email : `기본값${a.email ? ` (${a.email})` : ''}` }));
  };
  return {
    // default Claude login lives in ~/.claude.json (older setups: ~/.claude/.claude.json)
    claude: pick(claudeAccount(path.join(home, '.claude.json')) || claudeAccount(path.join(home, '.claude', '.claude.json')),
      siblingDirs(home, '.claude'), (d) => claudeAccount(path.join(d, '.claude.json'))),
    codex: pick(codexAccount(path.join(home, '.codex')), siblingDirs(home, '.codex'), codexAccount),
    agy: pick(null, [], () => null),
    opencode: pick(null, [], () => null),
  };
}
export function accountAllowed(accounts, agent, dir) {
  return dir === '' || !!accounts[agent]?.some((a) => a.dir && a.dir === dir);
}
// POSIX shell word: ANSI-C quoting so newlines and control characters stay escapes and the command is one line
// (bash and zsh both read $'...'; UTF-8 text such as Korean passes through as is)
export function shq(s) {
  s = String(s);
  if (/^[A-Za-z0-9_./=:@%+,-]+$/.test(s)) return s;
  return "$'" + s.replace(/[\\']/g, (c) => '\\' + c).replace(/[\x00-\x1f\x7f]/g, (c) => ({ '\n': '\\n', '\t': '\\t', '\r': '\\r' })[c] || '\\x' + c.charCodeAt(0).toString(16).padStart(2, '0')) + "'";
}
// the command run by `superset terminals create --command` when an account is chosen (only claude and codex have accounts)
export function accountCommand(agent, dir, model, effort, prompt) {
  if (agent === 'claude') return ['CLAUDE_CONFIG_DIR=' + shq(dir), 'claude', '--dangerously-skip-permissions', ...(model ? ['--model', shq(model)] : []), ...(effort ? ['--effort', shq(effort)] : []), '--', shq(prompt)].join(' ');
  if (agent === 'codex') return ['CODEX_HOME=' + shq(dir), 'codex', '--dangerously-bypass-approvals-and-sandbox', ...(model ? ['--model', shq(model)] : []), ...(effort ? ['-c', shq('model_reasoning_effort=' + effort)] : []), '--', shq(prompt)].join(' ');
  throw new Error(`${agent} 에는 계정을 고를 수 없어요`);
}
// Paradev marks the workspace folder trusted in the default config before it starts an agent (otherwise Claude stops at
// "Is this a project you trust?"); do the same in the chosen config dir. Claude: <dir>/.claude.json projects[folder];
// Codex: [projects."<folder>"] in <dir>/config.toml. Written only when missing; the JSON goes through a temp file + rename.
export function trustFolder(agent, dir, folder) {
  if (!dir || !folder) return false;
  if (agent === 'claude') {
    const f = path.join(dir, '.claude.json'); const j = readJson(f);
    if (!j || j.projects?.[folder]?.hasTrustDialogAccepted) return false;
    j.projects = { ...(j.projects || {}), [folder]: { ...(j.projects?.[folder] || {}), hasTrustDialogAccepted: true } };
    const tmp = `${f}.ao-${process.pid}`; fs.writeFileSync(tmp, JSON.stringify(j, null, 2), { mode: fs.statSync(f).mode & 0o777 }); fs.renameSync(tmp, f);
    return true;
  }
  if (agent === 'codex') {
    const f = path.join(dir, 'config.toml'); let t = ''; try { t = fs.readFileSync(f, 'utf8'); } catch { /* new file */ }
    const head = `[projects.${JSON.stringify(folder)}]`;
    if (t.split('\n').some((l) => l.trim() === head)) return false;
    fs.appendFileSync(f, `${t && !t.endsWith('\n') ? '\n' : ''}\n${head}\ntrust_level = "trusted"\n`);
    return true;
  }
  return false;
}

// ---- 계정별 사용량: which account a Claude session belongs to is read from where its transcript lives
// (<config dir>/projects/...), so a status line or a daily-budget.json is only counted for its own account.
// -> [{ dir, email }] for ~/.claude (login in ~/.claude.json) and every signed-in ~/.claude-* (same email may repeat)
export function claudeLoginDirs(home = os.homedir()) {
  const def = claudeAccount(path.join(home, '.claude.json')) || claudeAccount(path.join(home, '.claude', '.claude.json'));
  const out = def ? [{ dir: path.join(home, '.claude'), email: def.email }] : [];
  for (const d of siblingDirs(home, '.claude')) { const a = claudeAccount(path.join(d, '.claude.json')); if (a) out.push({ dir: d, email: a.email }); }
  return out;
}
// file under one of the dirs -> that dir's email (lowercased), else null — never a guess
export function accountOfPath(dirs, file) {
  if (!file) return null;
  const hit = dirs.filter((d) => file.startsWith(d.dir + path.sep)).sort((a, b) => b.dir.length - a.dir.length)[0];
  return hit ? hit.email.toLowerCase() : null;
}
// Claude status line on screen: "5h ⟮███░⟯ 12% 3h58m" and "wk ⟮…⟯ 16% 5d2h"
export function parseClaudeStatus(text) {
  const g = (k) => { const m = new RegExp(`${k}\\s*⟮[^⟯]*⟯\\s*(\\d{1,3})%\\s*([0-9dhm]+)?`).exec(String(text || '')); return m ? { pct: Number(m[1]), resetsIn: m[2] || null } : null; };
  return { fiveHour: g('5h'), week: g('wk') };
}
// the status line's own <dir>/hooks/state/daily-budget.json for today -> { ts, today, week } | null
export function readDailyBudget(dir, now = new Date()) {
  const key = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const st = readJson(path.join(dir, 'hooks', 'state', 'daily-budget.json')); const t = st?.days?.[key];
  if (!t || t.last == null) return null;
  return { ts: t.ts || 0, today: t.baseline != null ? Math.round(t.last - t.baseline) : null, week: { pct: Math.round(t.last), resetsAt: st.resets_at ? st.resets_at * 1000 : null } };
}
