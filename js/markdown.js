/*
 * Markdown export and import. Formulas are written $…$, as in Obsidian and most Markdown editors.
 * Works on the same lines of tokens as latex.js:
 *   { type: 'text', text, b, i, u } · { type: 'math', latex } · { type: 'image', src }
 */
(function () {
  'use strict';

  /* ---------- lines -> Markdown ---------- */

  function escapeInline(text) {
    return text
      .replace(/ /g, ' ')
      .replace(/[\\`*_$[\]]/g, c => '\\' + c)
      .replace(/<(?=[A-Za-z/!])/g, '\\<');
  }

  // A line that would read as a heading, quote, list or rule keeps its first character literal.
  function escapeLineStart(md) {
    return md
      .replace(/^(\s*)([#>+-])/, '$1\\$2')
      .replace(/^(\s*\d+)([.)])(?=\s)/, '$1\\$2');
  }

  // Bold, italic and underline around text; spaces stay outside the markers or Markdown ignores them.
  function wrapFormat(tok, md) {
    const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(md);
    let core = m[2];
    if (!core) return md;
    if (tok.u) core = '<u>' + core + '</u>';
    if (tok.i) core = '*' + core + '*';
    if (tok.b) core = '**' + core + '**';
    return m[1] + core + m[3];
  }

  // A formula ending in a typed space ("x\ ") would not close: Markdown needs no space before the last $.
  function mathMd(latex) {
    const l = latex.replace(/(?:\\\s|\s)+$/, '').replace(/^\s+/, '');
    return l ? '$' + l + '$' : '';
  }

  /*
   * opts: { title, lines, imageName(tok) → path or null }
   * Pictures with a path become ![](path); other pictures are left out.
   */
  function toMarkdown(opts) {
    const out = [];
    const title = String(opts.title || '').trim();
    if (title) out.push('# ' + escapeInline(title), '');
    opts.lines.forEach(line => {
      let md = '';
      line.forEach((tok, idx) => {
        if (tok.type === 'text') {
          let piece = wrapFormat(tok, escapeInline(tok.text));
          if (idx === 0) piece = escapeLineStart(piece);
          md += piece;
        } else if (tok.type === 'math') {
          md += mathMd(tok.latex);
        } else if (tok.type === 'image') {
          const path = opts.imageName ? opts.imageName(tok) : null;
          if (path) md += (md && !/\s$/.test(md) ? ' ' : '') + '![](' + path + ')';
        }
      });
      out.push(md.replace(/\s+$/, ''));
    });
    while (out.length && !out[out.length - 1]) out.pop();
    return out.join('\n') + '\n';
  }

  /* ---------- Markdown -> lines ---------- */

  const SAFE_IMAGE = /^(https?:\/\/|data:image\/(png|jpe?g|gif|webp|svg\+xml);)/i;

  // Finds the $ that closes a formula opened at `from` (the first character after the opening $).
  function closingDollar(s, from, double) {
    for (let i = from; i < s.length; i++) {
      if (s[i] === '\\') { i++; continue; }
      if (s[i] !== '$') continue;
      if (double) { if (s[i + 1] === '$') return i; continue; }
      if (/\s/.test(s[i - 1]) || /\d/.test(s[i + 1] || '')) continue;
      return i;
    }
    return -1;
  }

  // Inline Markdown on one line: formulas, emphasis, links, pictures, code, escapes.
  function parseInline(s, imageLabel) {
    const out = [];
    const fmt = { b: false, i: false, u: false };
    let text = '';
    const flush = () => {
      if (!text) return;
      const last = out[out.length - 1];
      if (last && last.type === 'text' && last.b === fmt.b && last.i === fmt.i && last.u === fmt.u) last.text += text;
      else out.push({ type: 'text', text, b: fmt.b, i: fmt.i, u: fmt.u });
      text = '';
    };
    let i = 0;
    while (i < s.length) {
      const c = s[i];
      const rest = s.slice(i);
      let m;
      if (c === '\\' && i + 1 < s.length && /[!-/:-@[-`{-~]/.test(s[i + 1])) { text += s[i + 1]; i += 2; continue; }
      if (c === '$') {
        const double = s[i + 1] === '$';
        const start = i + (double ? 2 : 1);
        if (double || (s[start] && !/\s/.test(s[start]))) {
          const end = closingDollar(s, start, double);
          if (end > start) {
            const latex = s.slice(start, end).trim();
            flush();
            if (latex) out.push({ type: 'math', latex });
            i = end + (double ? 2 : 1);
            continue;
          }
        }
      }
      if (c === '`' && (m = /^(`+)([\s\S]*?[^`])\1(?!`)/.exec(rest))) { text += m[2].trim(); i += m[0].length; continue; }
      if (c === '!' && (m = /^!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/.exec(rest))) {
        flush();
        if (SAFE_IMAGE.test(m[2])) out.push({ type: 'image', src: m[2] });
        else text += imageLabel;
        i += m[0].length;
        continue;
      }
      if (c === '!' && (m = /^!\[\[([^\]]+)\]\]/.exec(rest))) { text += imageLabel; i += m[0].length; continue; }
      if (c === '[' && (m = /^\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/.exec(rest))) { text += m[2] || m[1]; i += m[0].length; continue; }
      if (c === '[' && (m = /^\[([^\]]*)\]\([^)]*\)/.exec(rest))) {
        flush();
        parseInline(m[1], imageLabel).forEach(tok => {
          if (tok.type === 'text') { tok.b = tok.b || fmt.b; tok.i = tok.i || fmt.i; tok.u = tok.u || fmt.u; }
          out.push(tok);
        });
        i += m[0].length;
        continue;
      }
      if ((m = /^<(\/?)(u|b|strong|i|em)>/i.exec(rest))) {
        flush();
        const key = { u: 'u', b: 'b', strong: 'b', i: 'i', em: 'i' }[m[2].toLowerCase()];
        fmt[key] = !m[1];
        i += m[0].length;
        continue;
      }
      if ((m = /^<br\s*\/?>/i.exec(rest))) { text += ' '; i += m[0].length; continue; }
      if (c === '*' || c === '_') {
        const run = rest.startsWith(c + c) ? 2 : 1;
        const key = run === 2 ? 'b' : 'i';
        const marker = c.repeat(run);
        const after = s[i + run] || '';
        const before = s[i - 1] || '';
        const intraword = c === '_' && /[\p{L}\p{N}]/u.test(before) && /[\p{L}\p{N}]/u.test(after);
        if (!intraword) {
          if (fmt[key] && !/\s/.test(before)) { flush(); fmt[key] = false; i += run; continue; }
          if (!fmt[key] && after && !/\s/.test(after) && s.indexOf(marker, i + run + 1) > 0) { flush(); fmt[key] = true; i += run; continue; }
        }
      }
      if (c === '~' && rest.startsWith('~~')) { i += 2; continue; }
      text += c;
      i++;
    }
    flush();
    return out;
  }

  /* Returns { title, lines }. imageLabel replaces pictures that cannot be shown (local files). */
  function parseMarkdown(src, imageLabel) {
    let text = String(src).replace(/^﻿/, '').replace(/\r\n?/g, '\n');
    text = text.replace(/^---\n[\s\S]*?\n(---|\.\.\.)\n/, ''); // front matter
    const raw = text.split('\n');
    const lines = [];
    let title = '';
    let fence = null;
    let first = true;
    for (let n = 0; n < raw.length; n++) {
      let line = raw[n];
      if (fence) {
        if (line.trim().startsWith(fence)) { fence = null; continue; }
        lines.push(line ? [{ type: 'text', text: line }] : []);
        continue;
      }
      const f = /^\s*(```|~~~)/.exec(line);
      if (f) { fence = f[1]; continue; }
      // $$ … $$ over several lines becomes one formula on its own line.
      if (/^\s*\$\$/.test(line) && line.trim().indexOf('$$', 2) < 0) {
        const parts = [line.trim().slice(2)];
        while (++n < raw.length && raw[n].indexOf('$$') < 0) parts.push(raw[n]);
        if (n < raw.length) parts.push(raw[n].slice(0, raw[n].indexOf('$$')));
        const latex = parts.join(' ').replace(/\s+/g, ' ').trim();
        if (latex) lines.push([{ type: 'math', latex }]);
        first = false;
        continue;
      }
      // Quotes and callouts: the text stays, the markers go.
      let callout = false;
      while (/^\s*>/.test(line)) line = line.replace(/^\s*>\s?/, '');
      const co = /^\[!(\w+)\][+-]?\s*(.*)$/.exec(line.trim());
      if (co) { line = co[2] || co[1]; callout = true; }
      if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { lines.push([]); continue; } // horizontal rule
      if (/^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line) && line.indexOf('|') >= 0) continue; // table rule
      const h = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
      if (h && first && h[1].length === 1 && !title) {
        title = parseInline(h[2], imageLabel).map(tok => tok.type === 'math' ? '$' + tok.latex + '$' : tok.text || '').join('').trim();
        first = false;
        continue;
      }
      let toks;
      if (h || callout) {
        toks = parseInline(h ? h[2] : line, imageLabel);
        toks.forEach(tok => { if (tok.type === 'text') tok.b = true; });
      } else {
        line = line.replace(/^(\s*)[-*+]\s+\[( |x|X)\]\s+/, (m0, sp, x) => sp + (x === ' ' ? '☐ ' : '☑ '))
          .replace(/^(\s*)[-*+]\s+/, '$1• ')
          .replace(/\s{2,}$/, '');
        toks = parseInline(line, imageLabel);
      }
      if (line.trim()) first = false;
      lines.push(toks.filter(tok => tok.type !== 'text' || tok.text));
    }
    while (lines.length && !lines[0].length) lines.shift();
    while (lines.length && !lines[lines.length - 1].length) lines.pop();
    return { title, lines };
  }

  window.ME_MD = { toMarkdown, parseMarkdown };
})();
