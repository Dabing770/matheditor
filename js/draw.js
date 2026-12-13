/*
 * A small drawing board for sketches: force diagrams, coordinate sketches, geometry.
 * A drawing is kept as a list of shapes, so it can be opened and changed again:
 *   { type: 'pen', color, width, points: [[x, y], …] }
 *   { type: 'line' | 'arrow' | 'rect' | 'ellipse' | 'axes', color, width, x1, y1, x2, y2 }
 *   { type: 'text', color, size, x, y, text }
 *   { type: 'comp', kind, color, width, x1, y1, x2, y2 }   a circuit part drawn between two wire ends
 *   { type: 'rub', width, points: [[x, y], …] }   the pixel eraser: rubs out the ink drawn before it
 * The ink is drawn on a layer of its own, so the eraser takes away ink but not the grid or the paper.
 */
(function () {
  'use strict';

  const W = 720;
  const H = 480;
  const GRID = 24;
  const SCALE = 2;
  const COLORS = ['#14181f', '#6b7280', '#2457c5', '#0e7490', '#2e7d32', '#c62828', '#ef6c00', '#7b1fa2'];
  const CUSTOM_KEY = 'matheditor.drawColor';
  const WIDTHS = [2, 3.5, 6];
  const TEXT_SIZES = { 2: 18, 3.5: 24, 6: 32 };
  const TYPES = ['pen', 'line', 'arrow', 'rect', 'ellipse', 'axes', 'text', 'comp', 'rub'];
  // How wide the pixel eraser rubs for each line width.
  const RUB_WIDTHS = { 2: 12, 3.5: 24, 6: 44 };
  // Circuit parts, in the order of the Finnish school symbol table.
  const PARTS = ['wire', 'battery', 'dcvar', 'resistor', 'rheostat', 'lamp', 'ammeter', 'voltmeter', 'ac', 'ground',
    'capacitor', 'varcap', 'coil', 'coilcore', 'transformer', 'switch', 'diode', 'led', 'dot'];
  // Length of each symbol along the wire; the rest of the dragged line is wire.
  const PART_LEN = { wire: 0, battery: 12, dcvar: 12, resistor: 44, rheostat: 44, lamp: 30, ammeter: 30, voltmeter: 30, ac: 30,
    capacitor: 10, varcap: 10, coil: 40, coilcore: 40, transformer: 40, switch: 32, diode: 20, led: 20, ground: 0, dot: 0 };
  const PART_REACH = { wire: 2, dot: 6, ground: 14, led: 28, transformer: 22 };
  const SECONDARY = 34;    // distance between the two coils of a transformer
  const PART_CLICK = 96;   // length of a part placed with a click instead of a drag
  const SNAP_TO_END = 11;  // wire ends closer than this snap together
  const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", "Microsoft YaHei", sans-serif';

  const ICONS = {
    pen: '<path d="M4 16l.9-3.6 8.6-8.6a1.4 1.4 0 0 1 2 0l.7.7a1.4 1.4 0 0 1 0 2l-8.6 8.6z"/><path d="M12.3 5l2.7 2.7"/>',
    line: '<path d="M4.5 15.5l11-11"/>',
    arrow: '<path d="M4.5 15.5l11-11M9 4.5h6.5V11"/>',
    rect: '<path d="M3.5 5.5h13v9h-13z"/>',
    ellipse: '<ellipse cx="10" cy="10" rx="7" ry="5"/>',
    axes: '<path d="M4.5 16V3.5M4.5 15.5H17M3 5l1.5-1.5L6 5M15.5 14l1.5 1.5-1.5 1.5"/>',
    text: '<path d="M4.5 5.5V4h11v1.5M10 4v12M7.5 16h5"/>',
    rub: '<path d="M8.5 16.25h7.5"/><path d="M3.9 11.6l7.2-7.2a1.5 1.5 0 0 1 2.1 0l2.4 2.4a1.5 1.5 0 0 1 0 2.1L9.4 15.1H7.4z"/><path d="M7 8.5l4.5 4.5"/>',
    eraser: '<path d="M4 4.5h7.5v7.5H4z"/><path d="M12.5 12.5l4 4M16.5 12.5l-4 4"/>',
    comp: '<path d="M2 10h3.5M14.5 10H18"/><path d="M5.5 7h9v6h-9z"/>',
    grid: '<path d="M3.5 3.5h13v13h-13zM3.5 7.8h13M3.5 12.2h13M7.8 3.5v13M12.2 3.5v13"/>',
    undo: '<path d="M7.5 5L4 8.5 7.5 12"/><path d="M4.5 8.5H12a4 4 0 0 1 0 8H9"/>',
    redo: '<path d="M12.5 5L16 8.5 12.5 12"/><path d="M15.5 8.5H8a4 4 0 0 0 0 8h3"/>',
    clear: '<path d="M4.5 6h11M8 6V4.5h4V6M6 6l.7 9.5a1 1 0 0 0 1 .9h4.6a1 1 0 0 0 1-.9L14 6"/>'
  };

  let env = null;
  let dialog, canvas, ctx, textInput, toolsEl, partsEl, insertBtn;
  let shapes = [];
  let undoStack = [];
  let redoStack = [];
  let tool = 'pen';
  let part = 'resistor';
  let hover = null;     // a wire end under the pointer, shown with a ring
  let rubAt = null;     // where the pixel eraser is, shown as a circle of its size
  let color = COLORS[0];
  let customColor = readCustomColor();
  let width = WIDTHS[0];
  let grid = false;
  let current = null;   // the shape being drawn
  let erasing = null;   // shapes before an eraser stroke
  let target = null;
  let onDone = null;
  let startJson = '';
  let textAt = null;
  let frame = 0;
  let ink = null;       // the layer the shapes are drawn on

  const $ = id => document.getElementById(id);
  const r1 = v => Math.round(v * 10) / 10;
  const num = (v, lo, hi) => typeof v === 'number' && isFinite(v) && v >= lo && v <= hi;

  function readCustomColor() {
    try {
      const c = localStorage.getItem(CUSTOM_KEY);
      if (/^#[0-9a-f]{6}$/i.test(c || '')) return c.toLowerCase();
    } catch (e) { /* storage blocked */ }
    return '#e91e63';
  }

  function setColor(c) {
    color = c;
    if (textAt) { textAt.color = c; textInput.style.color = c; textInput.focus(); }
    updateButtons();
  }

  /* ---------- model ---------- */

  // Accepts anything (also from a share link) and keeps only well-formed shapes.
  function normalize(spec) {
    const s = spec && typeof spec === 'object' ? spec : {};
    const okColor = c => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
    const out = [];
    (Array.isArray(s.shapes) ? s.shapes : []).slice(0, 3000).forEach(sh => {
      if (!sh || TYPES.indexOf(sh.type) < 0) return;
      const c = okColor(sh.color) ? sh.color : COLORS[0];
      if (sh.type === 'pen' || sh.type === 'rub') {
        const pts = (Array.isArray(sh.points) ? sh.points : []).slice(0, 6000)
          .filter(p => Array.isArray(p) && num(p[0], -W, 2 * W) && num(p[1], -H, 2 * H))
          .map(p => [r1(p[0]), r1(p[1])]);
        if (!pts.length) return;
        if (sh.type === 'rub') out.push({ type: 'rub', width: num(sh.width, 2, 120) ? sh.width : 24, points: pts });
        else out.push({ type: 'pen', color: c, width: num(sh.width, 0.5, 20) ? sh.width : 2, points: pts });
      } else if (sh.type === 'text') {
        const text = typeof sh.text === 'string' ? sh.text.slice(0, 300) : '';
        if (text && num(sh.x, -W, 2 * W) && num(sh.y, -H, 2 * H)) {
          out.push({ type: 'text', color: c, size: num(sh.size, 8, 80) ? sh.size : 18, x: r1(sh.x), y: r1(sh.y), text });
        }
      } else if (['x1', 'y1', 'x2', 'y2'].every(k => num(sh[k], -2 * W, 3 * W))) {
        if (sh.type === 'comp' && PARTS.indexOf(sh.kind) < 0) return;
        const o = { type: sh.type, color: c, width: num(sh.width, 0.5, 20) ? sh.width : 2, x1: r1(sh.x1), y1: r1(sh.y1), x2: r1(sh.x2), y2: r1(sh.y2) };
        if (sh.type === 'comp') o.kind = sh.kind;
        out.push(o);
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

  /* ---------- circuit parts ---------- */

  // How much a part shrinks when its two ends are closer than the symbol is long.
  function partScale(sh) {
    const len = PART_LEN[sh.kind] || 0;
    if (!len) return 1;
    return Math.max(0.3, Math.min(1, Math.hypot(sh.x2 - sh.x1, sh.y2 - sh.y1) / (len + 12)));
  }

  function secondaryOffset(sh) {
    const a = Math.atan2(sh.y2 - sh.y1, sh.x2 - sh.x1);
    const d = SECONDARY * partScale(sh);
    return [-d * Math.sin(a), d * Math.cos(a)];
  }

  // The points other wires can connect to.
  function terminals(sh) {
    if (sh.type === 'line' || sh.type === 'arrow') return [[sh.x1, sh.y1], [sh.x2, sh.y2]];
    if (sh.type !== 'comp') return [];
    if (sh.kind === 'dot' || sh.kind === 'ground') return [[sh.x1, sh.y1]];
    const out = [[sh.x1, sh.y1], [sh.x2, sh.y2]];
    if (sh.kind === 'transformer') {
      const [ox, oy] = secondaryOffset(sh);
      out.push([sh.x1 + ox, sh.y1 + oy], [sh.x2 + ox, sh.y2 + oy]);
    }
    return out;
  }

  function seg(c, x1, y1, x2, y2) {
    c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke();
  }

  // The arrow across an adjustable part.
  function slantArrow(c, x1, y1, x2, y2) {
    seg(c, x1, y1, x2, y2);
    const a = Math.atan2(y2 - y1, x2 - x1);
    c.beginPath();
    c.moveTo(x2 + 1.5 * Math.cos(a), y2 + 1.5 * Math.sin(a));
    c.lineTo(x2 - 7 * Math.cos(a - 0.45), y2 - 7 * Math.sin(a - 0.45));
    c.lineTo(x2 - 7 * Math.cos(a + 0.45), y2 - 7 * Math.sin(a + 0.45));
    c.closePath();
    c.fill();
  }

  // Four turns; up = the bumps point to the left of the wire direction.
  function coil(c, v, up) {
    c.beginPath();
    c.moveTo(-20, v);
    for (let i = 0; i < 4; i++) c.arc(-15 + i * 10, v, 5, Math.PI, 0, !up);
    c.stroke();
  }

  // Letters and the sine wave stay upright whichever way the part points.
  function upright(c, angle, draw) {
    c.save();
    c.rotate(-angle);
    draw();
    c.restore();
  }

  function drawPart(c, sh) {
    const w = sh.width || 2;
    if (sh.kind === 'dot') {
      c.beginPath();
      c.arc(sh.x1, sh.y1, 2.6 + w * 0.7, 0, Math.PI * 2);
      c.fill();
      return;
    }
    const dx = sh.x2 - sh.x1, dy = sh.y2 - sh.y1;
    const half = Math.hypot(dx, dy) / 2;
    const angle = Math.atan2(dy, dx);
    c.save();
    c.translate((sh.x1 + sh.x2) / 2, (sh.y1 + sh.y2) / 2);
    c.rotate(angle);
    if (sh.kind === 'ground') {
      const g = 1 + (w - 2) * 0.12;
      seg(c, -half, 0, half, 0);
      [[0, 13], [5, 8.5], [10, 4]].forEach(([u, v]) => seg(c, half + u * g, -v * g, half + u * g, v * g));
      c.restore();
      return;
    }
    const k = partScale(sh);
    const len = PART_LEN[sh.kind] / 2;
    const end = half / k;
    c.scale(k, k);
    c.lineWidth = w / k;
    if (sh.kind === 'wire') {
      seg(c, -end, 0, end, 0);
    } else {
      const gap = sh.kind === 'switch' ? 16 : len;
      seg(c, -end, 0, -gap, 0);
      seg(c, gap, 0, end, 0);
    }
    switch (sh.kind) {
      case 'battery':
      case 'dcvar':
        c.lineCap = 'butt';
        seg(c, -6, -16, -6, 16);
        c.lineWidth = w * 2.6 / k;
        seg(c, 6, -8, 6, 8);
        c.lineWidth = w / k;
        c.lineCap = 'round';
        if (sh.kind === 'dcvar') slantArrow(c, -16, 17, 15, -18);
        break;
      case 'resistor':
      case 'rheostat':
        c.strokeRect(-22, -8, 44, 16);
        if (sh.kind === 'rheostat') slantArrow(c, -18, 15, 19, -17);
        break;
      case 'lamp':
      case 'ammeter':
      case 'voltmeter':
      case 'ac':
        c.beginPath(); c.arc(0, 0, 15, 0, Math.PI * 2); c.stroke();
        if (sh.kind === 'lamp') {
          seg(c, -10.6, -10.6, 10.6, 10.6);
          seg(c, -10.6, 10.6, 10.6, -10.6);
        } else if (sh.kind === 'ac') {
          upright(c, angle, () => {
            c.beginPath();
            for (let i = 0; i <= 24; i++) {
              const u = -8.5 + i * 17 / 24, v = -4.5 * Math.sin(u / 8.5 * Math.PI);
              if (i) c.lineTo(u, v); else c.moveTo(u, v);
            }
            c.stroke();
          });
        } else {
          upright(c, angle, () => {
            c.font = '500 17px ' + FONT;
            c.textAlign = 'center';
            c.textBaseline = 'middle';
            c.fillText(sh.kind === 'ammeter' ? 'A' : 'V', 0, 1);
          });
        }
        break;
      case 'capacitor':
      case 'varcap':
        c.lineCap = 'butt';
        seg(c, -5, -15, -5, 15);
        seg(c, 5, -15, 5, 15);
        c.lineCap = 'round';
        if (sh.kind === 'varcap') slantArrow(c, -15, 15, 14, -17);
        break;
      case 'coil':
      case 'coilcore':
        coil(c, 0, true);
        if (sh.kind === 'coilcore') { seg(c, -20, -9.5, 20, -9.5); seg(c, -20, -13.5, 20, -13.5); }
        break;
      case 'transformer':
        // Primary along the dragged line, secondary beside it with its own wire ends, iron core between.
        coil(c, 0, false);
        coil(c, SECONDARY, true);
        seg(c, -end, SECONDARY, -len, SECONDARY);
        seg(c, len, SECONDARY, end, SECONDARY);
        seg(c, -20, SECONDARY / 2 - 2, 20, SECONDARY / 2 - 2);
        seg(c, -20, SECONDARY / 2 + 2, 20, SECONDARY / 2 + 2);
        break;
      case 'switch':
        seg(c, -16, 0, 15, -13);
        break;
      case 'diode':
      case 'led':
        c.beginPath();
        c.moveTo(-10, -11); c.lineTo(-10, 11); c.lineTo(10, 0); c.closePath();
        c.fill();
        c.lineCap = 'butt';
        seg(c, 10, -11, 10, 11);
        c.lineCap = 'round';
        if (sh.kind === 'led') {
          c.lineWidth = Math.min(w, 2.5) / k;
          slantArrow(c, -3, -14, 4, -24);
          slantArrow(c, 5, -12, 12, -22);
        }
        break;
    }
    c.restore();
  }

  function drawShape(c, sh) {
    if (sh.type === 'rub') {
      // Takes away what is already on the layer, whatever its colour.
      c.save();
      c.globalCompositeOperation = 'destination-out';
      drawShape(c, { type: 'pen', color: '#000000', width: sh.width, points: sh.points });
      c.restore();
      return;
    }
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
      case 'comp':
        drawPart(c, sh);
        return;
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

  // Paper and grid, then the ink on a layer of its own on top: the eraser only reaches the ink.
  function paint(c, list, x0, y0, w, h, scale, withGrid, layer) {
    const lay = layer || document.createElement('canvas');
    if (lay.width !== c.canvas.width) lay.width = c.canvas.width;
    if (lay.height !== c.canvas.height) lay.height = c.canvas.height;
    const l = lay.getContext('2d');
    l.setTransform(1, 0, 0, 1, 0, 0);
    l.clearRect(0, 0, lay.width, lay.height);
    l.setTransform(scale, 0, 0, scale, -x0 * scale, -y0 * scale);
    list.forEach(sh => drawShape(l, sh));
    c.setTransform(scale, 0, 0, scale, -x0 * scale, -y0 * scale);
    c.fillStyle = '#ffffff';
    c.fillRect(x0, y0, w, h);
    if (withGrid) drawGrid(c, x0, y0, x0 + w, y0 + h);
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.drawImage(lay, 0, 0);
  }

  function redraw() {
    frame = 0;
    if (!ink) ink = document.createElement('canvas');
    paint(ctx, current ? shapes.concat([current]) : shapes, 0, 0, W, H, SCALE, grid, ink);
    ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    if (rubAt) {
      ctx.strokeStyle = 'rgba(20, 24, 31, .55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(rubAt.x, rubAt.y, RUB_WIDTHS[width] / 2, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (hover) {
      ctx.strokeStyle = 'rgba(36, 87, 197, .75)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(hover.x, hover.y, 7, 0, Math.PI * 2);
      ctx.stroke();
    }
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
    if (sh.type === 'comp') {
      const reach = pad + (PART_REACH[sh.kind] || 20);
      const pts = terminals(sh).concat([[sh.x2, sh.y2]]);
      return [Math.min(...pts.map(p => p[0])) - reach, Math.min(...pts.map(p => p[1])) - reach,
        Math.max(...pts.map(p => p[0])) + reach, Math.max(...pts.map(p => p[1])) + reach];
    }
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
      case 'comp': {
        if (sh.kind === 'dot') return Math.hypot(x - sh.x1, y - sh.y1) < tol;
        const near = Math.max(tol, 13);
        if (distToSegment(x, y, sh.x1, sh.y1, sh.x2, sh.y2) < near) return true;
        if (sh.kind !== 'transformer') return false;
        const [ox, oy] = secondaryOffset(sh);
        return distToSegment(x, y, sh.x1 + ox, sh.y1 + oy, sh.x2 + ox, sh.y2 + oy) < near;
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

  const joins = t => t === 'line' || t === 'arrow' || t === 'comp';

  // The nearest wire end (of a part, line or arrow) within reach, otherwise the grid.
  function snapEnd(p) {
    let best = null, bd = SNAP_TO_END;
    shapes.forEach(sh => terminals(sh).forEach(q => {
      const d = Math.hypot(q[0] - p.x, q[1] - p.y);
      if (d < bd) { bd = d; best = q; }
    }));
    return best ? { x: best[0], y: best[1], end: true } : snap(p);
  }

  function setHover(p) {
    const next = p && p.end ? { x: p.x, y: p.y } : null;
    if ((next && hover && next.x === hover.x && next.y === hover.y) || (!next && !hover)) return;
    hover = next;
    scheduleRedraw();
  }

  // Parts and wires straighten to horizontal or vertical when drawn nearly so.
  function straighten(sh) {
    const dx = sh.x2 - sh.x1, dy = sh.y2 - sh.y1;
    if (Math.abs(dy) <= Math.abs(dx) * 0.18) sh.y2 = sh.y1;
    else if (Math.abs(dx) <= Math.abs(dy) * 0.18) sh.x2 = sh.x1;
  }

  // Shift: angles in steps of 15°, squares and circles.
  function constrain(sh, shift) {
    if (!shift) return;
    const dx = sh.x2 - sh.x1, dy = sh.y2 - sh.y1;
    if (joins(sh.type)) {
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

  // Whether any ink can be seen near a point (the pixel eraser may have rubbed a stroke away there).
  function inkNear(p) {
    if (!ink) return true;
    const r = 6 * SCALE;
    const x = Math.round(p.x * SCALE) - r, y = Math.round(p.y * SCALE) - r;
    const data = ink.getContext('2d').getImageData(Math.max(0, x), Math.max(0, y), 2 * r, 2 * r).data;
    for (let i = 3; i < data.length; i += 4) if (data[i] > 24) return true;
    return false;
  }

  function eraseAt(p) {
    if (!inkNear(p)) return; // nothing to see there: an invisible stroke stays
    for (let i = shapes.length - 1; i >= 0; i--) {
      if (shapes[i].type !== 'rub' && hit(shapes[i], p.x, p.y)) { shapes.splice(i, 1); scheduleRedraw(); return; }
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
    } else if (tool === 'rub') {
      current = { type: 'rub', width: RUB_WIDTHS[width], points: [[r1(p.x), r1(p.y)]] };
      rubAt = p;
    } else {
      const s = joins(tool) ? snapEnd(p) : snap(p);
      current = { type: tool, color, width, x1: r1(s.x), y1: r1(s.y), x2: r1(s.x), y2: r1(s.y) };
      if (tool === 'comp') current.kind = part;
    }
    scheduleRedraw();
  }

  function onPointerMove(e) {
    if (erasing != null) { eraseAt(toLocal(e)); return; }
    if (tool === 'rub') { rubAt = toLocal(e); if (!current) scheduleRedraw(); }
    if (!current) {
      setHover(joins(tool) && e.pointerType !== 'touch' ? snapEnd(toLocal(e)) : null);
      return;
    }
    const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    if (current.type === 'pen' || current.type === 'rub') {
      (events.length ? events : [e]).forEach(ev => {
        const p = toLocal(ev);
        const last = current.points[current.points.length - 1];
        if (Math.hypot(p.x - last[0], p.y - last[1]) >= 1.2) current.points.push([r1(p.x), r1(p.y)]);
      });
    } else {
      const s = joins(current.type) ? snapEnd(toLocal(e)) : snap(toLocal(e));
      current.x2 = s.x;
      current.y2 = s.y;
      if (!s.end) {
        constrain(current, e.shiftKey);
        if (current.type === 'comp' && !e.shiftKey) straighten(current);
      }
      current.x2 = r1(current.x2);
      current.y2 = r1(current.y2);
      hover = s.end ? { x: s.x, y: s.y } : null;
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
    hover = null;
    if (sh.type === 'comp' && Math.hypot(sh.x2 - sh.x1, sh.y2 - sh.y1) < 3) {
      // A click places the part at its usual size: across, or downwards for the ground.
      if (sh.kind === 'dot') { sh.x2 = sh.x1; sh.y2 = sh.y1; }
      else if (sh.kind === 'ground') sh.y2 = sh.y1 + 36;
      else sh.x2 = sh.x1 + PART_CLICK;
    }
    const tiny = sh.type !== 'pen' && sh.type !== 'rub' && sh.type !== 'comp' && Math.hypot(sh.x2 - sh.x1, sh.y2 - sh.y1) < 3;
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
      ['axes', 'drawAxes'], ['comp', 'drawCircuit'], ['text', 'drawText'], ['rub', 'drawRub'], ['eraser', 'drawEraser']].forEach(([name, key]) => {
      const b = iconButton(name, t(key), () => { if (textAt) commitText(); tool = name; hover = null; rubAt = null; updateButtons(); scheduleRedraw(); }, 'tool');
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
      b.addEventListener('click', () => setColor(c));
      colors.appendChild(b);
    });

    // Any colour: the browser's colour picker. The last one chosen is remembered.
    const custom = document.createElement('label');
    custom.className = 'draw-btn swatch custom';
    custom.dataset.custom = '1';
    custom.setAttribute('role', 'radio');
    custom.title = t('drawCustomColor');
    custom.setAttribute('aria-label', custom.title);
    custom.innerHTML = '<span></span><input type="color" tabindex="-1">';
    const picker = custom.querySelector('input');
    picker.value = customColor;
    custom.querySelector('span').style.setProperty('--custom', customColor);
    const takeCustom = () => {
      customColor = picker.value.toLowerCase();
      custom.querySelector('span').style.setProperty('--custom', customColor);
      try { localStorage.setItem(CUSTOM_KEY, customColor); } catch (e) { /* not remembered */ }
      setColor(customColor);
    };
    picker.addEventListener('input', takeCustom);
    picker.addEventListener('change', takeCustom);
    // A click on the swatch uses the remembered colour at once and opens the picker to change it.
    custom.addEventListener('click', e => {
      if (e.target === picker) return;
      e.preventDefault();
      setColor(customColor);
      try { picker.showPicker(); } catch (err) { picker.click(); }
    });
    custom.tabIndex = 0;
    custom.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); custom.click(); } });
    colors.appendChild(custom);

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
    buildParts();
  }

  // The row of circuit parts under the toolbar; each button shows the symbol exactly as it is drawn.
  function buildParts() {
    const t = env.t;
    const names = t('drawParts');
    partsEl.innerHTML = '';
    const list = document.createElement('div');
    list.className = 'draw-group draw-part-list';
    list.setAttribute('role', 'radiogroup');
    list.setAttribute('aria-label', t('drawCircuit'));
    const ink = getComputedStyle(toolsEl).color || '#14181f';
    PARTS.forEach((kind, idx) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'draw-btn part';
      b.dataset.part = kind;
      b.setAttribute('role', 'radio');
      b.title = (Array.isArray(names) && names[idx]) || kind;
      b.setAttribute('aria-label', b.title);
      const cv = document.createElement('canvas');
      cv.width = 96;
      cv.height = 56;
      const c = cv.getContext('2d');
      c.setTransform(1.1, 0, 0, 1.1, -0.4, -2.8);
      const y = kind === 'transformer' ? 9 : kind === 'led' ? 31 : 27;
      const sh = kind === 'ground' ? { x1: 44, y1: 4, x2: 44, y2: 30 }
        : kind === 'dot' ? { x1: 44, y1: 27, x2: 44, y2: 27 } : { x1: 0, y1: y, x2: 88, y2: y };
      drawShape(c, Object.assign(sh, { type: 'comp', kind, color: ink, width: 2.6 }));
      b.appendChild(cv);
      b.addEventListener('click', () => {
        if (textAt) commitText();
        part = kind;
        tool = 'comp';
        updateButtons();
      });
      list.appendChild(b);
    });
    const hint = document.createElement('p');
    hint.className = 'hint draw-parts-hint';
    hint.textContent = t('drawPartsHint');
    partsEl.append(list, hint);
  }

  function updateButtons() {
    toolsEl.querySelectorAll('[data-tool]').forEach(b => b.setAttribute('aria-checked', String(b.dataset.tool === tool)));
    toolsEl.querySelectorAll('[data-color]').forEach(b => b.setAttribute('aria-checked', String(b.dataset.color === color)));
    const custom = toolsEl.querySelector('[data-custom]');
    if (custom) custom.setAttribute('aria-checked', String(COLORS.indexOf(color) < 0));
    toolsEl.querySelectorAll('[data-width]').forEach(b => b.setAttribute('aria-checked', String(Number(b.dataset.width) === width)));
    const gb = toolsEl.querySelector('[data-toggle="grid"]');
    if (gb) gb.setAttribute('aria-pressed', String(grid));
    const u = toolsEl.querySelector('[data-action="undo"]');
    const r = toolsEl.querySelector('[data-action="redo"]');
    if (u) u.disabled = !undoStack.length;
    if (r) r.disabled = !redoStack.length;
    partsEl.hidden = tool !== 'comp';
    partsEl.querySelectorAll('[data-part]').forEach(b => b.setAttribute('aria-checked', String(b.dataset.part === part)));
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
    // The eraser does not make the picture bigger.
    const drawn = spec.shapes.filter(sh => sh.type !== 'rub');
    if (!drawn.length) return null;
    drawn.forEach(sh => {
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
    paint(c, spec.shapes, x0, y0, w, h, scale, spec.grid);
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
    partsEl = document.createElement('div');
    partsEl.className = 'draw-parts';
    partsEl.hidden = true;
    toolsEl.insertAdjacentElement('afterend', partsEl);
    canvas.width = W * SCALE;
    canvas.height = H * SCALE;
    ctx = canvas.getContext('2d');

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    canvas.addEventListener('lostpointercapture', onPointerUp);
    canvas.addEventListener('pointerleave', () => {
      if (current) return;
      setHover(null);
      if (rubAt) { rubAt = null; scheduleRedraw(); }
    });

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
    hover = null;
    rubAt = null;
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
