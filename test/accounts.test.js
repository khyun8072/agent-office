// 계정 고르기: config dir scan (signed-in only, one per email, default first), the allow check, and the launch command
// (the prompt survives bash and zsh as one line, whatever it holds).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { tempDir } from './helpers.js';
import { scanAccounts, accountAllowed, accountCommand, shq, trustFolder, claudeLoginDirs, accountOfPath, parseClaudeStatus, readDailyBudget } from '../lib/agent-options.js';

const jwt = (claims) => ['e30', Buffer.from(JSON.stringify(claims)).toString('base64url'), 'sig'].join('.');
const put = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof v === 'string' ? v : JSON.stringify(v)); };
const claudeJson = (email, org = 'Org') => ({ oauthAccount: { emailAddress: email, organizationName: org } });

function fakeHome() {
  const h = tempDir('acc');
  put(path.join(h, '.claude.json'), claudeJson('work@co.kr', 'cc-co'));
  fs.mkdirSync(path.join(h, '.claude'));
  put(path.join(h, '.claude-work-co-kr', '.claude.json'), claudeJson('Work@co.kr')); // same as the default -> dropped
  put(path.join(h, '.claude-me-gmail-com', '.claude.json'), claudeJson('me@gmail.com', "me's Organization"));
  put(path.join(h, '.claude-me-copy', '.claude.json'), claudeJson('me@gmail.com')); // same email twice -> first (sorted) kept
  fs.mkdirSync(path.join(h, '.claude-certs')); // no login -> dropped
  put(path.join(h, '.claude-broken', '.claude.json'), '{not json');
  put(path.join(h, '.claude-file'), 'x'); // a file, not a folder
  put(path.join(h, '.codex', 'auth.json'), { tokens: { id_token: jwt({ email: 'me@gmail.com' }) } });
  put(path.join(h, '.codex-work', 'auth.json'), { tokens: { id_token: jwt({ email: 'work@co.kr' }) } });
  put(path.join(h, '.codex-apikey', 'auth.json'), { OPENAI_API_KEY: 'sk-x', tokens: null });
  return h;
}

test('scanAccounts: 기본값이 먼저, 로그인된 폴더만, 같은 이메일은 하나만', () => {
  const h = fakeHome(); const a = scanAccounts(h);
  assert.deepEqual(a.claude.map((x) => [x.dir, x.label]), [['', '기본값 (work@co.kr)'], [path.join(h, '.claude-me-copy'), 'me@gmail.com']]);
  assert.equal(a.claude[0].org, 'cc-co');
  assert.deepEqual(a.codex.map((x) => [x.dir, x.label]), [['', '기본값 (me@gmail.com)'], [path.join(h, '.codex-work'), 'work@co.kr']]);
  assert.deepEqual(a.agy.map((x) => x.dir), ['']); assert.deepEqual(a.opencode.map((x) => x.dir), ['']);
});

test('scanAccounts: 아무 로그인도 없으면 「기본값」 하나, 예전 ~/.claude/.claude.json 도 기본값으로 읽음', () => {
  const h = tempDir('acc0');
  assert.deepEqual(scanAccounts(h).claude, [{ dir: '', email: '', org: '', label: '기본값' }]);
  put(path.join(h, '.claude', '.claude.json'), claudeJson('old@co.kr'));
  assert.equal(scanAccounts(h).claude[0].label, '기본값 (old@co.kr)');
  put(path.join(h, '.codex-new', 'auth.json'), { tokens: { id_token: jwt({ email: 'n@x.io' }) } }); // 새 ~/.codex-* 는 다음 스캔에 바로 보임
  assert.deepEqual(scanAccounts(h).codex.map((x) => x.label), ['기본값', 'n@x.io']);
});

test('accountAllowed: 스캔한 폴더와 빈 값만 허용', () => {
  const h = fakeHome(); const a = scanAccounts(h);
  assert.equal(accountAllowed(a, 'claude', ''), true);
  assert.equal(accountAllowed(a, 'claude', path.join(h, '.claude-me-copy')), true);
  for (const bad of [path.join(h, '.claude-work-co-kr'), path.join(h, '.claude-certs'), path.join(h, '.claude-me-copy') + '/', '/tmp', path.join(h, '.codex-work')])
    assert.equal(accountAllowed(a, 'claude', bad), false, bad);
  assert.equal(accountAllowed(a, 'agy', path.join(h, '.claude-me-copy')), false);
  assert.equal(accountAllowed(a, 'nope', ''), true, '에이전트 검사는 handleCreate 가 먼저 함');
});

const PROMPTS = ['한 줄', '줄1\n줄2\n\n"큰따옴표" \'작은따옴표\'', '$HOME `id` $(touch /tmp/ao-pwn) ${x:-y} !! \\ \\n', "-로 시작\t탭\r\x01\x7f", "'", ''];
test('shq: bash·zsh 에서 원문 그대로, 언제나 한 줄', () => {
  for (const sh of ['bash', 'zsh']) for (const p of PROMPTS) {
    const q = shq(p); assert.doesNotMatch(q, /[\n\r]/);
    assert.equal(execFileSync(sh, ['-c', `printf %s ${q}`]).toString(), p, `${sh}: ${JSON.stringify(p)}`);
  }
});

