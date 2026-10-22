// Small safe markdown renderer. All input is HTML-escaped before any markup is produced.
// Allowed links: http(s)/codex/superset only. Images are dropped.
export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

const SAFE_URL = /^(https?|codex|superset):\/\/[^\s]*$/i;

function inline(src) {
  const stash = [];
  const keep = (html) => `\u0000${stash.push(html) - 1}\u0000`;
  let s = String(src);
  // inline code first (content escaped, never re-parsed)
  s = s.replace(/`([^`\n]+)`/g, (_, c) => keep(`<code>${esc(c)}</code>`));
  // images: dropped entirely
  s = s.replace(/!\[[^\]]*\]\([^)]*\)/g, () => keep('<span class="md-blocked">[이미지 차단]</span>'));
  // links: validated against raw (unescaped) url
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (m, text, url) => {
    if (!SAFE_URL.test(url)) return keep(esc(text));
    return keep(`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${emphasis(esc(text))}</a>`);
  });
  s = emphasis(esc(s));
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => stash[Number(i)] ?? '');
}
function emphasis(h) {
  return h
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_\n]+)__/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>')
    .replace(/(^|[^_\w])_([^_\n]+)_(?![_\w])/g, '$1<em>$2</em>')
    .replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
}

const isTableSep = (l) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l || '') && (l || '').includes('-');
const splitRow = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
const listRe = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;

function blocks(lines) {
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (/^\s*$/.test(line)) { i++; continue; }
    // fenced code
    const fence = line.match(/^\s*(```+|~~~+)\s*([\w+-]*)/);
    if (fence) {
      const buf = []; i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) buf.push(lines[i++]);
      i++;
      out.push(`<pre class="md-code"><code>${esc(buf.join('\n'))}</code></pre>`);
      continue;
    }
    const h = line.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (h) { const n = Math.min(h[1].length + 1, 6); out.push(`<h${n}>${inline(h[2])}</h${n}>`); i++; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { out.push('<hr>'); i++; continue; }
    if (/^\s*>/.test(line)) {
      const buf = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ''));
      out.push(`<blockquote>${blocks(buf)}</blockquote>`);
      continue;
    }
    if (line.includes('|') && isTableSep(lines[i + 1])) {
      const head = splitRow(line); i += 2;
      const rows = [];
      while (i < lines.length && lines[i].includes('|') && !/^\s*$/.test(lines[i])) rows.push(splitRow(lines[i++]));
      out.push(`<div class="md-tablewrap"><table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${head.map((_, k) => `<td>${inline(r[k] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    if (listRe.test(line)) {
      const buf = [];
      while (i < lines.length && (listRe.test(lines[i]) || (/^\s+\S/.test(lines[i]) && buf.length))) buf.push(lines[i++]);
      out.push(renderList(buf));
      continue;
    }
    const buf = [];
    while (i < lines.length && !/^\s*$/.test(lines[i]) && !/^\s*(```|~~~|#{1,6}\s|>)/.test(lines[i]) && !listRe.test(lines[i]) && !(lines[i].includes('|') && isTableSep(lines[i + 1]))) buf.push(lines[i++]);
    if (!buf.length) { buf.push(lines[i++]); }
    out.push(`<p>${buf.map(inline).join('<br>')}</p>`);
  }
  return out.join('');
}

function renderList(lines) {
  const items = lines.map((l) => { const m = l.match(listRe); return m ? { indent: m[1].replace(/\t/g, '    ').length, ordered: /\d/.test(m[2]), text: m[3] } : { indent: -1, cont: l.trim() }; });
  let pos = 0;
  const build = (base) => {
    const first = items[pos];
    const tag = first.ordered ? 'ol' : 'ul';
    let html = `<${tag}>`;
    while (pos < items.length) {
      const it = items[pos];
      if (it.indent === -1) { html = html.replace(/<\/li>$/, '') + ' ' + inline(it.cont) + '</li>'; pos++; continue; }
      if (it.indent < base) break;
      if (it.indent > base) { html = html.replace(/<\/li>$/, '') + build(it.indent) + '</li>'; continue; }
      html += `<li>${inline(it.text)}</li>`; pos++;
    }
    return html + `</${tag}>`;
  };
  let out = '';
  while (pos < items.length) { if (items[pos].indent === -1) { pos++; continue; } out += build(items[pos].indent); }
  return out;
}

export function renderMarkdown(text) {
  try {
    const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
    return `<div class="md">${blocks(lines)}</div>`;
  } catch {
    return `<pre class="md-raw">${esc(text)}</pre>`;
  }
}
