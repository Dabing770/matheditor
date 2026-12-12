/*
 * A small drawing board for sketches: force diagrams, coordinate sketches, geometry.
 * A drawing is kept as a list of shapes, so it can be opened and changed again:
 *   { type: 'pen', color, width, points: [[x, y], …] }
 *   { type: 'line' | 'arrow' | 'rect' | 'ellipse' | 'axes', color, width, x1, y1, x2, y2 }
 *   { type: 'text', color, size, x, y, text }
 */
(function () {
  'use strict';

  const W = 720;
  const H = 480;
  const GRID = 24;
  const SCALE = 2;
  const COLORS = ['#14181f', '#2457c5', '#c62828', '#2e7d32'];
  const WIDTHS = [2, 3.5, 6];
  const TEXT_SIZES = { 2: 18, 3.5: 24, 6: 32 };
  const TYPES = ['pen', 'line', 'arrow', 'rect', 'ellipse', 'axes', 'text'];
  const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", "Microsoft YaHei", sans-serif';

  const ICONS = {
    pen: '<path d="M4 16l.9-3.6 8.6-8.6a1.4 1.4 0 0 1 2 0l.7.7a1.4 1.4 0 0 1 0 2l-8.6 8.6z"/><path d="M12.3 5l2.7 2.7"/>',
    line: '<path d="M4.5 15.5l11-11"/>',
    arrow: '<path d="M4.5 15.5l11-11M9 4.5h6.5V11"/>',
    rect: '<path d="M3.5 5.5h13v9h-13z"/>',
    ellipse: '<ellipse cx="10" cy="10" rx="7" ry="5"/>',
    axes: '<path d="M4.5 16V3.5M4.5 15.5H17M3 5l1.5-1.5L6 5M15.5 14l1.5 1.5-1.5 1.5"/>',
    text: '<path d="M4.5 5.5V4h11v1.5M10 4v12M7.5 16h5"/>',
    eraser: '<path d="M8.5 16.25h7.5"/><path d="M3.9 11.6l7.2-7.2a1.5 1.5 0 0 1 2.1 0l2.4 2.4a1.5 1.5 0 0 1 0 2.1L9.4 15.1H7.4z"/><path d="M7 8.5l4.5 4.5"/>',
    grid: '<path d="M3.5 3.5h13v13h-13zM3.5 7.8h13M3.5 12.2h13M7.8 3.5v13M12.2 3.5v13"/>',
    undo: '<path d="M7.5 5L4 8.5 7.5 12"/><path d="M4.5 8.5H12a4 4 0 0 1 0 8H9"/>',
    redo: '<path d="M12.5 5L16 8.5 12.5 12"/><path d="M15.5 8.5H8a4 4 0 0 0 0 8h3"/>',
    clear: '<path d="M4.5 6h11M8 6V4.5h4V6M6 6l.7 9.5a1 1 0 0 0 1 .9h4.6a1 1 0 0 0 1-.9L14 6"/>'
  };

  let env = null;
  let dialog, canvas, ctx, textInput, toolsEl, insertBtn;
  let shapes = [];
  let undoStack = [];
  let redoStack = [];
  let tool = 'pen';
  let color = COLORS[0];
  let width = WIDTHS[0];
  let grid = false;
  let current = null;   // the shape being drawn
  let erasing = null;   // shapes before an eraser stroke
  let target = null;
  let onDone = null;
  let startJson = '';
  let textAt = null;
  let frame = 0;

  const $ = id => document.getElementById(id);
  const r1 = v => Math.round(v * 10) / 10;
  const num = (v, lo, hi) => typeof v === 'number' && isFinite(v) && v >= lo && v <= hi;

  /* ---------- model ---------- */

  // Accepts anything (also from a share link) and keeps only well-formed shapes.
  function normalize(spec) {
    const s = spec && typeof spec === 'object' ? spec : {};
    const okColor = c => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
    const out = [];
    (Array.isArray(s.shapes) ? s.shapes : []).slice(0, 3000).forEach(sh => {
      if (!sh || TYPES.indexOf(sh.type) < 0) return;
      const c = okColor(sh.color) ? sh.color : COLORS[0];
      if (sh.type === 'pen') {
        const pts = (Array.isArray(sh.points) ? sh.points : []).slice(0, 6000)
          .filter(p => Array.isArray(p) && num(p[0], -W, 2 * W) && num(p[1], -H, 2 * H))
          .map(p => [r1(p[0]), r1(p[1])]);
        if (pts.length) out.push({ type: 'pen', color: c, width: num(sh.width, 0.5, 20) ? sh.width : 2, points: pts });
      } else if (sh.type === 'text') {
        const text = typeof sh.text === 'string' ? sh.text.slice(0, 300) : '';
        if (text && num(sh.x, -W, 2 * W) && num(sh.y, -H, 2 * H)) {
          out.push({ type: 'text', color: c, size: num(sh.size, 8, 80) ? sh.size : 18, x: r1(sh.x), y: r1(sh.y), text });
        }
      } else if (['x1', 'y1', 'x2', 'y2'].every(k => num(sh[k], -2 * W, 3 * W))) {
        out.push({ type: sh.type, color: c, width: num(sh.width, 0.5, 20) ? sh.width : 2, x1: r1(sh.x1), y1: r1(sh.y1), x2: r1(sh.x2), y2: r1(sh.y2) });
      }
    });
    return { v: 1, grid: !!s.grid, shapes: out };
  }

  function snapshot() { return JSON.stringify(shapes); }

  function pushUndo() {
    undoStack.push(snapshot());
    if (undoStack.length > 200) undoStack.shift();
    redoStack = [];
    updateButtons();
  }

  /* ---------- drawing ---------- */

  function arrowHead(c, x1, y1, x2, y2, w) {
    const len = 7 + w * 2.2;
    const a = Math.atan2(y2 - y1, x2 - x1);
    c.beginPath();
    c.moveTo(x2, y2);
    c.lineTo(x2 - len * Math.cos(a - 0.42), y2 - len * Math.sin(a - 0.42));
    c.lineTo(x2 - len * Math.cos(a + 0.42), y2 - len * Math.sin(a + 0.42));
    c.closePath();
    c.fill();
  }

  // The line stops where the arrowhead begins, so the tip stays sharp.
  function shortened(x1, y1, x2, y2, w) {
    const len = Math.hypot(x2 - x1, y2 - y1);
    const cut = Math.min(len, (7 + w * 2.2) * 0.8);
    if (!len) return [x2, y2];
    return [x2 - (x2 - x1) / len * cut, y2 - (y2 - y1) / len * cut];
  }

  function drawShape(c, sh) {
    c.strokeStyle = sh.color;
    c.fillStyle = sh.color;
    c.lineWidth = sh.width || 2;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    switch (sh.type) {
      case 'pen': {
        const p = sh.points;
        if (p.length === 1) {
          c.beginPath();
          c.arc(p[0][0], p[0][1], sh.width / 2, 0, Math.PI * 2);
          c.fill();
          return;
        }
        c.beginPath();
        c.moveTo(p[0][0], p[0][1]);
        for (let i = 1; i < p.length - 1; i++) {
          const mx = (p[i][0] + p[i + 1][0]) / 2, my = (p[i][1] + p[i + 1][1]) / 2;
          c.quadraticCurveTo(p[i][0], p[i][1], mx, my);
        }
        c.lineTo(p[p.length - 1][0], p[p.length - 1][1]);
        c.stroke();
        return;
      }
      case 'line':
        c.beginPath(); c.moveTo(sh.x1, sh.y1); c.lineTo(sh.x2, sh.y2); c.stroke();
        return;
      case 'arrow': {
        const [ex, ey] = shortened(sh.x1, sh.y1, sh.x2, sh.y2, sh.width);
        c.beginPath(); c.moveTo(sh.x1, sh.y1); c.lineTo(ex, ey); c.stroke();
        arrowHead(c, sh.x1, sh.y1, sh.x2, sh.y2, sh.width);
        return;
      }
      case 'rect':
        c.beginPath();
        c.rect(Math.min(sh.x1, sh.x2), Math.min(sh.y1, sh.y2), Math.abs(sh.x2 - sh.x1), Math.abs(sh.y2 - sh.y1));
        c.stroke();
        return;
      case 'ellipse': {
        const rx = Math.abs(sh.x2 - sh.x1) / 2, ry = Math.abs(sh.y2 - sh.y1) / 2;
        if (rx < 0.5 && ry < 0.5) return;
        c.beginPath();
        c.ellipse((sh.x1 + sh.x2) / 2, (sh.y1 + sh.y2) / 2, Math.max(rx, 0.5), Math.max(ry, 0.5), 0, 0, Math.PI * 2);
        c.stroke();
        return;
      }
      case 'axes': {
        // Two axes through the middle of the dragged box, with arrows and the labels x and y.
        const l = Math.min(sh.x1, sh.x2), r = Math.max(sh.x1, sh.x2);
        const t = Math.min(sh.y1, sh.y2), b = Math.max(sh.y1, sh.y2);
        const cx = (l + r) / 2, cy = (t + b) / 2;
        const w = sh.width;
        let [ex, ey] = shortened(l, cy, r, cy, w);
        c.beginPath(); c.moveTo(l, cy); c.lineTo(ex, ey); c.stroke();
        arrowHead(c, l, cy, r, cy, w);
        [ex, ey] = shortened(cx, b, cx, t, w);
        c.beginPath(); c.moveTo(cx, b); c.lineTo(ex, ey); c.stroke();
        arrowHead(c, cx, b, cx, t, w);
        if (r - l > 30 && b - t > 30) {
          c.font = 'italic ' + Math.round(15 + w * 1.5) + 'px "Times New Roman", "Cambria Math", serif';
          c.textAlign = 'right';
          c.textBaseline = 'top';
          c.fillText('x', r - 2, cy + 6 + w);
          c.textAlign = 'left';
          c.textBaseline = 'top';
          c.fillText('y', cx + 7 + w, t);
        }
        return;
      }
      case 'text':
        c.font = sh.size + 'px ' + FONT;
        c.textAlign = 'left';
        c.textBaseline = 'alphabetic';
        c.fillText(sh.text, sh.x, sh.y);
        return;
    }
  }

  function drawGrid(c, x0, y0, x1, y1) {
    c.strokeStyle = '#e3e6eb';
    c.lineWidth = 1;
    c.beginPath();
    for (let x = Math.ceil(x0 / GRID) * GRID; x <= x1; x += GRID) { c.moveTo(x + 0.25, y0); c.lineTo(x + 0.25, y1); }
    for (let y = Math.ceil(y0 / GRID) * GRID; y <= y1; y += GRID) { c.moveTo(x0, y + 0.25); c.lineTo(x1, y + 0.25); }
    c.stroke();
  }

  function redraw() {
    frame = 0;
    ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);
    if (grid) drawGrid(ctx, 0, 0, W, H);
    shapes.forEach(sh => drawShape(ctx, sh));
    if (current) drawShape(ctx, current);
  }

  function scheduleRedraw() {
    if (!frame) frame = requestAnimationFrame(redraw);
  }

  /* ---------- geometry ---------- */

  function textWidth(sh) {
    ctx.save();
    ctx.font = sh.size + 'px ' + FONT;
    const w = ctx.measureText(sh.text).width;
    ctx.restore();
    return w;
  }

  function bounds(sh) {
    const pad = (sh.width || 0) / 2 + 2;
    if (sh.type === 'pen') {
      let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
      sh.points.forEach(p => { a = Math.min(a, p[0]); b = Math.min(b, p[1]); c = Math.max(c, p[0]); d = Math.max(d, p[1]); });
      return [a - pad, b - pad, c + pad, d + pad];
    }
    if (sh.type === 'text') return [sh.x, sh.y - sh.size, sh.x + textWidth(sh), sh.y + sh.size * 0.3];
    const extra = sh.type === 'arrow' || sh.type === 'axes' ? 8 + sh.width * 2 : 0;
    const labels = sh.type === 'axes' ? 22 : 0;
    return [Math.min(sh.x1, sh.x2) - pad - extra, Math.min(sh.y1, sh.y2) - pad - extra,
      Math.max(sh.x1, sh.x2) + pad + extra, Math.max(sh.y1, sh.y2) + pad + extra + labels];
  }

  function distToSegment(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1;
    const len2 = dx * dx + dy * dy;
    let t = len2 ? ((px - x1) * dx + (py - y1) * dy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  function hit(sh, x, y) {
    const tol = 7 + (sh.width || 0) / 2;
    switch (sh.type) {
      case 'pen':
        if (sh.points.length === 1) return Math.hypot(x - sh.points[0][0], y - sh.points[0][1]) < tol;
        for (let i = 1; i < sh.points.length; i++) {
          if (distToSegment(x, y, sh.points[i - 1][0], sh.points[i - 1][1], sh.points[i][0], sh.points[i][1]) < tol) return true;
        }
        return false;
      case 'line':
      case 'arrow':
        return distToSegment(x, y, sh.x1, sh.y1, sh.x2, sh.y2) < tol;
      case 'rect': {
        const l = Math.min(sh.x1, sh.x2), r = Math.max(sh.x1, sh.x2), t = Math.min(sh.y1, sh.y2), b = Math.max(sh.y1, sh.y2);
        return [[l, t, r, t], [r, t, r, b], [r, b, l, b], [l, b, l, t]].some(s => distToSegment(x, y, s[0], s[1], s[2], s[3]) < tol);
      }
      case 'ellipse': {
        const cx = (sh.x1 + sh.x2) / 2, cy = (sh.y1 + sh.y2) / 2;
        const rx = Math.max(Math.abs(sh.x2 - sh.x1) / 2, 1), ry = Math.max(Math.abs(sh.y2 - sh.y1) / 2, 1);
        const k = Math.hypot((x - cx) / rx, (y - cy) / ry);
        return Math.abs(k - 1) * Math.min(rx, ry) < tol;
      }
      case 'axes': {
        const l = Math.min(sh.x1, sh.x2), r = Math.max(sh.x1, sh.x2), t = Math.min(sh.y1, sh.y2), b = Math.max(sh.y1, sh.y2);
        const cx = (l + r) / 2, cy = (t + b) / 2;
        return distToSegment(x, y, l, cy, r, cy) < tol || distToSegment(x, y, cx, t, cx, b) < tol;
      }
      case 'text': {
        const bb = bounds(sh);
        return x >= bb[0] - 4 && x <= bb[2] + 4 && y >= bb[1] - 4 && y <= bb[3] + 4;
      }
    }
    return false;
  }

  /* ---------- pointer input ---------- */

  function toLocal(e) {
    const rect = canvas.getBoundingClientRect();
    return { x: (e.clientX - rect.left) * W / rect.width, y: (e.clientY - rect.top) * H / rect.height };
  }

  function snap(p) {
    if (!grid) return p;
    return { x: Math.round(p.x / GRID) * GRID, y: Math.round(p.y / GRID) * GRID };
  }

  // Shift: angles in steps of 15°, squares and circles.
  function constrain(sh, shift) {
    if (!shift) return;
    const dx = sh.x2 - sh.x1, dy = sh.y2 - sh.y1;
    if (sh.type === 'line' || sh.type === 'arrow') {
      const len = Math.hypot(dx, dy);
      const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 12)) * (Math.PI / 12);
      sh.x2 = sh.x1 + len * Math.cos(a);
      sh.y2 = sh.y1 + len * Math.sin(a);
    } else {
      const m = Math.max(Math.abs(dx), Math.abs(dy));
      sh.x2 = sh.x1 + (dx < 0 ? -m : m);
      sh.y2 = sh.y1 + (dy < 0 ? -m : m);
    }
  }

  function eraseAt(p) {
    for (let i = shapes.length - 1; i >= 0; i--) {
      if (hit(shapes[i], p.x, p.y)) { shapes.splice(i, 1); scheduleRedraw(); return; }
    }
  }

  function onPointerDown(e) {
    if (e.button !== 0) return;
    if (textAt) commitText();
    e.preventDefault();
    const p = toLocal(e);
    if (tool === 'text') { startText(snap(p)); return; }
    canvas.setPointerCapture(e.pointerId);
    if (tool === 'eraser') {
      erasing = snapshot();
      eraseAt(p);
      return;
    }
    if (tool === 'pen') {
      current = { type: 'pen', color, width, points: [[r1(p.x), r1(p.y)]] };
    } else {
      const s = snap(p);
      current = { type: tool, color, width, x1: s.x, y1: s.y, x2: s.x, y2: s.y };
    }
    scheduleRedraw();
  }

  function onPointerMove(e) {
    if (erasing != null) { eraseAt(toLocal(e)); return; }
    if (!current) return;
    const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    if (current.type === 'pen') {
      (events.length ? events : [e]).forEach(ev => {
        const p = toLocal(ev);
        const last = current.points[current.points.length - 1];
        if (Math.hypot(p.x - last[0], p.y - last[1]) >= 1.2) current.points.push([r1(p.x), r1(p.y)]);
      });
    } else {
      const s = snap(toLocal(e));
      current.x2 = s.x;
      current.y2 = s.y;
      constrain(current, e.shiftKey);
      current.x2 = r1(current.x2);
      current.y2 = r1(current.y2);
    }
    scheduleRedraw();
  }

  function onPointerUp() {
    if (erasing != null) {
      if (erasing !== snapshot()) {
        undoStack.push(erasing);
        redoStack = [];
      }
      erasing = null;
      updateButtons();
      return;
    }
    if (!current) return;
    const sh = current;
    current = null;
    const tiny = sh.type !== 'pen' && Math.hypot(sh.x2 - sh.x1, sh.y2 - sh.y1) < 3;
    if (!tiny) {
      pushUndo();
      shapes.push(sh);
    }
    scheduleRedraw();
  }

  /* ---------- text ---------- */

  function startText(p) {
    const size = TEXT_SIZES[width] || 18;
    textAt = { x: r1(p.x), y: r1(p.y), size, color };
    const rect = canvas.getBoundingClientRect();
    const k = rect.width / W;
    textInput.hidden = false;
    textInput.value = '';
    textInput.style.left = (canvas.offsetLeft + p.x * k) + 'px';
    textInput.style.top = (canvas.offsetTop + (p.y - size * 0.95) * k) + 'px';
    textInput.style.fontSize = (size * k) + 'px';
    textInput.style.color = color;
    textInput.style.fontFamily = FONT;
    setTimeout(() => textInput.focus(), 0);
  }

  function commitText() {
    if (!textAt) return;
    const text = textInput.value.trim();
    const at = textAt;
    textAt = null;
    textInput.hidden = true;
    if (text) {
      pushUndo();
      shapes.push({ type: 'text', color: at.color, size: at.size, x: at.x, y: at.y, text: text.slice(0, 300) });
      scheduleRedraw();
    }
  }

  function cancelText() {
    textAt = null;
    textInput.hidden = true;
  }

  /* ---------- toolbar ---------- */

  function iconButton(name, label, onClick, extraClass) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'draw-btn' + (extraClass ? ' ' + extraClass : '');
    b.title = label;
    b.setAttribute('aria-label', label);
    b.innerHTML = '<svg class="ico" viewBox="0 0 20 20" aria-hidden="true">' + ICONS[name] + '</svg>';
    b.addEventListener('click', onClick);
    return b;
  }

  function group(cls) {
    const g = document.createElement('div');
    g.className = 'draw-group' + (cls ? ' ' + cls : '');
    toolsEl.appendChild(g);
    return g;
  }

  function buildTools() {
    const t = env.t;
    toolsEl.innerHTML = '';
    const tools = group();
    tools.setAttribute('role', 'radiogroup');
    [['pen', 'drawPen'], ['line', 'drawLine'], ['arrow', 'drawArrow'], ['rect', 'drawRect'], ['ellipse', 'drawEllipse'],
      ['axes', 'drawAxes'], ['text', 'drawText'], ['eraser', 'drawEraser']].forEach(([name, key]) => {
      const b = iconButton(name, t(key), () => { if (textAt) commitText(); tool = name; updateButtons(); }, 'tool');
      b.dataset.tool = name;
      b.setAttribute('role', 'radio');
      tools.appendChild(b);
    });

    const colors = group();
    colors.setAttribute('role', 'radiogroup');
    colors.setAttribute('aria-label', t('drawColor'));
    COLORS.forEach((c, idx) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'draw-btn swatch';
      b.dataset.color = c;
      b.setAttribute('role', 'radio');
      b.title = t('drawColors')[idx] || c;
      b.setAttribute('aria-label', b.title);
      b.innerHTML = '<span style="background:' + c + '"></span>';
      b.addEventListener('click', () => { color = c; if (textAt) { textAt.color = c; textInput.style.color = c; textInput.focus(); } updateButtons(); });
      colors.appendChild(b);
    });

    const widths = group();
    widths.setAttribute('role', 'radiogroup');
    widths.setAttribute('aria-label', t('drawWidth'));
    WIDTHS.forEach((w, idx) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'draw-btn width';
      b.dataset.width = String(w);
      b.setAttribute('role', 'radio');
      b.title = t('drawWidths')[idx] || String(w);
      b.setAttribute('aria-label', b.title);
      b.innerHTML = '<span style="height:' + Math.max(2, w) + 'px"></span>';
      b.addEventListener('click', () => { width = w; updateButtons(); });
      widths.appendChild(b);
    });

    const view = group();
    const g = iconButton('grid', t('drawGrid'), () => { grid = !grid; updateButtons(); scheduleRedraw(); }, 'toggle');
    g.dataset.toggle = 'grid';
    view.appendChild(g);

    const actions = group('draw-actions');
    const u = iconButton('undo', t('drawUndo'), undo);
    u.dataset.action = 'undo';
    const r = iconButton('redo', t('drawRedo'), redo);
    r.dataset.action = 'redo';
    const c = iconButton('clear', t('drawClear'), () => {
      if (!shapes.length) return;
      pushUndo();
      shapes = [];
      scheduleRedraw();
    });
    c.dataset.action = 'clear';
    actions.append(u, r, c);
  }

  function updateButtons() {
    toolsEl.querySelectorAll('[data-tool]').forEach(b => b.setAttribute('aria-checked', String(b.dataset.tool === tool)));
    toolsEl.querySelectorAll('[data-color]').forEach(b => b.setAttribute('aria-checked', String(b.dataset.color === color)));
    toolsEl.querySelectorAll('[data-width]').forEach(b => b.setAttribute('aria-checked', String(Number(b.dataset.width) === width)));
    const gb = toolsEl.querySelector('[data-toggle="grid"]');
    if (gb) gb.setAttribute('aria-pressed', String(grid));
    const u = toolsEl.querySelector('[data-action="undo"]');
    const r = toolsEl.querySelector('[data-action="redo"]');
    if (u) u.disabled = !undoStack.length;
    if (r) r.disabled = !redoStack.length;
    canvas.dataset.tool = tool;
  }

  function undo() {
    if (textAt) cancelText();
    if (!undoStack.length) return;
    redoStack.push(snapshot());
    shapes = JSON.parse(undoStack.pop());
    updateButtons();
    scheduleRedraw();
  }

  function redo() {
    if (!redoStack.length) return;
    undoStack.push(snapshot());
    shapes = JSON.parse(redoStack.pop());
    updateButtons();
    scheduleRedraw();
  }

  /* ---------- export ---------- */

  // Draws the shapes on a new canvas, cropped to what was drawn. Resolves to { canvas, width } or null.
  function renderSpec(rawSpec, scale) {
    const spec = normalize(rawSpec);
    if (!spec.shapes.length) return null;
    if (!ctx) ctx = document.createElement('canvas').getContext('2d'); // for text measuring
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    spec.shapes.forEach(sh => {
      const b = bounds(sh);
      x0 = Math.min(x0, b[0]); y0 = Math.min(y0, b[1]); x1 = Math.max(x1, b[2]); y1 = Math.max(y1, b[3]);
    });
    const pad = 14;
    x0 = Math.max(-W, Math.floor(x0 - pad)); y0 = Math.max(-H, Math.floor(y0 - pad));
    x1 = Math.min(2 * W, Math.ceil(x1 + pad)); y1 = Math.min(2 * H, Math.ceil(y1 + pad));
    const w = Math.max(40, x1 - x0), h = Math.max(30, y1 - y0);
    const out = document.createElement('canvas');
    out.width = Math.round(w * scale);
    out.height = Math.round(h * scale);
    const c = out.getContext('2d');
    c.setTransform(scale, 0, 0, scale, -x0 * scale, -y0 * scale);
    c.fillStyle = '#ffffff';
    c.fillRect(x0, y0, w, h);
    if (spec.grid) drawGrid(c, x0, y0, x0 + w, y0 + h);
    spec.shapes.forEach(sh => drawShape(c, sh));
    // Same size on the page as on the board (the board is shown about 640 px wide).
    return { canvas: out, width: Math.round(w * 0.82) };
  }

  /* ---------- dialog ---------- */

  function isDirty() {
    return snapshot() !== startJson || (textAt && textInput.value.trim());
  }

  function init(environment) {
    env = environment;
    dialog = $('draw-dialog');
    canvas = $('draw-canvas');
    textInput = $('draw-text');
    toolsEl = $('draw-tools');
    insertBtn = $('draw-insert');
    canvas.width = W * SCALE;
    canvas.height = H * SCALE;
    ctx = canvas.getContext('2d');

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    canvas.addEventListener('lostpointercapture', onPointerUp);

    textInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); commitText(); }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancelText(); }
    });
    textInput.addEventListener('blur', () => setTimeout(() => { if (textAt && document.activeElement !== textInput) commitText(); }, 0));

    dialog.addEventListener('keydown', e => {
      if (e.target === textInput) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (mod && !e.shiftKey && key === 'z') { e.preventDefault(); undo(); }
      else if (mod && (key === 'y' || (e.shiftKey && key === 'z'))) { e.preventDefault(); redo(); }
    });

    // Ask before throwing away a changed drawing (Esc, the close button, Cancel).
    dialog.beforeClose = () => !isDirty() || window.confirm(env.t('drawDiscard'));

    insertBtn.addEventListener('click', () => {
      if (textAt) commitText();
      const spec = { v: 1, grid, shapes };
      const res = renderSpec(spec, SCALE);
      if (!res) { env.toast(env.t('drawEmpty'), true); return; }
      startJson = snapshot();
      // Close first: while a modal dialog is open, the document behind it cannot take the picture.
      dialog.close();
      if (onDone) onDone(normalize(spec), res.canvas.toDataURL('image/png'), res.width, target);
    });
  }

  function open(rawSpec, targetImg, done) {
    const spec = normalize(rawSpec);
    shapes = spec.shapes;
    grid = rawSpec ? spec.grid : grid;
    undoStack = [];
    redoStack = [];
    current = null;
    erasing = null;
    target = targetImg || null;
    onDone = done;
    startJson = snapshot();
    cancelText();
    buildTools();
    updateButtons();
    insertBtn.textContent = target ? env.t('drawUpdate') : env.t('drawInsert');
    redraw();
    dialog.showModal();
  }

  window.ME_DRAW = { init, open, render: renderSpec, normalize };
})();
