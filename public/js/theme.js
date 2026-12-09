// Screen theme: 「도트」 (the pixel office, default) or 「스케치」 (pencil sketch cards). Only the page changes — server and API stay the same.
// Chosen value lives in localStorage `ao.theme.v1`; `?theme=sketch|dot` in the address wins for that page load.
// index.html sets <html data-theme> before the first paint with the same rule (inline script), so there is no dot flash.
export const THEMES = ['dot', 'sketch'];
const KEY = 'ao.theme.v1';
export function initialTheme() {
  try { const q = new URLSearchParams(location.search).get('theme'); if (THEMES.includes(q)) return q; } catch { /* ignore */ }
  try { const t = localStorage.getItem(KEY); if (THEMES.includes(t)) return t; } catch { /* ignore */ }
  return 'dot';
}
export const theme = () => (document.documentElement.dataset.theme === 'sketch' ? 'sketch' : 'dot');
// the wobble filter the sketch borders use (only in the sketch theme, so the dot page gets no extra node)
function ensureWobble() {
  if (document.getElementById('skWob')) return;
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.id = 'skWob'; s.setAttribute('width', '0'); s.setAttribute('height', '0'); s.setAttribute('aria-hidden', 'true'); s.style.position = 'absolute';
  s.innerHTML = '<filter id="wob" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="4"/><feDisplacementMap in="SourceGraphic" scale="4"/></filter>';
  document.body.appendChild(s);
}
export function applyTheme(t) {
  const el = document.documentElement;
  if (t === 'sketch') { el.dataset.theme = 'sketch'; ensureWobble(); } else { delete el.dataset.theme; document.getElementById('skWob')?.remove(); }
  const m = document.querySelector('meta[name="color-scheme"]'); if (m) m.content = t === 'sketch' ? 'light' : 'dark';
  const b = document.getElementById('themeBtn');
  if (b) {
    b.innerHTML = t === 'sketch' ? '화면: 도트 / <b>스케치</b>' : '화면: <b>도트</b> / 스케치';
    b.setAttribute('aria-label', `화면 모양 바꾸기 — 지금 ${t === 'sketch' ? '스케치' : '도트'}, 누르면 ${t === 'sketch' ? '도트' : '스케치'}`);
    b.title = '화면 모양을 도트 ⇄ 스케치로 바꿔요 (이 브라우저에 기억)';
  }
}
export function saveTheme(t) {
  try { localStorage.setItem(KEY, t); } catch { /* ignore */ }
  // the address param would override the saved choice on the next load: drop it
  try { const u = new URL(location.href); if (u.searchParams.has('theme')) { u.searchParams.delete('theme'); history.replaceState(null, '', u); } } catch { /* ignore */ }
}
