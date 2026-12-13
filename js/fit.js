/*
 * Measurement data and curve fitting: a table of (x, y) points, drawn as a scatter plot with a fitted curve,
 * its equation and R². Kept as a spec so the picture can be opened and changed again:
 *   { v: 1, x: { name, unit }, y: { name, unit }, rows: [[x, y], …], model, origin, grid, eq }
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

  function equationTex(spec, res) {
    const X = nameTex(spec.x.name || 'x'), Y = nameTex(spec.y.name || 'y');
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
    return {
      v: 1,
      x: axis(s.x),
      y: axis(s.y),
      rows,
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
    if (p.main) pieces.push({ text: p.main, font: 'italic 16px ' + MATH_FONT, dy: 0 });
    if (p.sub) pieces.push({ text: p.sub, font: '11px ' + FONT, dy: 4 });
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

    const pts = spec.rows;
    const result = pts.length && spec.model !== 'none' ? fit(spec.model, pts) : null;
    const good = result && !result.error ? result : null;
    const xs = pts.length ? pts.map(p => p[0]) : [0, 10];
    const ys = pts.length ? pts.map(p => p[1]) : [0, 10];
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
    axisTitle(ctx, spec.x.name || spec.x.unit ? spec.x : { name: 'x', unit: '' }, R + 8, H - 9, 'right');
    axisTitle(ctx, spec.y.name || spec.y.unit ? spec.y : { name: 'y', unit: '' }, L + 10, 22, 'left');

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

    // equation and R², in the corner with the fewest points and least curve
    if (good && spec.eq && env && env.renderLatex) {
      const rows = [];
      for (const tex of [equationTex(spec, good), r2Tex(good.r2)]) {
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

    return { canvas, result, spec };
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
  let renderTimer = null;
  let lastEquation = '';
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
      tbody.appendChild(tr);
    }
  }

  function readRows() {
    const rows = [];
    let bad = 0;
    Array.from(tbody.children).forEach(tr => {
      const cells = tr.querySelectorAll('input');
      const x = parseNum(cells[0].value), y = parseNum(cells[1].value);
      const wrong = [x, y].map(v => typeof v === 'number' && isNaN(v));
      cells[0].classList.toggle('has-error', wrong[0]);
      cells[1].classList.toggle('has-error', wrong[1]);
      if (wrong[0] || wrong[1]) { bad++; return; }
      if (x == null && y == null) return;
      if (x == null || y == null) { bad++; return; }
      rows.push([x, y]);
    });
    return { rows, bad };
  }

  function currentSpec() {
    return {
      x: { name: $('fit-xname').value.trim(), unit: $('fit-xunit').value.trim() },
      y: { name: $('fit-yname').value.trim(), unit: $('fit-yunit').value.trim() },
      rows: readRows().rows,
      model: modelSel.value,
      origin: $('fit-origin').checked,
      grid: $('fit-grid').checked,
      eq: $('fit-eq').checked
    };
  }

  function scheduleRender() {
    clearTimeout(renderTimer);
    renderTimer = setTimeout(updatePreview, 150);
  }

  async function updatePreview() {
    const t = env.t;
    const read = readRows();
    const spec = currentSpec();
    const token = ++renderToken;
    const res = await render(spec, { scale: 2 });
    if (token !== renderToken) return;
    preview.replaceChildren(res.canvas);
    const messages = [];
    if (read.bad) messages.push(t('fitBadCells', { n: read.bad }));
    if (!spec.rows.length) messages.push(t('fitNoData'));
    if (res.result && res.result.error) messages.push(t(res.result.error, { n: res.result.n }));
    errorEl.textContent = messages.join(' · ');
    const good = res.result && !res.result.error ? res.result : null;
    lastEquation = good ? equationTex(res.spec, good) : '';
    resultEl.replaceChildren();
    copyBtn.hidden = !good;
    if (good && env.renderLatex) {
      for (const tex of [lastEquation, r2Tex(good.r2)]) {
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

  function onKeydown(e) {
    const input = e.target.closest('.fit-cell');
    if (!input || e.key !== 'Enter') return;
    e.preventDefault();
    const tr = input.closest('tr');
    if (!tr.nextElementSibling) addRows(1);
    tr.nextElementSibling.querySelectorAll('input')[Number(input.dataset.col)].focus();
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
    ['fit-xname', 'fit-xunit', 'fit-yname', 'fit-yunit'].forEach(id => $(id).addEventListener('input', scheduleRender));
    ['fit-model', 'fit-origin', 'fit-grid', 'fit-eq'].forEach(id => $(id).addEventListener('change', scheduleRender));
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
    dialog.addEventListener('close', () => { renderToken++; clearTimeout(renderTimer); });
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
    tbody.innerHTML = '';
    addRows(Math.max(8, spec.rows.length + 2), spec.rows);
    imported = null;
    $('fit-import-bar').hidden = true;
    insertBtn.textContent = target ? env.t('plotUpdate') : env.t('plotInsert');
    errorEl.textContent = '';
    resultEl.replaceChildren();
    preview.replaceChildren();
    dialog.showModal();
    tbody.querySelector('input').focus();
    updatePreview();
  }

  window.ME_FIT = { init, open, render, normalize, fit, parseNum, readOds, readCsv, readVernier, analyse, importFile, DISPLAY_WIDTH };
})();
