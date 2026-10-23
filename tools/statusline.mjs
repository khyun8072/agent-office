#!/usr/bin/env node
// 삐까뻔쩍 상태줄 — 모델·1M · 프로젝트/브랜치 · effort · fast · 5h/wk/ctx 막대(8분할 부드러운 채움). OMC 비의존.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', c => (raw += c));
process.stdin.on('end', () => {
  let d = {};
  try { d = JSON.parse(raw); } catch {}

  // 주간 사용률을 날짜별로 적어 둔다 — agent-office 사이드바의 「오늘 +N%p」가 이 기록으로 계산된다.
  // 실패해도 상태줄에는 영향이 없도록 통째로 감싼다.
  try {
    const wk = d.rate_limits?.seven_day;
    if (wk?.used_percentage != null) {
      const dir = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'hooks', 'state');
      const f = path.join(dir, 'daily-budget.json');
      let st = {};
      try { st = JSON.parse(fs.readFileSync(f, 'utf8')); } catch {}
      // 주간 창이 바뀌면(리셋) 날짜별 기준선을 버린다
      if (st.resets_at !== (wk.resets_at ?? null)) st = { resets_at: wk.resets_at ?? null, days: {} };
      if (!st.days) st.days = {};
      const n = new Date();
      const day = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
      const pct = wk.used_percentage;
      const e = st.days[day] ?? (st.days[day] = { baseline: pct });
      if (pct < e.baseline) e.baseline = pct;   // 값이 되돌아가면 기준선도 내린다
      e.last = pct;
      e.ts = Math.floor(Date.now() / 1000);
      const cut = Date.now() / 1000 - 14 * 86400;
      for (const k of Object.keys(st.days)) if ((st.days[k].ts ?? 0) < cut) delete st.days[k];
      fs.mkdirSync(dir, { recursive: true });
      const tmp = `${f}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(st));
      fs.renameSync(tmp, f);
    }
  } catch {}

  const c = (n, s) => `\x1b[${n}m${s}\x1b[0m`;
  const dim = s => c('2', s);
  const sep = dim('  ') + c('38;5;240', '│') + dim('  ');
  // 사용률 → 색 (어두운 배경서도 또렷하게: 낮음 청록 / 중간 황 / 높음 적)
  const heat = p => (p >= 85 ? '38;5;203' : p >= 60 ? '38;5;215' : p >= 35 ? '38;5;186' : '38;5;79');
  // 8분할(eighth-block) 부드러운 막대 — 채운 칸은 사용률 색, 빈 칸만 흐리게
  const eighths = '▏▎▍▌▋▊▉█';
  const bar = (p, label, icon) => {
    const w = 10;
    const cells = Math.max(0, Math.min(w, (p / 100) * w));
    const full = Math.floor(cells);
    const rem = cells - full;
    let lit = '█'.repeat(full);
    let empty = w - full;
    if (rem > 0.05 && full < w) { lit += eighths[Math.min(7, Math.round(rem * 8) - 1)]; empty -= 1; }
    const gauge = c(heat(p), lit) + dim('░'.repeat(Math.max(0, empty)));
    const pct = c(heat(p), String(Math.round(p)).padStart(2) + '%');
    return c('38;5;250', icon + ' ' + label) + ' ' + dim('⟮') + gauge + dim('⟯') + ' ' + pct;
  };

  const parts = [];

  // 모델 (+ 1M 배지) — 앞에 빛나는 점
  const model = (d.model?.display_name || '').replace(/\s*\(.*\)\s*/, '');
  if (model) {
    let s = c('38;5;81', '◆') + ' ' + c('1;38;5;75', model);
    if (d.context_window?.context_window_size === 1000000)
      s += ' ' + c('38;5;141', '⟨1M⟩');
    parts.push(s);
  }

  // 프로젝트 폴더 + git 브랜치
  const cwd = d.cwd || d.workspace?.current_dir || '.';
  const dirName = (d.workspace?.project_dir || cwd).split('/').filter(Boolean).pop();
  let branch = '';
  try {
    branch = execFileSync('git', ['-C', cwd, 'symbolic-ref', '--short', 'HEAD'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {}
  if (dirName) parts.push(c('38;5;180', '⌂ ' + dirName) + (branch ? ' ' + c('38;5;108', '⎇ ' + branch) : ''));

  // 추론 강도 + 패스트 모드
  const effort = d.effort?.level;
  if (effort) {
    const eCol = effort === 'high' ? '38;5;213' : effort === 'medium' ? '38;5;180' : '38;5;245';
    parts.push(c(eCol, '✦ ' + effort) + (d.fast_mode ? ' ' + c('38;5;220', '⚡') : ''));
  } else if (d.fast_mode) {
    parts.push(c('38;5;220', '⚡ fast'));
  }

  // 리셋까지 남은 시간 (resets_at = unix epoch 초)
  const left = resetAt => {
    if (!resetAt) return '';
    const s = Math.floor(resetAt - Date.now() / 1000);
    if (s <= 0) return '';
    const dd = Math.floor(s / 86400), hh = Math.floor((s % 86400) / 3600), mm = Math.floor((s % 3600) / 60);
    return dd > 0 ? `${dd}d${hh}h` : hh > 0 ? `${hh}h${mm}m` : `${mm}m`;
  };

  // 사용률 막대 — 한도(5h/wk) 먼저, 리셋 남은시간 부기, ctx 는 맨 뒤
  const f5 = d.rate_limits?.five_hour;
  if (f5?.used_percentage != null) {
    const l = left(f5.resets_at);
    parts.push(bar(f5.used_percentage, '5h', '◷') + (l ? dim(' ' + l) : ''));
  }
  const f7 = d.rate_limits?.seven_day;
  if (f7?.used_percentage != null) {
    const l = left(f7.resets_at);
    parts.push(bar(f7.used_percentage, 'wk', '◷') + (l ? dim(' ' + l) : ''));
  }
  const ctx = d.context_window?.used_percentage;
  if (ctx != null) parts.push(bar(ctx, 'ctx', '◧'));

  process.stdout.write(parts.join(sep));
});