test('accountCommand: Claude·Codex 명령 모양, 프롬프트는 -- 뒤 한 단어', () => {
  assert.equal(accountCommand('claude', '/h/.claude-a', '', '', 'hi'), 'CLAUDE_CONFIG_DIR=/h/.claude-a claude --dangerously-skip-permissions -- hi');
  assert.equal(accountCommand('claude', '/h/.claude-a', 'opus', 'high', 'hi there'), "CLAUDE_CONFIG_DIR=/h/.claude-a claude --dangerously-skip-permissions --model opus --effort high -- $'hi there'");
  assert.equal(accountCommand('codex', '/h/.codex-w', 'gpt-6-sol', 'ultra', 'go'), 'CODEX_HOME=/h/.codex-w codex --dangerously-bypass-approvals-and-sandbox --model gpt-6-sol -c model_reasoning_effort=ultra -- go');
  assert.equal(accountCommand('claude', "/h/.claude-a b'c", '', '', 'x').startsWith("CLAUDE_CONFIG_DIR=$'/h/.claude-a b\\'c' "), true);
  assert.throws(() => accountCommand('agy', '/x', '', '', 'p'));
  // what the shell would hand the CLI: env var + argv, with the prompt intact
  const argv = path.join(tempDir('argv'), 'argv.mjs'); fs.writeFileSync(argv, 'process.stdout.write(JSON.stringify([process.env.CLAUDE_CONFIG_DIR, ...process.argv.slice(2)]))');
  for (const sh of ['bash', 'zsh']) for (const p of PROMPTS) {
    const cmd = accountCommand('claude', '/h/.claude-a', 'opus', '', p).replace(/ claude /, ` ${shq(process.execPath)} ${shq(argv)} `);
    assert.deepEqual(JSON.parse(execFileSync(sh, ['-c', cmd]).toString()), ['/h/.claude-a', '--dangerously-skip-permissions', '--model', 'opus', '--', p], `${sh}: ${JSON.stringify(p)}`);
  }
});

test('trustFolder: Claude·Codex 설정에 워크스페이스 폴더를 믿음으로 표시(이미 있으면 그대로)', () => {
  const h = fakeHome(); const c = path.join(h, '.claude-me-gmail-com'); const x = path.join(h, '.codex-work'); const ws = '/w/a "b"';
  fs.chmodSync(path.join(c, '.claude.json'), 0o600);
  assert.equal(trustFolder('claude', c, ws), true);
  const j = JSON.parse(fs.readFileSync(path.join(c, '.claude.json'), 'utf8'));
  assert.equal(j.projects[ws].hasTrustDialogAccepted, true); assert.equal(j.oauthAccount.emailAddress, 'me@gmail.com');
  assert.equal(fs.statSync(path.join(c, '.claude.json')).mode & 0o777, 0o600);
  assert.equal(trustFolder('claude', c, ws), false);
  assert.equal(trustFolder('codex', x, ws), true); assert.equal(trustFolder('codex', x, ws), false);
  assert.equal(fs.readFileSync(path.join(x, 'config.toml'), 'utf8'), '\n[projects."/w/a \\"b\\""]\ntrust_level = "trusted"\n');
  assert.equal(trustFolder('claude', path.join(h, '.claude-certs'), ws), false, '로그인 없는 폴더는 건드리지 않음');
  assert.equal(trustFolder('claude', '', ws), false); assert.equal(trustFolder('agy', c, ws), false);
});

test('계정별 사용량: 대화 기록이 있는 폴더로 계정을 가리고, 모르면 null', () => {
  const h = fakeHome(); const dirs = claudeLoginDirs(h);
  assert.deepEqual(dirs.map((d) => [path.basename(d.dir), d.email]), [['.claude', 'work@co.kr'], ['.claude-me-copy', 'me@gmail.com'], ['.claude-me-gmail-com', 'me@gmail.com'], ['.claude-work-co-kr', 'Work@co.kr']]);
  assert.equal(accountOfPath(dirs, path.join(h, '.claude', 'projects', 'p', 'a.jsonl')), 'work@co.kr');
  assert.equal(accountOfPath(dirs, path.join(h, '.claude-work-co-kr', 'projects', 'a.jsonl')), 'work@co.kr', '같은 계정의 다른 폴더');
  assert.equal(accountOfPath(dirs, path.join(h, '.claude-me-gmail-com', 'projects', 'a.jsonl')), 'me@gmail.com');
  assert.equal(accountOfPath(dirs, path.join(h, '.claude-me-gmail-com-x', 'a.jsonl')), null, '이름이 앞부분만 같은 폴더');
  assert.equal(accountOfPath(dirs, path.join(h, '.claude-certs', 'a.jsonl')), null);
  assert.equal(accountOfPath(dirs, null), null);
});

test('parseClaudeStatus · readDailyBudget', () => {
  assert.deepEqual(parseClaudeStatus('◆ Haiku │ ◷ 5h ⟮█░░⟯ 10% 4h0m  │  ◷ wk ⟮█▋░⟯ 93% 18h49m │'), { fiveHour: { pct: 10, resetsIn: '4h0m' }, week: { pct: 93, resetsIn: '18h49m' } });
  assert.deepEqual(parseClaudeStatus('◷ wk ⟮█⟯ 16% 5d…'), { fiveHour: null, week: { pct: 16, resetsIn: '5d' } });
  assert.deepEqual(parseClaudeStatus(undefined), { fiveHour: null, week: null });
  const d = tempDir('bud'); const now = new Date(2026, 11, 14, 15);
  assert.equal(readDailyBudget(d, now), null);
  put(path.join(d, 'hooks', 'state', 'daily-budget.json'), { resets_at: 1797296400, days: { '2026-12-14': { ts: 5, baseline: 89.4, last: 93.2 }, '2026-12-13': { ts: 1, last: 80 } } });
  assert.deepEqual(readDailyBudget(d, now), { ts: 5, today: 4, week: { pct: 93, resetsAt: 1797296400000 } });
  assert.equal(readDailyBudget(d, new Date(2026, 11, 15)), null, '오늘 기록이 없으면 없음');
});
