/*
 * Function graphs.
 * - compile(text): reads a formula as the formula editor writes it (\frac{1}{x}, \sin\left(x\right),
 *   \sqrt{x}, e^{x}, \left|x\right|, 3{,}5 …) or as plain text (sin(x), x^2-2x, sqrt(x)) and returns f(x).
 * - render(spec): draws the graph on a canvas.
 * - open(spec, target): the dialog where a graph is made or changed.
 */
(function () {
  'use strict';

  const FUNCS = {
    sin: Math.sin, cos: Math.cos, tan: Math.tan,
    cot: x => 1 / Math.tan(x), sec: x => 1 / Math.cos(x), csc: x => 1 / Math.sin(x),
    arcsin: Math.asin, arccos: Math.acos, arctan: Math.atan,
    sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
    ln: Math.log, lg: Math.log10, log: Math.log10, exp: Math.exp,
    abs: Math.abs, sqrt: Math.sqrt, sgn: Math.sign, sign: Math.sign
  };
  const INVERSE = { sin: 'arcsin', cos: 'arccos', tan: 'arctan' };
  // For plain text: longest names first, so "sinh" is not read as "sin" + "h".
  const PLAIN_NAMES = Object.keys(FUNCS).concat(['pi']).sort((a, b) => b.length - a.length);

  function parseError(code, token) {
    const err = new Error(code);
    err.code = code;
    err.token = token || '';
    return err;
  }

  function tokenize(s) {
    const toks = [];
    let i = 0;
    const push = (t, extra) => toks.push(Object.assign({ t, s: t }, extra));

    while (i < s.length) {
      const ch = s[i];
      if (/\s/.test(ch)) { i++; continue; }

      if (ch === '\\') {
        const m = /^\\([a-zA-Z]+)/.exec(s.slice(i));
        if (!m) {
          const nx = s[i + 1];
          if (nx === undefined) throw parseError('end');
          if (' ,;:!'.indexOf(nx) >= 0) { i += 2; continue; } // spacing commands
          if (nx === '{') { push('(', { s: '\\{' }); i += 2; continue; }
          if (nx === '}') { push(')', { s: '\\}' }); i += 2; continue; }
          throw parseError('unknown', '\\' + nx);
        }
        const name = m[1];
        i += m[0].length;
        if (name === 'left' || name === 'right') {
          while (s[i] === ' ') i++;
          let d = s[i];
          if (d === undefined) throw parseError('end');
          if (d === '\\') {
            const m2 = /^\\([a-zA-Z]+|.)/.exec(s.slice(i));
            d = m2[1];
            i += m2[0].length;
          } else i++;
          if (d === '.') continue;
          if (d === '|' || d === 'vert' || d === 'lvert' || d === 'rvert') push('|', { side: name, s: '|' });
          else push(name === 'left' ? '(' : ')', { s: d });
          continue;
        }
        if (name === 'sqrt') { push('sqrt', { s: '\\sqrt' }); continue; } // before FUNCS: \sqrt[n]{…}
        if (name in FUNCS) { push('fn', { name, s: '\\' + name }); continue; }
        if (name === 'operatorname' || name === 'mathrm' || name === 'text' || name === 'mathit') {
          const g = /^\s*\{\s*([a-zA-Z]+)\s*\}/.exec(s.slice(i));
          if (!g) throw parseError('unknown', '\\' + name);
          i += g[0].length;
          if (g[1] in FUNCS) push('fn', { name: g[1], s: g[1] });
          else if (g[1] === 'e') push('num', { v: Math.E, s: 'e' });
          else if (g[1] === 'x') push('x');
          else throw parseError('unknown', g[1]);
          continue;
        }
        if (name === 'pi') { push('num', { v: Math.PI, s: 'π' }); continue; }
        if (name === 'cdot' || name === 'times' || name === 'ast') { push('*', { s: '·' }); continue; }
        if (name === 'div') { push('/', { s: '÷' }); continue; }
        if (name === 'frac' || name === 'dfrac' || name === 'tfrac') { push('frac', { s: '\\frac' }); continue; }
        if (name === 'lvert' || name === 'rvert' || name === 'vert') { push('|'); continue; }
        throw parseError('unknown', '\\' + name);
      }

      if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(s[i + 1] || ''))) {
        let j = i;
        let num = '';
        let dot = false;
        while (j < s.length) {
          if (/[0-9]/.test(s[j])) { num += s[j]; j++; continue; }
          if (!dot && (s[j] === '.' || s[j] === ',') && /[0-9]/.test(s[j + 1] || '')) { num += '.'; dot = true; j++; continue; }
          if (!dot && s.startsWith('{,}', j) && /[0-9]/.test(s[j + 3] || '')) { num += '.'; dot = true; j += 3; continue; }
          break;
        }
        push('num', { v: parseFloat(num), s: num });
        i = j;
        continue;
      }

      if (/[a-zA-Z]/.test(ch)) {
        const rest = s.slice(i);
        const name = PLAIN_NAMES.find(n => rest.startsWith(n));
        if (name) {
          i += name.length;
          if (name === 'pi') push('num', { v: Math.PI, s: 'π' });
          else push('fn', { name, s: name });
          continue;
        }
        if (ch === 'x') push('x');
        else if (ch === 'e') push('num', { v: Math.E, s: 'e' });
        else throw parseError('unknown', ch);
        i++;
        continue;
      }

      if (ch === 'π') { push('num', { v: Math.PI, s: 'π' }); i++; continue; }
      if (ch === '√') { push('sqrt', { s: '√' }); i++; continue; }
      if (ch === '²' || ch === '³') { push('^'); push('num', { v: ch === '²' ? 2 : 3, s: ch }); i++; continue; }
      const SIMPLE = {
        '+': '+', '-': '-', '−': '-', '*': '*', '·': '*', '⋅': '*', '×': '*', '/': '/', ':': '/', '÷': '/',
        '^': '^', '_': '_', '(': '(', ')': ')', '[': '(', ']': ')', '{': '{', '}': '}', '|': '|'
      };
      if (ch in SIMPLE) { push(SIMPLE[ch], { s: ch }); i++; continue; }
      throw parseError('unknown', ch);
    }
    return toks;
  }

  // Real powers of negative numbers: (−8)^(1/3) = −2, as on paper.
  function powReal(b, e) {
    if (b >= 0 || Number.isInteger(e)) return Math.pow(b, e);
    for (const q of [3, 5, 7, 9]) {
      const p = e * q;
      const r = Math.round(p);
      if (Math.abs(p - r) < 1e-9) return (r % 2 ? -1 : 1) * Math.pow(-b, e);
    }
    return NaN;
  }

  function root(v, n) {
    if (n === 2) return Math.sqrt(v);
    if (v < 0 && Number.isInteger(n) && n % 2 === 1) return -Math.pow(-v, 1 / n);
    return Math.pow(v, 1 / n);
  }

  function compile(src) {
    let text = String(src || '');
    // "f(x) = …" or "y = …": use what is right of the last "=".
    const eq = text.lastIndexOf('=');
    if (eq >= 0) text = text.slice(eq + 1);
    const toks = tokenize(text);
    if (!toks.length) throw parseError('empty');
    let i = 0;
    const peek = () => toks[i];
    const take = () => toks[i++];
    const expect = t => {
      const k = take();
      if (!k) throw parseError(t === ')' || t === '}' || t === '|' ? 'bracket' : 'end');
      if (k.t !== t) throw parseError('unexpected', k.s);
      return k;
    };
    const STARTS = new Set(['num', 'x', '(', '{', 'fn', 'frac', 'sqrt']);
    const starts = k => !!k && (STARTS.has(k.t) || (k.t === '|' && k.side === 'left'));

    function expr() {
      let a = term();
      while (peek() && (peek().t === '+' || peek().t === '-')) {
        const op = take().t;
        const b = term();
        const l = a;
        a = op === '+' ? x => l(x) + b(x) : x => l(x) - b(x);
      }
      return a;
    }

    function term() {
      let a = unary();
      for (;;) {
        const k = peek();
        if (k && (k.t === '*' || k.t === '/')) {
          take();
          const b = unary();
          const l = a;
          a = k.t === '*' ? x => l(x) * b(x) : x => l(x) / b(x);
        } else if (starts(k)) {
          const b = power(); // implicit multiplication: 2x, x\sin x, (x+1)(x-1)
          const l = a;
          a = x => l(x) * b(x);
        } else return a;
      }
    }

    function unary() {
      const k = peek();
      if (k && (k.t === '-' || k.t === '+')) {
        take();
        const a = unary();
        return k.t === '-' ? x => -a(x) : a;
      }
      return power();
    }

    function power() {
      const base = primary();
      if (peek() && peek().t === '^') {
        take();
        const e = exponent();
        return x => powReal(base(x), e(x));
      }
      return base;
    }

    function exponent() {
      const k = peek();
      if (!k) throw parseError('end');
      if (k.t === '-' || k.t === '+') {
        take();
        const e = exponent();
        return k.t === '-' ? x => -e(x) : e;
      }
      return power();
    }

    function group() {
      const k = peek();
      if (k && k.t === '{') { take(); const e = expr(); expect('}'); return e; }
      return primary();
    }

    function fnArgument() {
      const k = peek();
      if (!k) throw parseError('end');
      if (k.t === '(' || k.t === '{' || k.t === '|') return primary();
      // \sin 2x is sin(2x): factors without an operator, up to the next function.
      let a = power();
      while (starts(peek()) && peek().t !== 'fn') {
        const b = power();
        const l = a;
        a = x => l(x) * b(x);
      }
      return a;
    }

    function constant(f) {
      const a = f(0.3712), b = f(1.9137);
      return a === b ? a : null;
    }

    function primary() {
      const k = take();
      if (!k) throw parseError('end');
      switch (k.t) {
        case 'num': { const v = k.v; return () => v; }
        case 'x': return x => x;
        case '(': { const e = expr(); expect(')'); return e; }
        case '{': { const e = expr(); expect('}'); return e; }
        case '|': { const e = expr(); expect('|'); return x => Math.abs(e(x)); }
        case 'frac': { const a = group(); const b = group(); return x => a(x) / b(x); }
        case 'sqrt': {
          let n = null;
          if (peek() && peek().t === '(' && peek().s === '[') { take(); n = expr(); expect(')'); }
          const a = group();
          if (n) return x => root(a(x), n(x));
          return x => Math.sqrt(a(x));
        }
        case 'fn': {
          let name = k.name;
          let base = null;
          let exp = null;
          for (let round = 0; round < 2; round++) {
            if (peek() && peek().t === '_' && !base) { take(); base = group(); }
            if (peek() && peek().t === '^' && !exp) { take(); exp = exponent(); }
          }
          // \sin^{-1} x means arcsin x.
          if (exp && INVERSE[name] && constant(exp) === -1) { name = INVERSE[name]; exp = null; }
          const arg = fnArgument();
          const f = FUNCS[name];
          let g;
          if ((name === 'log' || name === 'lg') && base) g = x => Math.log(arg(x)) / Math.log(base(x));
          else g = x => f(arg(x));
          if (exp) return x => powReal(g(x), exp(x));
          return g;
        }
      }
      if (k.t === ')' || k.t === '}' || k.t === '|') throw parseError('bracket', k.s);
      throw parseError('unexpected', k.s);
    }

    const f = expr();
    if (i < toks.length) {
      const k = toks[i];
      throw parseError(k.t === ')' || k.t === '}' ? 'bracket' : 'unexpected', k.s);
    }
    return f;
  }

  /* ================= drawing ================= */

  const W = 600;
  const H = 400;
  const COLORS = ['#2457c5', '#c62828', '#2e7d32', '#e65100', '#6a1b9a', '#00838f'];
  const NAMES = ['f', 'g', 'h', 'p', 'q', 'r'];
  const MAX_FNS = COLORS.length;
  const DISPLAY_WIDTH = 480; // CSS pixels in the document

  const finite = (v, lim) => typeof v === 'number' && isFinite(v) && Math.abs(v) <= lim;

  // Accepts anything (also from a share link) and returns a safe, complete spec.
  function normalize(spec) {
    const s = spec && typeof spec === 'object' ? spec : {};
    const fns = (Array.isArray(s.fns) ? s.fns : []).slice(0, MAX_FNS).map((f, idx) => ({
      latex: typeof (f && f.latex) === 'string' ? f.latex.slice(0, 600) : '',
      color: f && typeof f.color === 'string' && /^#[0-9a-f]{6}$/i.test(f.color) ? f.color : COLORS[idx % COLORS.length]
    }));
    if (!fns.length) fns.push({ latex: '', color: COLORS[0] });
    let xmin = finite(s.xmin, 1e6) ? s.xmin : -5;
    let xmax = finite(s.xmax, 1e6) ? s.xmax : 5;
    if (!(xmax > xmin)) { xmin = -5; xmax = 5; }
    let ymin = finite(s.ymin, 1e6) ? s.ymin : null;
    let ymax = finite(s.ymax, 1e6) ? s.ymax : null;
    if (ymin != null && ymax != null && !(ymax > ymin)) { ymin = null; ymax = null; }
    return { v: 1, fns, xmin, xmax, ymin, ymax, grid: s.grid !== false, legend: s.legend !== false };
  }

  function niceStep(span, target) {
    const raw = span / target;
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const n = raw / mag;
    return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * mag;
  }

  function decimalsOf(step) {
    return Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  }

  function autoRange(fns, xmin, xmax) {
    const vals = [];
    fns.forEach(f => {
      for (let k = 0; k <= 400; k++) {
        const y = f(xmin + (xmax - xmin) * k / 400);
        if (isFinite(y)) vals.push(y);
      }
    });
    if (!vals.length) return [-5, 5];
    vals.sort((a, b) => a - b);
    let lo = vals[Math.floor((vals.length - 1) * 0.02)];
    let hi = vals[Math.ceil((vals.length - 1) * 0.98)];
    if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
    const pad = (hi - lo) * 0.12;
    lo -= pad;
    hi += pad;
    // Show the x-axis when it is close.
    const span = hi - lo;
    if (lo > 0 && lo < span * 0.5) lo = -span * 0.06;
    if (hi < 0 && -hi < span * 0.5) hi = span * 0.06;
    return [lo, hi];
  }

  function loadImg(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  }

  let env = null; // { t, MQ, renderLatex, locale() }

  /*
   * Draws the graph. Resolves to { canvas, errors: [{ index, error }] }.
   */
  async function render(rawSpec, opts) {
    const spec = normalize(rawSpec);
    const scale = (opts && opts.scale) || 2;
    const canvas = document.createElement('canvas');
    canvas.width = W * scale;
    canvas.height = H * scale;
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);

    const errors = [];
    const curves = [];
    spec.fns.forEach((f, index) => {
      if (!f.latex.trim()) return;
      try {
        curves.push({ index, f: compile(f.latex), color: f.color, latex: f.latex });
      } catch (error) {
        errors.push({ index, error });
      }
    });

    const { xmin, xmax } = spec;
    let [ymin, ymax] = (spec.ymin != null && spec.ymax != null) ? [spec.ymin, spec.ymax] : autoRange(curves.map(c => c.f), xmin, xmax);
    if (spec.ymin != null) ymin = spec.ymin;
    if (spec.ymax != null) ymax = spec.ymax;
    if (!(ymax > ymin)) ymax = ymin + 1;

    const pad = 14;
    const L = pad, R = W - pad, T = pad, B = H - pad;
    const px = x => L + (x - xmin) / (xmax - xmin) * (R - L);
    const py = y => T + (ymax - y) / (ymax - ymin) * (B - T);
    const crisp = v => Math.round(v * scale) / scale + 0.5 / scale;

    const sx = niceStep(xmax - xmin, 10);
    const sy = niceStep(ymax - ymin, 8);

    // grid
    if (spec.grid) {
      ctx.strokeStyle = '#e2e5ea';
      ctx.lineWidth = 1 / scale * 1.5;
      ctx.beginPath();
      for (let v = Math.ceil(xmin / sx) * sx; v <= xmax + 1e-9; v += sx) { const X = crisp(px(v)); ctx.moveTo(X, T); ctx.lineTo(X, B); }
      for (let v = Math.ceil(ymin / sy) * sy; v <= ymax + 1e-9; v += sy) { const Y = crisp(py(v)); ctx.moveTo(L, Y); ctx.lineTo(R, Y); }
      ctx.stroke();
    }

    // axes: through 0, or along the edge when 0 is out of view
    const axisY = crisp(py(Math.min(Math.max(0, ymin), ymax)));
    const axisX = crisp(px(Math.min(Math.max(0, xmin), xmax)));
    ctx.strokeStyle = '#1f2328';
    ctx.fillStyle = '#1f2328';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(L, axisY); ctx.lineTo(R + 2, axisY);
    ctx.moveTo(axisX, B); ctx.lineTo(axisX, T - 2);
    ctx.stroke();
    ctx.beginPath(); // arrowheads
    ctx.moveTo(R + 6, axisY); ctx.lineTo(R - 3, axisY - 4); ctx.lineTo(R - 3, axisY + 4); ctx.closePath();
    ctx.moveTo(axisX, T - 6); ctx.lineTo(axisX - 4, T + 3); ctx.lineTo(axisX + 4, T + 3); ctx.closePath();
    ctx.fill();

    // ticks and numbers
    const locale = env && env.locale ? env.locale() : undefined;
    const fmt = (v, step) => {
      const d = decimalsOf(step);
      const r = Math.abs(v) < step / 1e6 ? 0 : v;
      return r.toLocaleString(locale, { minimumFractionDigits: d, maximumFractionDigits: d });
    };
    ctx.font = '12px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = '#3a3f47';
    ctx.lineWidth = 1;
    const labelBelow = axisY < B - 18;
    const xLabels = [];
    for (let v = Math.ceil(xmin / sx) * sx; v <= xmax + 1e-9; v += sx) {
      if (Math.abs(v) < sx / 1e6) continue;
      const X = px(v);
      if (X < L + 8 || X > R - 14) continue;
      xLabels.push({ X, n: Math.round(v / sx), text: fmt(v, sx) });
    }
    const widest = xLabels.reduce((m, l) => Math.max(m, ctx.measureText(l.text).width), 0);
    const xStride = Math.max(1, Math.ceil((widest + 8) / ((R - L) * sx / (xmax - xmin))));
    ctx.textAlign = 'center';
    ctx.textBaseline = labelBelow ? 'top' : 'bottom';
    ctx.strokeStyle = '#1f2328';
    xLabels.forEach(l => {
      ctx.beginPath(); ctx.moveTo(crisp(l.X), axisY - 3); ctx.lineTo(crisp(l.X), axisY + 3); ctx.stroke();
      if (l.n % xStride === 0) ctx.fillText(l.text, l.X, labelBelow ? axisY + 5 : axisY - 5);
    });
    const labelLeft = axisX > L + 30;
    ctx.textAlign = labelLeft ? 'right' : 'left';
    ctx.textBaseline = 'middle';
    const yStride = Math.max(1, Math.ceil(16 / ((B - T) * sy / (ymax - ymin))));
    for (let v = Math.ceil(ymin / sy) * sy; v <= ymax + 1e-9; v += sy) {
      if (Math.abs(v) < sy / 1e6) continue;
      const Y = py(v);
      if (Y < T + 12 || Y > B - 6) continue;
      ctx.beginPath(); ctx.moveTo(axisX - 3, crisp(Y)); ctx.lineTo(axisX + 3, crisp(Y)); ctx.stroke();
      if (Math.round(v / sy) % yStride === 0) ctx.fillText(fmt(v, sy), labelLeft ? axisX - 6 : axisX + 6, Y);
    }
    if (xmin <= 0 && xmax >= 0 && ymin <= 0 && ymax >= 0) {
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillText('0', axisX - 4, axisY + 4);
    }
    ctx.font = 'italic 15px "Times New Roman", "Cambria Math", serif';
    ctx.fillStyle = '#1f2328';
    ctx.textAlign = 'right';
    ctx.textBaseline = labelBelow ? 'bottom' : 'top';
    ctx.fillText('x', R - 2, labelBelow ? axisY - 5 : axisY + 6);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('y', axisX + 8, T - 4);

    // curves
    ctx.save();
    ctx.beginPath();
    ctx.rect(L, T, R - L, B - T);
    ctx.clip();
    ctx.lineWidth = 2.25;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const ySpan = ymax - ymin;
    const N = 1200;
    const clampY = v => Math.max(-4 * H, Math.min(5 * H, v));
    curves.forEach(c => {
      ctx.strokeStyle = c.color;
      ctx.beginPath();
      let prev = null;
      for (let k = 0; k <= N; k++) {
        const x = xmin + (xmax - xmin) * k / N;
        let y;
        try { y = c.f(x); } catch (e) { y = NaN; }
        if (!isFinite(y)) { prev = null; continue; }
        const X = px(x);
        const Y = clampY(py(y));
        if (prev && Math.abs(y - prev.y) > ySpan * 1.2) {
          // A big jump: connect only if the function really passes through (no asymptote between).
          const ym = c.f((x + prev.x) / 2);
          const between = isFinite(ym) && ym >= Math.min(y, prev.y) - 1e-9 && ym <= Math.max(y, prev.y) + 1e-9;
          if (between) ctx.lineTo(X, Y); else ctx.moveTo(X, Y);
        } else if (prev) ctx.lineTo(X, Y);
        else ctx.moveTo(X, Y);
        prev = { x, y };
      }
      ctx.stroke();
    });
    ctx.restore();

    // legend with the equations, typeset by MathJax
    if (spec.legend && curves.length && env && env.renderLatex) {
      const rows = [];
      for (const c of curves) {
        const name = NAMES[c.index] || 'f';
        let img = null, w = 0, h = 0;
        try {
          const r = await env.renderLatex(name + '(x)=' + c.latex.replace(/^.*=/, ''));
          if (!r.error) {
            img = await loadImg(r.src);
            w = r.w * 15; h = r.h * 15;
          }
        } catch (e) { img = null; }
        rows.push({ c, img, w, h });
      }
      const usable = rows.filter(r => r.img);
      if (usable.length) {
        const rowH = r => Math.max(20, r.h + 6);
        const boxW = Math.min(W - 2 * pad - 20, 34 + Math.max.apply(null, usable.map(r => r.w)) + 10);
        const boxH = usable.reduce((s, r) => s + rowH(r), 0) + 8;
        const bx = L + 10, by = T + 8;
        ctx.fillStyle = 'rgba(255,255,255,.9)';
        ctx.strokeStyle = '#d3d7de';
        ctx.lineWidth = 1;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(bx + 0.5, by + 0.5, boxW, boxH, 6); else ctx.rect(bx + 0.5, by + 0.5, boxW, boxH);
        ctx.fill();
        ctx.stroke();
        let y = by + 4;
        usable.forEach(r => {
          const hgt = rowH(r);
          ctx.strokeStyle = r.c.color;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(bx + 10, y + hgt / 2);
          ctx.lineTo(bx + 28, y + hgt / 2);
          ctx.stroke();
          const maxW = boxW - 44;
          const k = r.w > maxW ? maxW / r.w : 1;
          ctx.drawImage(r.img, bx + 36, y + (hgt - r.h * k) / 2, r.w * k, r.h * k);
          y += hgt;
        });
      }
    }

    // Where the picture puts things, so the preview can be dragged, zoomed and read with the pointer.
    const view = { xmin, xmax, ymin, ymax, L, R, T, B, curves: curves.map(c => ({ f: c.f, color: c.color, index: c.index })) };
    return { canvas, errors, spec, view };
  }

  /* ================= dialog ================= */

  let dialog, fnList, preview, errorEl, insertBtn;
  let rows = []; // { color, field, el }
  let target = null;
  let onDone = null;
  let renderToken = 0;
  let renderFrame = 0;
  let view = null;        // the last picture's ranges and curves
  let gesture = null;     // a drag or a pinch on the preview
  const pointers = new Map();

  const $ = id => document.getElementById(id);

  function errorText(err) {
    const t = env.t;
    switch (err.code) {
      case 'unknown': return t('perrUnknown', { s: err.token });
      case 'unexpected': return t('perrUnexpected', { s: err.token });
      case 'bracket': return t('perrBracket');
      case 'end': return t('perrEnd');
      default: return t('perrEnd');
    }
  }

  function readNumber(input) {
    const text = input.value.trim();
    if (!text) return null;
    try {
      const v = compile(text)(0);
      return isFinite(v) ? v : NaN;
    } catch (e) {
      return NaN;
    }
  }

  function formatNumber(v) {
    if (v == null) return '';
    const s = String(Math.round(v * 1e6) / 1e6);
    return env.locale && /^fi/.test(env.locale()) ? s.replace('.', ',') : s;
  }

  function currentSpec() {
    const spec = {
      fns: rows.map(r => ({ latex: r.field.latex(), color: r.color })),
      xmin: readNumber($('plot-xmin')),
      xmax: readNumber($('plot-xmax')),
      ymin: readNumber($('plot-ymin')),
      ymax: readNumber($('plot-ymax')),
      grid: $('plot-grid').checked,
      legend: $('plot-legend').checked
    };
    return spec;
  }

  function rangeProblem(spec) {
    if ([spec.xmin, spec.xmax, spec.ymin, spec.ymax].some(v => typeof v === 'number' && isNaN(v))) return env.t('plotNumberError');
    if (spec.xmin == null || spec.xmax == null || !(spec.xmax > spec.xmin)) return env.t('plotRangeError');
    if ((spec.ymin == null) !== (spec.ymax == null)) return env.t('plotYBoth');
    if (spec.ymin != null && !(spec.ymax > spec.ymin)) return env.t('plotRangeError');
    return null;
  }

  // Drawing takes a few milliseconds, so the picture follows every key and every move on the next frame.
  function scheduleRender() {
    if (!renderFrame) renderFrame = requestAnimationFrame(() => { renderFrame = 0; updatePreview(); });
  }

  /* ---------- the preview: drag to move, wheel or two fingers to zoom, read values with the pointer ---------- */

  const DEFAULT_RANGE = [-5, 5];

  // Sharp at the size the preview really has on this screen (a big window, a Retina display).
  const previewScale = () => Math.min(4, Math.max(2, Math.ceil((window.devicePixelRatio || 1) * preview.clientWidth / W)));

  // A limit written with as many digits as the view needs: 2.37 rather than 2.3712904.
  function roundFor(v, span) {
    const step = Math.pow(10, Math.floor(Math.log10(span)) - 3);
    return Math.round(v / step) * step;
  }

  // keepY: a change of the x-axis only leaves an automatic y-axis automatic.
  function setRange(xmin, xmax, ymin, ymax, keepY) {
    const sx = xmax - xmin, sy = ymax - ymin;
    if (!(sx > 1e-9 && sx < 1e9 && sy > 1e-9 && sy < 1e9)) return;
    $('plot-xmin').value = formatNumber(roundFor(xmin, sx));
    $('plot-xmax').value = formatNumber(roundFor(xmax, sx));
    const autoY = !$('plot-ymin').value.trim() && !$('plot-ymax').value.trim();
    if (!(keepY && autoY)) {
      $('plot-ymin').value = formatNumber(roundFor(ymin, sy));
      $('plot-ymax').value = formatNumber(roundFor(ymax, sy));
    }
    $('plot-home').hidden = false;
    scheduleRender();
  }

  // The pointer in the picture's own units (600 × 400), wherever the preview is on screen and however big.
  function local(e) {
    const r = preview.getBoundingClientRect();
    return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height };
  }
  const toX = (v, X) => v.xmin + (X - v.L) / (v.R - v.L) * (v.xmax - v.xmin);
  const toY = (v, Y) => v.ymax - (Y - v.T) / (v.B - v.T) * (v.ymax - v.ymin);

  // Zoom by k around a point of the picture, so what is under the pointer stays under it.
  function zoomAt(v, X, Y, kx, ky) {
    const x = toX(v, X), y = toY(v, Y);
    setRange(x - (x - v.xmin) * kx, x + (v.xmax - x) * kx, y - (y - v.ymin) * ky, y + (v.ymax - y) * ky, ky === 1);
  }

  function startGesture() {
    const pts = Array.from(pointers.values());
    const v = Object.assign({}, view);
    if (pts.length >= 2) {
      const [a, b] = pts;
      gesture = { v, pinch: true, d: Math.hypot(b.x - a.x, b.y - a.y) || 1, c: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
    } else gesture = { v, pinch: false, p: pts[0], moved: false };
  }

  function onPreviewDown(e) {
    if (!view || (e.pointerType === 'mouse' && e.button !== 0)) return;
    try { preview.setPointerCapture(e.pointerId); } catch (err) { /* a pointer that has already gone */ }
    pointers.set(e.pointerId, local(e));
    startGesture();
    hideTrace();
    preview.classList.add('grabbing');
  }

  function onPreviewMove(e) {
    if (!pointers.has(e.pointerId)) { trace(local(e)); return; }
    pointers.set(e.pointerId, local(e));
    const g = gesture, v = g.v;
    const pts = Array.from(pointers.values());
    if (g.pinch && pts.length >= 2) {
      const [a, b] = pts;
      const k = g.d / (Math.hypot(b.x - a.x, b.y - a.y) || 1);
      const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      // Zoom around where the fingers started, and move along with them.
      const ux = (v.xmax - v.xmin) / (v.R - v.L), uy = (v.ymax - v.ymin) / (v.B - v.T);
      const x0 = toX(v, g.c.x), y0 = toY(v, g.c.y);
      const nx = (c.x - v.L) * ux * k, ny = (c.y - v.T) * uy * k;
      const xmin = x0 - nx, ymax = y0 + ny;
      setRange(xmin, xmin + (v.xmax - v.xmin) * k, ymax - (v.ymax - v.ymin) * k, ymax);
      return;
    }
    const p = pts[0];
    if (!g.moved && Math.hypot(p.x - g.p.x, p.y - g.p.y) < 3) return;
    g.moved = true;
    const dx = (p.x - g.p.x) / (v.R - v.L) * (v.xmax - v.xmin);
    const dy = (p.y - g.p.y) / (v.B - v.T) * (v.ymax - v.ymin);
    setRange(v.xmin - dx, v.xmax - dx, v.ymin + dy, v.ymax + dy);
  }

  function onPreviewUp(e) {
    if (!pointers.delete(e.pointerId)) return;
    if (pointers.size) startGesture();
    else { gesture = null; preview.classList.remove('grabbing'); }
  }

  function onWheel(e) {
    if (!view) return;
    e.preventDefault();
    const p = local(e);
    // A trackpad pinch arrives as a wheel with Ctrl; both zoom, a little at a time.
    // With Shift only the x-axis zooms, with Alt only the y-axis (Windows turns Shift+wheel into deltaX).
    const d = e.deltaY || (e.shiftKey ? e.deltaX : 0);
    const step = e.deltaMode === 1 ? d * 16 : d;
    const k = Math.exp(Math.max(-1, Math.min(1, step * (e.ctrlKey ? 0.01 : 0.0015))));
    zoomAt(view, p.x, p.y, e.altKey ? 1 : k, e.shiftKey ? 1 : k);
    trace(p);
  }

  // The preview from the keyboard: arrows move (Shift: a bigger step), + and − zoom, 0 back to −5…5.
  function onPreviewKey(e) {
    if (!view || e.ctrlKey || e.metaKey) return;
    const v = view, sx = v.xmax - v.xmin, sy = v.ymax - v.ymin, f = e.shiftKey ? 0.5 : 0.1;
    const cx = (v.L + v.R) / 2, cy = (v.T + v.B) / 2;
    const move = { ArrowLeft: [-f, 0], ArrowRight: [f, 0], ArrowUp: [0, f], ArrowDown: [0, -f] }[e.key];
    if (move) setRange(v.xmin + move[0] * sx, v.xmax + move[0] * sx, v.ymin + move[1] * sy, v.ymax + move[1] * sy);
    else if (e.key === '+' || e.key === '=') zoomAt(v, cx, cy, 0.8, 0.8);
    else if (e.key === '-' || e.key === '_') zoomAt(v, cx, cy, 1.25, 1.25);
    else if (e.key === '0' || e.key === 'Home') resetView();
    else return;
    e.preventDefault();
    hideTrace();
  }

  function resetView() {
    $('plot-xmin').value = formatNumber(DEFAULT_RANGE[0]);
    $('plot-xmax').value = formatNumber(DEFAULT_RANGE[1]);
    $('plot-ymin').value = '';
    $('plot-ymax').value = '';
    $('plot-home').hidden = true;
    scheduleRender();
  }

  // The value of the curve under the pointer: a dot on the curve and its coordinates.
  function trace(p) {
    const v = view;
    if (!v || p.x < v.L || p.x > v.R || p.y < v.T || p.y > v.B) { hideTrace(); return; }
    const x = toX(v, p.x);
    let best = null;
    v.curves.forEach(c => {
      let y;
      try { y = c.f(x); } catch (err) { y = NaN; }
      if (!isFinite(y)) return;
      const Y = v.T + (v.ymax - y) / (v.ymax - v.ymin) * (v.B - v.T);
      const d = Math.abs(Y - p.y);
      if (Y >= v.T && Y <= v.B && d < 28 && (!best || d < best.d)) best = { d, y, Y, c };
    });
    if (!best) { hideTrace(); return; }
    const r = preview.getBoundingClientRect();
    const sx = r.width / W, sy = r.height / H;
    const step = (v.xmax - v.xmin) / 1000, stepY = (v.ymax - v.ymin) / 1000;
    const dot = $('plot-trace-dot'), tip = $('plot-trace-tip');
    dot.style.transform = 'translate(' + (p.x * sx) + 'px,' + (best.Y * sy) + 'px)';
    dot.style.borderColor = best.c.color;
    tip.textContent = (NAMES[best.c.index] || 'f') + '(' + formatNumber(roundFor(x, step * 100)) + ') = ' + formatNumber(roundFor(best.y, stepY * 100));
    // The label on the side with room, above the dot unless it is near the top.
    const left = p.x * sx > r.width - 150;
    const up = best.Y * sy > 40;
    tip.style.transform = 'translate(' + (p.x * sx) + 'px,' + (best.Y * sy) + 'px) translate(' + (left ? 'calc(-100% - 10px)' : '10px') + ',' + (up ? 'calc(-100% - 8px)' : '8px') + ')';
    dot.hidden = tip.hidden = false;
  }

  function hideTrace() {
    $('plot-trace-dot').hidden = true;
    $('plot-trace-tip').hidden = true;
  }

  async function updatePreview() {
    const spec = currentSpec();
    const problem = rangeProblem(spec);
    const token = ++renderToken;
    const res = await render(problem ? Object.assign({}, spec, { xmin: -5, xmax: 5, ymin: null, ymax: null }) : spec, { scale: previewScale() });
    if (token !== renderToken) return;
    // Only the picture changes: the dot, the label and the button on top of it stay.
    const old = preview.querySelector('canvas');
    if (old) old.replaceWith(res.canvas); else preview.prepend(res.canvas);
    view = problem ? null : res.view;
    preview.classList.toggle('can-move', !!view);
    const messages = [];
    if (problem) messages.push(problem);
    res.errors.forEach(e => messages.push((NAMES[e.index] || 'f') + '(x): ' + errorText(e.error)));
    rows.forEach((r, idx) => r.el.classList.toggle('has-error', res.errors.some(e => e.index === idx)));
    errorEl.textContent = messages.join(' · ');
    const anyCurve = spec.fns.some((f, idx) => f.latex.trim() && !res.errors.some(e => e.index === idx));
    insertBtn.disabled = !!problem || !anyCurve;
  }

  function addRow(fn) {
    if (rows.length >= MAX_FNS) return null;
    const used = new Set(rows.map(r => r.color));
    const color = (fn && fn.color) || COLORS.find(c => !used.has(c)) || COLORS[0];
    const el = document.createElement('div');
    el.className = 'plot-fn';
    el.innerHTML =
      '<span class="plot-swatch" aria-hidden="true"></span>' +
      '<span class="plot-name"></span>' +
      '<span class="plot-field"></span>' +
      '<button type="button" class="btn plain icon-only plot-remove"><svg class="ico" viewBox="0 0 20 20" aria-hidden="true"><path d="M6 6l8 8M14 6l-8 8"/></svg></button>';
    el.querySelector('.plot-swatch').style.background = color;
    const remove = el.querySelector('.plot-remove');
    remove.title = env.t('plotRemove');
    remove.setAttribute('aria-label', remove.title);
    const row = { color, el, field: null };
    row.field = env.MQ.MathField(el.querySelector('.plot-field'), {
      autoCommands: 'pi sqrt',
      handlers: { edit: scheduleRender }
    });
    if (fn && fn.latex) row.field.latex(fn.latex);
    remove.addEventListener('click', () => {
      if (rows.length === 1) { row.field.latex(''); row.field.focus(); scheduleRender(); return; }
      rows.splice(rows.indexOf(row), 1);
      el.remove();
      relabel();
      scheduleRender();
    });
    rows.push(row);
    fnList.appendChild(el);
    relabel();
    return row;
  }

  function relabel() {
    rows.forEach((r, idx) => { r.el.querySelector('.plot-name').textContent = (NAMES[idx] || 'f') + '(x) ='; });
    $('plot-add').hidden = rows.length >= MAX_FNS;
  }

  function init(environment) {
    env = environment;
    dialog = $('plot-dialog');
    fnList = $('plot-fns');
    preview = $('plot-preview');
    errorEl = $('plot-error');
    insertBtn = $('plot-insert');
    $('plot-add').addEventListener('click', () => {
      const row = addRow(null);
      if (row) { row.field.focus(); scheduleRender(); }
    });
    ['plot-xmin', 'plot-xmax', 'plot-ymin', 'plot-ymax'].forEach(id => $(id).addEventListener('input', scheduleRender));
    ['plot-grid', 'plot-legend'].forEach(id => $(id).addEventListener('change', scheduleRender));
    preview.addEventListener('pointerdown', onPreviewDown);
    preview.addEventListener('pointermove', onPreviewMove);
    preview.addEventListener('pointerup', onPreviewUp);
    preview.addEventListener('pointercancel', onPreviewUp);
    preview.addEventListener('pointerleave', e => { if (!pointers.size && e.pointerType !== 'touch') hideTrace(); });
    preview.addEventListener('wheel', onWheel, { passive: false });
    preview.addEventListener('dblclick', resetView);
    preview.addEventListener('keydown', onPreviewKey);
    // Ctrl+Enter inserts from anywhere in the window, as in the drawing and the data.
    dialog.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); insertBtn.click(); }
    });
    $('plot-home').addEventListener('pointerdown', e => e.stopPropagation());
    $('plot-home').addEventListener('click', resetView);
    insertBtn.addEventListener('click', async () => {
      const spec = currentSpec();
      if (rangeProblem(spec)) return;
      insertBtn.disabled = true;
      try {
        const res = await render(spec, { scale: 2 });
        const keep = normalize(spec);
        keep.fns = keep.fns.filter(f => f.latex.trim());
        // Close first: while a modal dialog is open, the document behind it cannot take the picture.
        dialog.close();
        if (onDone) onDone(keep, res.canvas.toDataURL('image/png'), DISPLAY_WIDTH, target);
      } finally {
        insertBtn.disabled = false;
      }
    });
    dialog.addEventListener('close', () => {
      renderToken++;
      cancelAnimationFrame(renderFrame);
      renderFrame = 0;
      pointers.clear();
      gesture = null;
    });
  }

  // Opens the dialog for a new graph (spec null) or to change the graph in `targetImg`.
  function open(rawSpec, targetImg, done) {
    const spec = normalize(rawSpec || { fns: [{ latex: '' }] });
    target = targetImg || null;
    onDone = done;
    rows = [];
    fnList.innerHTML = '';
    spec.fns.forEach(f => addRow(f));
    $('plot-xmin').value = formatNumber(spec.xmin);
    $('plot-xmax').value = formatNumber(spec.xmax);
    $('plot-ymin').value = formatNumber(spec.ymin);
    $('plot-ymax').value = formatNumber(spec.ymax);
    $('plot-ymin').placeholder = env.t('plotAuto');
    $('plot-ymax').placeholder = env.t('plotAuto');
    $('plot-grid').checked = spec.grid;
    $('plot-legend').checked = spec.legend;
    insertBtn.textContent = target ? env.t('plotUpdate') : env.t('plotInsert');
    errorEl.textContent = '';
    const old = preview.querySelector('canvas');
    if (old) old.remove();
    view = null;
    hideTrace();
    // The button back to the usual view shows once the view has been moved.
    $('plot-home').hidden = spec.xmin === DEFAULT_RANGE[0] && spec.xmax === DEFAULT_RANGE[1] && spec.ymin == null;
    dialog.showModal();
    rows[0].field.focus();
    if (rows[0].field.latex()) rows[0].field.moveToRightEnd();
    updatePreview();
  }

  window.ME_PLOT = { compile, render, normalize, init, open, DISPLAY_WIDTH };
})();
