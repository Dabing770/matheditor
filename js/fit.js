/*
 * Measurement data and curve fitting: a table of (x, y) points, drawn as a scatter plot with a fitted curve,
 * its equation and R². Kept as a spec so the picture can be opened and changed again:
 *   { v: 1, x: { name, unit }, y: { name, unit }, rows: [[x, y], …], model, origin, grid, eq,
 *     calc: [{ name, unit, expr }, …],        calculated columns, such as 1/V (keys c0, c1, …)
 *     axes: [key, key],                       the columns on the horizontal and vertical axis
 *     tools: { interp: x, tangent: x, integral: [a, b] } }   analysis, each one null when not used
 */
(function () {
  'use strict';

  const W = 600;
  const H = 400;
  const DISPLAY_WIDTH = 480;
  const MAX_ROWS = 300;
  const MODELS = ['linear', 'prop', 'quad', 'inverse', 'power', 'exp', 'none'];
  const POINT = '#14181f';
  const CURVE = '#2457c5';
  const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  const MATH_FONT = '"Times New Roman", "Cambria Math", serif';

  let env = null; // { t, toast, renderLatex, locale() }

  /* ---------- numbers ---------- */

  // Reads "3,5", "−2", "1.2e-3", "1,2·10^-3"; empty → null, unreadable → NaN.
  function parseNum(text) {
    let s = String(text == null ? '' : text).trim().replace(/\s+/g, '');
    if (!s) return null;
    s = s.replace(/[−–]/g, '-').replace(',', '.').replace(/(?:[·*×x]10\^?|E)([-+]?\d+)$/i, 'e$1');
    if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s)) return NaN;
    return parseFloat(s);
  }

  const usesComma = () => !!(env && env.locale && /^fi/.test(env.locale()));

  // A number for the table and the result line.
  function plainNum(v, digits) {
    if (!isFinite(v)) return '';
    let s = Number(v.toPrecision(digits || 6)).toString();
    if (/e/.test(s)) s = v.toExponential((digits || 6) - 1).replace(/\.?0+e/, 'e');
    return usesComma() ? s.replace('.', ',') : s;
  }

  // The same number written for LaTeX: 4 significant digits, ·10^n when very large or small.
  function texNum(v) {
    if (v === 0 || !isFinite(v)) return '0';
    const exp = Math.floor(Math.log10(Math.abs(v)));
    let mant, pow = 0;
    if (exp >= 5 || exp <= -4) { pow = exp; mant = v / Math.pow(10, exp); } else mant = v;
    let s = Number(mant.toPrecision(4)).toString();
    if (Math.abs(Number(s)) >= 10 && pow) { pow += 1; s = Number((mant / 10).toPrecision(4)).toString(); }
    s = s.replace('.', usesComma() ? '{,}' : '.');
    return pow ? s + '\\cdot 10^{' + pow + '}' : s;
  }

  /* ---------- fitting ---------- */

  function solve3(m, r) {
    // Gaussian elimination with pivoting for a 3×3 system.
    const a = m.map((row, i) => row.concat([r[i]]));
    for (let c = 0; c < 3; c++) {
      let p = c;
      for (let i = c + 1; i < 3; i++) if (Math.abs(a[i][c]) > Math.abs(a[p][c])) p = i;
      if (Math.abs(a[p][c]) < 1e-300) return null;
      [a[c], a[p]] = [a[p], a[c]];
      for (let i = 0; i < 3; i++) {
        if (i === c) continue;
        const f = a[i][c] / a[c][c];
        for (let j = c; j < 4; j++) a[i][j] -= f * a[c][j];
      }
    }
    return [a[0][3] / a[0][0], a[1][3] / a[1][1], a[2][3] / a[2][2]];
  }

  function line(xs, ys) {
    const n = xs.length;
    const mx = xs.reduce((s, v) => s + v, 0) / n;
    const my = ys.reduce((s, v) => s + v, 0) / n;
    let sxx = 0, sxy = 0;
    for (let i = 0; i < n; i++) { sxx += (xs[i] - mx) * (xs[i] - mx); sxy += (xs[i] - mx) * (ys[i] - my); }
    if (!(sxx > 0)) return null;
    const k = sxy / sxx;
    return { k, b: my - k * mx };
  }

  // Least squares; power and exponential through logarithms, as calculators do.
  // Returns { f, terms, r2 } or { error } (a key of the messages).
  function fit(model, pts) {
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    const n = pts.length;
    const need = { linear: 2, prop: 1, quad: 3, inverse: 1, power: 2, exp: 2 }[model];
    if (!need) return null;
    if (n < need) return { error: 'fitFew', n: need };
    let f, terms;
    switch (model) {
      case 'linear': {
        const r = line(xs, ys);
        if (!r) return { error: 'fitSameX' };
        f = x => r.k * x + r.b;
        terms = [{ c: r.k, x: 1 }, { c: r.b, x: 0 }];
        break;
      }
      case 'prop': {
        const sxx = xs.reduce((s, v) => s + v * v, 0);
        if (!(sxx > 0)) return { error: 'fitSameX' };
        const k = xs.reduce((s, v, i) => s + v * ys[i], 0) / sxx;
        f = x => k * x;
        terms = [{ c: k, x: 1 }];
        break;
      }
      case 'quad': {
        if (new Set(xs).size < 3) return { error: 'fitSameX' };
        const S = p => xs.reduce((s, v) => s + Math.pow(v, p), 0);
        const T = p => xs.reduce((s, v, i) => s + Math.pow(v, p) * ys[i], 0);
        const c = solve3([[S(4), S(3), S(2)], [S(3), S(2), S(1)], [S(2), S(1), n]], [T(2), T(1), T(0)]);
        if (!c) return { error: 'fitSameX' };
        f = x => c[0] * x * x + c[1] * x + c[2];
        terms = [{ c: c[0], x: 2 }, { c: c[1], x: 1 }, { c: c[2], x: 0 }];
        break;
      }
      case 'inverse': {
        if (xs.some(v => v === 0)) return { error: 'fitZeroX' };
        const k = xs.reduce((s, v, i) => s + ys[i] / v, 0) / xs.reduce((s, v) => s + 1 / (v * v), 0);
        f = x => k / x;
        terms = { inverse: k };
        break;
      }
      case 'power': {
        if (xs.some(v => v <= 0) || ys.some(v => v <= 0)) return { error: 'fitPositive' };
        const r = line(xs.map(Math.log), ys.map(Math.log));
        if (!r) return { error: 'fitSameX' };
        const a = Math.exp(r.b), b = r.k;
        f = x => a * Math.pow(x, b);
        terms = { power: [a, b] };
        break;
      }
      case 'exp': {
        if (ys.some(v => v <= 0)) return { error: 'fitPositiveY' };
        const r = line(xs, ys.map(Math.log));
        if (!r) return { error: 'fitSameX' };
        const a = Math.exp(r.b), b = r.k;
        f = x => a * Math.exp(b * x);
        terms = { exp: [a, b] };
        break;
      }
    }
    // Rounding noise (1e-16 and the like) in a polynomial is zero, not a term of the equation.
    if (Array.isArray(terms)) {
      const bigX = Math.max.apply(null, xs.map(Math.abs).concat([1e-300]));
      const bigY = Math.max.apply(null, ys.map(Math.abs).concat([1e-300]));
      terms.forEach(term => { if (Math.abs(term.c) * Math.pow(bigX, term.x) < 1e-10 * bigY) term.c = 0; });
    }
    const my = ys.reduce((s, v) => s + v, 0) / n;
    let ssRes = 0, ssTot = 0;
    for (let i = 0; i < n; i++) { ssRes += Math.pow(ys[i] - f(xs[i]), 2); ssTot += Math.pow(ys[i] - my, 2); }
    return { f, terms, r2: ssTot > 0 ? 1 - ssRes / ssTot : null };
  }

  /* ---------- calculated columns ---------- */

  const MAX_CALC = 3;
  const DEG = Math.PI / 180;
  // Angles in degrees, as in school physics.
  const FUNCS = {
    sqrt: Math.sqrt, ln: Math.log, lg: Math.log10, log: Math.log10, exp: Math.exp, abs: Math.abs,
    sin: v => Math.sin(v * DEG), cos: v => Math.cos(v * DEG), tan: v => Math.tan(v * DEG),
    asin: v => Math.asin(v) / DEG, acos: v => Math.acos(v) / DEG, atan: v => Math.atan(v) / DEG
  };

  // deriv(y, x): the slope of column y against column x on each row; deriv2: its slope again.
  const DERIVS = { deriv: 1, derivative: 1, derivaatta: 1, deriv2: 2, derivative2: 2, derivaatta2: 2 };

  /*
   * A formula of the other columns, such as 1/V, p*V, s/t^2, 2s/t², sqrt(l), ln(p), deriv(s, t). Read
   * without eval: + − · / ^ ² ³ √, brackets, the functions above, π and e; "2t" means 2·t, "0,5" is a
   * number. known: column name → index. Returns { f(values) } or { error, name }; values is the row,
   * and values.deriv(y, x, order) gives a derivative on that row.
   */
  function compileExpr(text, known) {
    const src = String(text || '').trim();
    if (!src) return { error: 'calcEmpty' };
    const toks = [];
    let i = 0;
    while (i < src.length) {
      const rest = src.slice(i);
      let m;
      if (/^\s/.test(rest)) { i++; continue; }
      if ((m = /^(?:\d+(?:[.,]\d+)?|[.,]\d+)(?:[eE][-+]?\d+)?/.exec(rest))) {
        toks.push({ t: 'num', v: parseFloat(m[0].replace(',', '.')) });
        i += m[0].length;
        continue;
      }
      if ((m = /^[\p{L}][\p{L}\p{Nd}_]*/u.exec(rest))) {
        toks.push({ t: 'id', v: m[0] });
        i += m[0].length;
        continue;
      }
      const ch = src[i++];
      const op = { '*': '*', '·': '*', '×': '*', '⋅': '*', '/': '/', '÷': '/', '+': '+', '-': '-', '−': '-', '–': '-',
        '^': '^', '(': '(', ')': ')', '√': '√', ',': ',', ';': ',' }[ch];
      if (op) toks.push({ t: 'op', v: op });
      else if (ch === '²' || ch === '³') toks.push({ t: 'op', v: '^' }, { t: 'num', v: ch === '²' ? 2 : 3 });
      else return { error: 'calcSyntax' };
    }
    let p = 0;
    const peek = () => toks[p];
    const isOp = (tk, v) => tk && tk.t === 'op' && tk.v === v;
    const expect = v => { if (!isOp(toks[p], v)) throw 'syntax'; p++; };
    const startsAtom = tk => tk && (tk.t === 'num' || tk.t === 'id' || isOp(tk, '(') || isOp(tk, '√'));
    function expr() {
      let a = term();
      while (isOp(peek(), '+') || isOp(peek(), '-')) {
        const minus = toks[p++].v === '-';
        const l = a, r = term();
        a = minus ? v => l(v) - r(v) : v => l(v) + r(v);
      }
      return a;
    }
    function term() {
      let a = unary();
      for (;;) {
        const tk = peek();
        if (isOp(tk, '*') || isOp(tk, '/')) {
          p++;
          const l = a, r = unary();
          a = tk.v === '*' ? v => l(v) * r(v) : v => l(v) / r(v);
        } else if (startsAtom(tk)) {
          const l = a, r = unary();
          a = v => l(v) * r(v);
        } else return a;
      }
    }
    function unary() {
      if (isOp(peek(), '-')) { p++; const a = unary(); return v => -a(v); }
      if (isOp(peek(), '+')) { p++; return unary(); }
      return power();
    }
    function power() {
      const base = atom();
      if (!isOp(peek(), '^')) return base;
      p++;
      const ex = unary();
      return v => Math.pow(base(v), ex(v));
    }
    function atom() {
      const tk = toks[p++];
      if (!tk) throw 'syntax';
      if (tk.t === 'num') { const c = tk.v; return () => c; }
      if (isOp(tk, '(')) { const a = expr(); expect(')'); return a; }
      if (isOp(tk, '√')) { const a = atom(); return v => Math.sqrt(a(v)); }
      if (tk.t === 'id') {
        const order = DERIVS[tk.v.toLowerCase()];
        if (order && isOp(peek(), '(')) {
          p++;
          const col = () => {
            const c = toks[p++];
            if (!c || c.t !== 'id') throw 'syntax';
            if (!Object.prototype.hasOwnProperty.call(known, c.v)) throw { unknown: c.v };
            return known[c.v];
          };
          const ky = col();
          expect(',');
          const kx = col();
          expect(')');
          return v => (v.deriv ? v.deriv(ky, kx, order) : NaN);
        }
        const fn = FUNCS[tk.v.toLowerCase()];
        if (fn && isOp(peek(), '(')) { p++; const a = expr(); expect(')'); return v => fn(a(v)); }
        if (Object.prototype.hasOwnProperty.call(known, tk.v)) { const k = known[tk.v]; return v => v[k]; }
        if (tk.v === 'π' || tk.v === 'pi') return () => Math.PI;
        if (tk.v === 'e') return () => Math.E;
        throw { unknown: tk.v };
      }
      throw 'syntax';
    }
    try {
      const f = expr();
      if (p < toks.length) return { error: 'calcSyntax' };
      return { f };
    } catch (err) {
      return err && err.unknown ? { error: 'calcUnknown', name: err.unknown } : { error: 'calcSyntax' };
    }
  }

  /*
   * Every column of the table with its value on each row: the two measured ones (keys x, y) and the
   * calculated ones (c0, c1, …), which may use the measured ones and the calculated ones before them.
   */
  // The slope on each row: from the rows on both sides, or the one next to it at the ends.
  function derivative(ys, xs) {
    const rows = [];
    ys.forEach((y, j) => { if (isFinite(y) && isFinite(xs[j])) rows.push(j); });
    const out = ys.map(() => NaN);
    if (rows.length < 2) return out;
    rows.forEach((j, i) => {
      const a = rows[Math.max(0, i - 1)], b = rows[Math.min(rows.length - 1, i + 1)];
      const dx = xs[b] - xs[a];
      out[j] = dx ? (ys[b] - ys[a]) / dx : NaN;
    });
    return out;
  }

  function columns(spec) {
    const cols = [
      { key: 'x', name: spec.x.name, unit: spec.x.unit, values: spec.rows.map(r => r[0]) },
      { key: 'y', name: spec.y.name, unit: spec.y.unit, values: spec.rows.map(r => r[1]) }
    ];
    const known = {};
    const add = (name, idx) => { if (name && !Object.prototype.hasOwnProperty.call(known, name)) known[name] = idx; };
    add(spec.x.name, 0);
    add(spec.y.name, 1);
    add('x', 0);
    add('y', 1);
    const slopes = new Map();
    const slope = (ky, kx, order) => {
      const key = ky + ',' + kx + ',' + order;
      if (!slopes.has(key)) {
        let d = derivative(cols[ky].values, cols[kx].values);
        if (order === 2) d = derivative(d, cols[kx].values);
        slopes.set(key, d);
      }
      return slopes.get(key);
    };
    spec.calc.forEach((c, i) => {
      const code = compileExpr(c.expr, Object.assign({}, known));
      const values = spec.rows.map((r, j) => {
        if (!code.f) return NaN;
        const row = cols.map(col => col.values[j]);
        row.deriv = (ky, kx, order) => slope(ky, kx, order)[j];
        const v = code.f(row);
        return isFinite(v) ? v : NaN;
      });
      cols.push({ key: 'c' + i, name: c.name, unit: c.unit, expr: c.expr, values, error: code.f ? null : code });
      add(c.name, cols.length - 1);
    });
    return cols;
  }

  // The two columns on the axes, and the points they make.
  function plotted(spec, cols) {
    const pick = key => cols.find(c => c.key === key);
    const cx = pick(spec.axes[0]) || cols[0], cy = pick(spec.axes[1]) || cols[1];
    const pts = [];
    cx.values.forEach((v, j) => { if (isFinite(v) && isFinite(cy.values[j])) pts.push([v, cy.values[j]]); });
    return { cx, cy, pts };
  }

  /* ---------- analysis: interpolation, tangent (derivative) and integral (area) ---------- */

  // The points joined by straight lines (in the order of x; equal x values are averaged).
  function polyline(pts) {
    const by = new Map();
    pts.forEach(([x, y]) => { const a = by.get(x) || [0, 0]; a[0] += y; a[1]++; by.set(x, a); });
    return Array.from(by.entries()).map(([x, a]) => [x, a[0] / a[1]]).sort((a, b) => a[0] - b[0]);
  }

  function lineValue(poly, x) {
    if (poly.length < 2 || x < poly[0][0] || x > poly[poly.length - 1][0]) return NaN;
    for (let i = 1; i < poly.length; i++) {
      if (x <= poly[i][0]) {
        const [x0, y0] = poly[i - 1], [x1, y1] = poly[i];
        return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
      }
    }
    return NaN;
  }

  // From the data: the slope at each point from its neighbours, and in between from the two around it.
  function lineSlope(poly, x) {
    const n = poly.length;
    if (n < 2 || x < poly[0][0] || x > poly[n - 1][0]) return NaN;
    const d = poly.map((p, i) => {
      const a = poly[Math.max(0, i - 1)], b = poly[Math.min(n - 1, i + 1)];
      return (b[1] - a[1]) / (b[0] - a[0]);
    });
    for (let i = 1; i < n; i++) {
      if (x <= poly[i][0]) {
        const t = (x - poly[i - 1][0]) / (poly[i][0] - poly[i - 1][0]);
        return d[i - 1] + (d[i] - d[i - 1]) * t;
      }
    }
    return NaN;
  }

  function lineArea(poly, a, b) {
    const lo = Math.min(a, b), hi = Math.max(a, b);
    if (poly.length < 2 || lo < poly[0][0] || hi > poly[poly.length - 1][0]) return NaN;
    const xs = [lo].concat(poly.map(p => p[0]).filter(x => x > lo && x < hi), [hi]);
    let s = 0;
    for (let i = 1; i < xs.length; i++) s += (xs[i] - xs[i - 1]) * (lineValue(poly, xs[i]) + lineValue(poly, xs[i - 1])) / 2;
    return b < a ? -s : s;
  }

  function curveArea(f, a, b) {
    const n = 1000, h = (b - a) / n;
    let s = f(a) + f(b);
    for (let i = 1; i < n; i++) s += (i % 2 ? 4 : 2) * f(a + i * h);
    return s * h / 3;
  }

  // The results of the analysis tools that are filled in, from the fitted curve when there is one.
  function measure(tools, pts, good) {
    const out = {};
    const poly = polyline(pts);
    const span = poly.length ? (poly[poly.length - 1][0] - poly[0][0]) || 1 : 1;
    const value = x => good ? good.f(x) : lineValue(poly, x);
    const ok = v => typeof v === 'number' && isFinite(v);
    if (tools.interp != null) {
      const y = value(tools.interp);
      out.interp = ok(y) ? { x: tools.interp, y } : { error: good ? 'toolUndefined' : 'toolRange' };
    }
    if (tools.tangent != null) {
      const x = tools.tangent, h = span * 1e-5;
      const y = value(x);
      const k = good ? (good.f(x + h) - good.f(x - h)) / (2 * h) : lineSlope(poly, x);
      out.tangent = ok(y) && ok(k) ? { x, y, k } : { error: good ? 'toolUndefined' : 'toolRange' };
    }
    if (tools.integral) {
      const [a, b] = tools.integral;
      const area = good ? curveArea(good.f, a, b) : lineArea(poly, a, b);
      out.integral = ok(area) ? { a, b, area } : { error: good ? 'toolUndefined' : 'toolRange' };
    }
    out.source = good ? 'fit' : 'data';
    return out;
  }

  /* ---------- names and equations ---------- */

  // "v0" → v₀, "E_k" → E with subscript k, "Δt" stays. Only letters and digits are kept.
  function nameParts(name) {
    const s = String(name || '').replace(/[^\p{L}\p{N}_]/gu, '');
    const m = /^(\p{L})_?(.*)$/u.exec(s);
    if (!m) return { main: s || '?', sub: '' };
    return { main: m[1], sub: m[2].replace(/_/g, '') };
  }

  function nameTex(name) {
    const p = nameParts(name);
    const main = /[A-Za-z]/.test(p.main) ? p.main : '\\text{' + p.main + '}';
    return p.sub ? main + '_{\\mathrm{' + p.sub + '}}' : main;
  }

  // A column in formulas: its name, or for a calculated column without one its formula in brackets.
  function colTex(col) {
    if (col.name) return nameTex(col.name);
    if (col.key === 'x' || col.key === 'y') return col.key;
    const f = texSafe(col.expr || '?').replace(/[*·]/g, '\\cdot ').replace(/\^\(?(-?[\d.,]+)\)?/g, '^{$1}');
    return '\\left(' + f + '\\right)';
  }

  // Text from the user inside a formula: TeX's own characters are left out (% would start a comment).
  function texSafe(s) {
    return String(s).replace(/[\\$&#~{}]/g, '').replace(/%/g, '\\%');
  }

  function unitTex(u) {
    return u ? '\\,\\mathrm{' + texSafe(u).replace(/ /g, '\\ ') + '}' : '';
  }

  // ax: { x: column, y: column }
  function equationTex(ax, res) {
    const X = colTex(ax.x), Y = colTex(ax.y);
    const tm = res.terms;
    if (tm.inverse != null) return Y + '=\\frac{' + texNum(tm.inverse) + '}{' + X + '}';
    if (tm.power) return Y + '=' + texNum(tm.power[0]) + '\\cdot ' + X + '^{' + texNum(tm.power[1]) + '}';
    if (tm.exp) return Y + '=' + texNum(tm.exp[0]) + '\\cdot e^{' + texNum(tm.exp[1]) + X + '}';
    let out = '';
    tm.forEach(term => {
      if (term.c === 0) return;
      const neg = term.c < 0;
      const v = texNum(Math.abs(term.c));
      const xs = term.x === 2 ? X + '^{2}' : term.x === 1 ? X : '';
      out += (out ? (neg ? '-' : '+') : (neg ? '-' : '')) + v + xs;
    });
    return Y + '=' + (out || '0');
  }

  // Units of a slope and of an area: kPa and 1/ml give kPa·ml and kPa/ml.
  const wrapUnit = u => (/[·/*]/.test(u) ? '(' + u + ')' : u);
  function divUnit(a, b) {
    if (!b) return a;
    if (/^1\//.test(b)) return mulUnit(a, b.slice(2));
    if (a === b) return '';
    if (a && a.endsWith('/' + b)) return a + '²';             // m/s ÷ s = m/s²
    return (a || '1') + '/' + wrapUnit(b);
  }
  function mulUnit(a, b) {
    if (!a) return b;
    if (!b) return a;
    if (/^1\//.test(b)) return divUnit(a, b.slice(2));
    if (/^1\//.test(a)) return divUnit(b, a.slice(2));
    if (a.endsWith('/' + b)) return a.slice(0, -b.length - 1);  // m/s · s = m
    if (b.endsWith('/' + a)) return b.slice(0, -a.length - 1);
    if (a.endsWith('/' + b + '²')) return a.slice(0, -1);        // m/s² · s = m/s
    if (a === b) return a + '²';
    return a + '·' + b;
  }

  // The results of the analysis as formulas, with units: y(x₀), dy/dx at x₀ and ∫ y dx.
  function toolTex(ax, m) {
    const X = colTex(ax.x), Y = colTex(ax.y);
    const xu = ax.x.unit, yu = ax.y.unit;
    const out = [];
    if (m.interp && !m.interp.error) out.push(Y + '\\left(' + texNum(m.interp.x) + '\\right)=' + texNum(m.interp.y) + unitTex(yu));
    if (m.tangent && !m.tangent.error) {
      const u = divUnit(yu, xu);
      out.push('\\left.\\frac{\\mathrm{d}' + Y + '}{\\mathrm{d}' + X + '}\\right|_{' + X + '=' + texNum(m.tangent.x) + '}=' + texNum(m.tangent.k) + unitTex(u));
    }
    if (m.integral && !m.integral.error) {
      const u = mulUnit(yu, xu);
      out.push('\\int_{' + texNum(m.integral.a) + '}^{' + texNum(m.integral.b) + '}' + Y + '\\,\\mathrm{d}' + X + '=' + texNum(m.integral.area) + unitTex(u));
    }
    return out;
  }

  function r2Tex(r2) {
    return 'R^{2}=' + (r2 == null ? '\\text{–}' : r2.toFixed(4).replace('.', usesComma() ? '{,}' : '.'));
  }

  /* ---------- spec ---------- */

  function normalize(raw) {
    const s = raw && typeof raw === 'object' ? raw : {};
    const axis = a => ({
      name: String((a && a.name) || '').slice(0, 12),
      unit: String((a && a.unit) || '').slice(0, 16)
    });
    const rows = (Array.isArray(s.rows) ? s.rows : []).slice(0, MAX_ROWS)
      .filter(r => Array.isArray(r) && r.length >= 2)
      .map(r => [Number(r[0]), Number(r[1])])
      .filter(r => isFinite(r[0]) && isFinite(r[1]) && Math.abs(r[0]) < 1e100 && Math.abs(r[1]) < 1e100);
    const calc = (Array.isArray(s.calc) ? s.calc : []).slice(0, MAX_CALC).map(c => ({
      name: String((c && c.name) || '').slice(0, 12),
      unit: String((c && c.unit) || '').slice(0, 16),
      expr: String((c && c.expr) || '').slice(0, 80)
    }));
    const keys = ['x', 'y'].concat(calc.map((c, i) => 'c' + i));
    const axes = Array.isArray(s.axes) && s.axes.length === 2 && s.axes.every(k => keys.indexOf(k) >= 0) ? s.axes.slice() : ['x', 'y'];
    const t = s.tools && typeof s.tools === 'object' ? s.tools : {};
    const at = v => (typeof v === 'number' && isFinite(v) && Math.abs(v) < 1e100 ? v : null);
    const integral = Array.isArray(t.integral) && at(t.integral[0]) != null && at(t.integral[1]) != null && t.integral[0] !== t.integral[1]
      ? [t.integral[0], t.integral[1]] : null;
    return {
      v: 1,
      x: axis(s.x),
      y: axis(s.y),
      rows,
      calc,
      axes,
      tools: { interp: at(t.interp), tangent: at(t.tangent), integral },
      model: MODELS.indexOf(s.model) >= 0 ? s.model : 'linear',
      origin: s.origin !== false,
      grid: s.grid !== false,
      eq: s.eq !== false
    };
  }

  /* ---------- drawing ---------- */

  function niceStep(span, target) {
    const raw = span / target;
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const n = raw / mag;
    return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * mag;
  }

  function range(vals, withZero) {
    let lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
    if (withZero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
    if (!(hi > lo)) { const d = Math.abs(lo) * 0.5 || 1; lo -= d; hi += d; }
    const pad = (hi - lo) * 0.08;
    return [lo === 0 && withZero ? 0 : lo - pad, hi === 0 && withZero ? 0 : hi + pad];
  }

  function loadImg(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  }

  // An axis title: the name in italics (with its subscript) and the unit in brackets.
  function axisTitle(ctx, axis, x, y, align) {
    const p = nameParts(axis.name || '');
    const pieces = [];
    if (!axis.name && axis.expr) pieces.push({ text: axis.expr, font: '14px ' + FONT, dy: 0 });
    else if (p.main) pieces.push({ text: p.main, font: 'italic 16px ' + MATH_FONT, dy: 0 });
    if (p.sub && axis.name) pieces.push({ text: p.sub, font: '11px ' + FONT, dy: 4 });
    if (axis.unit) pieces.push({ text: (pieces.length ? ' ' : '') + '(' + axis.unit + ')', font: '13px ' + FONT, dy: 0 });
    let total = 0;
    pieces.forEach(pc => { ctx.font = pc.font; pc.w = ctx.measureText(pc.text).width; total += pc.w; });
    let cx = align === 'right' ? x - total : x;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    pieces.forEach(pc => { ctx.font = pc.font; ctx.fillText(pc.text, cx, y + pc.dy); cx += pc.w; });
  }

  /* Draws the chart. Resolves to { canvas, result } where result is the fit or null. */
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

    const cols = columns(spec);
    const { cx, cy, pts } = plotted(spec, cols);
    const ax = { x: cx, y: cy };
    const result = pts.length && spec.model !== 'none' ? fit(spec.model, pts) : null;
    const good = result && !result.error ? result : null;
    const tools = spec.tools;
    const m = pts.length ? measure(tools, pts, good) : {};
    // The places the analysis looks at are inside the picture too.
    const toolXs = [m.interp, m.tangent].filter(r => r && !r.error).map(r => r.x)
      .concat(m.integral && !m.integral.error ? [m.integral.a, m.integral.b] : []);
    const toolYs = [m.interp, m.tangent].filter(r => r && !r.error).map(r => r.y);
    const xs = pts.length ? pts.map(p => p[0]).concat(toolXs) : [0, 10];
    const ys = pts.length ? pts.map(p => p[1]).concat(toolYs) : [0, 10];
    const [xmin, xmax] = range(xs, spec.origin);
    const [ymin, ymax] = range(ys, spec.origin);

    const L = 62, R = W - 18, T = 34, B = H - 46;
    const px = x => L + (x - xmin) / (xmax - xmin) * (R - L);
    const py = y => T + (ymax - y) / (ymax - ymin) * (B - T);
    const crisp = v => Math.round(v * scale) / scale + 0.5 / scale;
    const sx = niceStep(xmax - xmin, 8);
    const sy = niceStep(ymax - ymin, 6);
    const locale = env && env.locale ? env.locale() : undefined;
    const dec = step => Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
    const fmt = (v, step) => (Math.abs(v) < step / 1e6 ? 0 : v).toLocaleString(locale, { minimumFractionDigits: dec(step), maximumFractionDigits: dec(step) });

    if (spec.grid) {
      ctx.strokeStyle = '#e2e5ea';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let v = Math.ceil(xmin / sx) * sx; v <= xmax + 1e-9 * sx; v += sx) { const X = crisp(px(v)); ctx.moveTo(X, T); ctx.lineTo(X, B); }
      for (let v = Math.ceil(ymin / sy) * sy; v <= ymax + 1e-9 * sy; v += sy) { const Y = crisp(py(v)); ctx.moveTo(L, Y); ctx.lineTo(R, Y); }
      ctx.stroke();
    }

    // axes along the left and bottom edges, with arrows
    ctx.strokeStyle = '#1f2328';
    ctx.fillStyle = '#1f2328';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(crisp(L), crisp(B)); ctx.lineTo(R + 4, crisp(B));
    ctx.moveTo(crisp(L), crisp(B)); ctx.lineTo(crisp(L), T - 6);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(R + 10, crisp(B)); ctx.lineTo(R + 1, crisp(B) - 4); ctx.lineTo(R + 1, crisp(B) + 4); ctx.closePath();
    ctx.moveTo(crisp(L), T - 12); ctx.lineTo(crisp(L) - 4, T - 3); ctx.lineTo(crisp(L) + 4, T - 3); ctx.closePath();
    ctx.fill();

    ctx.font = '12px ' + FONT;
    ctx.fillStyle = '#3a3f47';
    ctx.lineWidth = 1;
    const xl = [];
    for (let v = Math.ceil(xmin / sx) * sx; v <= xmax + 1e-9 * sx; v += sx) xl.push(v);
    const widest = xl.reduce((m, v) => Math.max(m, ctx.measureText(fmt(v, sx)).width), 0);
    const stride = Math.max(1, Math.ceil((widest + 10) / ((R - L) * sx / (xmax - xmin))));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    xl.forEach(v => {
      const X = crisp(px(v));
      ctx.beginPath(); ctx.moveTo(X, B); ctx.lineTo(X, B + 4); ctx.stroke();
      if (Math.round(v / sx) % stride === 0) ctx.fillText(fmt(v, sx), X, B + 6);
    });
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let v = Math.ceil(ymin / sy) * sy; v <= ymax + 1e-9 * sy; v += sy) {
      const Y = crisp(py(v));
      ctx.beginPath(); ctx.moveTo(L - 4, Y); ctx.lineTo(L, Y); ctx.stroke();
      ctx.fillText(fmt(v, sy), L - 7, Y);
    }
    ctx.fillStyle = '#1f2328';
    const title = (c, fallback) => (c.name || c.unit || c.expr ? c : { name: fallback, unit: '' });
    axisTitle(ctx, title(cx, 'x'), R + 8, H - 9, 'right');
    axisTitle(ctx, title(cy, 'y'), L + 10, 22, 'left');

    // the area of the integral, under the curve (or the lines between the points) down to y = 0
    const value = x => (good ? good.f(x) : lineValue(polyline(pts), x));
    const plotClip = () => { ctx.save(); ctx.beginPath(); ctx.rect(L, T - 4, R - L, B - T + 4); ctx.clip(); };
    if (m.integral && !m.integral.error) {
      const a = Math.min(m.integral.a, m.integral.b), b = Math.max(m.integral.a, m.integral.b);
      const base = Math.max(T, Math.min(B, py(0)));
      plotClip();
      ctx.beginPath();
      ctx.moveTo(px(a), base);
      for (let k = 0; k <= 200; k++) {
        const x = a + (b - a) * k / 200;
        const y = value(x);
        if (isFinite(y)) ctx.lineTo(px(x), py(y));
      }
      ctx.lineTo(px(b), base);
      ctx.closePath();
      ctx.fillStyle = 'rgba(36, 87, 197, .18)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(36, 87, 197, .55)';
      ctx.lineWidth = 1;
      [a, b].forEach(x => { ctx.beginPath(); ctx.moveTo(px(x), base); ctx.lineTo(px(x), py(value(x))); ctx.stroke(); });
      ctx.restore();
    }

    // fitted curve, over the whole width
    const curve = [];
    if (good) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(L, T - 4, R - L, B - T + 4);
      ctx.clip();
      ctx.strokeStyle = CURVE;
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      let on = false;
      for (let k = 0; k <= 600; k++) {
        const x = xmin + (xmax - xmin) * k / 600;
        const y = good.f(x);
        if (!isFinite(y) || Math.abs(py(y)) > 20 * H) { on = false; continue; }
        const X = px(x), Y = py(y);
        if (on) ctx.lineTo(X, Y); else ctx.moveTo(X, Y);
        on = true;
        curve.push([X, Y]);
      }
      ctx.stroke();
      ctx.restore();
    }

    // measured points
    ctx.fillStyle = POINT;
    pts.forEach(p => {
      ctx.beginPath();
      ctx.arc(px(p[0]), py(p[1]), 3.6, 0, Math.PI * 2);
      ctx.fill();
    });

    // the tangent: a line through the point with the slope found there
    const ring = (x, y, color) => {
      ctx.beginPath();
      ctx.arc(px(x), py(y), 5, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = color;
      ctx.stroke();
    };
    if (m.tangent && !m.tangent.error) {
      const { x, y, k } = m.tangent;
      // A third of the width, the same length on the screen whatever the slope.
      const dx = 1, dy = -k * (B - T) / (ymax - ymin) / ((R - L) / (xmax - xmin));
      const len = (R - L) / 6 / Math.hypot(dx, dy);
      plotClip();
      ctx.strokeStyle = '#c62828';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px(x) - dx * len, py(y) - dy * len);
      ctx.lineTo(px(x) + dx * len, py(y) + dy * len);
      ctx.stroke();
      ctx.restore();
      ring(x, y, '#c62828');
    }
    // interpolation: the point, with dashed lines to both axes
    if (m.interp && !m.interp.error) {
      const { x, y } = m.interp;
      plotClip();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = '#7b1fa2';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(px(x), B); ctx.lineTo(px(x), py(y)); ctx.lineTo(L, py(y));
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
      ring(x, y, '#7b1fa2');
    }

    // equation, R² and the results of the analysis, in the corner with the fewest points and least curve
    const texRows = (good && spec.eq ? [equationTex(ax, good), r2Tex(good.r2)] : []).concat(toolTex(ax, m));
    if (texRows.length && env && env.renderLatex) {
      const rows = [];
      for (const tex of texRows) {
        try {
          const r = await env.renderLatex(tex);
          if (!r.error) rows.push({ img: await loadImg(r.src), w: r.w * 15, h: r.h * 15 });
        } catch (e) { /* leave the row out */ }
      }
      if (rows.length) {
        const bw = Math.min(R - L - 20, Math.max.apply(null, rows.map(r => r.w)) + 20);
        const bh = rows.reduce((s, r) => s + Math.max(22, r.h + 6), 0) + 8;
        const corners = [[L + 10, T + 6], [R - 10 - bw, T + 6], [R - 10 - bw, B - 10 - bh], [L + 10, B - 10 - bh]];
        const marks = pts.map(p => [px(p[0]), py(p[1])]).concat(curve.filter((c, i) => i % 6 === 0));
        let best = corners[0], bestScore = Infinity;
        corners.forEach(([bx, by], idx) => {
          const score = marks.filter(([X, Y]) => X > bx - 6 && X < bx + bw + 6 && Y > by - 6 && Y < by + bh + 6).length + idx * 0.01;
          if (score < bestScore) { bestScore = score; best = [bx, by]; }
        });
        const [bx, by] = best;
        ctx.fillStyle = 'rgba(255,255,255,.92)';
        ctx.strokeStyle = '#d3d7de';
        ctx.lineWidth = 1;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(bx + 0.5, by + 0.5, bw, bh, 6); else ctx.rect(bx + 0.5, by + 0.5, bw, bh);
        ctx.fill();
        ctx.stroke();
        let y = by + 4;
        rows.forEach(r => {
          const rh = Math.max(22, r.h + 6);
          const k = r.w > bw - 20 ? (bw - 20) / r.w : 1;
          ctx.drawImage(r.img, bx + 10, y + (rh - r.h * k) / 2, r.w * k, r.h * k);
          y += rh;
        });
      }
    }

    // Where the picture puts things, so the preview can point at a measurement.
    const view = { xmin, xmax, ymin, ymax, L, R, T, B };
    return { canvas, result, spec, cols, ax, measured: m, view };
  }

  /* ---------- spreadsheets: .ods (LibreOffice Calc, Abitti) and .csv ---------- */

  const NS_TABLE = 'urn:oasis:names:tc:opendocument:xmlns:table:1.0';
  const NS_OFFICE = 'urn:oasis:names:tc:opendocument:xmlns:office:1.0';
  const NS_TEXT = 'urn:oasis:names:tc:opendocument:xmlns:text:1.0';
  const MAX_COLS = 64;
  const MAX_SHEET_ROWS = 5000;

  // "V (ml)", "V [ml]" or "V / ml" → name and unit.
  function splitHeader(s) {
    const text = String(s || '').trim();
    let m = /^(.*?)\s*[([]\s*(.*?)\s*[)\]]$/.exec(text);
    if (m && m[1]) return [m[1], m[2]];
    m = /^(\S{1,8})\s*\/\s*(\S.*)$/.exec(text);
    if (m) return [m[1], m[2]];
    return [text, ''];
  }

  // A cell: its number (or null) and its text.
  function odsCell(cell) {
    const type = cell.getAttributeNS(NS_OFFICE, 'value-type');
    const text = Array.from(cell.getElementsByTagNameNS(NS_TEXT, 'p')).map(p => p.textContent).join(' ').trim();
    if (type === 'float' || type === 'percentage' || type === 'currency') {
      const v = parseFloat(cell.getAttributeNS(NS_OFFICE, 'value'));
      if (isFinite(v)) return { num: v, text };
    }
    // A number typed as text ("3,5" in a cell formatted as text) still counts.
    if ((!type || type === 'string') && text) {
      const v = parseNum(text);
      if (typeof v === 'number' && isFinite(v)) return { num: v, text };
    }
    return { num: null, text };
  }

  function ownTable(el) {
    let n = el.parentNode;
    while (n && !(n.localName === 'table' && n.namespaceURI === NS_TABLE)) n = n.parentNode;
    return n;
  }

  // Drops empty rows and columns around the data.
  function trimGrid(grid) {
    const filled = c => c && (c.num != null || c.text);
    const rows = grid.filter(r => r.some(filled));
    let width = 0;
    rows.forEach(r => r.forEach((c, i) => { if (filled(c)) width = Math.max(width, i + 1); }));
    return rows.map(r => Array.from({ length: width }, (_, i) => r[i] || { num: null, text: '' }));
  }

  async function readOds(file) {
    if (!env.loadZip) throw new Error('zip');
    const JSZip = await env.loadZip();
    const zip = await JSZip.loadAsync(file);
    const entry = zip.file('content.xml');
    if (!entry) throw new Error('not an OpenDocument file');
    const xml = new DOMParser().parseFromString(await entry.async('string'), 'application/xml');
    if (xml.getElementsByTagName('parsererror').length) throw new Error('content.xml');
    return Array.from(xml.getElementsByTagNameNS(NS_TABLE, 'table')).map(tbl => {
      const grid = [];
      for (const row of Array.from(tbl.getElementsByTagNameNS(NS_TABLE, 'table-row'))) {
        if (grid.length >= MAX_SHEET_ROWS) break;
        if (ownTable(row) !== tbl) continue;
        const cells = [];
        for (const cell of Array.from(row.children)) {
          if (cell.namespaceURI !== NS_TABLE || !/^(covered-)?table-cell$/.test(cell.localName)) continue;
          const times = Math.min(Number(cell.getAttributeNS(NS_TABLE, 'number-columns-repeated')) || 1, MAX_COLS);
          const value = odsCell(cell);
          for (let k = 0; k < times && cells.length < MAX_COLS; k++) cells.push(value);
          if (cells.length >= MAX_COLS) break;
        }
        // Empty rows are often "repeated" a million times to the end of the sheet.
        const empty = cells.every(c => c.num == null && !c.text);
        const times = empty ? 1 : Math.min(Number(row.getAttributeNS(NS_TABLE, 'number-rows-repeated')) || 1, MAX_SHEET_ROWS);
        for (let k = 0; k < times; k++) grid.push(cells);
      }
      return { name: tbl.getAttributeNS(NS_TABLE, 'name') || '', grid: trimGrid(grid) };
    });
  }

  function readCsv(text) {
    const lines = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n').filter(l => l.trim()).slice(0, MAX_SHEET_ROWS);
    const sample = lines.slice(0, 20).join('\n');
    const sep = sample.indexOf('\t') >= 0 ? '\t' : sample.indexOf(';') >= 0 ? ';' : ',';
    const grid = lines.map(line => {
      const out = [];
      let cur = '', quoted = false;
      for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if (quoted) {
          if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') quoted = false; else cur += c;
        } else if (c === '"' && !cur.trim()) quoted = true;
        else if (c === sep) { out.push(cur); cur = ''; } else cur += c;
      }
      out.push(cur);
      return out.slice(0, MAX_COLS).map(s => {
        const text = s.trim();
        const v = parseNum(text);
        return { num: typeof v === 'number' && isFinite(v) ? v : null, text };
      });
    });
    return [{ name: '', grid: trimGrid(grid) }];
  }

  /*
   * Vernier measurement files, as handed out with YO exams:
   *   .cmbl   Logger Pro: the XML itself
   *   .gambl  Graphical Analysis (Pro): a tar archive holding the XML (vstudm/data.udm)
   *   .qmbl   LabQuest, .xmbl older Logger Pro: XML as well
   * Inside: <DataSet> per run (DataSetName), <DataColumn> per quantity with DataObjectName,
   * DataObjectShortName, ColumnUnits and ColumnCells (one value per line; a missed sample is
   * written as "Z1 1:" and counts as an empty cell).
   */
  const VERNIER = /\.(cmbl|gambl|qmbl|xmbl)$/i;
  const MAX_FILE = 40 * 1024 * 1024;

  function ascii(bytes, from, to) {
    let s = '';
    for (let i = from; i < to && i < bytes.length && bytes[i]; i++) s += String.fromCharCode(bytes[i]);
    return s;
  }

  // Text in the encoding the file declares, else UTF-8, else Windows-1252 (older Logger Pro).
  function decodeText(bytes) {
    const head = ascii(bytes, 0, 300);
    const declared = /encoding\s*=\s*["']([\w.:-]+)["']/i.exec(head);
    if (declared && !/^utf-?8$/i.test(declared[1])) {
      try { return new TextDecoder(declared[1]).decode(bytes); } catch (e) { /* unknown label: guess below */ }
    }
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch (e) { /* not UTF-8 */ }
    return new TextDecoder('windows-1252').decode(bytes);
  }

  async function gunzip(bytes) {
    if (typeof DecompressionStream !== 'function') throw new Error('gzip not supported by this browser');
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  // The files of a tar archive: [{ name, data }].
  function untar(bytes) {
    const files = [];
    let pos = 0, longName = '';
    while (pos + 512 <= bytes.length) {
      if (!bytes[pos]) break; // two empty blocks end the archive
      let name = ascii(bytes, pos, pos + 100);
      const prefix = ascii(bytes, pos + 345, pos + 500);
      if (prefix && ascii(bytes, pos + 257, pos + 262) === 'ustar') name = prefix + '/' + name;
      const size = parseInt(ascii(bytes, pos + 124, pos + 136).trim() || '0', 8) || 0;
      const type = String.fromCharCode(bytes[pos + 156] || 48);
      const data = bytes.subarray(pos + 512, pos + 512 + size);
      if (type === 'L') longName = ascii(data, 0, data.length);
      else if (type === '0' || type === '\0' || type === '7') { files.push({ name: longName || name, data }); longName = ''; }
      pos += 512 + Math.ceil(size / 512) * 512;
    }
    return files;
  }

  const isXmlish = bytes => /^\s*</.test(decodeText(bytes.subarray(0, 64)).replace(/^﻿/, ''));

  // Finds the measurement XML, unpacking gzip, tar or zip as needed.
  async function vernierXml(bytes, depth) {
    if (depth > 3) throw new Error('nested too deep');
    if (bytes[0] === 0x1f && bytes[1] === 0x8b) return vernierXml(await gunzip(bytes), depth + 1);
    if (bytes.length >= 512 && ascii(bytes, 257, 262) === 'ustar') {
      const files = untar(bytes);
      const pick = files.find(f => /\.(udm|xml|cmbl)$/i.test(f.name) && isXmlish(f.data)) ||
        files.find(f => isXmlish(f.data) && decodeText(f.data).indexOf('<DataSet') >= 0);
      if (!pick) throw new Error('no data in archive');
      return vernierXml(pick.data, depth + 1);
    }
    if (bytes[0] === 0x50 && bytes[1] === 0x4b && env.loadZip) {
      const JSZip = await env.loadZip();
      const zip = await JSZip.loadAsync(bytes);
      const entries = Object.values(zip.files).filter(f => !f.dir);
      for (const f of entries.sort((a, b) => (/\.(udm|xml)$/i.test(b.name) ? 1 : 0) - (/\.(udm|xml)$/i.test(a.name) ? 1 : 0))) {
        const data = await f.async('uint8array');
        if (isXmlish(data) && decodeText(data).indexOf('<DataSet') >= 0) return vernierXml(data, depth + 1);
      }
      throw new Error('no data in archive');
    }
    const text = decodeText(bytes).replace(/^﻿/, '').replace(/\0+$/, '');
    if (text.indexOf('<DataSet') < 0) throw new Error('no DataSet');
    return text;
  }

  const unescapeXml = s => String(s || '').replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e.toLowerCase()];
  });

  // [{ name, columns: [{ name, short, unit, cells }] }] from the XML (a regular expression reading if it is not well-formed).
  function vernierRuns(xml) {
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    if (!doc.getElementsByTagName('parsererror').length) {
      const own = (el, tag) => {
        const c = Array.from(el.children).find(k => k.localName === tag);
        return c ? c.textContent.trim() : '';
      };
      const runOf = el => { let n = el.parentNode; while (n && n.localName !== 'DataSet') n = n.parentNode; return n; };
      return Array.from(doc.getElementsByTagName('DataSet')).map(ds => ({
        name: own(ds, 'DataSetName'),
        columns: Array.from(ds.getElementsByTagName('DataColumn')).filter(dc => runOf(dc) === ds).map(dc => ({
          name: own(dc, 'DataObjectName'), short: own(dc, 'DataObjectShortName'), unit: own(dc, 'ColumnUnits'), cells: own(dc, 'ColumnCells')
        }))
      }));
    }
    const tag = (src, name) => { const m = new RegExp('<' + name + '\\b[^>]*>([\\s\\S]*?)</' + name + '>').exec(src); return m ? unescapeXml(m[1]).trim() : ''; };
    const runs = [];
    xml.replace(/<DataSet\b[^>]*>([\s\S]*?)<\/DataSet>/g, (m, body) => {
      const columns = [];
      body.replace(/<DataColumn\b[^>]*>([\s\S]*?)<\/DataColumn>/g, (m2, col) => {
        columns.push({ name: tag(col, 'DataObjectName'), short: tag(col, 'DataObjectShortName'), unit: tag(col, 'ColumnUnits'), cells: tag(col, 'ColumnCells') });
        return '';
      });
      runs.push({ name: tag(body.replace(/<DataColumn\b[\s\S]*<\/DataColumn>/, ''), 'DataSetName'), columns });
      return '';
    });
    return runs;
  }

  async function readVernier(file) {
    if (file.size > MAX_FILE) throw new Error('too large');
    const xml = await vernierXml(new Uint8Array(await file.arrayBuffer()), 0);
    return vernierRuns(xml).map(run => {
      const cols = run.columns.map(c => ({
        meta: { name: c.name, short: c.short, unit: c.unit },
        cells: c.cells ? c.cells.split(/\r?\n/).slice(0, MAX_SHEET_ROWS).map(s => {
          const text = s.trim();
          const v = parseNum(text);
          return { num: typeof v === 'number' && isFinite(v) ? v : null, text };
        }) : []
      })).slice(0, MAX_COLS);
      const height = Math.max(0, ...cols.map(c => c.cells.length));
      const grid = Array.from({ length: height }, (_, r) => cols.map(c => c.cells[r] || { num: null, text: '' }));
      return { name: run.name, grid, meta: cols.map(c => c.meta) };
    });
  }

  // Columns with at least two numbers, the header row above the first number, and a label per column.
  function analyse(sheet) {
    const grid = sheet.grid;
    const width = grid.length ? grid[0].length : 0;
    const cols = [];
    for (let c = 0; c < width; c++) {
      const first = grid.findIndex(r => r[c].num != null);
      const count = grid.filter(r => r[c].num != null).length;
      if (count < 2) continue;
      const meta = sheet.meta && sheet.meta[c];
      if (meta) {
        const head = (meta.name || meta.short || '?') + (meta.unit ? ' (' + meta.unit + ')' : '');
        cols.push({ index: c, head, label: head, count, meta });
        continue;
      }
      let head = '';
      for (let r = first - 1; r >= 0 && !head; r--) head = grid[r][c].num == null ? grid[r][c].text : '';
      const letter = (c >= 26 ? String.fromCharCode(64 + Math.floor(c / 26)) : '') + String.fromCharCode(65 + c % 26);
      cols.push({ index: c, head, label: letter + (head ? ': ' + head : ''), count });
    }
    return cols;
  }

  /* ================= dialog ================= */

  let dialog, tbody, preview, resultEl, errorEl, insertBtn, copyBtn, modelSel;
  let target = null;
  let onDone = null;
  let renderToken = 0;
  let renderFrame = 0;
  let lastEquation = '';
  let shown = null;      // the last picture: { view, points: [{ X, Y, line, x, y }] }
  let hotLine = -1;      // the line of the table the pointer or the cursor is on
  let imported = null; // { file, sheets: [{ name, grid, cols }] } from the last spreadsheet

  const $ = id => document.getElementById(id);

  function addRows(count, values) {
    for (let i = 0; i < count; i++) {
      if (tbody.children.length >= MAX_ROWS) return;
      const tr = document.createElement('tr');
      for (let c = 0; c < 2; c++) {
        const td = document.createElement('td');
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'field fit-cell';
        input.inputMode = 'decimal';
        input.autocomplete = 'off';
        input.spellcheck = false;
        input.dataset.col = String(c);
        input.setAttribute('aria-label', (c ? 'y' : 'x') + ' ' + (tbody.children.length + 1));
        if (values && values[i]) input.value = plainNum(values[i][c]);
        td.appendChild(input);
        tr.appendChild(td);
      }
      for (let k = calcHeads().length; k > 0; k--) tr.appendChild(calcCell());
      tbody.appendChild(tr);
    }
  }

  // rowOf: for each line of the table, its place in rows (or -1).
  function readRows() {
    const rows = [];
    const rowOf = [];
    let bad = 0;
    Array.from(tbody.children).forEach(tr => {
      rowOf.push(-1);
      const cells = tr.querySelectorAll('input');
      const x = parseNum(cells[0].value), y = parseNum(cells[1].value);
      const wrong = [x, y].map(v => typeof v === 'number' && isNaN(v));
      cells[0].classList.toggle('has-error', wrong[0]);
      cells[1].classList.toggle('has-error', wrong[1]);
      if (wrong[0] || wrong[1]) { bad++; return; }
      if (x == null && y == null) return;
      if (x == null || y == null) { bad++; return; }
      rowOf[rowOf.length - 1] = rows.length;
      rows.push([x, y]);
    });
    return { rows, bad, rowOf };
  }

  /* ---------- calculated columns in the table ---------- */

  const calcHeads = () => Array.from(dialog.querySelectorAll('.fit-table thead .fit-calc-head'));

  function calcCell() {
    const td = document.createElement('td');
    td.className = 'fit-calc-cell';
    return td;
  }

  function addCalcColumn(def) {
    if (calcHeads().length >= MAX_CALC) return null;
    const t = env.t;
    const th = document.createElement('th');
    th.className = 'fit-calc-head';
    th.innerHTML = '<span class="fit-head">' +
      '<input class="field fit-name" data-k="name" type="text" maxlength="12" autocomplete="off" spellcheck="false">' +
      '<input class="field fit-unit" data-k="unit" type="text" maxlength="16" autocomplete="off" spellcheck="false"></span>' +
      '<span class="fit-expr-row"><span class="fit-eqsign">=</span>' +
      '<input class="field fit-expr" data-k="expr" type="text" maxlength="80" autocomplete="off" spellcheck="false">' +
      '<button type="button" class="btn plain icon-only fit-calc-tpl">ƒ</button>' +
      '<button type="button" class="btn plain icon-only fit-calc-remove"><svg class="ico" viewBox="0 0 20 20" aria-hidden="true"><path d="M6 6l8 8M14 6l-8 8"/></svg></button></span>';
    const [name, unit, expr] = ['name', 'unit', 'expr'].map(k => th.querySelector('[data-k="' + k + '"]'));
    name.title = t('fitName');
    unit.title = unit.placeholder = t('fitUnit');
    expr.title = t('fitCalcExpr');
    expr.placeholder = t('fitCalcExample');
    th.querySelector('.fit-calc-tpl').title = t('fitTplOpen');
    th.querySelector('.fit-calc-tpl').setAttribute('aria-label', t('fitTplOpen'));
    th.querySelector('.fit-calc-remove').title = t('fitCalcRemove');
    th.querySelector('.fit-calc-remove').setAttribute('aria-label', t('fitCalcRemove'));
    if (def) { name.value = def.name; unit.value = def.unit; expr.value = def.expr; }
    dialog.querySelector('.fit-table thead tr').appendChild(th);
    Array.from(tbody.children).forEach(tr => tr.appendChild(calcCell()));
    dialog.querySelector('.fit-layout').classList.add('has-calc');
    return th;
  }

  function removeCalcColumn(th) {
    const i = calcHeads().indexOf(th);
    if (i < 0) return;
    th.remove();
    Array.from(tbody.children).forEach(tr => { const td = tr.children[2 + i]; if (td) td.remove(); });
    // An axis showing that column goes back to the measured one; later columns move up a place.
    ['fit-axis-x', 'fit-axis-y'].forEach((id, k) => {
      const sel = $(id);
      const m = /^c(\d+)$/.exec(sel.value);
      if (m && Number(m[1]) === i) sel.value = k ? 'y' : 'x';
      else if (m && Number(m[1]) > i) { const v = 'c' + (Number(m[1]) - 1); sel.dataset.want = v; }
    });
    dialog.querySelector('.fit-layout').classList.toggle('has-calc', calcHeads().length > 0);
    scheduleRender();
  }

  function readCalc() {
    return calcHeads().map(th => ({
      name: th.querySelector('[data-k="name"]').value.trim(),
      unit: th.querySelector('[data-k="unit"]').value.trim(),
      expr: th.querySelector('[data-k="expr"]').value.trim()
    }));
  }

  // The column choices for the axes follow the names in the table.
  function refreshAxes(cols) {
    ['fit-axis-x', 'fit-axis-y'].forEach((id, k) => {
      const sel = $(id);
      const want = sel.dataset.want || sel.value || (k ? 'y' : 'x');
      delete sel.dataset.want;
      sel.innerHTML = '';
      cols.forEach(c => {
        const o = document.createElement('option');
        o.value = c.key;
        o.textContent = (c.name || c.expr || c.key) + (c.unit ? ' (' + c.unit + ')' : '');
        sel.appendChild(o);
      });
      sel.value = cols.some(c => c.key === want) ? want : (k ? 'y' : 'x');
    });
  }

  /* ---------- the list of formulas for a calculated column ---------- */

  // A, B, C: numbers to choose; X, Y, Z: columns. As in Vernier Graphical Analysis.
  const V = n => '<i>' + n + '</i>';
  const TEMPLATES = [
    { f: 'A*X^B', h: 'A·' + V('X') + '<sup>B</sup>', d: { A: 1, B: 2 } },
    { f: 'A/X', h: 'A/' + V('X'), d: { A: 1 } },
    { f: 'A*ln(X)', h: 'A ln ' + V('X'), d: { A: 1 } },
    { f: 'A*lg(X)', h: 'A lg ' + V('X'), d: { A: 1 } },
    { f: 'A*X+B', h: 'A·' + V('X') + ' + B', d: { A: 1, B: 0 } },
    { f: 'A/X^B', h: 'A/' + V('X') + '<sup>B</sup>', d: { A: 1, B: 2 } },
    { f: 'X+A', h: V('X') + ' + A', d: { A: 0 } },
    { f: 'X*Y', h: V('X') + '·' + V('Y'), d: {} },
    { f: 'X-Y', h: V('X') + ' − ' + V('Y'), d: {} },
    { f: 'A*abs(X)', h: 'A·|' + V('X') + '|', d: { A: 1 } },
    { f: 'sqrt(X^2+Y^2+Z^2)', h: '√(' + V('X') + '² + ' + V('Y') + '² + ' + V('Z') + '²)', wide: true, d: {} },
    { f: 'A*X^B*Y^C', h: 'A·' + V('X') + '<sup>B</sup>·' + V('Y') + '<sup>C</sup>', d: { A: 1, B: 1, C: 1 } },
    { f: 'A*X+B*Y', h: 'A·' + V('X') + ' + B·' + V('Y'), d: { A: 1, B: 1 } },
    { f: 'A*exp(-C*X)+B', h: 'A·e<sup>−C' + V('X') + '</sup> + B', d: { A: 1, B: 0, C: 1 } },
    { f: 'A-lg(X)', h: 'A − lg ' + V('X'), d: { A: 0 } },
    { f: 'A/(B+X)', h: 'A/(B + ' + V('X') + ')', d: { A: 1, B: 1 } },
    { f: 'deriv(Y,X)', name: 'fitTplDeriv', wide: true, text: true, d: {} },
    { f: 'deriv2(Y,X)', name: 'fitTplDeriv2', wide: true, text: true, d: {} },
  ];
  let tplTarget = null;  // the column header the formula is for
  let tplChosen = null;

  const isIdent = s => /^[\p{L}][\p{L}\p{Nd}_]*$/u.test(s);

  // The columns a calculated column may use (the ones before it), each with the name formulas know it by.
  function usableColumns(th) {
    const i = calcHeads().indexOf(th);
    const cols = columns(normalize(currentSpec())).slice(0, 2 + Math.max(0, i));
    return cols.map(c => {
      const id = isIdent(c.name || '') ? c.name : c.key === 'x' || c.key === 'y' ? c.key : '';
      return { id, label: (c.name || c.expr || c.key) + (c.unit ? ' (' + c.unit + ')' : ''), unit: c.unit };
    }).filter(c => c.id);
  }

  function tplNumber(v) {
    const text = String(v).replace('.', usesComma() ? ',' : '.');
    return v < 0 ? '(' + text + ')' : text;
  }

  // The template with its numbers and columns put in; ones and zeros that change nothing left out.
  function tplExpr(tpl, vals) {
    let s = tpl.f.replace(/\b[ABCXYZ]\b/g, k => (k in vals ? vals[k] : k));
    s = s.replace(/(^|[(+\-*/])1\*/g, '$1').replace(/\^1(?![\d.,])/g, '').replace(/\+0(?![\d.,*/^])/g, '').replace(/^0-/, '-');
    return s;
  }

  function openTemplates(th) {
    tplTarget = th;
    const t = env.t;
    const grid = $('fit-tpl-grid');
    grid.innerHTML = '';
    TEMPLATES.forEach(tpl => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn' + (tpl.wide ? ' wide' : '') + (tpl.text ? ' text' : '');
      if (tpl.name) b.textContent = t(tpl.name);
      else b.innerHTML = '<span class="fit-tpl-f">' + tpl.h + '</span>';
      b.addEventListener('click', () => chooseTemplate(tpl));
      grid.appendChild(b);
    });
    const own = document.createElement('button');
    own.type = 'button';
    own.className = 'btn custom';
    own.textContent = t('fitTplCustom');
    own.addEventListener('click', () => {
      $('fit-calc-dialog').close();
      th.querySelector('[data-k="expr"]').focus();
    });
    grid.appendChild(own);
    showTemplateStep(false);
    $('fit-calc-dialog').showModal();
    grid.querySelector('button').focus();
  }

  function showTemplateStep(form) {
    $('fit-tpl-pick').hidden = form;
    $('fit-tpl-form').hidden = !form;
    $('fit-tpl-back').hidden = !form;
  }

  function chooseTemplate(tpl) {
    const t = env.t;
    tplChosen = tpl;
    const cols = usableColumns(tplTarget);
    const shape = $('fit-tpl-shape');
    if (tpl.name) shape.textContent = t(tpl.name);
    else shape.innerHTML = tpl.h;
    const fields = $('fit-tpl-fields');
    fields.innerHTML = '';
    const used = ['X', 'Y', 'Z', 'A', 'B', 'C'].filter(k => new RegExp('\\b' + k + '\\b').test(tpl.f));
    used.forEach(k => {
      const row = document.createElement('div');
      row.className = 'settings-row';
      const label = document.createElement('label');
      label.htmlFor = 'fit-tpl-' + k;
      label.innerHTML = '<span class="fit-tpl-var">' + k + '</span> ' + t(/[XYZ]/.test(k) ? 'fitTplColumn' : 'fitTplNumber');
      let input;
      if (/[XYZ]/.test(k)) {
        input = document.createElement('select');
        input.className = 'popup';
        cols.forEach(c => {
          const o = document.createElement('option');
          o.value = c.id;
          o.textContent = c.label;
          input.appendChild(o);
        });
        // X the first column, Y the second, Z the third (or the first when there is none).
        const pick = { X: 0, Y: 1, Z: 2 }[k];
        input.value = (cols[pick] || cols[0] || {}).id || '';
      } else {
        input = document.createElement('input');
        input.type = 'text';
        input.className = 'field';
        input.inputMode = 'decimal';
        input.autocomplete = 'off';
        input.value = tplNumber(tpl.d[k] != null ? tpl.d[k] : 1).replace(/[()]/g, '');
      }
      input.id = 'fit-tpl-' + k;
      input.dataset.k = k;
      input.addEventListener('input', updateTemplate);
      input.addEventListener('change', updateTemplate);
      input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); finishTemplate(); } });
      row.append(label, input);
      fields.appendChild(row);
    });
    if (!cols.length) {
      const note = document.createElement('p');
      note.className = 'hint';
      note.textContent = t('fitTplNoColumns');
      fields.appendChild(note);
    }
    showTemplateStep(true);
    updateTemplate();
    const first = fields.querySelector('input, select');
    if (first) first.focus();
  }

  // The numbers and columns as they stand, or null when a number cannot be read.
  function templateValues() {
    const vals = {};
    let ok = true;
    $('fit-tpl-fields').querySelectorAll('[data-k]').forEach(el => {
      const k = el.dataset.k;
      if (el.tagName === 'SELECT') { vals[k] = el.value; ok = ok && !!el.value; return; }
      const v = parseNum(el.value);
      const good = typeof v === 'number' && isFinite(v);
      el.classList.toggle('has-error', !good);
      if (good) vals[k] = tplNumber(v);
      else ok = false;
    });
    return ok ? vals : null;
  }

  function updateTemplate() {
    const vals = templateValues();
    $('fit-tpl-expr').textContent = vals ? tplExpr(tplChosen, vals) : '…';
    $('fit-tpl-ok').disabled = !vals;
  }

  function finishTemplate() {
    const vals = templateValues();
    const th = tplTarget;
    if (!vals || !th || !th.isConnected) return;
    th.querySelector('[data-k="expr"]').value = tplExpr(tplChosen, vals);
    // A unit that follows from the columns: Y per X for a slope, X times Y for a product.
    const unit = th.querySelector('[data-k="unit"]');
    if (!unit.value.trim()) {
      const cols = usableColumns(th);
      const u = k => ((cols.find(c => c.id === vals[k]) || {}).unit || '');
      if (/^deriv\(/.test(tplChosen.f) && (u('Y') || u('X'))) unit.value = divUnit(u('Y'), u('X'));
      else if (/^deriv2\(/.test(tplChosen.f) && (u('Y') || u('X'))) unit.value = divUnit(u('Y'), u('X') ? u('X') + '²' : '');
      else if (tplChosen.f === 'X*Y' && (u('X') || u('Y'))) unit.value = mulUnit(u('X'), u('Y'));
    }
    $('fit-calc-dialog').close();
    // A column with no name cannot be used in other formulas: the name is asked for next.
    const name = th.querySelector('[data-k="name"]');
    if (!name.value.trim()) name.focus();
    scheduleRender();
  }

  function readTools() {
    const read = id => {
      const el = $(id);
      const v = parseNum(el.value);
      el.classList.toggle('has-error', typeof v === 'number' && isNaN(v));
      return typeof v === 'number' && isFinite(v) ? v : null;
    };
    const a = read('fit-int-a'), b = read('fit-int-b');
    return { interp: read('fit-interp'), tangent: read('fit-tangent'), integral: a != null && b != null && a !== b ? [a, b] : null };
  }

  // The chosen column, or the one asked for before the list was filled in.
  const axisKey = (id, fallback) => $(id).dataset.want || $(id).value || fallback;

  function currentSpec() {
    return {
      x: { name: $('fit-xname').value.trim(), unit: $('fit-xunit').value.trim() },
      y: { name: $('fit-yname').value.trim(), unit: $('fit-yunit').value.trim() },
      rows: readRows().rows,
      calc: readCalc(),
      axes: [axisKey('fit-axis-x', 'x'), axisKey('fit-axis-y', 'y')],
      tools: readTools(),
      model: modelSel.value,
      origin: $('fit-origin').checked,
      grid: $('fit-grid').checked,
      eq: $('fit-eq').checked
    };
  }

  // Drawing takes a few milliseconds, so the picture follows every key on the next frame.
  function scheduleRender() {
    if (!renderFrame) renderFrame = requestAnimationFrame(() => { renderFrame = 0; updatePreview(); });
  }

  /* ---------- the preview and the table point at each other ---------- */

  function localPoint(e) {
    const r = preview.getBoundingClientRect();
    return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height };
  }

  function nearestPoint(p) {
    let best = null;
    (shown ? shown.points : []).forEach(q => {
      const d = Math.hypot(q.X - p.x, q.Y - p.y);
      if (d < 16 && (!best || d < best.d)) best = { d, q };
    });
    return best && best.q;
  }

  // A ring around the measurement on the line `line` of the table, with its values; the line lights up.
  function markLine(line) {
    if (line === hotLine) return;
    hotLine = line;
    Array.from(tbody.children).forEach((tr, j) => tr.classList.toggle('is-hot', j === line));
    const q = shown && shown.points.find(pt => pt.line === line);
    const dot = $('fit-mark-dot'), tip = $('fit-mark-tip');
    if (!q) { dot.hidden = tip.hidden = true; return; }
    const r = preview.getBoundingClientRect();
    const X = q.X * r.width / W, Y = q.Y * r.height / H;
    const label = c => (c.name || c.expr || c.key) + ' = ' + plainNum(c.values[q.row], 5) + (c.unit ? ' ' + c.unit : '');
    tip.textContent = label(shown.ax.x) + ', ' + label(shown.ax.y);
    dot.style.transform = 'translate(' + X + 'px,' + Y + 'px)';
    const left = X > r.width - 170, up = Y > 40;
    tip.style.transform = 'translate(' + X + 'px,' + Y + 'px) translate(' + (left ? 'calc(-100% - 12px)' : '12px') + ',' + (up ? 'calc(-100% - 8px)' : '8px') + ')';
    dot.hidden = tip.hidden = false;
  }

  function lineOfFocus() {
    const tr = document.activeElement && document.activeElement.closest && document.activeElement.closest('#fit-rows tr');
    return tr ? Array.from(tbody.children).indexOf(tr) : -1;
  }

  async function updatePreview() {
    const t = env.t;
    const read = readRows();
    const spec = currentSpec();
    const token = ++renderToken;
    // Sharp at the size the preview really has on this screen.
    const scale = Math.min(4, Math.max(2, Math.ceil((window.devicePixelRatio || 1) * preview.clientWidth / W)));
    const res = await render(spec, { scale });
    if (token !== renderToken) return;
    // Only the picture changes: the ring and the label on top of it stay.
    const old = preview.querySelector('canvas');
    if (old) old.replaceWith(res.canvas); else preview.prepend(res.canvas);
    // Each measurement where it is drawn, with its line in the table.
    const v = res.view;
    const points = [];
    read.rowOf.forEach((row, line) => {
      if (row < 0) return;
      const x = res.ax.x.values[row], y = res.ax.y.values[row];
      if (!isFinite(x) || !isFinite(y)) return;
      points.push({ line, row, X: v.L + (x - v.xmin) / (v.xmax - v.xmin) * (v.R - v.L), Y: v.T + (v.ymax - y) / (v.ymax - v.ymin) * (v.B - v.T) });
    });
    shown = { view: v, points, ax: res.ax };
    const keep = hotLine;
    hotLine = -2;
    markLine(keep);
    const messages = [];
    if (read.bad) messages.push(t('fitBadCells', { n: read.bad }));
    if (!spec.rows.length) messages.push(t('fitNoData'));
    if (res.result && res.result.error) messages.push(t(res.result.error, { n: res.result.n }));
    // calculated columns: their values in the table, and what is wrong with a formula
    refreshAxes(res.cols);
    const heads = calcHeads();
    res.cols.slice(2).forEach((col, i) => {
      const expr = heads[i] && heads[i].querySelector('[data-k="expr"]');
      const err = col.error && col.error.error !== 'calcEmpty' ? col.error : null;
      if (expr) {
        expr.classList.toggle('has-error', !!err);
        expr.title = err ? t(err.error, { name: err.name }) : t('fitCalcExpr');
      }
      if (err) messages.push((col.name || col.expr) + ': ' + t(err.error, { name: err.name }));
    });
    Array.from(tbody.children).forEach((tr, j) => {
      const at = read.rowOf[j];
      res.cols.slice(2).forEach((col, i) => {
        const td = tr.children[2 + i];
        if (td) td.textContent = at >= 0 && isFinite(col.values[at]) ? plainNum(col.values[at], 5) : '';
      });
    });
    const axisName = res.ax.x.name || res.ax.x.expr || 'x';
    dialog.querySelectorAll('.fit-var').forEach(el => { el.textContent = axisName; });
    const m = res.measured || {};
    ['interp', 'tangent', 'integral'].forEach(k => {
      if (m[k] && m[k].error) messages.push(t('fit' + k[0].toUpperCase() + k.slice(1)) + ': ' + t(m[k].error));
    });
    errorEl.textContent = messages.join(' · ');
    const good = res.result && !res.result.error ? res.result : null;
    lastEquation = good ? equationTex(res.ax, good) : '';
    resultEl.replaceChildren();
    copyBtn.hidden = !good;
    const lines = (good ? [lastEquation, r2Tex(good.r2)] : []).concat(toolTex(res.ax, m));
    if (lines.length && env.renderLatex) {
      for (const tex of lines) {
        const r = await env.renderLatex(tex).catch(() => null);
        if (token !== renderToken) return;
        if (r && !r.error) {
          const img = document.createElement('img');
          img.src = r.src;
          img.alt = tex;
          img.style.height = (r.h * 1.05) + 'em';
          resultEl.appendChild(img);
        }
      }
    }
    insertBtn.disabled = !spec.rows.length;
  }

  // Pasting several cells (from a spreadsheet, Abitti's calculator or a text file) fills the table.
  function onPaste(e) {
    const input = e.target.closest('.fit-cell');
    if (!input) return;
    const text = (e.clipboardData || window.clipboardData).getData('text/plain');
    if (!/[\t\n;]|\S\s+\S/.test(text.trim())) return;
    e.preventDefault();
    const lines = text.replace(/\r\n?/g, '\n').split('\n').map(l => l.trim()).filter(Boolean);
    const cells = lines.map(l => (/\t/.test(l) ? l.split('\t') : /;/.test(l) ? l.split(';') : l.split(/\s+/)).map(c => c.trim()));
    let row = Array.from(tbody.children).indexOf(input.closest('tr'));
    const col = Number(input.dataset.col);
    // A header line ("V (ml)  p (kPa)") becomes the names and units.
    if (cells.length > 1 && row === 0 && cells[0].every(c => isNaN(parseNum(c)) && c)) {
      const head = cells.shift();
      const ids = [['fit-xname', 'fit-xunit'], ['fit-yname', 'fit-yunit']];
      head.slice(0, 2 - col).forEach((h, k) => {
        const [n, u] = splitHeader(h);
        $(ids[col + k][0]).value = n.slice(0, 12);
        $(ids[col + k][1]).value = u.slice(0, 16);
      });
    }
    const needed = row + cells.length + 1 - tbody.children.length;
    if (needed > 0) addRows(needed);
    cells.forEach(vals => {
      const tr = tbody.children[row++];
      if (!tr) return;
      const inputs = tr.querySelectorAll('input');
      vals.slice(0, 2 - col).forEach((v, k) => { inputs[col + k].value = v; });
    });
    scheduleRender();
  }

  // Reads a spreadsheet and fills the table from two of its number columns.
  async function importFile(file) {
    const t = env.t;
    try {
      const isOds = /\.ods$/i.test(file.name) || file.type === 'application/vnd.oasis.opendocument.spreadsheet';
      const sheets = VERNIER.test(file.name) ? await readVernier(file) : isOds ? await readOds(file) : readCsv(await file.text());
      const usable = sheets.map(sh => Object.assign(sh, { cols: analyse(sh) })).filter(sh => sh.cols.length >= 2);
      if (!usable.length) { env.toast(t('fitImportNone', { name: file.name }), true); return; }
      imported = { file: file.name, sheets: usable };
      const sheetSel = $('fit-sheet');
      sheetSel.innerHTML = '';
      usable.forEach((sh, i) => {
        const o = document.createElement('option');
        o.value = String(i);
        o.textContent = sh.name || (sh.meta ? t('fitRun') : t('fitSheet')) + ' ' + (i + 1);
        sheetSel.appendChild(o);
      });
      sheetSel.value = '0';
      fillColumns(true);
      const n = applyImport();
      env.toast(t('fitImported', { n, name: file.name }));
    } catch (err) {
      console.error(err);
      env.toast(t(VERNIER.test(file.name) ? 'fitImportVernier' : 'fitImportFailed', { name: file.name }), true);
    }
  }

  function fillColumns(reset) {
    const sheet = imported.sheets[Number($('fit-sheet').value) || 0];
    ['fit-xcol', 'fit-ycol'].forEach((id, k) => {
      const sel = $(id);
      const keep = sel.value;
      sel.innerHTML = '';
      sheet.cols.forEach(c => {
        const o = document.createElement('option');
        o.value = String(c.index);
        o.textContent = c.label;
        sel.appendChild(o);
      });
      sel.value = !reset && sheet.cols.some(c => String(c.index) === keep) ? keep : String(sheet.cols[k].index);
    });
    // Choices only when there are some: several sheets, or more than two number columns.
    $('fit-sheet-wrap').hidden = imported.sheets.length < 2;
    $('fit-sheet-label').textContent = env.t(sheet.meta ? 'fitRun' : 'fitSheet');
    $('fit-import-bar').hidden = imported.sheets.length < 2 && sheet.cols.length <= 2;
  }

  function applyImport() {
    const sheet = imported.sheets[Number($('fit-sheet').value) || 0];
    const xi = Number($('fit-xcol').value), yi = Number($('fit-ycol').value);
    const rows = sheet.grid.filter(r => r[xi].num != null && r[yi].num != null).slice(0, MAX_ROWS).map(r => [r[xi].num, r[yi].num]);
    [[xi, 'fit-xname', 'fit-xunit'], [yi, 'fit-yname', 'fit-yunit']].forEach(([ci, nameId, unitId]) => {
      const col = sheet.cols.find(c => c.index === ci);
      if (!col || !col.head) return;
      // Vernier files give a short symbol ("t", "p") next to the long name ("Aika", "Paine").
      const [name, unit] = col.meta
        ? [col.meta.short && col.meta.short.length <= 8 ? col.meta.short : col.meta.name || col.meta.short, col.meta.unit]
        : splitHeader(col.head);
      $(nameId).value = name.slice(0, 12);
      $(unitId).value = unit.slice(0, 16);
    });
    tbody.innerHTML = '';
    addRows(Math.max(8, rows.length + 2), rows);
    scheduleRender();
    return rows.length;
  }

  // As in a spreadsheet: Enter and ↓ go down a line (a new one at the end), Shift+Enter and ↑ go up.
  function onKeydown(e) {
    const input = e.target.closest('.fit-cell');
    if (!input || e.ctrlKey || e.metaKey || e.altKey) return;
    const down = (e.key === 'Enter' && !e.shiftKey) || e.key === 'ArrowDown';
    const up = (e.key === 'Enter' && e.shiftKey) || e.key === 'ArrowUp';
    if (!down && !up) return;
    e.preventDefault();
    const tr = input.closest('tr');
    if (down && !tr.nextElementSibling) addRows(1);
    const next = down ? tr.nextElementSibling : tr.previousElementSibling;
    if (!next) return;
    const cell = next.querySelectorAll('input')[Number(input.dataset.col)];
    cell.focus();
    cell.select();
  }

  function fillModels() {
    const t = env.t;
    const forms = { linear: 'y = kx + b', prop: 'y = kx', quad: 'y = ax² + bx + c', inverse: 'y = k / x', power: 'y = a·xᵇ', exp: 'y = a·eᵇˣ', none: '' };
    const names = t('fitModels');
    const keep = modelSel.value;
    modelSel.innerHTML = '';
    MODELS.forEach(m => {
      const o = document.createElement('option');
      o.value = m;
      o.textContent = (names && names[m]) + (forms[m] ? '   ' + forms[m] : '');
      modelSel.appendChild(o);
    });
    if (keep) modelSel.value = keep;
  }

  function init(environment) {
    env = environment;
    dialog = $('fit-dialog');
    tbody = $('fit-rows');
    preview = $('fit-preview');
    resultEl = $('fit-result');
    errorEl = $('fit-error');
    insertBtn = $('fit-insert');
    copyBtn = $('fit-copy');
    modelSel = $('fit-model');
    tbody.addEventListener('input', scheduleRender);
    tbody.addEventListener('paste', onPaste);
    tbody.addEventListener('keydown', onKeydown);
    // The line with the cursor shows its point; pointing at a point lights its line up, a click goes there.
    tbody.addEventListener('focusin', () => markLine(lineOfFocus()));
    tbody.addEventListener('focusout', () => requestAnimationFrame(() => { if (!preview.matches(':hover')) markLine(lineOfFocus()); }));
    preview.addEventListener('pointermove', e => {
      const q = nearestPoint(localPoint(e));
      preview.classList.toggle('on-point', !!q);
      markLine(q ? q.line : lineOfFocus());
    });
    preview.addEventListener('pointerleave', () => { preview.classList.remove('on-point'); markLine(lineOfFocus()); });
    preview.addEventListener('click', e => {
      const q = nearestPoint(localPoint(e));
      if (!q) return;
      const tr = tbody.children[q.line];
      const input = tr && tr.querySelector('input');
      if (!input) return;
      tr.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      input.focus({ preventScroll: true });
      input.select();
    });
    ['fit-xname', 'fit-xunit', 'fit-yname', 'fit-yunit'].forEach(id => $(id).addEventListener('input', scheduleRender));
    ['fit-model', 'fit-origin', 'fit-grid', 'fit-eq', 'fit-axis-x', 'fit-axis-y'].forEach(id => $(id).addEventListener('change', scheduleRender));
    ['fit-interp', 'fit-tangent', 'fit-int-a', 'fit-int-b'].forEach(id => $(id).addEventListener('input', scheduleRender));
    const thead = dialog.querySelector('.fit-table thead');
    thead.addEventListener('input', e => { if (e.target.closest('.fit-calc-head')) scheduleRender(); });
    thead.addEventListener('click', e => {
      const remove = e.target.closest('.fit-calc-remove');
      if (remove) removeCalcColumn(remove.closest('.fit-calc-head'));
      const tpl = e.target.closest('.fit-calc-tpl');
      if (tpl) openTemplates(tpl.closest('.fit-calc-head'));
    });
    $('fit-add-calc').addEventListener('click', () => {
      const th = addCalcColumn(null);
      if (!th) { env.toast(env.t('fitCalcMax', { n: MAX_CALC }), true); return; }
      scheduleRender();
      openTemplates(th);
    });
    $('fit-tpl-back').addEventListener('click', () => {
      showTemplateStep(false);
      $('fit-tpl-grid').querySelector('button').focus();
    });
    $('fit-tpl-ok').addEventListener('click', finishTemplate);
    // Ctrl+Enter inserts from anywhere in the window.
    dialog.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); insertBtn.click(); }
    });
    $('fit-axis-swap').addEventListener('click', () => {
      const x = $('fit-axis-x'), y = $('fit-axis-y');
      const a = x.value;
      x.value = y.value;
      y.value = a;
      scheduleRender();
    });
    $('fit-add').addEventListener('click', () => {
      addRows(5);
      const first = Array.from(tbody.querySelectorAll('tr')).find(tr => !tr.querySelector('input').value);
      if (first) first.querySelector('input').focus();
    });
    $('fit-import').addEventListener('click', () => $('fit-file').click());
    $('fit-file').addEventListener('change', e => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (file) importFile(file);
    });
    // A data file can also be dropped anywhere on the window.
    let dragDepth = 0;
    const carriesFiles = e => e.dataTransfer && Array.from(e.dataTransfer.types || []).indexOf('Files') >= 0;
    const endDrag = () => { dragDepth = 0; dialog.classList.remove('file-over'); };
    dialog.addEventListener('dragenter', e => {
      if (!carriesFiles(e)) return;
      e.preventDefault();
      dragDepth++;
      dialog.classList.add('file-over');
    });
    dialog.addEventListener('dragover', e => {
      if (!carriesFiles(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    });
    dialog.addEventListener('dragleave', e => {
      if (!carriesFiles(e)) return;
      if (--dragDepth <= 0) endDrag();
    });
    dialog.addEventListener('drop', e => {
      if (!carriesFiles(e)) return;
      e.preventDefault();
      endDrag();
      const file = e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) importFile(file);
    });
    $('fit-sheet').addEventListener('change', () => { fillColumns(true); applyImport(); });
    $('fit-xcol').addEventListener('change', applyImport);
    $('fit-ycol').addEventListener('change', applyImport);
    copyBtn.addEventListener('click', async () => {
      if (!lastEquation) return;
      const text = '$' + lastEquation + '$';
      try { await navigator.clipboard.writeText(text); env.toast(env.t('fitCopied')); }
      catch (e) { env.toast(text); }
    });
    insertBtn.addEventListener('click', async () => {
      const spec = normalize(currentSpec());
      if (!spec.rows.length) return;
      insertBtn.disabled = true;
      try {
        const res = await render(spec, { scale: 2 });
        // Close first: while a modal dialog is open, the document behind it cannot take the picture.
        dialog.close();
        if (onDone) onDone(spec, res.canvas.toDataURL('image/png'), DISPLAY_WIDTH, target);
      } finally {
        insertBtn.disabled = false;
      }
    });
    dialog.addEventListener('close', () => { renderToken++; cancelAnimationFrame(renderFrame); renderFrame = 0; });
  }

  function open(rawSpec, targetImg, done) {
    const spec = normalize(rawSpec);
    target = targetImg || null;
    onDone = done;
    fillModels();
    $('fit-xname').value = rawSpec ? spec.x.name : 'x';
    $('fit-xunit').value = spec.x.unit;
    $('fit-yname').value = rawSpec ? spec.y.name : 'y';
    $('fit-yunit').value = spec.y.unit;
    modelSel.value = spec.model;
    $('fit-origin').checked = spec.origin;
    $('fit-grid').checked = spec.grid;
    $('fit-eq').checked = spec.eq;
    calcHeads().forEach(th => th.remove());
    tbody.innerHTML = '';
    spec.calc.forEach(c => addCalcColumn(c));
    dialog.querySelector('.fit-layout').classList.toggle('has-calc', spec.calc.length > 0);
    addRows(Math.max(8, spec.rows.length + 2), spec.rows);
    $('fit-axis-x').dataset.want = spec.axes[0];
    $('fit-axis-y').dataset.want = spec.axes[1];
    const tl = spec.tools;
    $('fit-interp').value = tl.interp != null ? plainNum(tl.interp) : '';
    $('fit-tangent').value = tl.tangent != null ? plainNum(tl.tangent) : '';
    $('fit-int-a').value = tl.integral ? plainNum(tl.integral[0]) : '';
    $('fit-int-b').value = tl.integral ? plainNum(tl.integral[1]) : '';
    ['fit-interp', 'fit-tangent', 'fit-int-a', 'fit-int-b'].forEach(id => $(id).classList.remove('has-error'));
    imported = null;
    $('fit-import-bar').hidden = true;
    insertBtn.textContent = target ? env.t('plotUpdate') : env.t('plotInsert');
    errorEl.textContent = '';
    resultEl.replaceChildren();
    const old = preview.querySelector('canvas');
    if (old) old.remove();
    shown = null;
    hotLine = -2;
    markLine(-1);
    dialog.showModal();
    tbody.querySelector('input').focus();
    updatePreview();
  }

  window.ME_FIT = { init, open, render, normalize, fit, parseNum, readOds, readCsv, readVernier, analyse, importFile, compileExpr, columns, measure, divUnit, mulUnit, DISPLAY_WIDTH };
})();
