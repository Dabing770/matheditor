/*
 * Conversion between the editor content and LaTeX.
 * The editor is read as a list of lines; each line is a list of tokens:
 *   { type: 'text', text, b, i, u, s }   plain text with optional bold/italic/underline and size s (pt)
 *   { type: 'math', latex, s }           a formula
 *   { type: 'image', src, el }           a pasted picture, graph (plot), drawing (drawing) or data chart (fit): spec JSON
 * A line can also say what kind of line it is (properties of the array):
 *   line.h = 1–3                         a heading
 *   line.list = 'ul' | 'ol', line.depth  an item of a bulleted or numbered list (depth 0 = not nested)
 *   line.pb = true                       a page break (the line has no tokens)
 */
(function () {
  'use strict';

  const BLOCK = /^(DIV|P|LI|UL|OL|H[1-6]|BLOCKQUOTE|PRE|TABLE|TBODY|TR|SECTION|ARTICLE|HEADER|FOOTER)$/;

  // Trims a formula without breaking a trailing "\ " (a typed space): "x\ " must not become "x\".
  function trimLatex(latex) {
    return latex.replace(/^\s+/, '').replace(/(\\?)\s+$/, (m, bs) => (bs ? '\\ ' : ''));
  }

  /* ---------- kinds of lines ---------- */

  function lineMeta(line) {
    const m = {};
    if (!line) return m;
    if (line.pb) m.pb = true;
    else if (line.list) { m.list = line.list === 'ol' ? 'ol' : 'ul'; m.depth = Math.max(0, line.depth | 0); }
    else if (line.h) m.h = Math.max(1, Math.min(3, line.h | 0));
    return m;
  }

  function hasMeta(line) {
    return !!(line && (line.pb || line.list || line.h));
  }

  // The number of each item of a numbered list (0 for other lines), as the page shows it.
  function listNumbers(lines) {
    const out = [];
    let stack = [];
    lines.forEach(line => {
      if (!line.list) { stack = []; out.push(0); return; }
      const d = Math.max(0, line.depth | 0);
      if (stack.length > d + 1) stack.length = d + 1;
      const top = stack[d];
      if (!top || top.kind !== line.list) stack[d] = { kind: line.list, n: 1 };
      else top.n++;
      stack.length = d + 1;
      out.push(stack[d].n);
    });
    return out;
  }

  // A font size set in the editor (style="font-size: 14pt"), in points; null for the normal size.
  function readSize(el) {
    const fs = el.style && el.style.fontSize;
    if (!fs) return null;
    const m = /^([\d.]+)(pt|px)$/.exec(fs.trim());
    if (!m) return null;
    const pt = parseFloat(m[1]) * (m[2] === 'px' ? 0.75 : 1);
    return pt > 0 ? Math.round(pt * 2) / 2 : null;
  }

  /* ---------- editor DOM -> lines ---------- */

  function docToLines(root) {
    const lines = [];
    let cur = null;
    let meta = {};
    const ensure = () => { if (!cur) cur = Object.assign([], meta); };
    const flush = () => { if (cur) { lines.push(cur); cur = null; } };

    function pushText(text, fmt) {
      ensure();
      const last = cur[cur.length - 1];
      if (last && last.type === 'text' && !!last.b === !!fmt.b && !!last.i === !!fmt.i && !!last.u === !!fmt.u && (last.s || 0) === (fmt.s || 0)) {
        last.text += text;
      } else {
        const tok = { type: 'text', text, b: !!fmt.b, i: !!fmt.i, u: !!fmt.u };
        if (fmt.s) tok.s = fmt.s;
        cur.push(tok);
      }
    }

    // How many lists an item is nested in, counting from `root`.
    function listDepth(li) {
      let d = -1;
      for (let n = li.parentNode; n && n !== root; n = n.parentNode) if (n.tagName === 'UL' || n.tagName === 'OL') d++;
      return Math.max(0, d);
    }

    function blockMeta(el, outer) {
      const tag = el.tagName;
      if (/^H[1-6]$/.test(tag)) return { h: Math.min(3, Number(tag[1])) };
      if (tag === 'LI') {
        let list = el.parentNode;
        while (list && list !== root && list.tagName !== 'UL' && list.tagName !== 'OL') list = list.parentNode;
        return { list: list && list.tagName === 'OL' ? 'ol' : 'ul', depth: listDepth(el) };
      }
      return outer;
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
        if (tag === 'HR') {
          // Only the editor's own page breaks; other rules (from pasted pages) are left out.
          if (el.classList.contains('page-break')) { flush(); lines.push(Object.assign([], { pb: true })); }
          continue;
        }
        if (tag === 'IMG') {
          if (el.classList.contains('math') && el.dataset.latex) {
            ensure();
            const tok = { type: 'math', latex: el.dataset.latex, el };
            if (fmt.s) tok.s = fmt.s;
            cur.push(tok);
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

        const f = { b: fmt.b, i: fmt.i, u: fmt.u, s: fmt.s };
        if (tag === 'B' || tag === 'STRONG') f.b = true;
        if (tag === 'I' || tag === 'EM') f.i = true;
        if (tag === 'U') f.u = true;
        const st = el.style;
        if (st) {
          if (st.fontWeight === 'bold' || parseInt(st.fontWeight, 10) >= 600) f.b = true;
          if (st.fontStyle === 'italic') f.i = true;
          if ((st.textDecoration || st.textDecorationLine || '').indexOf('underline') >= 0) f.u = true;
          const size = readSize(el);
          if (size) f.s = size === 12 ? undefined : size;
        }

        if (BLOCK.test(tag)) {
          flush();
          const outer = meta;
          meta = blockMeta(el, outer);
          const before = lines.length;
          walk(el, f);
          if (cur) flush();
          else if (lines.length === before && tag !== 'UL' && tag !== 'OL') lines.push(Object.assign([], meta));
          meta = outer;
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
    return !hasMeta(line) && line.every(tok => tok.type === 'text' && !tok.text.trim());
  }

  // Lists keep a "\u2022 " or "1. " in front, so they still read as lists in plain text.
  function linesToPlainText(lines) {
    const nums = listNumbers(lines);
    return lines.map((line, idx) => {
      let prefix = '';
      if (line.list) prefix = '  '.repeat(Math.max(0, line.depth | 0)) + (line.list === 'ol' ? nums[idx] + '. ' : '\u2022 ');
      return prefix + line.map(tok => {
        if (tok.type === 'text') return tok.text.replace(/\u00a0/g, ' ');
        if (tok.type === 'math') return '$' + tok.latex + '$';
        return '';
      }).join('');
    }).join('\n');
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

  // LaTeX has a fixed set of sizes; each stands for the editor size nearest to it (12 pt is normal).
  const SIZE_COMMANDS = [[6, 'tiny'], [8, 'scriptsize'], [10, 'footnotesize'], [11, 'small'], [12, ''],
    [14, 'large'], [18, 'Large'], [20, 'LARGE'], [24, 'huge'], [30, 'Huge']];
  const SIZE_PT = { normalsize: 0 };
  SIZE_COMMANDS.forEach(([pt, name]) => { if (name) SIZE_PT[name] = pt; });

  function sizeCommand(pt) {
    if (!pt) return '';
    let best = SIZE_COMMANDS[0];
    for (const c of SIZE_COMMANDS) if (Math.abs(c[0] - pt) < Math.abs(best[0] - pt)) best = c;
    return best[1];
  }

  const HEADING_COMMANDS = ['section', 'subsection', 'subsubsection'];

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
        const size = sizeCommand(tok.s);
        if (tok.type === 'text') {
          if (CJK.test(tok.text)) hasCjk = true;
          let x = escapeText(tok.text);
          if (!x) continue;
          if (x.trim()) {
            if (tok.u) x = '\\underline{' + x + '}';
            if (tok.i) x = '\\textit{' + x + '}';
            if (tok.b) x = '\\textbf{' + x + '}';
            if (size) x = '{\\' + size + ' ' + x + '}';
          }
          s += x;
        } else if (tok.type === 'math') {
          allMath += tok.latex + '\n';
          s += size ? '{\\' + size + ' $' + tok.latex + '$}' : '$' + tok.latex + '$';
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

    /*
     * Lines next to each other form a paragraph (joined with \\); blank lines separate paragraphs,
     * and more than one adds space. Headings, lists and page breaks are blocks of their own: they
     * follow the line before with a plain line break, so reading the file back adds no blank lines.
     */
    let body = '';
    let blanks = 0;
    let para = [];
    let listBuf = null;  // lines of the list being written
    const lists = [];    // its open environments, outermost first

    function emit(block) {
      if (body) body += blanks === 0 ? '\n' : '\n\n' + (blanks > 1 ? '\\vspace{' + (blanks - 1) + '\\baselineskip}\n\n' : '');
      body += block;
      blanks = 0;
    }
    function flushPara() {
      if (para.length) { emit(para.join(' \\\\\n')); para = []; }
    }
    function closeLists(keep) {
      while (lists.length > keep) listBuf.push('  '.repeat(lists.length - 1) + '\\end{' + lists.pop() + '}');
      if (!keep && listBuf) { emit(listBuf.join('\n')); listBuf = null; }
    }

    for (const line of lines) {
      if (line.list) {
        flushPara();
        if (!listBuf) listBuf = []; // written out (after the blank lines before it) when the list ends
        const env = line.list === 'ol' ? 'enumerate' : 'itemize';
        const d = Math.min(Math.max(0, line.depth | 0), 3); // LaTeX nests lists four deep
        if (lists.length > d + 1) closeLists(d + 1);
        if (lists.length === d + 1 && lists[d] !== env) closeLists(d);
        while (lists.length < d + 1) { listBuf.push('  '.repeat(lists.length) + '\\begin{' + env + '}'); lists.push(env); }
        const tex = lineToLatex(line);
        // "\item [x]" would read [x] as the item's label.
        listBuf.push('  '.repeat(d + 1) + '\\item' + (tex ? ' ' + (tex[0] === '[' ? '{}' : '') + tex : ' \\mbox{}'));
        continue;
      }
      if (listBuf) {
        // A list ends where something else starts; text right after it must not join the last item.
        const blank = lineIsBlank(line);
        closeLists(0);
        if (blank) { blanks++; continue; }
      }
      if (line.pb) { flushPara(); emit('\\newpage'); continue; }
      if (line.h) {
        flushPara();
        emit('\\' + HEADING_COMMANDS[Math.min(3, line.h) - 1] + '*{' + lineToLatex(line) + '}');
        continue;
      }
      const tex = lineIsBlank(line) ? '' : lineToLatex(line);
      if (!tex) {
        flushPara();
        if (body) blanks++;
        continue;
      }
      para.push(tex);
    }
    flushPara();
    closeLists(0);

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
    // The name is the title (\maketitle); \section is left for the document's own headings.
    if (title && title.trim()) {
      out.push('\\title{' + escapeText(title.trim()) + '}');
      out.push('\\date{}');
      out.push('\\maketitle');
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

  // Heading commands and their level; a file's own top level becomes the editor's Heading 1.
  const HEADING_LEVEL = { part: 0, chapter: 0, section: 1, subsection: 2, subsubsection: 3, paragraph: 4, subparagraph: 5 };
  const HEADING_RE = /\\(part|chapter|section|subsection|subsubsection|paragraph|subparagraph)\*?\s*(?:\[[^\]]*\])?\s*\{/g;
  const LIST_ENVS = { itemize: 'ul', enumerate: 'ol', description: 'ul' };
  const own = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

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
        ctx.math(s.slice(i + open, end), fmt);
        i = end + open;
        continue;
      }
      if (ch === '\\') {
        const next = s[i + 1];
        if (next === '(' || next === '[') {
          const close = next === '(' ? '\\)' : '\\]';
          const end = s.indexOf(close, i + 2);
          if (end >= 0) { emit(); ctx.math(s.slice(i + 2, end), fmt); i = end + 2; continue; }
        }
        if (next === '\\') { emit(); ctx.newline(); i = skipOptional(s, i + 2); continue; }
        if (next !== undefined && '{}$&#_%'.indexOf(next) >= 0) { buf += next; i += 2; continue; }
        if (next === ' ' || next === ',' || next === ';' || next === ':') { buf += ' '; i += 2; continue; }
        const m = /^\\([a-zA-Z@]+\*?)/.exec(s.slice(i));
        if (!m) { i += 2; continue; }
        const name = m[1];
        i += m[0].length;
        // As in LaTeX, the spaces (and one line end) after a command word are not text.
        const gap = /^[ \t]*(?:\n[ \t]*)?/.exec(s.slice(i));
        if (gap) i += gap[0].length;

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
              ctx.math(inner, fmt);
              i = endIdx + endTag.length;
              continue;
            }
            if (own(LIST_ENVS, env)) { emit(); if (ctx.listBegin) ctx.listBegin(LIST_ENVS[env]); }
            i = g.end;
            if (env === 'tabular' || env === 'array') { const spec = readGroup(s, i); if (spec) i = spec.end; }
            continue;
          }
          continue;
        }
        if (name === 'end') {
          const g = readGroup(s, i);
          if (g) {
            i = g.end;
            if (own(LIST_ENVS, g.content.trim())) { emit(); if (ctx.listEnd) ctx.listEnd(); }
          }
          continue;
        }
        if (name === 'item') {
          emit();
          if (ctx.item) ctx.item(); else { ctx.newline(); buf += '• '; }
          i = skipOptional(s, i);
          continue;
        }
        const bare = name.replace(/\*$/, '');
        if (own(HEADING_LEVEL, bare)) {
          i = skipOptional(s, i);
          const g = readGroup(s, i);
          if (g) {
            emit();
            if (ctx.heading) ctx.heading(HEADING_LEVEL[bare], g.content);
            else parseInline(g.content, fmt, ctx);
            i = g.end;
          }
          continue;
        }
        if (bare === 'newpage' || bare === 'clearpage' || bare === 'pagebreak') {
          emit();
          if (ctx.pageBreak) ctx.pageBreak();
          i = skipOptional(s, i);
          continue;
        }
        if (own(SIZE_PT, name)) {
          // \large and the like: the rest of the group gets that size.
          emit();
          fmt = Object.assign({}, fmt, { s: SIZE_PT[name] || undefined });
          continue;
        }
        if (name in FORMAT_COMMANDS) {
          const g = readGroup(s, i);
          if (g) {
            emit();
            const f = { b: fmt.b, i: fmt.i, u: fmt.u, s: fmt.s };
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
      if (ch === '{') {
        // A group: what it sets (a size, for example) ends with it.
        const g = readGroup(s, i);
        if (g) { emit(); parseInline(g.content, fmt, ctx); i = g.end; continue; }
        i++;
        continue;
      }
      if (ch === '}') { i++; continue; }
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
        let text = tok.text.replace(/[ \t\n\r]+/g, ' ');
        // One space between two pieces of text, not two.
        const prev = out[out.length - 1];
        if (prev && prev.type === 'text' && / $/.test(prev.text)) text = text.replace(/^ /, '');
        if (text) out.push(Object.assign({}, tok, { text }));
      } else out.push(tok);
    }
    while (out.length && out[0].type === 'text') {
      out[0].text = out[0].text.replace(/^ +/, '');
      if (out[0].text) break;
      out.shift();
    }
    while (out.length && out[out.length - 1].type === 'text') {
      const last = out[out.length - 1];
      last.text = last.text.replace(/ +$/, '');
      if (last.text) break;
      out.pop();
    }
    return out;
  }

  /*
   * state (shared by the paragraphs of one file): { lists: open list kinds, top: level of Heading 1 }
   * Headings, list items and page breaks start lines of their own.
   */
  function parseParagraph(p, imageLabel, state) {
    const lines = [[]];
    const cur = () => lines[lines.length - 1];
    // Starts a line of the given kind, unless the current line is still empty and plain.
    const fresh = kind => {
      const c = cur();
      // Line ends and indentation between \item, \end and the like do not make a line of text.
      if (c.every(tok => tok.type === 'text' && !tok.text.trim())) c.length = 0;
      if (c.length || hasMeta(c)) lines.push(Object.assign([], kind));
      else Object.assign(c, kind);
    };
    const ctx = {
      text(text, fmt) {
        const tok = { type: 'text', text, b: !!fmt.b, i: !!fmt.i, u: !!fmt.u };
        if (fmt.s) tok.s = fmt.s;
        cur().push(tok);
      },
      math(latex, fmt) {
        latex = trimLatex(latex);
        if (!latex) return;
        const tok = { type: 'math', latex };
        if (fmt && fmt.s) tok.s = fmt.s;
        cur().push(tok);
      },
      newline() { lines.push([]); },
      image() { cur().push({ type: 'text', text: imageLabel || '[image]', b: false, i: false, u: false }); },
      heading(level, content) {
        fresh({ h: Math.max(1, Math.min(3, level - state.top + 1)) });
        parseInline(content, {}, ctx);
        fresh({});
      },
      listBegin(kind) { state.lists.push(kind); },
      listEnd() { state.lists.pop(); fresh({}); },
      item() {
        if (!state.lists.length) { fresh({}); return; }
        fresh({ list: state.lists[state.lists.length - 1], depth: state.lists.length - 1 });
      },
      pageBreak() { fresh({ pb: true }); fresh({}); }
    };
    parseInline(p, {}, ctx);
    const cleaned = lines.map(line => Object.assign(cleanLine(line), lineMeta(line)));
    // Drop empty lines produced by a trailing \\ or leading \item (lines of a kind stay).
    const droppable = line => !line.length && !hasMeta(line);
    while (cleaned.length > 1 && droppable(cleaned[cleaned.length - 1])) cleaned.pop();
    while (cleaned.length > 1 && droppable(cleaned[0])) cleaned.shift();
    return cleaned;
  }

  function parseDocument(src, imageLabel) {
    src = src.replace(/\r\n?/g, '\n');
    let body = src;
    const docMatch = src.match(/\\begin\{document\}([\s\S]*?)\\end\{document\}/);
    if (docMatch) body = docMatch[1];
    body = stripComments(body);

    // The name: \title{…} (this editor, and most files), or a single \section at the very top
    // (files saved by earlier versions of this editor).
    let title = '';
    let titleMatch = /\\title\s*\{/.exec(body);
    if (!titleMatch && !/\\maketitle/.test(body)) {
      const first = /\\section\*?\s*\{/.exec(body);
      if (first && !body.slice(0, first.index).trim() && (body.match(/\\section\b/g) || []).length === 1) titleMatch = first;
    }
    if (titleMatch && (titleMatch[0].startsWith('\\title') || !body.slice(0, titleMatch.index).trim())) {
      const g = readGroup(body, titleMatch.index + titleMatch[0].length - 1);
      if (g) {
        const parts = [];
        parseInline(g.content, {}, {
          text: t => parts.push(t), math: l => parts.push('$' + l + '$'), newline: () => parts.push(' '), image: () => {}
        });
        title = parts.join('').replace(/\s+/g, ' ').trim();
        body = body.slice(0, titleMatch.index) + body.slice(g.end);
      }
    }

    body = body
      .replace(/\\(?:date|author)\s*\{[^{}]*\}/g, '')
      .replace(/\\vspace\*?\{\s*(\d*)\s*\\baselineskip\s*\}/g, (_, n) => '\n\n' + '\\@blankline\n\n'.repeat(Math.max(1, parseInt(n, 10) || 1)))
      .replace(/\\vspace\*?\{[^}]*\}/g, '\n\n')
      .replace(/\\(?:big|med|small)skip\b/g, '\n\n')
      .replace(/\\par\b/g, '\n\n')
      .replace(/\\(?:maketitle|noindent|centering|tableofcontents)\b/g, '');

    // The file's highest heading level becomes Heading 1.
    const state = { lists: [], top: 9 };
    let m;
    HEADING_RE.lastIndex = 0;
    while ((m = HEADING_RE.exec(body))) state.top = Math.min(state.top, HEADING_LEVEL[m[1]]);

    const lines = [];
    let extraBlanks = 0;
    for (const p of body.split(/\n[ \t]*\n/)) {
      if (!p.trim()) continue;
      if (p.trim() === '\\@blankline') { extraBlanks++; continue; }
      const parsed = parseParagraph(p, imageLabel, state);
      if (parsed.length === 1 && !parsed[0].length && !hasMeta(parsed[0])) continue;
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
    lineMeta,
    hasMeta,
    listNumbers,
    lineIsBlank,
    linesToPlainText,
    escapeText,
    toLatexDocument,
    parseDocument,
    splitTextAndMath,
    trimLatex
  };
})();
