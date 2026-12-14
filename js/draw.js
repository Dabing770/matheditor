/*
 * A small drawing board for sketches: force diagrams, coordinate sketches, geometry.
 * A drawing is kept as a list of shapes, so it can be opened and changed again:
 *   { type: 'pen', color, width, points: [[x, y], …] }
 *   { type: 'line' | 'arrow' | 'rect' | 'ellipse' | 'axes', color, width, x1, y1, x2, y2 }
 *   { type: 'text', color, size, x, y, text }
 *   { type: 'comp', kind, color, width, x1, y1, x2, y2 }   a circuit part drawn between two wire ends
 *   { type: 'rub', width, points: [[x, y], …] }   the pixel eraser: rubs out the ink drawn before it
 *   { type: 'tri', color, width, points: [[x, y], [x, y], [x, y]], kind }   a triangle; kind 'right' marks
 *     its right angle, 'iso' and 'equi' (isosceles, equilateral) only say how it was drawn
 * Lines, arrows, outlines and pen strokes may have dash: true. Text may use F_1, F_{max}, x^2 and \vec{F};
 * text with tex: true is a LaTeX formula, typeset with MathJax.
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
  const TYPES = ['pen', 'line', 'arrow', 'rect', 'ellipse', 'tri', 'axes', 'text', 'comp', 'rub'];
  const DASHABLE = ['pen', 'line', 'arrow', 'rect', 'ellipse', 'tri'];
  const MATH_SCALE = 1.1;
  const TRI_KINDS = ['free', 'right', 'iso', 'equi'];  // as in the document: Computer Modern looks smaller than the text font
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
    move: '<path d="M10 2.5v15M2.5 10h15"/><path d="M7.8 4.7L10 2.5l2.2 2.2M7.8 15.3l2.2 2.2 2.2-2.2M4.7 7.8L2.5 10l2.2 2.2M15.3 7.8l2.2 2.2-2.2 2.2"/>',
    dash: '<path d="M2.5 10h3M8.5 10h3M14.5 10h3"/>',
    pen: '<path d="M4 16l.9-3.6 8.6-8.6a1.4 1.4 0 0 1 2 0l.7.7a1.4 1.4 0 0 1 0 2l-8.6 8.6z"/><path d="M12.3 5l2.7 2.7"/>',
    line: '<path d="M4.5 15.5l11-11"/>',
    arrow: '<path d="M4.5 15.5l11-11M9 4.5h6.5V11"/>',
    rect: '<path d="M3.5 5.5h13v9h-13z"/>',
    ellipse: '<ellipse cx="10" cy="10" rx="7" ry="5"/>',
    tri: '<path d="M10 3.8l7 12.4H3z"/>',
    triFree: '<path d="M3.5 16l4-11.5 9 11.5z"/>',
    triRight: '<path d="M4 16V4.5L16.5 16z"/><path d="M4 12.3h3.7V16"/>',
    triIso: '<path d="M10 3.5L16 16H4z"/><path d="M5.6 9.1l2.8 1.3M14.4 9.1l-2.8 1.3"/>',
    triEqui: '<path d="M10 3.5l7 12.5H3z"/><path d="M5.3 9.1l2.4 1.3M14.7 9.1l-2.4 1.3M10 14.6v2.8"/>',
    axes: '<path d="M4.5 16V3.5M4.5 15.5H17M3 5l1.5-1.5L6 5M15.5 14l1.5 1.5-1.5 1.5"/>',
    text: '<path d="M4.5 5.5V4h11v1.5M10 4v12M7.5 16h5"/>',
    rub: '<path d="M8.5 16.25h7.5"/><path d="M3.9 11.6l7.2-7.2a1.5 1.5 0 0 1 2.1 0l2.4 2.4a1.5 1.5 0 0 1 0 2.1L9.4 15.1H7.4z"/><path d="M7 8.5l4.5 4.5"/>',
    eraser: '<path d="M4 4.5h7.5v7.5H4z"/><path d="M12.5 12.5l4 4M16.5 12.5l-4 4"/>',
    comp: '<path d="M2 10h3.5M14.5 10H18"/><path d="M5.5 7h9v6h-9z"/>',
    grid: '<path d="M3.5 3.5h13v13h-13zM3.5 7.8h13M3.5 12.2h13M7.8 3.5v13M12.2 3.5v13"/>',
    undo: '<path d="M7.5 5L4 8.5 7.5 12"/><path d="M4.5 8.5H12a4 4 0 0 1 0 8H9"/>',
    redo: '<path d="M12.5 5L16 8.5 12.5 12"/><path d="M15.5 8.5H8a4 4 0 0 0 0 8h3"/>',
    clear: '<path d="M4.5 6h11M8 6V4.5h4V6M6 6l.7 9.5a1 1 0 0 0 1 .9h4.6a1 1 0 0 0 1-.9L14 6"/>',
    help: '<circle cx="10" cy="10" r="7.25"/><path d="M8 8.1a2.05 2.05 0 1 1 2.75 1.93c-.45.17-.75.6-.75 1.08v.39"/><circle class="dot" cx="10" cy="13.9" r=".55"/>'
  };

  let env = null;
  let dialog, canvas, ctx, textInput, textBar, toolsEl, partsEl, insertBtn;
  let shapes = [];
  let undoStack = [];
  let redoStack = [];
  let tool = 'pen';
  let part = 'resistor';
  let triKind = 'free';
  let triEl = null;      // the row of triangle kinds under the toolbar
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
  let predicted = [];   // where the pen is about to be: drawn for one frame so the line keeps up with it
  let ink = null;       // the layer the shapes are drawn on
  let dash = false;     // new lines and outlines are dashed
  let selected = [];    // shapes picked with the move tool
  let moving = null;    // { from, last, before }: a drag of the selected shapes
  let marquee = null;   // { x1, y1, x2, y2 }: a box dragged around shapes to pick them
  let rotating = null;  // a turn of the picked shapes with the handle above them
  let editing = -1;     // the text shape being changed with the text tool
  let texMode = false;  // new text is LaTeX
  let math = null;      // the formula editor, as Ctrl+E in the document: { box, visual, preview, note, ta, mq, … }
  let lastPoint = null; // where the pointer last was over the canvas (Ctrl+E starts a formula there)
  const texCache = new Map(); // colour + LaTeX → { state: 'wait' | 'ok' | 'bad', img, w, h, v, promise }

  const $ = id => document.getElementById(id);
  const r1 = v => Math.round(v * 10) / 10;
  const num = (v, lo, hi) => typeof v === 'number' && isFinite(v) && v >= lo && v <= hi;
  // Shapes that keep an angle (rot, degrees clockwise); the others are turned by moving their points.
  const ROTATES = ['rect', 'ellipse', 'axes', 'text'];
  const HANDLE_GAP = 24;   // from the picked shapes up to the turning handle

  // The point (x, y) turned by the angle a (radians, clockwise on the screen) around (cx, cy).
  function turn(x, y, cx, cy, a) {
    const c = Math.cos(a), s = Math.sin(a);
    return [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c];
  }

  // What a shape with an angle turns around: the middle of its box, or the start of a text.
  function pivotOf(sh) {
    return sh.type === 'text' ? [sh.x, sh.y] : [(sh.x1 + sh.x2) / 2, (sh.y1 + sh.y2) / 2];
  }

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
    restyle(sh => { if (sh.type !== 'rub') sh.color = c; });
    updateButtons();
  }

  // Colour, line width and dashes chosen while shapes are picked change those shapes.
  function restyle(change) {
    const list = selected.filter(sh => sh.type !== 'rub');
    if (!list.length) return;
    const before = snapshot();
    list.forEach(change);
    if (snapshot() !== before) {
      undoStack.push(before);
      redoStack = [];
      scheduleRedraw();
    }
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
      if (sh.type === 'tri') {
        const pts = Array.isArray(sh.points) ? sh.points.slice(0, 3) : [];
        if (pts.length === 3 && pts.every(p => Array.isArray(p) && num(p[0], -W, 2 * W) && num(p[1], -H, 2 * H))) {
          const o = { type: 'tri', color: c, width: num(sh.width, 0.5, 20) ? sh.width : 2, points: pts.map(p => [r1(p[0]), r1(p[1])]) };
          if (TRI_KINDS.indexOf(sh.kind) > 0) o.kind = sh.kind;
          out.push(dashed(o, sh));
        }
      } else if (sh.type === 'pen' || sh.type === 'rub') {
        const pts = (Array.isArray(sh.points) ? sh.points : []).slice(0, 6000)
          .filter(p => Array.isArray(p) && num(p[0], -W, 2 * W) && num(p[1], -H, 2 * H))
          .map(p => [r1(p[0]), r1(p[1])]);
        if (!pts.length) return;
        if (sh.type === 'rub') out.push({ type: 'rub', width: num(sh.width, 2, 120) ? sh.width : 24, points: pts });
        else out.push(dashed({ type: 'pen', color: c, width: num(sh.width, 0.5, 20) ? sh.width : 2, points: pts }, sh));
      } else if (sh.type === 'text') {
        const text = typeof sh.text === 'string' ? sh.text.slice(0, 300) : '';
        if (text && num(sh.x, -W, 2 * W) && num(sh.y, -H, 2 * H)) {
          const o = { type: 'text', color: c, size: num(sh.size, 8, 80) ? sh.size : 18, x: r1(sh.x), y: r1(sh.y), text };
          if (sh.tex === true) o.tex = true;
          if (num(sh.rot, -360, 360) && sh.rot) o.rot = r1(sh.rot);
          out.push(o);
        }
      } else if (['x1', 'y1', 'x2', 'y2'].every(k => num(sh[k], -2 * W, 3 * W))) {
        if (sh.type === 'comp' && PARTS.indexOf(sh.kind) < 0) return;
        const o = { type: sh.type, color: c, width: num(sh.width, 0.5, 20) ? sh.width : 2, x1: r1(sh.x1), y1: r1(sh.y1), x2: r1(sh.x2), y2: r1(sh.y2) };
        if (sh.type === 'comp') o.kind = sh.kind;
        if (ROTATES.indexOf(sh.type) >= 0 && num(sh.rot, -360, 360) && sh.rot) o.rot = r1(sh.rot);
        out.push(dashed(o, sh));
      }
    });
    return { v: 1, grid: !!s.grid, shapes: out };
  }

  function dashed(o, sh) {
    if (sh.dash === true && DASHABLE.indexOf(o.type) >= 0) o.dash = true;
    return o;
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
    if (!sh.rot) { drawPlain(c, sh); return; }
    const [px, py] = pivotOf(sh);
    c.save();
    c.translate(px, py);
    c.rotate(sh.rot * Math.PI / 180);
    c.translate(-px, -py);
    drawPlain(c, sh);
    c.restore();
  }

  function drawPlain(c, sh) {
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
    // Dashes grow with the line, and leave room for the round ends.
    const w = sh.width || 2;
    c.setLineDash(sh.dash ? [w * 2.2 + 4, w * 2 + 6] : []);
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
      case 'tri': {
        const [a, b, d] = sh.points;
        c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.lineTo(d[0], d[1]); c.closePath(); c.stroke();
        if (sh.kind === 'right') rightMark(c, sh);
        return;
      }
      case 'arrow': {
        const [ex, ey] = shortened(sh.x1, sh.y1, sh.x2, sh.y2, sh.width);
        c.beginPath(); c.moveTo(sh.x1, sh.y1); c.lineTo(ex, ey); c.stroke();
        c.setLineDash([]);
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
        if (sh.tex) drawTex(c, sh);
        else drawRich(c, sh);
        return;
    }
  }

  /* ---------- LaTeX ---------- */

  // The formula as a picture in the text's colour. Ready at once when it was typeset before.
  function texEntry(sh) {
    const key = sh.color + '|' + sh.text;
    let e = texCache.get(key);
    if (e) return e;
    e = { state: 'wait' };
    texCache.set(key, e);
    if (texCache.size > 400) texCache.delete(texCache.keys().next().value);
    const job = env && env.renderLatex ? env.renderLatex(sh.text) : Promise.reject(new Error('no MathJax'));
    e.promise = job.then(r => new Promise((resolve, reject) => {
      // MathJax draws in currentColor, which a picture cannot inherit: put the colour in.
      const svg = decodeURIComponent(r.src.slice(r.src.indexOf(',') + 1)).replace(/currentColor/g, sh.color);
      const img = new Image();
      img.onload = () => { Object.assign(e, { state: 'ok', img, w: r.w, h: r.h, v: r.v || 0 }); resolve(e); };
      img.onerror = reject;
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    })).catch(() => { e.state = 'bad'; return e; });
    // A drawing on screen shows the formula as soon as it is ready.
    e.promise.then(() => { if (dialog && dialog.open) scheduleRedraw(); });
    return e;
  }

  // Where the formula's picture goes: the text's point is on the baseline, as for plain text.
  function texBox(sh, e) {
    const k = sh.size * MATH_SCALE;
    const bottom = sh.y - e.v * k;
    return { x: sh.x, y: bottom - e.h * k, w: e.w * k, h: e.h * k };
  }

  function drawTex(c, sh) {
    const e = texEntry(sh);
    if (e.state === 'ok') {
      const b = texBox(sh, e);
      c.drawImage(e.img, b.x, b.y, b.w, b.h);
    } else if (e.state === 'bad') {
      // MathJax could not be loaded (offline): the LaTeX as it was typed.
      c.font = sh.size * 0.8 + 'px ui-monospace, Consolas, monospace';
      c.textAlign = 'left';
      c.textBaseline = 'alphabetic';
      c.fillText(sh.text, sh.x, sh.y);
    }
  }

  // Resolves when every formula in the drawing is ready, so the picture can be taken.
  function prepare(spec) {
    const list = (spec && spec.shapes ? spec.shapes : []).filter(sh => sh.type === 'text' && sh.tex);
    return Promise.all(list.map(sh => texEntry(sh).promise));
  }

  /* ---------- text with subscripts and vectors ---------- */

  /*
   * F_1 and F_{max} are subscripts, x^2 and x^{-1} superscripts, \vec{F} puts an arrow over F
   * (vec{F} works too). Returns pieces: { text, level: -1 | 0 | 1, vec: group number or 0 }.
   */
  function richParts(text) {
    const out = [];
    let groups = 0;
    function read(src, level, vec) {
      let i = 0;
      const plain = ch => {
        const last = out[out.length - 1];
        if (last && last.level === level && last.vec === vec) last.text += ch;
        else out.push({ text: ch, level, vec });
      };
      const block = from => {
        // {…} with nested braces, or one character
        if (src[from] === '{') {
          let depth = 0;
          for (let j = from; j < src.length; j++) {
            if (src[j] === '{') depth++;
            else if (src[j] === '}' && --depth === 0) return { body: src.slice(from + 1, j), end: j + 1 };
          }
          return { body: src.slice(from + 1), end: src.length };
        }
        const ch = Array.from(src.slice(from))[0];
        return ch ? { body: ch, end: from + ch.length } : null;
      };
      while (i < src.length) {
        const vm = /^\\?vec\s*\{/.exec(src.slice(i));
        if (vm && (src[i] === '\\' || !/[\p{L}]/u.test(src[i - 1] || ''))) {
          const b = block(i + vm[0].length - 1);
          read(b.body, level, ++groups);
          i = b.end;
          continue;
        }
        const ch = src[i];
        if ((ch === '_' || ch === '^') && i + 1 < src.length) {
          const b = block(i + 1);
          read(b.body, ch === '_' ? -1 : 1, vec);
          i = b.end;
          continue;
        }
        if (ch === '\\' && /[_^{}\\]/.test(src[i + 1] || '')) { plain(src[i + 1]); i += 2; continue; }
        const cp = Array.from(src.slice(i))[0];
        plain(cp);
        i += cp.length;
      }
    }
    read(String(text), 0, 0);
    return out;
  }

  // Where each piece goes: x, the baseline shift and the font size.
  function richLayout(c, sh) {
    const size = sh.size;
    let x = sh.x;
    return richParts(sh.text).map(part => {
      const fs = part.level ? size * 0.66 : size;
      c.font = Math.round(fs * 10) / 10 + 'px ' + FONT;
      const w = c.measureText(part.text).width;
      const piece = { part, x, w, fs, dy: part.level < 0 ? size * 0.24 : part.level > 0 ? -size * 0.42 : 0 };
      x += w + (part.level ? size * 0.04 : 0);
      return piece;
    });
  }

  function drawRich(c, sh) {
    c.textAlign = 'left';
    c.textBaseline = 'alphabetic';
    c.setLineDash([]);
    const pieces = richLayout(c, sh);
    pieces.forEach(p => {
      c.font = Math.round(p.fs * 10) / 10 + 'px ' + FONT;
      c.fillText(p.part.text, p.x, sh.y + p.dy);
    });
    // One arrow over each \vec{…}, from its first letter to its last.
    const spans = new Map();
    pieces.forEach(p => {
      if (!p.part.vec) return;
      const top = sh.y + p.dy - p.fs * (/[\p{Lu}\p{Nd}bdfhklt]/u.test(p.part.text) ? 0.86 : 0.62);
      const s = spans.get(p.part.vec) || { x1: p.x, x2: p.x + p.w, top };
      s.x2 = Math.max(s.x2, p.x + p.w);
      s.top = Math.min(s.top, top);
      spans.set(p.part.vec, s);
    });
    const lw = Math.max(1.1, sh.size / 16);
    spans.forEach(s => {
      const y = s.top - lw * 2;
      const x1 = s.x1 + sh.size * 0.04, x2 = Math.max(s.x2, s.x1 + sh.size * 0.4) + sh.size * 0.02;
      const head = Math.max(3.5, sh.size * 0.2);
      c.lineWidth = lw;
      c.lineCap = 'round';
      c.lineJoin = 'round';
      c.beginPath();
      c.moveTo(x1, y); c.lineTo(x2, y);
      c.moveTo(x2 - head, y - head * 0.55); c.lineTo(x2, y); c.lineTo(x2 - head, y + head * 0.55);
      c.stroke();
    });
  }

  // The small square in the corner of a right triangle (at the angle nearest 90°).
  function rightMark(c, sh) {
    const p = sh.points;
    let best = null, bestCos = 1;
    p.forEach((o, i) => {
      const u = p[(i + 1) % 3], v = p[(i + 2) % 3];
      const ux = u[0] - o[0], uy = u[1] - o[1], vx = v[0] - o[0], vy = v[1] - o[1];
      const lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
      if (!lu || !lv) return;
      const cos = Math.abs((ux * vx + uy * vy) / (lu * lv));
      if (cos < bestCos) { bestCos = cos; best = { o, ux: ux / lu, uy: uy / lu, vx: vx / lv, vy: vy / lv, short: Math.min(lu, lv) }; }
    });
    if (!best || bestCos > 0.03) return;
    const k = Math.min(9 + sh.width * 1.5, best.short * 0.3);
    const { o, ux, uy, vx, vy } = best;
    c.save();
    c.setLineDash([]);
    c.lineWidth = Math.max(1, sh.width * 0.6);
    c.lineJoin = 'miter';
    c.beginPath();
    c.moveTo(o[0] + ux * k, o[1] + uy * k);
    c.lineTo(o[0] + (ux + vx) * k, o[1] + (uy + vy) * k);
    c.lineTo(o[0] + vx * k, o[1] + vy * k);
    c.stroke();
    c.restore();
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
    let live = current;
    if (current && current.type === 'pen' && predicted.length) {
      live = Object.assign({}, current, { points: current.points.concat(predicted) });
    }
    paint(ctx, live ? shapes.concat([live]) : shapes, 0, 0, W, H, SCALE, grid, ink);
    ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    if (rubAt) {
      ctx.strokeStyle = 'rgba(20, 24, 31, .55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(rubAt.x, rubAt.y, RUB_WIDTHS[width] / 2, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (selected.length || marquee) {
      ctx.save();
      ctx.strokeStyle = 'rgba(36, 87, 197, .85)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      selected.forEach(sh => {
        if (sh.type === 'rub') return;
        if (sh.rot) {
          const q = corners(sh, plainBounds(sh), 3);
          ctx.beginPath();
          q.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
          ctx.closePath();
          ctx.stroke();
          return;
        }
        const b = bounds(sh);
        ctx.strokeRect(b[0] - 3, b[1] - 3, b[2] - b[0] + 6, b[3] - b[1] + 6);
      });
      drawHandle();
      if (marquee) {
        ctx.fillStyle = 'rgba(36, 87, 197, .08)';
        const x = Math.min(marquee.x1, marquee.x2), y = Math.min(marquee.y1, marquee.y2);
        const w = Math.abs(marquee.x2 - marquee.x1), h = Math.abs(marquee.y2 - marquee.y1);
        ctx.fillRect(x, y, w, h);
        ctx.strokeRect(x, y, w, h);
      }
      ctx.restore();
    }
    if (hover) {
      ctx.strokeStyle = 'rgba(36, 87, 197, .75)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(hover.x, hover.y, 7, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // The round handle above the picked shapes that turns them, and the angle while turning.
  function drawHandle() {
    const hd = rotating ? rotating.handle : handlePos();
    if (!hd) return;
    ctx.save();
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(36, 87, 197, .85)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(hd.x0, hd.y0);
    ctx.lineTo(hd.x, hd.y);
    ctx.stroke();
    if (rotating) {
      ctx.fillStyle = 'rgba(36, 87, 197, .85)';
      ctx.beginPath();
      ctx.arc(hd.x0, hd.y0, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = rotating ? '#2457c5' : '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(hd.x, hd.y, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    if (rotating) {
      let deg = Math.round(rotating.angle * 180 / Math.PI);
      if (deg <= -180) deg += 360;
      const label = (deg > 0 ? '+' : '') + deg + '°';
      ctx.font = '600 12px ' + FONT;
      const w = ctx.measureText(label).width + 12;
      const lx = Math.min(W - w - 4, Math.max(4, hd.x + 12)), ly = Math.min(H - 24, Math.max(4, hd.y - 26));
      ctx.fillStyle = 'rgba(20, 24, 31, .82)';
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(lx, ly, w, 20, 6); else ctx.rect(lx, ly, w, 20);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, lx + 6, ly + 10.5);
    }
    ctx.restore();
  }

  function scheduleRedraw() {
    if (!frame) frame = requestAnimationFrame(redraw);
  }

  /* ---------- geometry ---------- */

  function textWidth(sh) {
    ctx.save();
    const pieces = richLayout(ctx, sh);
    ctx.restore();
    const last = pieces[pieces.length - 1];
    return last ? last.x + last.w - sh.x : 0;
  }

  // The box around a shape, turned with it when it has an angle.
  function bounds(sh) {
    const b = plainBounds(sh);
    if (!sh.rot) return b;
    const pts = corners(sh, b, 0);
    return [Math.min(...pts.map(q => q[0])), Math.min(...pts.map(q => q[1])),
      Math.max(...pts.map(q => q[0])), Math.max(...pts.map(q => q[1]))];
  }

  // The four corners of a shape's own box (grown by pad), turned with the shape.
  function corners(sh, b, pad) {
    const [px, py] = pivotOf(sh);
    const a = (sh.rot || 0) * Math.PI / 180;
    return [[b[0] - pad, b[1] - pad], [b[2] + pad, b[1] - pad], [b[2] + pad, b[3] + pad], [b[0] - pad, b[3] + pad]]
      .map(q => turn(q[0], q[1], px, py, a));
  }

  function plainBounds(sh) {
    const pad = (sh.width || 0) / 2 + 2;
    if (sh.points) {
      let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
      sh.points.forEach(p => { a = Math.min(a, p[0]); b = Math.min(b, p[1]); c = Math.max(c, p[0]); d = Math.max(d, p[1]); });
      return [a - pad, b - pad, c + pad, d + pad];
    }
    if (sh.type === 'text' && sh.tex) {
      const e = texEntry(sh);
      if (e.state !== 'ok') return [sh.x, sh.y - sh.size, sh.x + Math.max(1, sh.text.length) * sh.size * 0.45, sh.y + sh.size * 0.3];
      const b = texBox(sh, e);
      return [b.x, b.y, b.x + b.w, b.y + b.h];
    }
    if (sh.type === 'text') {
      const raised = /\^|vec/.test(sh.text) ? sh.size * 0.35 : 0;
      return [sh.x, sh.y - sh.size - raised, sh.x + textWidth(sh), sh.y + sh.size * 0.42];
    }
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
    if (sh.rot) {
      // Turn the point back, and test it against the shape as it was drawn.
      const [px, py] = pivotOf(sh);
      [x, y] = turn(x, y, px, py, -sh.rot * Math.PI / 180);
    }
    switch (sh.type) {
      case 'tri':
        return sh.points.some((p, i) => {
          const q = sh.points[(i + 1) % 3];
          return distToSegment(x, y, p[0], p[1], q[0], q[1]) < tol;
        });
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
        const bb = plainBounds(sh);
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
    const sh = shapeAt(p); // only what can be seen there: a rubbed-out stroke stays
    if (!sh) return;
    shapes.splice(shapes.indexOf(sh), 1);
    scheduleRedraw();
  }

  /* ---------- picking and moving ---------- */

  // The topmost shape that can be seen under the point. Hovering only asks for the shape: reading the
  // ink back from the canvas on every mouse move would make the pointer stutter.
  function shapeAt(p, quick) {
    for (let i = shapes.length - 1; i >= 0; i--) {
      const sh = shapes[i];
      if (sh.type === 'rub' || !hit(sh, p.x, p.y)) continue;
      // The gaps of a dashed line belong to it too.
      if (quick || sh.type === 'text' || sh.dash || inkNear(p)) return sh;
    }
    return null;
  }

  function shift(sh, dx, dy) {
    if (sh.points) sh.points = sh.points.map(q => [r1(q[0] + dx), r1(q[1] + dy)]);
    else if (sh.type === 'text') { sh.x = r1(sh.x + dx); sh.y = r1(sh.y + dy); }
    else { sh.x1 = r1(sh.x1 + dx); sh.y1 = r1(sh.y1 + dy); sh.x2 = r1(sh.x2 + dx); sh.y2 = r1(sh.y2 + dy); }
  }

  // The shapes lying wholly inside a dragged box, with the eraser strokes on them.
  function shapesIn(m) {
    const l = Math.min(m.x1, m.x2), r = Math.max(m.x1, m.x2), t = Math.min(m.y1, m.y2), b = Math.max(m.y1, m.y2);
    return shapes.filter(sh => {
      const bb = bounds(sh);
      return bb[0] >= l && bb[2] <= r && bb[1] >= t && bb[3] <= b;
    });
  }

  function select(list) {
    selected = list;
    // One shape picked: the toolbar shows its colour, width and dashes, so a click changes them from there.
    const sh = list.length === 1 && list[0].type !== 'rub' ? list[0] : null;
    if (sh) {
      color = sh.color;
      if (sh.type === 'text') {
        const w = WIDTHS.find(k => TEXT_SIZES[k] === sh.size);
        if (w) width = w;
      } else if (WIDTHS.indexOf(sh.width) >= 0) width = sh.width;
      if (DASHABLE.indexOf(sh.type) >= 0) dash = !!sh.dash;
    }
    updateButtons();
    scheduleRedraw();
  }

  // The box around all the picked shapes (the eraser strokes on them do not count).
  function selectionBox() {
    const list = selected.filter(sh => sh.type !== 'rub');
    if (!list.length) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    list.forEach(sh => {
      const b = bounds(sh);
      x0 = Math.min(x0, b[0]); y0 = Math.min(y0, b[1]); x1 = Math.max(x1, b[2]); y1 = Math.max(y1, b[3]);
    });
    return [x0 - 3, y0 - 3, x1 + 3, y1 + 3];
  }

  // Where the turning handle is: above the picked shapes, or below them at the top of the board.
  function handlePos() {
    if (tool !== 'move' || moving || marquee) return null;
    const b = selectionBox();
    if (!b) return null;
    const x = (b[0] + b[2]) / 2;
    const above = b[1] - HANDLE_GAP > 10;
    const y0 = above ? b[1] : b[3];
    return { x, y: above ? b[1] - HANDLE_GAP : Math.min(H - 8, b[3] + HANDLE_GAP), x0: x, y0 };
  }

  // Sets sh to o (a copy of it from before the turn) turned by a radians around (cx, cy).
  function rotateShape(sh, o, cx, cy, a) {
    const t = (x, y) => turn(x, y, cx, cy, a).map(r1);
    if (o.points) { sh.points = o.points.map(q => t(q[0], q[1])); return; }
    if (ROTATES.indexOf(o.type) < 0) {
      [sh.x1, sh.y1] = t(o.x1, o.y1);
      [sh.x2, sh.y2] = t(o.x2, o.y2);
      return;
    }
    const [px, py] = pivotOf(o);
    const [nx, ny] = turn(px, py, cx, cy, a);
    let deg = (o.rot || 0) + a * 180 / Math.PI;
    deg = ((deg % 360) + 540) % 360 - 180;             // -180 … 180
    if (o.type === 'text') {
      sh.x = r1(nx); sh.y = r1(ny);
    } else {
      let hw = Math.abs(o.x2 - o.x1) / 2, hh = Math.abs(o.y2 - o.y1) / 2;
      const right = Math.abs(deg / 90 - Math.round(deg / 90)) < 1e-6;
      // A box or an ellipse turned by a right angle stays a plain one, with its sides swapped.
      if (right && o.type !== 'axes') {
        if (Math.round(deg / 90) % 2) [hw, hh] = [hh, hw];
        deg = 0;
      }
      sh.x1 = r1(nx - hw); sh.x2 = r1(nx + hw); sh.y1 = r1(ny - hh); sh.y2 = r1(ny + hh);
    }
    deg = r1(deg);
    if (deg) sh.rot = deg;
    else delete sh.rot;
  }

  function rotateSelected(a) {
    const b = selectionBox();
    if (!b) return;
    pushUndo();
    const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
    selected.forEach(sh => rotateShape(sh, JSON.parse(JSON.stringify(sh)), cx, cy, a));
    scheduleRedraw();
  }

  function rotatePointerDown(p, hd) {
    const b = selectionBox();
    const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
    rotating = {
      cx, cy,
      start: Math.atan2(p.y - cy, p.x - cx),
      reach: Math.max(HANDLE_GAP, Math.hypot(hd.x - cx, hd.y - cy)),
      orig: selected.map(sh => JSON.parse(JSON.stringify(sh))),
      before: snapshot(),
      angle: 0,
    };
    rotating.handle = { x: hd.x, y: hd.y, x0: cx, y0: cy };
    canvas.dataset.dragging = '1';
    canvas.style.cursor = 'grabbing';
    scheduleRedraw();
  }

  function rotatePointerMove(e, p) {
    const r = rotating;
    let a = Math.atan2(p.y - r.cy, p.x - r.cx) - r.start;
    a = Math.atan2(Math.sin(a), Math.cos(a));         // -π … π
    const step = Math.PI / 12;
    if (e.shiftKey) a = Math.round(a / step) * step;  // Shift: steps of 15°
    else {
      // Right angles catch the handle a little.
      const k = Math.round(a / (Math.PI / 2)) * (Math.PI / 2);
      if (Math.abs(a - k) < Math.PI / 60) a = k;
    }
    r.angle = a;
    selected.forEach((sh, i) => rotateShape(sh, r.orig[i], r.cx, r.cy, a));
    const dir = r.start + a;
    r.handle = { x: r.cx + r.reach * Math.cos(dir), y: r.cy + r.reach * Math.sin(dir), x0: r.cx, y0: r.cy };
    scheduleRedraw();
  }

  function nearHandle(p, e) {
    const hd = handlePos();
    return hd && Math.hypot(p.x - hd.x, p.y - hd.y) < (e.pointerType === 'touch' ? 18 : 10) ? hd : null;
  }

  function deleteSelected() {
    if (!selected.length) return;
    pushUndo();
    shapes = shapes.filter(sh => selected.indexOf(sh) < 0);
    select([]);
  }

  /* ---------- copy and paste inside the drawing ---------- */

  let clip = null;     // the copied shapes, as JSON
  let pasteCount = 0;  // each paste lands a little further on

  function copySelected() {
    const list = selected.filter(sh => sh.type !== 'rub');
    if (!list.length) return false;
    clip = JSON.stringify(list);
    pasteCount = 0;
    return true;
  }

  // The copies are picked afterwards, with the move tool, so they can be put in place at once.
  function pasteShapes(json, offset) {
    if (!json) return;
    pushUndo();
    const list = JSON.parse(json);
    list.forEach(sh => shift(sh, offset, offset));
    shapes = shapes.concat(list);
    if (tool !== 'move') {
      const b = toolsEl.querySelector('[data-tool="move"]');
      if (b) b.click();
    }
    select(list);
    scheduleRedraw();
  }

  function nudge(dx, dy) {
    if (!selected.length) return;
    pushUndo();
    selected.forEach(sh => shift(sh, dx, dy));
    scheduleRedraw();
  }

  function movePointerDown(e, p) {
    const hd = nearHandle(p, e);
    if (hd) { rotatePointerDown(p, hd); return; }
    const sh = shapeAt(p);
    if (!sh) {
      if (!e.shiftKey) selected = [];
      marquee = { x1: p.x, y1: p.y, x2: p.x, y2: p.y, add: e.shiftKey ? selected.slice() : [] };
      scheduleRedraw();
      return;
    }
    if (e.shiftKey) {
      // Shift-click adds a shape to the ones picked, or takes it away.
      select(selected.indexOf(sh) >= 0 ? selected.filter(x => x !== sh) : selected.concat([sh]));
      return;
    }
    if (selected.indexOf(sh) < 0) select([sh]);
    moving = { from: p, last: { x: 0, y: 0 }, before: snapshot() };
    canvas.dataset.dragging = '1';
  }

  function movePointerMove(e) {
    const p = toLocal(e);
    if (marquee) {
      marquee.x2 = p.x;
      marquee.y2 = p.y;
      const inside = shapesIn(marquee);
      selected = marquee.add.concat(inside.filter(sh => marquee.add.indexOf(sh) < 0));
      scheduleRedraw();
      return;
    }
    if (rotating) { rotatePointerMove(e, p); return; }
    if (moving) {
      let dx = p.x - moving.from.x, dy = p.y - moving.from.y;
      // With the grid on, shapes move a whole square at a time; Shift keeps them on one line.
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      if (grid) { dx = Math.round(dx / GRID) * GRID; dy = Math.round(dy / GRID) * GRID; }
      const sx = dx - moving.last.x, sy = dy - moving.last.y;
      if (sx || sy) {
        selected.forEach(sh => shift(sh, sx, sy));
        moving.last = { x: dx, y: dy };
        scheduleRedraw();
      }
      return;
    }
    if (e.pointerType === 'touch') return;
    canvas.style.cursor = nearHandle(p, e) ? 'grab' : shapeAt(p, true) ? 'move' : '';
  }

  function movePointerUp() {
    if (marquee) {
      marquee = null;
      scheduleRedraw();
      return;
    }
    if (rotating) {
      if (rotating.before !== snapshot()) {
        undoStack.push(rotating.before);
        redoStack = [];
        updateButtons();
      }
      rotating = null;
      delete canvas.dataset.dragging;
      canvas.style.cursor = 'grab';
      scheduleRedraw();
      return;
    }
    if (!moving) return;
    if (moving.before !== snapshot()) {
      undoStack.push(moving.before);
      redoStack = [];
      updateButtons();
    }
    moving = null;
    delete canvas.dataset.dragging;
  }

  /*
   * A triangle: drag the first side (or click its two ends), then click the third corner, which follows
   * the kind chosen: anywhere; at a right angle to the nearer end (right); on the perpendicular bisector
   * (isosceles). An equilateral triangle is finished with its first side, on the left of the drag
   * (above it when dragged from left to right). Shift: the side in steps of 15° (and a right angle).
   */
  function triPoint(p, shift) {
    const s = snap(p);
    const pts = current.points;
    if (current.stage === 1) {
      const sh = { type: 'line', x1: pts[0][0], y1: pts[0][1], x2: s.x, y2: s.y };
      constrain(sh, shift);
      return [sh.x2, sh.y2];
    }
    const [a, b] = pts;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len;
    if (current.kind === 'iso') {
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      const t = (s.x - mx) * nx + (s.y - my) * ny;
      return [mx + nx * t, my + ny * t];
    }
    if (current.kind !== 'right' && !shift) return [s.x, s.y];
    // Perpendicular to the first side, through whichever end is nearer.
    const da = Math.hypot(s.x - a[0], s.y - a[1]), db = Math.hypot(s.x - b[0], s.y - b[1]);
    const o = db <= da ? b : a;
    const t = (s.x - o[0]) * nx + (s.y - o[1]) * ny;
    return [o[0] + nx * t, o[1] + ny * t];
  }

  // The third corner of an equilateral triangle on the side a → b, on its left.
  function equiApex(a, b) {
    const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    const h = Math.sqrt(3) / 2;
    return [r1(mx + (b[1] - a[1]) * h), r1(my - (b[0] - a[0]) * h)];
  }

  function triMove(e) {
    const q = triPoint(toLocal(e), e.shiftKey).map(r1);
    if (current.stage === 1) {
      current.points[1] = q;
      current.points[2] = current.kind === 'equi' ? equiApex(current.points[0], q) : q.slice();
    } else {
      current.points[2] = q;
      if (e.shiftKey && current.kind === 'free') current.shiftRight = true;
      else if (current.kind === 'free') current.shiftRight = false;
    }
    scheduleRedraw();
  }

  function triDown(e) {
    const q = triPoint(toLocal(e), e.shiftKey).map(r1);
    if (current.stage === 1) {
      current.points[1] = q;
      if (current.kind === 'equi') {
        current.points[2] = equiApex(current.points[0], q);
        finishTri();
      } else {
        current.points[2] = q.slice();
        current.stage = 2;
        current.pressed = true;
      }
    } else {
      current.points[2] = q;
      if (current.kind === 'free' && e.shiftKey) current.shiftRight = true;
      finishTri();
    }
    scheduleRedraw();
  }

  function triUp() {
    const [a, b] = current.points;
    const dragged = current.stage === 1 && Math.hypot(b[0] - a[0], b[1] - a[1]) >= 3;
    current.pressed = false;
    if (!dragged) return;
    if (current.kind === 'equi') { finishTri(); scheduleRedraw(); return; } // done when the side is let go
    current.stage = 2;
  }

  function finishTri() {
    const sh = current;
    current = null;
    const [a, b, c] = sh.points;
    const area = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
    if (area < 4) return;
    // A free triangle drawn with Shift has its right angle too, and shows it.
    if (sh.kind === 'free') sh.kind = sh.shiftRight ? 'right' : undefined;
    if (!sh.kind) delete sh.kind;
    delete sh.stage;
    delete sh.pressed;
    delete sh.shiftRight;
    pushUndo();
    shapes.push(sh);
  }

  function cancelTri() {
    if (current && current.type === 'tri') { current = null; scheduleRedraw(); return true; }
    return false;
  }

  function onPointerDown(e) {
    if (e.button !== 0) return;
    if (textAt) commitText();
    e.preventDefault();
    if (current && current.type === 'tri') { triDown(e); return; }
    const p = toLocal(e);
    if (tool === 'text') {
      // A click on a text changes it; elsewhere a new text starts.
      const old = shapeAt(p);
      if (old && old.type === 'text') startText({ x: old.x, y: old.y }, old);
      else startText(snap(p));
      return;
    }
    canvas.setPointerCapture(e.pointerId);
    if (tool === 'move') { movePointerDown(e, p); return; }
    if (tool === 'eraser') {
      erasing = snapshot();
      eraseAt(p);
      return;
    }
    if (tool === 'tri') {
      const s = snap(p);
      const q = [r1(s.x), r1(s.y)];
      current = { type: 'tri', color, width, points: [q, q.slice(), q.slice()], stage: 1, pressed: true, kind: triKind };
      if (dash) current.dash = true;
    } else if (tool === 'pen') {
      current = { type: 'pen', color, width, points: [[r1(p.x), r1(p.y)]] };
      if (dash) current.dash = true;
    } else if (tool === 'rub') {
      current = { type: 'rub', width: RUB_WIDTHS[width], points: [[r1(p.x), r1(p.y)]] };
      rubAt = p;
    } else {
      const s = joins(tool) ? snapEnd(p) : snap(p);
      current = { type: tool, color, width, x1: r1(s.x), y1: r1(s.y), x2: r1(s.x), y2: r1(s.y) };
      if (tool === 'comp') current.kind = part;
      if (dash && DASHABLE.indexOf(tool) >= 0) current.dash = true;
    }
    scheduleRedraw();
  }

  function onPointerMove(e) {
    lastPoint = toLocal(e);
    if (tool === 'move') { movePointerMove(e); return; }
    if (erasing != null) { eraseAt(toLocal(e)); return; }
    if (tool === 'rub') { rubAt = toLocal(e); if (!current) scheduleRedraw(); }
    if (current && current.type === 'tri') { triMove(e); return; }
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
      // The browser's guess of the next moves (pen and touch): shown, never kept.
      predicted = current.type === 'pen' && e.getPredictedEvents
        ? e.getPredictedEvents().slice(0, 2).map(ev => { const p = toLocal(ev); return [p.x, p.y]; })
        : [];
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
    predicted = [];
    if (tool === 'move') { movePointerUp(); return; }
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
    if (current.type === 'tri') { triUp(); return; }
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

  /* ---------- text and formulas ---------- */

  function startText(p, old) {
    const size = old ? old.size : TEXT_SIZES[width] || 18;
    textAt = { x: r1(p.x), y: r1(p.y), size, color: old ? old.color : color };
    editing = old ? shapes.indexOf(old) : -1;
    if (old) texMode = !!old.tex;
    showField(old ? old.text : '');
  }

  // The plain text field, or the formula editor (the same as Ctrl+E in the document), holding value.
  function showField(value) {
    const k = canvas.getBoundingClientRect().width / W;
    const left = canvas.offsetLeft + textAt.x * k;
    textBar.querySelector('[data-tex]').setAttribute('aria-pressed', String(texMode));
    textBar.querySelectorAll('[data-math-only]').forEach(b => { b.hidden = !texMode; });
    if (texMode) {
      textInput.hidden = true;
      math.box.hidden = false;
      math.box.style.left = left + 'px';
      math.box.style.top = (canvas.offsetTop + (textAt.y - textAt.size * 1.3) * k) + 'px';
      math.box.style.fontSize = Math.max(13, textAt.size * k * MATH_SCALE / 1.12) + 'px';
      math.visual.style.color = textAt.color;
      math.last = 'mq';
      setMath(value);
      settle(null);
      focusMath();
      if (!math.lossy) math.mq.moveToRightEnd();
    } else {
      math.box.hidden = true;
      textInput.hidden = false;
      textInput.value = value;
      textInput.style.left = left + 'px';
      textInput.style.top = (canvas.offsetTop + (textAt.y - textAt.size * 0.95) * k) + 'px';
      textInput.style.fontSize = (textAt.size * k) + 'px';
      textInput.style.fontFamily = FONT;
      textInput.style.color = textAt.color;
      textInput.focus();
    }
    placeTextBar();
  }

  // The buttons for subscripts, vectors … just above what is being typed.
  function placeTextBar() {
    const anchor = texMode ? math.box : textInput;
    textBar.hidden = false;
    textBar.style.left = anchor.style.left;
    textBar.style.top = Math.max(0, anchor.offsetTop - textBar.offsetHeight - 8) + 'px';
  }

  // Switches between plain text and a formula, keeping what was typed.
  function toggleTex() {
    if (!textAt) return;
    const value = texMode ? mathValue() : textInput.value;
    texMode = !texMode;
    showField(value);
  }

  /* the formula editor: MathQuill above, its LaTeX below, as in the document */

  function autosize(ta) {
    ta.style.height = 'auto';
    ta.style.height = (ta.scrollHeight + ta.offsetHeight - ta.clientHeight) + 'px';
  }

  const toMQ = latex => (env.toMathQuill ? env.toMathQuill(latex) : latex);

  function setMath(latex) {
    math.ta.value = latex;
    math.syncing = true;
    math.mq.latex(toMQ(latex));
    math.syncing = false;
    autosize(math.ta);
    checkLossy();
  }

  function mathValue() {
    const v = math.ta.value;
    return window.ME_LATEX && window.ME_LATEX.trimLatex ? window.ME_LATEX.trimLatex(v) : v.trim();
  }

  // LaTeX the visual editor cannot show (\begin{…}, \text…) is shown typeset instead, and typed below.
  function checkLossy() {
    const src = math.ta.value;
    const lossy = !!src.trim() && !!env.isLossy && env.isLossy(src, math.mq.latex());
    math.lossy = lossy;
    math.visual.hidden = lossy;
    math.preview.hidden = !lossy;
    math.note.hidden = !lossy;
    if (!lossy || !textAt) return;
    const sh = { type: 'text', tex: true, color: textAt.color, size: textAt.size, x: 0, y: 0, text: src.trim() };
    const e = texEntry(sh);
    const token = math.token = (math.token || 0) + 1;
    const show = () => {
      if (token !== math.token || e.state !== 'ok') return;
      const k = canvas.getBoundingClientRect().width / W;
      const b = texBox(sh, e);
      let img = math.preview.querySelector('img');
      if (!img) { img = document.createElement('img'); img.alt = ''; math.preview.appendChild(img); }
      img.src = e.img.src;
      img.style.width = b.w * k + 'px';
      img.style.height = b.h * k + 'px';
    };
    if (e.state === 'wait') e.promise.then(show); else show();
  }

  // Typesets what is being typed after a short pause, so the formula is ready the moment it is finished.
  let warmTimer = 0;
  function warm() {
    clearTimeout(warmTimer);
    warmTimer = setTimeout(() => {
      const text = mathValue();
      if (textAt && texMode && text) texEntry({ type: 'text', tex: true, color: textAt.color, size: textAt.size, x: 0, y: 0, text });
    }, 120);
  }

  // After a formula is finished the editor stays where it is until the canvas shows the typeset formula,
  // then both change in the same frame: no blank moment in between.
  let settleToken = 0;
  function settle(sh) {
    const token = ++settleToken;
    math.box.classList.remove('settling');
    if (!sh) return;
    const e = texEntry(sh);
    if (e.state !== 'wait') { math.box.hidden = true; return; }
    math.box.hidden = false;
    math.box.classList.add('settling');
    e.promise.then(() => requestAnimationFrame(() => {
      if (token !== settleToken) return;
      math.box.classList.remove('settling');
      math.box.hidden = true;
    }));
  }

  function focusMath() {
    if (math.lossy || math.last === 'ta') math.ta.focus();
    else math.mq.focus();
  }

  // Inserts with the buttons: into the visual editor, or as LaTeX when the LaTeX box is being used.
  function insertMath(cmd) {
    if (math.lossy || math.last === 'ta') {
      wrapText(math.ta, cmd === '\\frac' ? '\\frac' : cmd, cmd === '\\frac' ? '{}' : '');
      setMath(math.ta.value);
      math.ta.focus();
      return;
    }
    math.mq.cmd(cmd);
    math.mq.focus();
  }

  function buildMath() {
    const box = document.createElement('div');
    box.className = 'math-editor draw-math';
    box.hidden = true;
    box.innerHTML =
      '<span class="me-visual"></span>' +
      '<span class="me-preview" hidden></span>' +
      '<span class="me-note" hidden></span>' +
      '<textarea class="me-latex" rows="1" aria-label="LaTeX" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off"></textarea>' +
      '<span class="me-tag" aria-hidden="true">LaTeX</span>';
    const m = {
      box,
      visual: box.querySelector('.me-visual'),
      preview: box.querySelector('.me-preview'),
      note: box.querySelector('.me-note'),
      ta: box.querySelector('.me-latex'),
      syncing: false,
      lossy: false,
      last: 'mq'
    };
    m.note.textContent = env.t('lossy');
    m.ta.placeholder = env.t('latexPlaceholder');
    // The same options as the document's formula editor (MathQuill's defaults, as digabi).
    m.mq = env.MQ.MathField(m.visual, {
      handlers: {
        edit: () => {
          if (m.syncing) return;
          m.ta.value = m.mq.latex().replace(/ /g, '\\ ');
          autosize(m.ta);
          warm();
        }
      }
    });
    m.ta.addEventListener('input', () => {
      m.syncing = true;
      m.mq.latex(toMQ(m.ta.value));
      m.syncing = false;
      autosize(m.ta);
      checkLossy();
      warm();
    });
    m.ta.addEventListener('focus', () => { m.last = 'ta'; });
    m.visual.addEventListener('focusin', () => { m.last = 'mq'; });
    m.preview.addEventListener('mousedown', e => { e.preventDefault(); m.ta.focus(); });
    box.addEventListener('keydown', e => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const done = () => { e.preventDefault(); e.stopPropagation(); commitText(); };
      // As Ctrl+E in the document: Esc, Tab and Ctrl+E finish the formula and keep it.
      if (key === 'Escape' || (key === 'Tab' && !mod) || (mod && key === 'e')) { done(); return; }
      if (key === 'Enter' && !e.shiftKey && !mod && !e.isComposing) {
        // Enter first finishes a half-typed \command in the visual editor.
        if (!e.target.closest('.me-latex') && m.visual.querySelector('.mq-latex-command-input')) return;
        done();
      }
    }, true);
    box.addEventListener('focusout', finishWhenLeft);
    return m;
  }

  // Wraps the selected letters (or puts an empty place at the caret) in _{…}, ^{…} or \vec{…}.
  function wrapText(field, before, after) {
    const a = field.selectionStart, b = field.selectionEnd, v = field.value;
    const inner = v.slice(a, b);
    field.value = v.slice(0, a) + before + '{' + inner + '}' + (after || '') + v.slice(b);
    const caret = a + before.length + 1 + inner.length + (inner ? 1 + (after || '').length : 0);
    field.focus();
    field.setSelectionRange(caret, caret);
  }

  // The text is finished when the focus leaves it, not when it moves between the text, the formula and their buttons.
  function finishWhenLeft() {
    setTimeout(() => {
      const a = document.activeElement;
      if (!textAt || a === textInput || math.box.contains(a) || textBar.contains(a)) return;
      commitText();
    }, 0);
  }

  function commitText() {
    if (!textAt) return;
    const text = texMode ? mathValue() : textInput.value.trim();
    const at = textAt;
    const old = editing >= 0 ? shapes[editing] : null;
    const wasTex = texMode && !math.box.hidden;
    if (wasTex && document.activeElement && math.box.contains(document.activeElement)) document.activeElement.blur();
    hideFields(wasTex);
    if (old && old.text === text && old.color === at.color && !!old.tex === texMode) { if (wasTex) settle(old); return; }
    let sh = null;
    if (text || old) {
      pushUndo();
      sh = { type: 'text', color: at.color, size: at.size, x: at.x, y: at.y, text: text.slice(0, 300) };
      if (texMode) sh.tex = true;
      if (old && old.rot) sh.rot = old.rot;
      if (old && text) shapes[shapes.indexOf(old)] = sh;
      else if (old) shapes.splice(shapes.indexOf(old), 1);
      else shapes.push(sh);
      scheduleRedraw();
    }
    if (wasTex) {
      if (sh && text && sh.tex) settle(sh);
      else settle(null), math.box.hidden = true;
    }
  }

  function hideFields(keepFormula) {
    textAt = null;
    editing = -1;
    textInput.hidden = true;
    if (textBar) textBar.hidden = true;
    if (math && !keepFormula) { settle(null); math.box.hidden = true; }
  }

  function cancelText() {
    hideFields();
  }

  // Ctrl+E in the drawing: a formula where the pointer was, or in the middle.
  function formulaShortcut() {
    if (textAt) { if (!texMode) toggleTex(); return; }
    if (tool !== 'text') {
      tool = 'text';
      selected = [];
      hover = null;
      rubAt = null;
      updateButtons();
      scheduleRedraw();
    }
    texMode = true;
    const p = lastPoint || { x: W / 2 - 60, y: H / 2 };
    startText(snap({ x: Math.min(Math.max(p.x, 8), W - 120), y: Math.min(Math.max(p.y, 40), H - 20) }));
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

  // One key per tool, the way drawing programs do it; the key shows in the tool's tooltip.
  const TOOL_KEYS = { v: 'move', p: 'pen', l: 'line', a: 'arrow', r: 'rect', o: 'ellipse', t: 'text', e: 'eraser' };
  const keyOf = name => Object.keys(TOOL_KEYS).find(k => TOOL_KEYS[k] === name);

  // The drawing as big as the window lets it be, with the toolbar and the buttons still on screen.
  function fitCanvas() {
    if (!dialog.open) return;
    // offsetHeight: the size in the layout, without the dialog's opening animation (a scale).
    const chrome = dialog.scrollHeight - canvas.offsetHeight;
    // And the room the dialog leaves above and below itself, which is smaller on short windows.
    const maxH = parseFloat(getComputedStyle(dialog).maxHeight);
    const around = maxH > 0 ? Math.max(0, window.innerHeight - maxH) : 48;
    dialog.style.setProperty('--draw-chrome', Math.ceil(chrome + around + 2) + 'px');
  }

  function buildTools() {
    const t = env.t;
    toolsEl.innerHTML = '';
    const tools = group();
    tools.setAttribute('role', 'radiogroup');
    [['move', 'drawMove'], ['pen', 'drawPen'], ['line', 'drawLine'], ['arrow', 'drawArrow'], ['rect', 'drawRect'], ['ellipse', 'drawEllipse'], ['tri', 'drawTri'],
      ['axes', 'drawAxes'], ['comp', 'drawCircuit'], ['text', 'drawText'], ['rub', 'drawRub'], ['eraser', 'drawEraser']].forEach(([name, key]) => {
      const k = keyOf(name);
      const b = iconButton(name, t(key) + (k ? '  (' + k.toUpperCase() + ')' : ''), () => {
        if (textAt) commitText();
        cancelTri();
        tool = name;
        hover = null;
        rubAt = null;
        canvas.style.cursor = '';
        if (name !== 'move') selected = [];
        updateButtons();
        scheduleRedraw();
      }, 'tool');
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
      b.addEventListener('click', () => {
        width = w;
        restyle(sh => {
          if (sh.type === 'text') sh.size = TEXT_SIZES[w];
          else sh.width = w;
        });
        updateButtons();
      });
      widths.appendChild(b);
    });
    const d = iconButton('dash', t('drawDash'), () => {
      dash = !dash;
      restyle(sh => { if (DASHABLE.indexOf(sh.type) >= 0) { if (dash) sh.dash = true; else delete sh.dash; } });
      updateButtons();
    }, 'toggle');
    d.dataset.toggle = 'dash';
    widths.appendChild(d);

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
      selected = [];
      scheduleRedraw();
    });
    c.dataset.action = 'clear';
    // Shown only on short windows, where the help text is hidden to make the drawing bigger.
    const h = iconButton('help', t('help'), () => {
      h.setAttribute('aria-pressed', String(dialog.classList.toggle('show-hint')));
      fitCanvas();
    }, 'draw-help');
    h.setAttribute('aria-pressed', String(dialog.classList.contains('show-hint')));
    actions.append(u, r, c, h);
    buildParts();
    buildTriKinds();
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

  // The kinds of triangle, under the toolbar while the triangle tool is in use.
  function buildTriKinds() {
    const t = env.t;
    const names = t('drawTriKinds');
    triEl.innerHTML = '';
    const list = document.createElement('div');
    list.className = 'draw-group';
    list.setAttribute('role', 'radiogroup');
    list.setAttribute('aria-label', t('drawTri'));
    const icons = { free: 'triFree', right: 'triRight', iso: 'triIso', equi: 'triEqui' };
    TRI_KINDS.forEach((kind, idx) => {
      const label = (Array.isArray(names) && names[idx]) || kind;
      const b = iconButton(icons[kind], label, () => {
        cancelTri();
        triKind = kind;
        updateButtons();
      }, 'tri-kind');
      b.dataset.triKind = kind;
      b.setAttribute('role', 'radio');
      const name = document.createElement('span');
      name.textContent = label.split(/[：:(（]/)[0].trim();
      b.appendChild(name);
      list.appendChild(b);
    });
    triEl.appendChild(list);
  }

  function updateButtons() {
    toolsEl.querySelectorAll('[data-tool]').forEach(b => b.setAttribute('aria-checked', String(b.dataset.tool === tool)));
    toolsEl.querySelectorAll('[data-color]').forEach(b => b.setAttribute('aria-checked', String(b.dataset.color === color)));
    const custom = toolsEl.querySelector('[data-custom]');
    if (custom) custom.setAttribute('aria-checked', String(COLORS.indexOf(color) < 0));
    toolsEl.querySelectorAll('[data-width]').forEach(b => b.setAttribute('aria-checked', String(Number(b.dataset.width) === width)));
    const gb = toolsEl.querySelector('[data-toggle="grid"]');
    if (gb) gb.setAttribute('aria-pressed', String(grid));
    const db = toolsEl.querySelector('[data-toggle="dash"]');
    if (db) db.setAttribute('aria-pressed', String(dash));
    const u = toolsEl.querySelector('[data-action="undo"]');
    const r = toolsEl.querySelector('[data-action="redo"]');
    if (u) u.disabled = !undoStack.length;
    if (r) r.disabled = !redoStack.length;
    partsEl.hidden = tool !== 'comp';
    triEl.hidden = tool !== 'tri';
    triEl.querySelectorAll('[data-tri-kind]').forEach(b => b.setAttribute('aria-checked', String(b.dataset.triKind === triKind)));
    partsEl.querySelectorAll('[data-part]').forEach(b => b.setAttribute('aria-checked', String(b.dataset.part === part)));
    canvas.dataset.tool = tool;
  }

  function undo() {
    if (textAt) cancelText();
    if (!undoStack.length) return;
    selected = [];
    redoStack.push(snapshot());
    shapes = JSON.parse(undoStack.pop());
    updateButtons();
    scheduleRedraw();
  }

  function redo() {
    if (!redoStack.length) return;
    selected = [];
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
    return snapshot() !== startJson || (textAt && (texMode ? math.ta.value.trim() : textInput.value.trim()));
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
    triEl = document.createElement('div');
    triEl.className = 'draw-tri-kinds';
    triEl.hidden = true;
    partsEl.insertAdjacentElement('afterend', triEl);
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

    textBar = document.createElement('div');
    textBar.className = 'draw-text-bar';
    textBar.hidden = true;
    const barButton = (label, key, onClick, mathOnly) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'draw-btn';
      b.innerHTML = label;
      b.title = env.t(key);
      b.setAttribute('aria-label', b.title);
      if (mathOnly) b.dataset.mathOnly = '1';
      // Pressing must not take the focus from the text, or the text would be finished.
      b.addEventListener('pointerdown', e => e.preventDefault());
      b.addEventListener('mousedown', e => e.preventDefault());
      b.addEventListener('click', onClick);
      textBar.appendChild(b);
      return b;
    };
    // Only what the keyboard does not give: _ ^ and / already make subscripts, powers and fractions.
    barButton('<span class="vec">F</span>', 'drawVec', () => insertMath('\\vec'), true);
    barButton('<span class="sqrt">√<span>x</span></span>', 'drawSqrt', () => insertMath('\\sqrt'), true);
    const texBtn = barButton('<span class="tex-label">Σ</span>', 'drawTex', toggleTex);
    texBtn.classList.add('tex-toggle');
    texBtn.dataset.tex = '1';
    math = buildMath();
    textInput.insertAdjacentElement('afterend', textBar);
    textBar.insertAdjacentElement('afterend', math.box);

    textInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); commitText(); }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancelText(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'e') { e.preventDefault(); e.stopPropagation(); toggleTex(); }
    });
    textInput.addEventListener('blur', finishWhenLeft);

    // The toolbar grows a line for the circuit parts or the triangle kinds: the drawing makes room.
    if (window.ResizeObserver) new ResizeObserver(fitCanvas).observe(toolsEl);
    window.addEventListener('resize', fitCanvas);

    dialog.addEventListener('keydown', e => {
      if (e.target === textInput || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (key === 'Escape' && current && current.type === 'tri') { e.preventDefault(); e.stopPropagation(); cancelTri(); }
      else if (mod && key === 'e') { e.preventDefault(); formulaShortcut(); }
      else if (mod && !e.shiftKey && key === 'z') { e.preventDefault(); undo(); }
      else if (mod && (key === 'y' || (e.shiftKey && key === 'z'))) { e.preventDefault(); redo(); }
      else if (selected.length && (key === 'Delete' || key === 'Backspace')) { e.preventDefault(); deleteSelected(); }
      else if (selected.length && key === 'Escape') { e.preventDefault(); e.stopPropagation(); select([]); }
      else if (selected.length && !mod && !e.altKey && key === 'r') { e.preventDefault(); rotateSelected((e.shiftKey ? -1 : 1) * Math.PI / 2); }
      else if (selected.length && /^Arrow/.test(key)) {
        e.preventDefault();
        const step = grid ? GRID : e.shiftKey ? 10 : 1;
        nudge(key === 'ArrowLeft' ? -step : key === 'ArrowRight' ? step : 0, key === 'ArrowUp' ? -step : key === 'ArrowDown' ? step : 0);
      }
      else if (mod && key === 'a' && tool === 'move') { e.preventDefault(); select(shapes.slice()); }
      else if (mod && key === 'c' && selected.length) { if (copySelected()) e.preventDefault(); }
      else if (mod && key === 'x' && selected.length) { if (copySelected()) { e.preventDefault(); deleteSelected(); } }
      else if (mod && key === 'v' && clip) { e.preventDefault(); pasteCount++; pasteShapes(clip, 16 * pasteCount); }
      else if (mod && key === 'd' && selected.length) { e.preventDefault(); const was = clip; if (copySelected()) pasteShapes(clip, 16); clip = was; }
      else if (mod && key === 'Enter') { e.preventDefault(); insertBtn.click(); }
      else if (!mod && !e.altKey && !e.shiftKey && TOOL_KEYS[key] && !(key === 'r' && selected.length)) {
        const b = toolsEl.querySelector('[data-tool="' + TOOL_KEYS[key] + '"]');
        if (b) { e.preventDefault(); b.click(); }
      }
    });

    // Ask before throwing away a changed drawing (Esc, the close button, Cancel).
    dialog.beforeClose = () => !isDirty() || window.confirm(env.t('drawDiscard'));

    insertBtn.addEventListener('click', async () => {
      if (textAt) commitText();
      const spec = { v: 1, grid, shapes };
      await prepare(spec);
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
    selected = [];
    moving = null;
    rotating = null;
    marquee = null;
    predicted = [];
    target = targetImg || null;
    onDone = done;
    startJson = snapshot();
    cancelText();
    buildTools();
    updateButtons();
    insertBtn.textContent = target ? env.t('drawUpdate') : env.t('drawInsert');
    redraw();
    dialog.showModal();
    fitCanvas();
  }

  window.ME_DRAW = { init, open, render: renderSpec, prepare, normalize };
})();
