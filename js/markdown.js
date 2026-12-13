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

  // A page break: Obsidian and most Markdown-to-PDF tools start a new page here; viewers show nothing.
  const PAGE_BREAK = '<div style="page-break-after: always;"></div>';
  // Ends a list, so the text line after it does not join the last item. Viewers show nothing.
  const LIST_END = '<!-- -->';

  /*
   * opts: { title, lines, imageName(tok) → path or null }
   * Pictures with a path become ![](path); other pictures are left out.
   * The name is the # heading at the top, so the document's own headings start at ##.
   */
  function toMarkdown(opts) {
    const out = [];
    const title = String(opts.title || '').trim();
    if (title) out.push('# ' + escapeInline(title), '');
    const nums = window.ME_LATEX.listNumbers(opts.lines);
    let inList = false;
    opts.lines.forEach((line, n) => {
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
      md = md.replace(/\s+$/, '');
      if (line.list) {
        const marker = line.list === 'ol' ? nums[n] + '. ' : '- ';
        out.push('    '.repeat(Math.max(0, line.depth | 0)) + marker + md);
        inList = true;
        return;
      }
      if (line.pb) { out.push(PAGE_BREAK); inList = false; return; }
      if (line.h) { out.push('#'.repeat(Math.min(3, line.h) + 1) + ' ' + md); inList = false; return; }
      if (inList && md) out.push(LIST_END);
      inList = false;
      out.push(md);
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
    let indents = []; // indentation of the open list levels
    for (let n = 0; n < raw.length; n++) {
      let line = raw[n];
      if (fence) {
        if (line.trim().startsWith(fence)) { fence = null; continue; }
        lines.push(line ? [{ type: 'text', text: line }] : []);
        continue;
      }
      if (/^\s*<!--\s*-->\s*$/.test(line)) { indents = []; continue; }
      if (/^\s*<div\b[^>]*page-break-(?:after|before)\s*:\s*always[^>]*>\s*<\/div>\s*$/i.test(line) ||
          /^\s*\\(?:newpage|pagebreak|clearpage)\s*$/.test(line)) {
        lines.push(Object.assign([], { pb: true }));
        indents = [];
        first = false;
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
      const h = /^\s{0,3}(#{1,6})(?:\s+(.*?))?\s*#*\s*$/.exec(line);
      if (h && first && h[1].length === 1 && !title) {
        title = parseInline(h[2] || '', imageLabel).map(tok => tok.type === 'math' ? '$' + tok.latex + '$' : tok.text || '').join('').trim();
        first = false;
        continue;
      }
      const item = !h && !callout && /^([ \t]*)([-*+]|\d{1,9}[.)])[ \t]+(.*)$/.exec(line);
      const clean = toks => toks.filter(tok => tok.type !== 'text' || tok.text);
      if (h) {
        // Heading levels are fitted later: the file's highest one becomes Heading 1.
        lines.push(Object.assign(clean(parseInline(h[2] || '', imageLabel)), { hraw: h[1].length }));
        indents = [];
        first = false;
        continue;
      }
      if (item) {
        const width = item[1].replace(/\t/g, '    ').length;
        while (indents.length && width < indents[indents.length - 1]) indents.pop();
        if (!indents.length || width > indents[indents.length - 1]) indents.push(width);
        const content = item[3].replace(/^\[( |x|X)\]\s+/, (m0, x) => (x === ' ' ? '☐ ' : '☑ ')).replace(/\s{2,}$/, '');
        lines.push(Object.assign(clean(parseInline(content, imageLabel)), {
          list: /\d/.test(item[2]) ? 'ol' : 'ul',
          depth: Math.min(8, indents.length - 1)
        }));
        first = false;
        continue;
      }
      let toks;
      if (callout) {
        toks = parseInline(line, imageLabel);
        toks.forEach(tok => { if (tok.type === 'text') tok.b = true; });
      } else {
        toks = parseInline(line.replace(/\s{2,}$/, ''), imageLabel);
      }
      if (line.trim()) { first = false; indents = []; }
      lines.push(clean(toks));
    }
    const top = Math.min(...lines.filter(l => l.hraw).map(l => l.hraw), 9);
    lines.forEach(l => { if (l.hraw) { l.h = Math.max(1, Math.min(3, l.hraw - top + 1)); delete l.hraw; } });
    const empty = l => !l.length && !window.ME_LATEX.hasMeta(l);
    while (lines.length && empty(lines[0])) lines.shift();
    while (lines.length && empty(lines[lines.length - 1])) lines.pop();
    return { title, lines };
  }

  window.ME_MD = { toMarkdown, parseMarkdown };
})();
