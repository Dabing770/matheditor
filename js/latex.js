/*
 * Conversion between the editor content and LaTeX.
 * The editor is read as a list of lines; each line is a list of tokens:
 *   { type: 'text', text, b, i, u }   plain text with optional bold/italic/underline
 *   { type: 'math', latex }           a formula
 *   { type: 'image', src, el }        a pasted picture, graph (plot), drawing (drawing) or data chart (fit): spec JSON
 */
(function () {
  'use strict';

  const BLOCK = /^(DIV|P|LI|UL|OL|H[1-6]|BLOCKQUOTE|PRE|TABLE|TBODY|TR|SECTION|ARTICLE|HEADER|FOOTER)$/;

  // Trims a formula without breaking a trailing "\ " (a typed space): "x\ " must not become "x\".
  function trimLatex(latex) {
    return latex.replace(/^\s+/, '').replace(/(\\?)\s+$/, (m, bs) => (bs ? '\\ ' : ''));
  }

  /* ---------- editor DOM -> lines ---------- */

  function docToLines(root) {
    const lines = [];
    let cur = null;
    const ensure = () => { if (!cur) cur = []; };
    const flush = () => { if (cur) { lines.push(cur); cur = null; } };

    function pushText(text, fmt) {
      ensure();
      const last = cur[cur.length - 1];
      if (last && last.type === 'text' && !!last.b === !!fmt.b && !!last.i === !!fmt.i && !!last.u === !!fmt.u) {
        last.text += text;
      } else {
        cur.push({ type: 'text', text, b: !!fmt.b, i: !!fmt.i, u: !!fmt.u });
      }
    }

    function walk(node, fmt) {
      for (const child of Array.from(node.childNodes)) {
        if (child.nodeType === 3) {
          const parts = child.nodeValue.replace(/[\u200b\ufeff]/g, '').split('\n');
          parts.forEach((part, idx) => {
            if (idx > 0) { ensure(); flush(); }
            if (part) pushText(part, fmt);
          });
          continue;
        }
        if (child.nodeType !== 1) continue;
        const el = child;
        const tag = el.tagName;

        if (el.classList.contains('math-editor')) {
          const ta = el.querySelector('textarea');
          const latex = ta ? trimLatex(ta.value) : '';
          if (latex) { ensure(); cur.push({ type: 'math', latex }); }
          continue;
        }
        if (tag === 'BR') { ensure(); flush(); continue; }
        if (tag === 'IMG') {
          if (el.classList.contains('math') && el.dataset.latex) {
            ensure();
            cur.push({ type: 'math', latex: el.dataset.latex, el });
          } else if (el.getAttribute('src')) {
            ensure();
            const tok = { type: 'image', src: el.getAttribute('src'), el };
            // Graphs and drawings keep what they were made from, so they can be changed again.
            if (el.dataset.plot) tok.plot = el.dataset.plot;
            else if (el.dataset.drawing) tok.drawing = el.dataset.drawing;
            else if (el.dataset.fit) tok.fit = el.dataset.fit;
            if (el.getAttribute('width')) tok.width = el.getAttribute('width');
            cur.push(tok);
          }
          continue;
        }
        if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TEMPLATE') continue;

        const f = { b: fmt.b, i: fmt.i, u: fmt.u };
        if (tag === 'B' || tag === 'STRONG') f.b = true;
        if (tag === 'I' || tag === 'EM') f.i = true;
        if (tag === 'U') f.u = true;
        const st = el.style;
        if (st) {
          if (st.fontWeight === 'bold' || parseInt(st.fontWeight, 10) >= 600) f.b = true;
          if (st.fontStyle === 'italic') f.i = true;
          if ((st.textDecoration || st.textDecorationLine || '').indexOf('underline') >= 0) f.u = true;
        }

        if (BLOCK.test(tag)) {
          flush();
          const before = lines.length;
          walk(el, f);
          if (cur) flush();
          else if (lines.length === before) lines.push([]);
        } else {
          walk(el, f);
        }
      }
    }

    walk(root, {});
    flush();
    return lines;
  }

  function lineIsBlank(line) {
    return line.every(tok => tok.type === 'text' && !tok.text.trim());
  }

  function linesToPlainText(lines) {
    return lines.map(line => line.map(tok => {
      if (tok.type === 'text') return tok.text.replace(/\u00a0/g, ' ');
      if (tok.type === 'math') return '$' + tok.latex + '$';
      return '';
    }).join('')).join('\n');
  }

  /* ---------- lines -> LaTeX ---------- */

  const TEXT_ESCAPES = {
    '\\': '\\textbackslash{}',
    '{': '\\{',
    '}': '\\}',
    '$': '\\$',
    '&': '\\&',
    '#': '\\#',
    '^': '\\textasciicircum{}',
    '_': '\\_',
    '%': '\\%',
    '~': '\\textasciitilde{}',
    '<': '\\textless{}',
    '>': '\\textgreater{}',
    '\u00a0': '~',
    '‰': '\\textperthousand{}',
    '…': '\\ldots{}',
    '°': '$^{\\circ}$',
    '−': '$-$',
    '⇌': '$\\rightleftharpoons$',
    '⇅': '$\\uparrow\\!\\downarrow$'
  };

  // Characters the exam editor leaves as they are inside formulas (°, ‰, ⇅): taught to LaTeX in the preamble.
  const MATH_UNICODE = [
    ['°', '\\ensuremath{^{\\circ}}'],
    ['‰', '\\ensuremath{\\text{\\textperthousand}}'],
    ['⇅', '\\ensuremath{\\uparrow\\!\\downarrow}']
  ];

  // Special characters typed as text are written as small formulas so pdfLaTeX accepts them.
  const SYMBOL_TEXT = {};
  (window.ME_SYMBOL_GROUPS || []).forEach(group => group.chars.forEach(s => {
    if (!(s.c in TEXT_ESCAPES)) SYMBOL_TEXT[s.c] = '$' + s.tex + '$';
  }));

  function escapeText(text) {
    let out = '';
    for (const ch of text) out += TEXT_ESCAPES[ch] || SYMBOL_TEXT[ch] || ch;
    return out;
  }

  const CJK = /[\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/;

  /*
   * opts: { title, lines, imageName(tok) -> {path, width} | null, generatedBy, cjkNote }
   */
  function toLatexDocument(opts) {
    const { title, lines } = opts;
    let hasImages = false;
    let hasCjk = CJK.test(title || '');
    let allMath = '';

    function lineToLatex(line) {
      let s = '';
      for (const tok of line) {
        if (tok.type === 'text') {
          if (CJK.test(tok.text)) hasCjk = true;
          let x = escapeText(tok.text);
          if (!x) continue;
          if (x.trim()) {
            if (tok.u) x = '\\underline{' + x + '}';
            if (tok.i) x = '\\textit{' + x + '}';
            if (tok.b) x = '\\textbf{' + x + '}';
          }
          s += x;
        } else if (tok.type === 'math') {
          allMath += tok.latex + '\n';
          s += '$' + tok.latex + '$';
        } else if (tok.type === 'image') {
          const info = opts.imageName ? opts.imageName(tok) : null;
          if (info) {
            hasImages = true;
            s += '\\includegraphics[width=' + info.width + '\\linewidth]{' + info.path + '}';
          }
        }
      }
      return s.replace(/\s+$/, '').replace(/^\s+/, '');
    }

    // Group lines into paragraphs; blank lines separate paragraphs.
    const chunks = [];
    let para = [];
    let blanks = 0;
    let started = false;
    for (const line of lines) {
      const tex = lineIsBlank(line) ? '' : lineToLatex(line);
      if (!tex) {
        if (para.length) { chunks.push(para.join(' \\\\\n')); para = []; }
        if (started) blanks++;
        continue;
      }
      if (blanks && chunks.length) {
        chunks.push(blanks > 1 ? '\\vspace{' + (blanks - 1) + '\\baselineskip}' : null);
      }
      blanks = 0;
      started = true;
      para.push(tex);
    }
    if (para.length) chunks.push(para.join(' \\\\\n'));
    const body = chunks.filter(c => c !== null).join('\n\n');

    const out = [];
    out.push('% ' + (opts.generatedBy || 'Math Editor') + ' — ' + new Date().toISOString().slice(0, 10));
    if (hasCjk) {
      out.push('% ' + (opts.cjkNote || 'Compile with XeLaTeX'));
      out.push('\\documentclass[UTF8,12pt,a4paper]{ctexart}');
    } else {
      out.push('\\documentclass[12pt,a4paper]{article}');
      out.push('\\usepackage[utf8]{inputenc}');
      out.push('\\usepackage[T1]{fontenc}');
    }
    out.push('\\usepackage{amsmath,amssymb}');
    // \xrightleftharpoons (the ⇌ button) comes from mathtools.
    if (/\\x[a-zA-Z]*harpoons|\\x[lL]eftrightarrow/.test(allMath)) out.push('\\usepackage{mathtools}');
    const unicode = MATH_UNICODE.filter(([ch]) => allMath.includes(ch));
    if (unicode.length) {
      out.push('\\usepackage{newunicodechar}');
      unicode.forEach(([ch, def]) => out.push('\\newunicodechar{' + ch + '}{' + def + '}'));
    }
    out.push('\\usepackage[margin=2.5cm]{geometry}');
    out.push('\\usepackage{parskip}');
    if (hasImages) out.push('\\usepackage{graphicx}');
    out.push('\\everymath{\\displaystyle}');
    out.push('');
    out.push('\\begin{document}');
    out.push('');
    if (title && title.trim()) {
      out.push('\\section*{' + escapeText(title.trim()) + '}');
      out.push('');
    }
    if (body) out.push(body);
    out.push('');
    out.push('\\end{document}');
    out.push('');
    return { tex: out.join('\n'), hasImages, hasCjk };
  }

  /* ---------- LaTeX -> lines (for opening .tex files) ---------- */

  const TEXT_COMMANDS = {
    textbackslash: '\\', textasciicircum: '^', textasciitilde: '~', textless: '<', textgreater: '>',
    textperthousand: '‰', ldots: '…', dots: '…', textdegree: '°', LaTeX: 'LaTeX', TeX: 'TeX',
    quad: ' ', qquad: ' ', enspace: ' ', hfill: ' ', newline: '\n', linebreak: '\n'
  };
  const FORMAT_COMMANDS = {
    textbf: 'b', textit: 'i', emph: 'i', textsl: 'i', underline: 'u',
    textrm: '', textsf: '', texttt: '', textnormal: '', mbox: '', text: '', textup: ''
  };
  const MATH_ENVS = {
    equation: null, 'equation*': null, displaymath: null, math: null,
    align: 'aligned', 'align*': 'aligned', flalign: 'aligned', 'flalign*': 'aligned',
    gather: 'gathered', 'gather*': 'gathered', multline: 'gathered', 'multline*': 'gathered',
    eqnarray: 'aligned', 'eqnarray*': 'aligned'
  };

  function stripComments(s) {
    return s.split('\n').map(line => {
      for (let i = 0; i < line.length; i++) {
        if (line[i] === '\\') { i++; continue; }
        if (line[i] === '%') return line.slice(0, i);
      }
      return line;
    }).join('\n');
  }

  // Reads {...} starting at s[i] (after optional spaces). Returns { content, end } or null.
  function readGroup(s, i) {
    while (i < s.length && /\s/.test(s[i])) i++;
    if (s[i] !== '{') return null;
    let depth = 0;
    for (let j = i; j < s.length; j++) {
      const ch = s[j];
      if (ch === '\\') { j++; continue; }
      if (ch === '{') depth++;
      else if (ch === '}') { depth--; if (depth === 0) return { content: s.slice(i + 1, j), end: j + 1 }; }
    }
    return null;
  }

  function skipOptional(s, i) {
    let j = i;
    while (j < s.length && /[ \t]/.test(s[j])) j++;
    if (s[j] !== '[') return i;
    const end = s.indexOf(']', j);
    return end < 0 ? i : end + 1;
  }

  function findClosingDollar(s, from, double) {
    for (let j = from; j < s.length; j++) {
      if (s[j] === '\\') { j++; continue; }
      if (s[j] === '$') {
        if (!double) return j;
        if (s[j + 1] === '$') return j;
      }
    }
    return -1;
  }

  function parseInline(s, fmt, ctx) {
    let i = 0;
    let buf = '';
    const emit = () => { if (buf) { ctx.text(buf, fmt); buf = ''; } };

    while (i < s.length) {
      const ch = s[i];
      if (ch === '$') {
        const dbl = s[i + 1] === '$';
        const open = dbl ? 2 : 1;
        const end = findClosingDollar(s, i + open, dbl);
        if (end < 0) { buf += ch; i++; continue; }
        emit();
        ctx.math(s.slice(i + open, end));
        i = end + open;
        continue;
      }
      if (ch === '\\') {
        const next = s[i + 1];
        if (next === '(' || next === '[') {
          const close = next === '(' ? '\\)' : '\\]';
          const end = s.indexOf(close, i + 2);
          if (end >= 0) { emit(); ctx.math(s.slice(i + 2, end)); i = end + 2; continue; }
        }
        if (next === '\\') { emit(); ctx.newline(); i = skipOptional(s, i + 2); continue; }
        if (next !== undefined && '{}$&#_%'.indexOf(next) >= 0) { buf += next; i += 2; continue; }
        if (next === ' ' || next === ',' || next === ';' || next === ':') { buf += ' '; i += 2; continue; }
        const m = /^\\([a-zA-Z@]+\*?)/.exec(s.slice(i));
        if (!m) { i += 2; continue; }
        const name = m[1];
        i += m[0].length;

        if (name === 'begin') {
          const g = readGroup(s, i);
          if (g) {
            const env = g.content.trim();
            const endTag = '\\end{' + env + '}';
            const endIdx = s.indexOf(endTag, g.end);
            if (env in MATH_ENVS && endIdx >= 0) {
              emit();
              let inner = s.slice(g.end, endIdx).replace(/\\(label|tag)\{[^}]*\}/g, '').replace(/\\nonumber|\\notag/g, '');
              const wrap = MATH_ENVS[env];
              if (wrap) inner = '\\begin{' + wrap + '}' + inner + '\\end{' + wrap + '}';
              ctx.math(inner);
              i = endIdx + endTag.length;
              continue;
            }
            if (env === 'itemize' || env === 'enumerate') emit();
            i = g.end;
            if (env === 'tabular' || env === 'array') { const spec = readGroup(s, i); if (spec) i = spec.end; }
            continue;
          }
          continue;
        }
        if (name === 'end') { const g = readGroup(s, i); if (g) i = g.end; continue; }
        if (name === 'item') { emit(); ctx.newline(); buf += '• '; i = skipOptional(s, i); continue; }
        if (name in FORMAT_COMMANDS) {
          const g = readGroup(s, i);
          if (g) {
            emit();
            const f = { b: fmt.b, i: fmt.i, u: fmt.u };
            const key = FORMAT_COMMANDS[name];
            if (key) f[key] = true;
            parseInline(g.content, f, ctx);
            i = g.end;
          }
          continue;
        }
        if (name in TEXT_COMMANDS) {
          const value = TEXT_COMMANDS[name];
          if (value === '\n') { emit(); ctx.newline(); } else buf += value;
          if (s.slice(i, i + 2) === '{}') i += 2;
          continue;
        }
        if (name === 'includegraphics') {
          i = skipOptional(s, i);
          const g = readGroup(s, i);
          if (g) i = g.end;
          emit();
          ctx.image();
          continue;
        }
        // Unknown command: drop the command, keep the text of its argument (if any).
        continue;
      }
      if (ch === '~') { buf += '\u00a0'; i++; continue; }
      if (ch === '{' || ch === '}') { i++; continue; }
      if (ch === '&') { buf += ' '; i++; continue; }
      buf += ch;
      i++;
    }
    emit();
  }

  function cleanLine(line) {
    // Collapse whitespace as LaTeX does, and trim the ends of the line.
    const out = [];
    for (const tok of line) {
      if (tok.type === 'text') {
        const text = tok.text.replace(/[ \t\n\r]+/g, ' ');
        if (text) out.push(Object.assign({}, tok, { text }));
      } else out.push(tok);
    }
    if (out.length && out[0].type === 'text') out[0].text = out[0].text.replace(/^ +/, '');
    const last = out[out.length - 1];
    if (last && last.type === 'text') last.text = last.text.replace(/ +$/, '');
    return out.filter(tok => tok.type !== 'text' || tok.text);
  }

  function parseParagraph(p, imageLabel) {
    const lines = [[]];
    const cur = () => lines[lines.length - 1];
    const ctx = {
      text(text, fmt) { cur().push({ type: 'text', text, b: !!fmt.b, i: !!fmt.i, u: !!fmt.u }); },
      math(latex) { latex = trimLatex(latex); if (latex) cur().push({ type: 'math', latex }); },
      newline() { lines.push([]); },
      image() { cur().push({ type: 'text', text: imageLabel || '[image]', b: false, i: false, u: false }); }
    };
    parseInline(p, {}, ctx);
    const cleaned = lines.map(cleanLine);
    // Drop empty lines produced by a trailing \\ or leading \item.
    while (cleaned.length > 1 && !cleaned[cleaned.length - 1].length) cleaned.pop();
    while (cleaned.length > 1 && !cleaned[0].length) cleaned.shift();
    return cleaned;
  }

  function parseDocument(src, imageLabel) {
    src = src.replace(/\r\n?/g, '\n');
    let body = src;
    const docMatch = src.match(/\\begin\{document\}([\s\S]*?)\\end\{document\}/);
    if (docMatch) body = docMatch[1];
    body = stripComments(body);

    let title = '';
    const titleMatch = /\\(?:section|title|subsection)\*?\s*\{/.exec(body);
    if (titleMatch && !body.slice(0, titleMatch.index).trim()) {
      const g = readGroup(body, titleMatch.index + titleMatch[0].length - 1);
      if (g) {
        const parts = [];
        parseInline(g.content, {}, {
          text: t => parts.push(t), math: l => parts.push('$' + l + '$'), newline: () => parts.push(' '), image: () => {}
        });
        title = parts.join('').replace(/\s+/g, ' ').trim();
        body = body.slice(g.end);
      }
    }

    body = body
      .replace(/\\vspace\*?\{\s*(\d*)\s*\\baselineskip\s*\}/g, (_, n) => '\n\n' + '\\@blankline\n\n'.repeat(Math.max(1, parseInt(n, 10) || 1)))
      .replace(/\\vspace\*?\{[^}]*\}/g, '\n\n')
      .replace(/\\(?:big|med|small)skip\b/g, '\n\n')
      .replace(/\\par\b/g, '\n\n')
      .replace(/\\(?:maketitle|noindent|newpage|clearpage|centering|tableofcontents)\b/g, '');

    const lines = [];
    let extraBlanks = 0;
    for (const p of body.split(/\n[ \t]*\n/)) {
      if (!p.trim()) continue;
      if (p.trim() === '\\@blankline') { extraBlanks++; continue; }
      const parsed = parseParagraph(p, imageLabel);
      if (parsed.length === 1 && !parsed[0].length) continue;
      // One blank line separates paragraphs; \vspace adds more.
      if (lines.length) for (let k = 0; k <= extraBlanks; k++) lines.push([]);
      extraBlanks = 0;
      for (const line of parsed) lines.push(line);
    }
    return { title, lines };
  }

  /* ---------- plain text with $...$ -> tokens (for pasting) ---------- */

  const INLINE_MATH = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$(?=[^\s$])((?:\\\$|[^$\n])+?)(?<=[^\s\\])\$(?!\d)/g;

  function splitTextAndMath(text) {
    const out = [];
    let last = 0;
    let m;
    INLINE_MATH.lastIndex = 0;
    while ((m = INLINE_MATH.exec(text))) {
      if (m.index > last) out.push({ type: 'text', text: text.slice(last, m.index) });
      const latex = trimLatex(m[1] || m[2] || m[3] || m[4] || '');
      if (latex) out.push({ type: 'math', latex });
      last = INLINE_MATH.lastIndex;
    }
    if (last < text.length) out.push({ type: 'text', text: text.slice(last) });
    return out;
  }

  window.ME_LATEX = {
    docToLines,
    lineIsBlank,
    linesToPlainText,
    escapeText,
    toLatexDocument,
    parseDocument,
    splitTextAndMath,
    trimLatex
  };
})();
