(function () {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  // The open document is also kept in localStorage, because it can be written while the page closes.
  // All documents and their earlier versions live in IndexedDB (js/db.js).
  const STORAGE_KEY = 'matheditor.document.v1';
  const CURRENT_KEY = 'matheditor.currentDoc';
  const LANG_KEY = 'matheditor.lang';
  const SNAP_EVERY = 5 * 60 * 1000; // a version every 5 minutes while writing
  const SNAP_LIMIT = 60;            // versions kept per document
  const LIBS = {
    html2pdf: 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js',
    jszip: 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js'
  };
  const CARET = '‸';

  const store = {
    get(key) { try { return localStorage.getItem(key); } catch (e) { return null; } },
    set(key, value) { try { localStorage.setItem(key, value); return true; } catch (e) { return false; } },
    remove(key) { try { localStorage.removeItem(key); } catch (e) { /* nothing to do */ } }
  };

  /* Where exported files go. Chrome and Edge let a page keep a folder handle and
     write into it; other browsers can only download. */
  const SETTINGS_KEY = 'matheditor.settings.v1';
  const canPickFolder = window.isSecureContext && typeof window.showDirectoryPicker === 'function';
  const canPickFile = window.isSecureContext && typeof window.showSaveFilePicker === 'function';
  const settings = { useFolder: false, askEachTime: false, plot: true, fit: true, exportFormat: 'tex' };
  try { Object.assign(settings, JSON.parse(store.get(SETTINGS_KEY) || '{}')); } catch (e) { /* keep defaults */ }
  let saveFolder = null; // FileSystemDirectoryHandle, kept in IndexedDB
  const savedThisSession = new Set(); // names already written to the folder, so re-saving does not ask again

  /* ================= i18n ================= */

  let lang = store.get(LANG_KEY);
  if (!window.ME_I18N[lang]) lang = 'en'; // English until the user picks another language in Settings

  function t(key, vars) {
    let s = window.ME_I18N[lang][key];
    if (s == null) s = window.ME_I18N.en[key];
    if (s == null) s = window.ME_I18N.zh[key];
    if (s == null) return key;
    if (vars && typeof s === 'string') s = s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] != null ? vars[k] : ''));
    return s;
  }

  function applyI18n() {
    document.documentElement.lang = t('htmlLang');
    $$('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
    $$('[data-i18n-title]').forEach(el => { el.title = t(el.dataset.i18nTitle); el.setAttribute('aria-label', el.title); });
    $$('[data-i18n-placeholder]').forEach(el => { el.placeholder = t(el.dataset.i18nPlaceholder); });
    titleInput.placeholder = t('titlePlaceholder');
    syncTitle();
    editor.dataset.placeholder = t('editorPlaceholder');
    $('#lang-select').value = lang;
    $$('.char-group-title').forEach(el => { el.textContent = t('groups')[el.dataset.group] || ''; });
    moreButton.textContent = allChars.hidden ? t('more') : t('less');
    buildHelp();
    updateStats();
    if (mathSession) mathSession.note.textContent = t('lossy');
    renderSettings();
  }

  /* ================= elements ================= */

  const editor = $('#editor');
  const titleInput = $('#doc-title');
  const titleBox = titleInput.parentNode;

  // The name in the top bar is as wide as its text (like Google Docs); the browser tab shows it too.
  function syncTitle() {
    const name = titleInput.value.trim();
    titleBox.dataset.value = titleInput.value || titleInput.placeholder || '';
    document.title = (name || titleInput.placeholder || '') + ' – ' + t('appName');
  }
  const toolbar = $('#toolbar');
  const popularChars = $('#popular-chars');
  const allChars = $('#all-chars');
  const commandRow = $('#math-commands');
  const moreButton = $('#btn-more');
  const statusEl = $('#status');
  const statsEl = $('#stats');
  const toastEl = $('#toast');

  const MQ = window.MathQuill.getInterface(2);
  document.execCommand('defaultParagraphSeparator', false, 'div');

  /* ================= small helpers ================= */

  let toastTimer = null;
  function toast(message, isError) {
    toastEl.textContent = message;
    toastEl.classList.toggle('error', !!isError);
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.hidden = true; }, isError ? 5000 : 2600);
  }

  const scriptCache = {};
  function loadScript(url) {
    if (!scriptCache[url]) {
      scriptCache[url] = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = url;
        s.onload = resolve;
        s.onerror = () => { delete scriptCache[url]; reject(new Error(t('libFailed'))); };
        document.head.appendChild(s);
      });
    }
    return scriptCache[url];
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  /* ================= save location ================= */

  const FILE_TYPES = {
    pdf: { description: 'PDF', mime: 'application/pdf', ext: '.pdf' },
    tex: { description: 'LaTeX', mime: 'application/x-tex', ext: '.tex' },
    md: { description: 'Markdown', mime: 'text/markdown', ext: '.md' },
    zip: { description: 'ZIP', mime: 'application/zip', ext: '.zip' }
  };

  // Folder handles cannot be stored in localStorage, so they go to IndexedDB.
  const handleStore = {
    get: key => window.ME_DB.getHandle(key),
    set: (key, value) => window.ME_DB.setHandle(key, value)
  };

  function saveSettings() { store.set(SETTINGS_KEY, JSON.stringify(settings)); }

  function activeFolder() { return settings.useFolder && saveFolder ? saveFolder : null; }

  async function folderPermission(dir) {
    const opts = { mode: 'readwrite' };
    try {
      if ((await dir.queryPermission(opts)) === 'granted') return true;
      return (await dir.requestPermission(opts)) === 'granted';
    } catch (e) {
      return false;
    }
  }

  async function writeFile(fileHandle, blob) {
    const w = await fileHandle.createWritable();
    try {
      await w.write(blob);
      await w.close();
    } catch (err) {
      try { await w.abort(); } catch (e) { /* already closed */ }
      throw err;
    }
  }

  /*
   * Decide where a file goes. Call it first in a click handler: the save window and
   * the permission prompt both need the click that started the save.
   * Resolves to null when the person cancels, otherwise to { write(blob) }, whose
   * promise gives the message to show.
   */
  async function chooseSaveTarget(filename, kind) {
    const type = FILE_TYPES[kind];
    const folder = activeFolder();

    if (settings.askEachTime && canPickFile) {
      const opts = { suggestedName: filename, types: [{ description: type.description, accept: { [type.mime]: [type.ext] } }] };
      if (folder) opts.startIn = folder; else opts.id = 'matheditor-save';
      let fileHandle;
      try {
        fileHandle = await window.showSaveFilePicker(opts);
      } catch (err) {
        if (err && err.name === 'AbortError') return null;
        throw err;
      }
      return { write: blob => writeFile(fileHandle, blob).then(() => t('savedTo', { path: fileHandle.name })) };
    }

    if (folder) {
      if (await folderPermission(folder)) {
        let exists = false;
        try { await folder.getFileHandle(filename); exists = true; } catch (e) { /* not there yet */ }
        if (exists && !savedThisSession.has(filename) &&
            !window.confirm(t('replaceFile', { name: filename, folder: folder.name }))) return null;
        return {
          write: async blob => {
            try {
              const fileHandle = await folder.getFileHandle(filename, { create: true });
              await writeFile(fileHandle, blob);
            } catch (err) {
              throw new Error(t('writeFailed', { folder: folder.name, msg: (err && err.message) || err }));
            }
            savedThisSession.add(filename);
            return t('savedTo', { path: folder.name + '/' + filename });
          }
        };
      }
      return { write: blob => { downloadBlob(blob, filename); return Promise.resolve(t('folderDenied')); } };
    }

    return { write: blob => { downloadBlob(blob, filename); return Promise.resolve(null); } };
  }

  function renderSettings() {
    const select = $('#save-location');
    const current = activeFolder();
    select.innerHTML = '';
    const add = (value, text) => {
      const o = document.createElement('option');
      o.value = value;
      o.textContent = text;
      select.appendChild(o);
    };
    add('downloads', t('downloadsFolder'));
    if (saveFolder) add('folder', saveFolder.name);
    if (canPickFolder) add('choose', t('chooseFolder'));
    select.value = current ? 'folder' : 'downloads';
    select.disabled = !canPickFolder;

    const ask = $('#ask-each-time');
    ask.checked = canPickFile && !!settings.askEachTime;
    $('#ask-row').hidden = !canPickFile;

    let hint;
    if (!canPickFolder && !canPickFile) hint = t('hintUnsupported');
    else if (ask.checked) hint = current ? t('hintAskFolder', { name: current.name }) : t('hintAskLast');
    else if (current) hint = t('hintFolder', { name: current.name });
    else hint = t('hintDownloads');
    $('#save-hint').textContent = hint;

    $('#plot-enabled').checked = settings.plot !== false;
    $('#fit-enabled').checked = settings.fit !== false;
    applyToolSettings();
  }

  function applyToolSettings() {
    $('#btn-graph').hidden = settings.plot === false;
    $('#btn-fit').hidden = settings.fit === false;
  }

  async function loadSaveFolder() {
    if (!canPickFolder) return;
    try { saveFolder = (await handleStore.get('saveFolder')) || null; } catch (e) { saveFolder = null; }
    renderSettings();
  }

  function fileBaseName() {
    const name = titleInput.value.trim().replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '').replace(/\s+/g, ' ').slice(0, 80);
    return name || t('untitled');
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  }

  function inMathEditor(node) {
    const el = node && (node.nodeType === 1 ? node : node.parentElement);
    return !!(el && el.closest('.math-editor'));
  }

  /* ================= formula rendering (MathJax -> SVG image) ================= */

  let mathJaxReady = null;
  function whenMathJaxReady() {
    if (!mathJaxReady) {
      mathJaxReady = new Promise(resolve => {
        const check = () => {
          const mj = window.MathJax;
          if (mj && mj.startup && mj.startup.promise && mj.tex2svgPromise) mj.startup.promise.then(resolve);
          else setTimeout(check, 40);
        };
        check();
      });
    }
    return mathJaxReady;
  }

  const renderCache = new Map();
  function renderLatex(latex) {
    if (renderCache.has(latex)) return renderCache.get(latex);
    const job = whenMathJaxReady().then(async () => {
      const node = await window.MathJax.tex2svgPromise('\\displaystyle ' + latex, { display: false });
      const svg = node.querySelector('svg');
      const box = (svg.getAttribute('viewBox') || '0 0 0 0').split(/[\s,]+/).map(Number);
      const w = box[2] / 1000;
      const h = box[3] / 1000;
      const v = (parseFloat(svg.style.verticalAlign) || 0) / 2; // MathJax ex -> em (1ex = 0.5em)
      svg.removeAttribute('style');
      svg.removeAttribute('role');
      svg.removeAttribute('focusable');
      svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      svg.setAttribute('width', (w * 16).toFixed(2) + 'px');
      svg.setAttribute('height', (h * 16).toFixed(2) + 'px');
      const error = !!svg.querySelector('[data-mml-node="merror"]');
      const xml = new XMLSerializer().serializeToString(svg);
      return { src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml), w, h, v, error };
    });
    renderCache.set(latex, job);
    if (renderCache.size > 600) renderCache.delete(renderCache.keys().next().value);
    return job;
  }

  // Computer Modern has a smaller x-height than the text font, so formulas are scaled up a little.
  const MATH_SCALE = 1.1;

  function applyRender(img, r) {
    img.src = r.src;
    img.style.width = (r.w * MATH_SCALE).toFixed(3) + 'em';
    img.style.height = (r.h * MATH_SCALE).toFixed(3) + 'em';
    img.style.verticalAlign = (r.v * MATH_SCALE).toFixed(3) + 'em';
    img.classList.toggle('math-error', r.error);
  }

  function renderFormulaImg(img) {
    const latex = img.dataset.latex;
    return renderLatex(latex).then(r => {
      if (img.dataset.latex === latex) applyRender(img, r);
    }).catch(err => console.error('MathJax', err));
  }

  function createFormulaImg(latex) {
    const img = document.createElement('img');
    img.className = 'math';
    img.dataset.latex = latex;
    img.alt = latex;
    renderFormulaImg(img);
    return img;
  }

  function refreshFormulas(onlyMissing) {
    const imgs = $$('img.math', editor).filter(img => img.dataset.latex || img.alt);
    imgs.forEach(img => {
      if (!img.dataset.latex) img.dataset.latex = img.alt;
      img.alt = img.dataset.latex;
      if (!onlyMissing || !img.getAttribute('src')) renderFormulaImg(img);
    });
    return Promise.all(imgs.map(img => renderLatex(img.dataset.latex).catch(() => null)));
  }

  /* ================= selection helpers ================= */

  let savedRange = null;
  document.addEventListener('selectionchange', () => {
    const sel = window.getSelection();
    if (!sel.rangeCount) return;
    const r = sel.getRangeAt(0);
    if (editor.contains(r.startContainer) && !inMathEditor(r.startContainer)) savedRange = r.cloneRange();
  });

  function ensureStructure() {
    const html = editor.innerHTML.trim();
    if (!html || html === '<br>') {
      editor.innerHTML = '<div><br></div>';
      return true;
    }
    return false;
  }

  function endOfDocumentRange() {
    ensureStructure();
    const r = document.createRange();
    let last = editor.lastChild;
    if (last && last.nodeType === 1 && last.tagName === 'DIV') {
      const tail = last.lastChild;
      if (tail && tail.nodeType === 1 && tail.tagName === 'BR') r.setStartBefore(tail);
      else { r.selectNodeContents(last); r.collapse(false); }
    } else {
      r.selectNodeContents(editor);
      r.collapse(false);
    }
    return r;
  }

  function getEditorRange() {
    const sel = window.getSelection();
    if (sel.rangeCount) {
      const r = sel.getRangeAt(0);
      if (editor.contains(r.startContainer) && !inMathEditor(r.startContainer)) return r;
    }
    if (savedRange && editor.contains(savedRange.startContainer)) return savedRange;
    return endOfDocumentRange();
  }

  function selectRange(range) {
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  }

  function focusEditorAt(range) {
    editor.focus({ preventScroll: true });
    selectRange(range);
  }

  function placeCaret(node, where) {
    const r = document.createRange();
    if (where === 'before') r.setStartBefore(node);
    else if (where === 'inside') r.setStart(node, 0);
    else r.setStartAfter(node);
    r.collapse(true);
    focusEditorAt(r);
  }

  /* ================= document history (undo / redo) ================= */

  const history = { stack: [], idx: -1, timer: null };

  function nodePath(node) {
    const path = [];
    while (node && node !== editor) {
      const parent = node.parentNode;
      if (!parent) return null;
      path.unshift(Array.prototype.indexOf.call(parent.childNodes, node));
      node = parent;
    }
    return node === editor ? path : null;
  }

  function saveCaret() {
    const sel = window.getSelection();
    if (!sel.rangeCount) return null;
    const r = sel.getRangeAt(0);
    if (!editor.contains(r.startContainer)) return null;
    const path = nodePath(r.startContainer);
    return path ? { path, offset: r.startOffset } : null;
  }

  function restoreCaret(caret) {
    let node = editor;
    if (caret) {
      for (const i of caret.path) {
        node = node && node.childNodes[i];
        if (!node) break;
      }
    }
    if (caret && node) {
      const max = node.nodeType === 3 ? node.length : node.childNodes.length;
      const r = document.createRange();
      r.setStart(node, Math.min(caret.offset, max));
      r.collapse(true);
      focusEditorAt(r);
    } else {
      focusEditorAt(endOfDocumentRange());
    }
  }

  // Formula pictures are filled in asynchronously; leave their src/style out when comparing states.
  function snapshotKey(html) {
    return html.replace(/<img\b[^>]*\bclass="[^"]*\bmath\b[^"]*"[^>]*>/g, tag => tag.replace(/\s(?:src|style)="[^"]*"/g, ''));
  }

  function record() {
    clearTimeout(history.timer);
    if (mathSession) return;
    const html = editor.innerHTML;
    const snap = { html, key: snapshotKey(html), title: titleInput.value, caret: saveCaret() };
    const top = history.stack[history.idx];
    if (top && top.key === snap.key && top.title === snap.title) { top.html = snap.html; top.caret = snap.caret; return; }
    history.stack.splice(history.idx + 1);
    history.stack.push(snap);
    if (history.stack.length > 300) history.stack.shift();
    history.idx = history.stack.length - 1;
  }

  function scheduleRecord() {
    clearTimeout(history.timer);
    history.timer = setTimeout(record, 450);
  }

  function restoreSnapshot(snap) {
    editor.innerHTML = snap.html;
    titleInput.value = snap.title;
    syncTitle();
    refreshFormulas(true);
    restoreCaret(snap.caret);
    contentChanged(false);
  }

  function undo() {
    if (mathSession) closeMathEditor({ caret: false });
    record();
    if (history.idx > 0) { history.idx--; restoreSnapshot(history.stack[history.idx]); }
  }

  function redo() {
    if (mathSession) closeMathEditor({ caret: false });
    record();
    if (history.idx < history.stack.length - 1) { history.idx++; restoreSnapshot(history.stack[history.idx]); }
  }

  /* ================= autosave & status ================= */

  let saveTimer = null;
  let dirty = false;                    // changed since the last save
  let currentDoc = null;                // { id, created }
  let docsOk = true;                    // IndexedDB works (several documents, versions)
  let persistChain = Promise.resolve(); // the last IndexedDB write
  let lastSnap = { docId: null, time: 0, hash: '' };

  function newId() {
    return 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  // A short fingerprint of a version, to see whether anything changed.
  function hashString(s) {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(36) + ':' + s.length.toString(36);
  }

  // Characters of the text, without spaces and line breaks (formulas are not counted).
  function countChars(root) {
    let chars = 0;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: n => (inMathEditor(n) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT)
    });
    while (walker.nextNode()) chars += Array.from(walker.currentNode.nodeValue.replace(/[\s​﻿]/g, '')).length;
    return chars;
  }

  function countStats() {
    const formulas = editor.querySelectorAll('img.math').length + (mathSession && mathSession.ta.value.trim() ? 1 : 0);
    return { formulas, chars: countChars(editor) };
  }

  // The selected part of the document, when there is one: its characters and formulas.
  function selectionStats() {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || sel.isCollapsed) return null;
    const range = sel.getRangeAt(0);
    if (!editor.contains(range.commonAncestorContainer) || inMathEditor(range.commonAncestorContainer)) return null;
    const holder = document.createElement('div');
    holder.appendChild(range.cloneContents());
    $$('.math-editor', holder).forEach(w => w.remove());
    return { chars: countChars(holder), formulas: holder.querySelectorAll('img.math').length };
  }

  function buildRecord() {
    const html = serializeForStorage();
    const preview = window.ME_LATEX.linesToPlainText(window.ME_LATEX.docToLines(editor)).replace(/\s+/g, ' ').trim().slice(0, 160);
    const stats = countStats();
    return {
      id: currentDoc.id,
      created: currentDoc.created,
      updated: Date.now(),
      title: titleInput.value,
      html,
      preview,
      formulas: stats.formulas,
      chars: stats.chars
    };
  }

  function isEmptyRecord(rec) {
    return !String(rec.title || '').trim() && !String(rec.preview || '').trim() && !/<img/i.test(rec.html || '');
  }

  function recordHash(rec) {
    return hashString((rec.title || '') + '\n' + (rec.html || ''));
  }

  // Keeps an earlier version: at most one every `minGap` ms, and only when something changed.
  function maybeSnapshot(rec, minGap) {
    if (!docsOk || isEmptyRecord(rec)) return Promise.resolve();
    const hash = recordHash(rec);
    if (lastSnap.docId === rec.id && (hash === lastSnap.hash || rec.updated - lastSnap.time < minGap)) return Promise.resolve();
    lastSnap = { docId: rec.id, time: rec.updated, hash };
    return window.ME_DB.addSnapshot({
      docId: rec.id, time: rec.updated, title: rec.title, html: rec.html,
      preview: rec.preview, formulas: rec.formulas, chars: rec.chars, hash
    }, SNAP_LIMIT).catch(err => console.warn('Version not kept', err));
  }

  // After opening a document: remember its latest version, and keep the opened state if it is not one yet.
  async function initSnapshots(rec) {
    lastSnap = { docId: rec.id, time: 0, hash: '' };
    if (!docsOk) return;
    try {
      const latest = await window.ME_DB.latestSnapshot(rec.id);
      if (!currentDoc || currentDoc.id !== rec.id) return;
      if (latest) lastSnap = { docId: rec.id, time: latest.time, hash: latest.hash };
      if (rec.html != null) await maybeSnapshot(Object.assign({ formulas: 0, chars: 0, preview: '' }, rec, { updated: rec.updated || Date.now() }), 0);
    } catch (err) {
      console.warn(err);
    }
  }

  function setStatus(text, isError) {
    statusEl.textContent = text;
    statusEl.classList.toggle('error', !!isError);
  }

  function savedNowText() {
    return t('saved', { time: new Date().toLocaleTimeString(t('htmlLang'), { hour: '2-digit', minute: '2-digit' }) });
  }

  function serializeForStorage() {
    const clone = editor.cloneNode(true);
    const wrapper = clone.querySelector('.math-editor');
    if (wrapper) {
      const latex = mathSession ? window.ME_LATEX.trimLatex(mathSession.ta.value) : '';
      if (latex) {
        const img = document.createElement('img');
        img.className = 'math';
        img.dataset.latex = latex;
        img.alt = latex;
        wrapper.replaceWith(img);
      } else wrapper.remove();
    }
    // Formula pictures are re-rendered on load, so only the LaTeX is stored.
    $$('img.math', clone).forEach(img => { img.removeAttribute('src'); img.removeAttribute('style'); });
    return clone.innerHTML;
  }

  // Saves the open document if it changed. Resolves when IndexedDB has it.
  function saveNow(force) {
    clearTimeout(saveTimer);
    if ((!dirty && !force) || !currentDoc) return persistChain;
    dirty = false;
    const rec = buildRecord();
    const okLocal = store.set(STORAGE_KEY, JSON.stringify(rec));
    if (!okLocal) store.remove(STORAGE_KEY); // never leave an older copy that would win on the next visit
    store.set(CURRENT_KEY, rec.id);
    if (okLocal) setStatus(savedNowText(), false);
    persistChain = persistChain.then(async () => {
      if (!docsOk) {
        if (!okLocal) setStatus(t('saveFailed'), true);
        return;
      }
      try {
        await window.ME_DB.putDoc(rec);
        if (!okLocal) setStatus(savedNowText(), false);
        await maybeSnapshot(rec, SNAP_EVERY);
      } catch (err) {
        console.warn('Saving failed', err);
        if (!okLocal) setStatus(t('saveFailed'), true);
      }
    });
    return persistChain;
  }

  function scheduleSave() {
    dirty = true;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 700);
  }

  function updateStats() {
    const all = countStats();
    const sel = selectionStats();
    statsEl.textContent = sel
      ? t('statsSelected', { chars: all.chars, formulas: all.formulas, selChars: sel.chars, selFormulas: sel.formulas })
      : t('statsBar', all);
  }

  // Selecting text shows how long that part is (one answer of several, for example).
  let selStatsTimer = 0;
  document.addEventListener('selectionchange', () => {
    clearTimeout(selStatsTimer);
    selStatsTimer = setTimeout(updateStats, 120);
  });

  function updateEmptyState() {
    const empty = !editor.textContent.trim() && !editor.querySelector('img, .math-editor');
    editor.classList.toggle('is-empty', empty);
  }

  function contentChanged(recordHistory = true) {
    updateEmptyState();
    updateStats();
    scheduleSave();
    if (recordHistory) scheduleRecord();
  }

  /* ================= equation editor ================= */

  let mathSession = null;

  const ALIASES = {
    leq: 'le', geq: 'ge', neq: 'ne', to: 'rightarrow', gets: 'leftarrow', dfrac: 'frac', tfrac: 'frac',
    lbrace: '{', rbrace: '}', lvert: '|', rvert: '|', vert: '|', implies: 'Rightarrow', iff: 'Leftrightarrow',
    land: 'wedge', lor: 'vee', lnot: 'neg', emptyset: 'varnothing', empty: 'varnothing', O: 'varnothing',
    nthroot: 'sqrt', mid: '|', ast: '*', colon: ':', lt: '<', gt: '>', ge: 'ge', le: 'le', ne: 'ne',
    epsilon: 'epsilon', dots: 'ldots', cdots: 'cdots', bigcup: 'cup', bigcap: 'cap'
  };
  const IGNORED = new Set(['left', 'right', 'displaystyle', 'textstyle', ',', ' ', ';', ':', '!', 'quad', 'qquad', 'big', 'Big', 'bigg', 'Bigg', 'limits', 'nolimits', 'mathrm', 'operatorname']);

  function latexTokens(s) {
    const counts = new Map();
    const re = /\\([a-zA-Z]+|.)|([A-Za-z0-9])/g;
    let m;
    while ((m = re.exec(s))) {
      let key;
      if (m[1] !== undefined) {
        if (IGNORED.has(m[1])) continue;
        key = '\\' + (ALIASES[m[1]] || m[1]);
      } else key = m[2];
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return counts;
  }

  // True when MathQuill could not represent everything that was typed in the LaTeX box.
  function isLossy(source, visual) {
    const a = latexTokens(source);
    const b = latexTokens(visual);
    for (const [key, n] of a) if ((b.get(key) || 0) < n) return true;
    return false;
  }

  function autosize(ta) {
    ta.style.height = 'auto';
    ta.style.height = (ta.scrollHeight + ta.offsetHeight - ta.clientHeight) + 'px';
  }

  function updatePreview(s) {
    const latex = s.ta.value.trim();
    renderLatex(latex).then(r => {
      if (mathSession !== s || s.ta.value.trim() !== latex) return;
      let img = s.preview.querySelector('img');
      if (!img) { img = document.createElement('img'); img.className = 'math'; s.preview.appendChild(img); }
      applyRender(img, r);
    });
  }

  function checkLossy(s) {
    const source = s.ta.value;
    const lossy = !!source.trim() && isLossy(source, s.mq.latex());
    s.lossy = lossy;
    s.visual.hidden = lossy;
    s.preview.hidden = !lossy;
    s.note.hidden = !lossy;
    if (lossy) updatePreview(s);
  }

  // Rewrites standard LaTeX into the spellings MathQuill's parser understands.
  function toMathQuill(latex) {
    return latex
      .replace(/\\mathbb\s*\{\s*([NZQRCPH])\s*\}/g, '\\$1')
      .replace(/\\mathbb\s*([NZQRCPH])(?![a-zA-Z])/g, '\\$1')
      .replace(/\\not\s*\\subset(?![a-zA-Z])/g, '\\notsubset')
      .replace(/\\not\s*\\supset(?![a-zA-Z])/g, '\\notsupset')
      .replace(/\\not\s*\\in(?![a-zA-Z])/g, '\\notin');
  }

  // Checks once per snippet whether the visual editor can show it faithfully.
  let scratchField = null;
  const supportCache = new Map();
  function mathQuillSupports(tex) {
    if (supportCache.has(tex)) return supportCache.get(tex);
    if (!scratchField) {
      const el = document.createElement('span');
      el.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden';
      document.body.appendChild(el);
      scratchField = MQ.MathField(el);
    }
    scratchField.latex(toMathQuill(tex));
    const ok = !isLossy(tex, scratchField.latex());
    supportCache.set(tex, ok);
    return ok;
  }

  // The visual editor's LaTeX, with no-break spaces written as "\ " (as digabi does).
  function visualLatex(s) {
    return s.mq.latex().replace(/\u00a0/g, '\\ ');
  }

  function setVisualLatex(s, latex) {
    s.syncing = true;
    s.mq.latex(toMathQuill(latex));
    s.syncing = false;
  }

  function setSessionLatex(s, latex) {
    s.ta.value = latex;
    setVisualLatex(s, latex);
    autosize(s.ta);
    checkLossy(s);
  }

  function pushFormulaHistory(s) {
    const value = s.ta.value;
    if (s.hist[s.histIdx] === value) return;
    const now = Date.now();
    if (now - s.histTime < 500 && s.histIdx > 0 && s.histIdx === s.hist.length - 1) {
      s.hist[s.histIdx] = value;
    } else {
      s.hist.splice(s.histIdx + 1);
      s.hist.push(value);
      s.histIdx = s.hist.length - 1;
    }
    s.histTime = now;
  }

  function formulaUndo(s, dir) {
    const idx = s.histIdx + dir;
    if (idx < 0 || idx >= s.hist.length) return;
    s.histIdx = idx;
    setSessionLatex(s, s.hist[idx]);
    focusSession(s);
  }

  function focusSession(s) {
    if (s.lossy || s.lastFocus === 'ta') {
      s.ta.focus();
    } else {
      s.mq.focus();
    }
  }

  function openMathEditor(latex = '', target = null) {
    if (mathSession) closeMathEditor({ caret: target ? false : 'after' });
    record();

    const wrapper = document.createElement('span');
    wrapper.className = 'math-editor';
    wrapper.contentEditable = 'false';
    wrapper.innerHTML =
      '<span class="me-visual"></span>' +
      '<span class="me-preview" hidden></span>' +
      '<span class="me-note" hidden></span>' +
      '<textarea class="me-latex" rows="1" aria-label="LaTeX" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off"></textarea>' +
      '<span class="me-tag" aria-hidden="true">LaTeX</span>';

    if (target && target.parentNode) {
      target.replaceWith(wrapper);
    } else {
      const range = getEditorRange();
      if (!range.collapsed) range.deleteContents();
      if (range.startContainer === editor && !editor.querySelector('div')) ensureStructure();
      range.insertNode(wrapper);
    }

    const s = {
      wrapper,
      visual: $('.me-visual', wrapper),
      preview: $('.me-preview', wrapper),
      note: $('.me-note', wrapper),
      ta: $('.me-latex', wrapper),
      lossy: false,
      syncing: false,
      lastFocus: 'mq',
      hist: [latex],
      histIdx: 0,
      histTime: 0
    };
    s.note.textContent = t('lossy');
    s.ta.placeholder = t('latexPlaceholder');

    // Same as digabi/rich-text-editor: MathQuill's default options, only edit (and enter) handlers.
    // So + - = stay inside a power until → is pressed, "pi" is not turned into π, and the arrow
    // keys never leave the formula (Esc, Tab or a click outside closes it).
    s.mq = MQ.MathField(s.visual, {
      handlers: {
        edit: () => {
          if (s.syncing) return;
          s.ta.value = visualLatex(s);
          autosize(s.ta);
          pushFormulaHistory(s);
          scheduleSave();
          updateStats();
        }
      }
    });

    s.ta.addEventListener('input', () => {
      setVisualLatex(s, s.ta.value);
      autosize(s.ta);
      checkLossy(s);
      pushFormulaHistory(s);
      scheduleSave();
      updateStats();
    });
    s.ta.addEventListener('focus', () => { s.lastFocus = 'ta'; });
    s.visual.addEventListener('focusin', () => { s.lastFocus = 'mq'; });
    s.preview.addEventListener('mousedown', e => { e.preventDefault(); s.ta.focus(); });

    wrapper.addEventListener('keydown', e => onMathKeydown(e, s), true);

    mathSession = s;
    setSessionLatex(s, latex);
    if (s.lossy) s.lastFocus = 'ta';
    updateToolbarMode();
    updateEmptyState();
    focusSession(s);
    if (!s.lossy) s.mq.moveToRightEnd();
    wrapper.scrollIntoView({ block: 'nearest' });
    return s;
  }

  function onMathKeydown(e, s) {
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const handled = () => { e.preventDefault(); e.stopPropagation(); };

    if (e.key === 'Escape') { handled(); closeMathEditor({ caret: 'after' }); return; }
    // As in digabi: Shift+Tab in the visual editor closes the formula before it, Tab in the LaTeX box after it.
    if (e.key === 'Tab' && !mod) {
      if (e.shiftKey && !e.target.closest('.me-latex')) { handled(); closeMathEditor({ caret: 'before' }); return; }
      if (!e.shiftKey && e.target.closest('.me-latex')) { handled(); closeMathEditor({ caret: 'after' }); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey && !mod && !e.isComposing) {
      // As in digabi: Enter is a line break in the LaTeX box, and in the visual editor it first finishes
      // a half-typed \command (\intsub becomes \bigg/…); only then does it start a new formula.
      if (e.target.closest('.me-latex') || s.visual.querySelector('.mq-latex-command-input')) return;
      handled(); newFormulaOnNextLine(); return;
    }
    if (mod && key === 'e') { handled(); closeMathEditor({ caret: 'after' }); return; }
    if (mod && !e.shiftKey && key === 'z') { handled(); formulaUndo(s, -1); return; }
    if (mod && (key === 'y' || (e.shiftKey && key === 'z'))) { handled(); formulaUndo(s, 1); return; }
  }

  function closeMathEditor({ caret = 'after' } = {}) {
    const s = mathSession;
    if (!s) return null;
    mathSession = null;
    const latex = window.ME_LATEX.trimLatex(s.ta.value);
    let node;
    if (latex) {
      node = createFormulaImg(latex);
    } else {
      node = document.createTextNode('');
    }
    if (s.wrapper.parentNode) s.wrapper.replaceWith(node);
    updateToolbarMode();
    if (caret && node.parentNode) placeCaret(node, latex ? caret : 'inside');
    if (!latex && node.parentNode) {
      // Keep empty lines visible after removing an empty formula.
      const block = node.parentNode;
      if (block !== editor && block.tagName === 'DIV' && !block.textContent && !block.querySelector('img, br')) {
        block.appendChild(document.createElement('br'));
      }
    }
    contentChanged(false);
    record();
    return latex ? node : null;
  }

  function newFormulaOnNextLine() {
    const img = closeMathEditor({ caret: 'after' });
    document.execCommand('insertParagraph');
    if (img) openMathEditor('');
    else contentChanged();
  }

  function openMathEditorAtCaret() {
    if (mathSession) { closeMathEditor({ caret: 'after' }); return; }
    const range = getEditorRange();
    focusEditorAt(range);
    openMathEditor('');
  }

  // Close the formula when clicking anywhere outside it (except the toolbar and dialogs).
  document.addEventListener('mousedown', e => {
    if (!mathSession) return;
    if (mathSession.wrapper.contains(e.target)) return;
    if (e.target.closest('.toolbar-dock, dialog, .toast')) return;
    closeMathEditor({ caret: false });
  }, true);

  /* ================= toolbar ================= */

  function insertTextAtCaret(text) {
    const range = getEditorRange();
    focusEditorAt(range);
    document.execCommand('insertText', false, text);
    contentChanged();
  }

  function insertIntoTextarea(s, tex) {
    const ta = s.ta;
    let start = ta.selectionStart;
    let end = ta.selectionEnd;
    if (s.lastFocus !== 'ta' && !s.lossy) { start = end = ta.value.length; }
    let text = tex;
    let caretAt = text.indexOf(CARET);
    if (caretAt >= 0) text = text.replace(CARET, '');
    else caretAt = text.length;
    if (/\\[a-zA-Z]+$/.test(text)) {
      text += ' ';
      if (caretAt === text.length - 1) caretAt++;
    }
    ta.focus();
    ta.setRangeText(text, start, end, 'end');
    ta.setSelectionRange(start + caretAt, start + caretAt);
    s.lastFocus = 'ta';
    ta.dispatchEvent(new Event('input'));
  }

  // Like digabi: the visual editor gets mq[fn](arg); the LaTeX box gets the plain text.
  function insertIntoMath(item) {
    if (!mathSession) {
      // No formula open: start one at the caret and put the command in it.
      focusEditorAt(getEditorRange());
      openMathEditor('');
    }
    const s = mathSession;
    const { fn, arg, text } = item;
    if (s.lossy || s.lastFocus === 'ta' || (fn === 'write' && !mathQuillSupports(arg))) {
      insertIntoTextarea(s, text);
      return;
    }
    const before = s.mq.latex();
    try {
      s.mq[fn](fn === 'write' ? toMathQuill(arg) : arg);
    } catch (err) {
      console.warn('MathQuill could not insert', arg, err);
    }
    if (s.mq.latex() === before) {
      insertIntoTextarea(s, text);
      return;
    }
    s.mq.focus();
  }

  function onSymbol(sym) {
    if (mathSession) insertIntoMath({ fn: sym.cmd ? 'cmd' : 'write', arg: sym.tex, text: sym.tex });
    else insertTextAtCaret(sym.c);
  }

  function symbolButton(sym) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'sym';
    b.textContent = sym.c;
    b.title = sym.tex;
    b.addEventListener('click', () => onSymbol(sym));
    return b;
  }

  function buildToolbar() {
    popularChars.innerHTML = '';
    allChars.innerHTML = '';
    window.ME_SYMBOL_GROUPS.forEach(group => {
      // A thin divider between the groups in the short list.
      if (popularChars.childElementCount && group.chars.some(sym => sym.pop)) {
        const sep = document.createElement('span');
        sep.className = 'tb-sep';
        sep.setAttribute('aria-hidden', 'true');
        popularChars.appendChild(sep);
      }
      const section = document.createElement('section');
      section.className = 'char-group';
      const h = document.createElement('h3');
      h.className = 'char-group-title';
      h.dataset.group = group.id;
      section.appendChild(h);
      const list = document.createElement('div');
      list.className = 'chars';
      group.chars.forEach(sym => {
        list.appendChild(symbolButton(sym));
        if (sym.pop) popularChars.appendChild(symbolButton(sym));
      });
      section.appendChild(list);
      allChars.appendChild(section);
    });

    commandRow.innerHTML = '';
    window.ME_COMMANDS.forEach(cmd => {
      const text = cmd.label || cmd.action;
      const face = cmd.label ? cmd.label.replace(/X/g, '\\square') : cmd.action;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cmd';
      b.title = text;
      b.textContent = text;
      b.addEventListener('click', () => insertIntoMath({ fn: cmd.fn || 'cmd', arg: cmd.action, text }));
      commandRow.appendChild(b);
      whenMathJaxReady()
        .then(() => window.MathJax.tex2svgPromise(face, { display: false }))
        .then(node => {
          const svg = node.querySelector('svg');
          if (!svg) return;
          b.textContent = '';
          b.appendChild(svg);
          b.classList.add('rendered');
        })
        .catch(() => {});
    });
  }

  // Keep focus (and the caret) where it is when pressing toolbar buttons.
  toolbar.parentNode.addEventListener('mousedown', e => {
    if (e.target.closest('button') || !e.target.closest('#toolbar')) e.preventDefault();
  });

  moreButton.addEventListener('click', () => {
    allChars.hidden = !allChars.hidden;
    moreButton.setAttribute('aria-expanded', String(!allChars.hidden));
    moreButton.textContent = allChars.hidden ? t('more') : t('less');
  });

  $('#btn-insert-math').addEventListener('click', openMathEditorAtCaret);

  function updateToolbarMode() {
    document.body.classList.toggle('math-mode', !!mathSession);
  }

  /* ================= editor events ================= */

  editor.addEventListener('keydown', e => {
    if (inMathEditor(e.target)) return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (mod && key === 'e') { e.preventDefault(); openMathEditorAtCaret(); return; }
    if (mod && !e.shiftKey && key === 'z') { e.preventDefault(); undo(); return; }
    if (mod && (key === 'y' || (e.shiftKey && key === 'z'))) { e.preventDefault(); redo(); return; }
  });

  editor.addEventListener('input', e => {
    if (inMathEditor(e.target)) return;
    if (ensureStructure()) placeCaret(editor.firstChild, 'inside');
    contentChanged();
  });

  editor.addEventListener('click', e => {
    if (swallowClick) { e.preventDefault(); return; }
    const figure = e.target.closest && e.target.closest('img.plot, img.drawing, img.fit');
    if (figure && editor.contains(figure)) {
      e.preventDefault();
      if (figure.classList.contains('plot')) openPlot(figure);
      else if (figure.classList.contains('fit')) openFit(figure);
      else openDrawing(figure);
      return;
    }
    const img = e.target.closest && e.target.closest('img.math');
    if (!img || !editor.contains(img) || inMathEditor(img)) return;
    e.preventDefault();
    openMathEditor(img.dataset.latex || img.alt || '', img);
  });

  /* ================= graphs & drawings ================= */

  function readSpec(img, kind) {
    try { return JSON.parse(img.dataset[kind] || 'null'); } catch (e) { return null; }
  }

  // userWidth: a size chosen with the resize handle (it then stays when the figure is changed).
  function figureHtml(kind, spec, src, width, userWidth) {
    const own = Number.isInteger(userWidth) && userWidth >= 20 && userWidth <= 4000;
    return '<img class="pasted ' + kind + '" src="' + escapeHtml(src) + '" width="' + Math.round(own ? userWidth : width) + '" alt=""' +
      (own ? ' data-resized="1"' : '') + ' data-' + kind + '="' + escapeHtml(JSON.stringify(spec)) + '">';
  }

  // Puts a finished graph or drawing into the document: replaces `target`, or inserts at `range`.
  function placeFigure(kind, spec, src, width, target, range) {
    if (target && editor.contains(target)) {
      record();
      target.src = src;
      // A picture the user made bigger or smaller keeps that size.
      if (!target.dataset.resized) target.setAttribute('width', String(Math.round(width)));
      target.dataset[kind] = JSON.stringify(spec);
      contentChanged();
      record();
      return;
    }
    if (range && editor.contains(range.startContainer)) savedRange = range;
    record();
    insertHtmlAtCaret(figureHtml(kind, spec, src, width));
  }

  // Where a new figure goes: the caret, taken before a dialog moves the focus away.
  function figureRange() {
    if (mathSession) closeMathEditor({ caret: 'after' });
    return getEditorRange().cloneRange();
  }

  function openPlot(target) {
    if (settings.plot === false) { toast(t('plotDisabled')); return; }
    const range = target ? null : figureRange();
    window.ME_PLOT.open(target ? readSpec(target, 'plot') : null, target,
      (spec, src, width, tgt) => placeFigure('plot', spec, src, width, tgt, range));
  }

  function openDrawing(target) {
    const range = target ? null : figureRange();
    window.ME_DRAW.open(target ? readSpec(target, 'drawing') : null, target,
      (spec, src, width, tgt) => placeFigure('drawing', spec, src, width, tgt, range));
  }

  function openFit(target) {
    if (settings.fit === false) { toast(t('fitDisabled')); return; }
    const range = target ? null : figureRange();
    window.ME_FIT.open(target ? readSpec(target, 'fit') : null, target,
      (spec, src, width, tgt) => placeFigure('fit', spec, src, width, tgt, range));
  }

  $('#btn-graph').addEventListener('click', () => openPlot(null));
  $('#btn-fit').addEventListener('click', () => openFit(null));
  $('#btn-draw').addEventListener('click', () => openDrawing(null));

  /* ================= resizing pictures ================= */

  /*
   * Pictures (screenshots, graphs, drawings, data charts) get a handle at the bottom right corner;
   * dragging it changes the width, the height follows. The browser's own handles (Firefox) are turned
   * off: they wrote the size into a style the rest of the editor did not know, and they took the click
   * that opens a graph or drawing for editing.
   */
  const MIN_PICTURE = 60;
  let resizeTarget = null;
  let resizeDrag = null;
  let resizeHideTimer = 0;
  let swallowClick = false;
  const resizer = document.createElement('div');
  resizer.className = 'img-resizer';
  resizer.hidden = true;
  resizer.setAttribute('aria-hidden', 'true');
  document.body.appendChild(resizer);

  function disableNativeResizing() {
    try {
      document.execCommand('enableObjectResizing', false, 'false');
      document.execCommand('enableInlineTableEditing', false, 'false');
    } catch (e) { /* not supported: nothing to turn off */ }
  }
  editor.addEventListener('focus', disableNativeResizing);
  disableNativeResizing();

  // A size set by the browser's handles (style="width: …; height: …") becomes the width attribute.
  function adoptStyleSize(img) {
    if (!img.style.width && !img.style.height) return false;
    const rect = img.getBoundingClientRect();
    const w = parseFloat(img.style.width) || rect.width;
    img.style.removeProperty('width');
    img.style.removeProperty('height');
    if (!img.getAttribute('style')) img.removeAttribute('style');
    img.removeAttribute('height');
    if (w > 0) {
      img.setAttribute('width', String(Math.max(MIN_PICTURE, Math.round(w))));
      img.dataset.resized = '1';
    }
    return true;
  }

  function fixPictureSizes() {
    let changed = false;
    $$('img.pasted', editor).forEach(img => {
      if (adoptStyleSize(img)) changed = true;
      // A height left by the browser's handles would stretch the picture when it is exported.
      if (img.hasAttribute('height')) { img.removeAttribute('height'); changed = true; }
    });
    return changed;
  }

  new MutationObserver(list => {
    if (resizeDrag) return;
    let changed = false;
    list.forEach(m => { if (m.target.matches && m.target.matches('img.pasted') && adoptStyleSize(m.target)) changed = true; });
    if (changed) contentChanged();
  }).observe(editor, { attributes: true, attributeFilter: ['style'], subtree: true });

  function placeResizer() {
    if (!resizeTarget || !editor.contains(resizeTarget)) { resizer.hidden = true; resizeTarget = null; return; }
    const r = resizeTarget.getBoundingClientRect();
    if (r.width < 24 || r.bottom < 0 || r.top > window.innerHeight) { resizer.hidden = true; return; }
    resizer.style.left = (r.right + window.scrollX - 9) + 'px';
    resizer.style.top = (r.bottom + window.scrollY - 9) + 'px';
    resizer.hidden = false;
  }

  function showResizer(img) {
    clearTimeout(resizeHideTimer);
    if (mathSession && inMathEditor(img)) return;
    resizeTarget = img;
    resizer.title = t('resizeHint');
    placeResizer();
  }

  function hideResizerSoon() {
    if (resizeDrag) return;
    clearTimeout(resizeHideTimer);
    resizeHideTimer = setTimeout(() => { resizer.hidden = true; resizeTarget = null; }, 350);
  }

  editor.addEventListener('pointerover', e => {
    const img = e.target.closest && e.target.closest('img.pasted');
    if (img && e.pointerType !== 'touch') showResizer(img);
  });
  editor.addEventListener('pointerout', e => {
    if (e.target.closest && e.target.closest('img.pasted')) hideResizerSoon();
  });
  resizer.addEventListener('pointerenter', () => clearTimeout(resizeHideTimer));
  resizer.addEventListener('pointerleave', hideResizerSoon);
  window.addEventListener('scroll', () => { if (!resizer.hidden) placeResizer(); }, { passive: true });
  window.addEventListener('resize', () => { if (!resizer.hidden) placeResizer(); });

  resizer.addEventListener('pointerdown', e => {
    if (!resizeTarget || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    if (mathSession) closeMathEditor({ caret: false });
    record();
    try { resizer.setPointerCapture(e.pointerId); } catch (err) { /* the drag still works while over the handle */ }
    resizeDrag = { x: e.clientX, w: resizeTarget.getBoundingClientRect().width, moved: false };
    resizer.classList.add('dragging');
    document.body.classList.add('resizing-picture');
  });
  resizer.addEventListener('pointermove', e => {
    if (!resizeDrag || !resizeTarget) return;
    const max = editor.clientWidth || 2000;
    const w = Math.round(Math.max(MIN_PICTURE, Math.min(max, resizeDrag.w + e.clientX - resizeDrag.x)));
    if (Math.abs(e.clientX - resizeDrag.x) > 2) resizeDrag.moved = true;
    resizeTarget.setAttribute('width', String(w));
    placeResizer();
  });
  function endResize() {
    if (!resizeDrag) return;
    const moved = resizeDrag.moved;
    resizeDrag = null;
    resizer.classList.remove('dragging');
    document.body.classList.remove('resizing-picture');
    if (moved && resizeTarget) {
      resizeTarget.dataset.resized = '1';
      swallowClick = true;
      setTimeout(() => { swallowClick = false; }, 0);
      contentChanged(false);
      record();
    }
  }
  resizer.addEventListener('pointerup', endResize);
  resizer.addEventListener('pointercancel', endResize);
  resizer.addEventListener('lostpointercapture', endResize);
  // Double-click the handle: back to the size the picture was made with.
  resizer.addEventListener('dblclick', e => {
    e.preventDefault();
    if (!resizeTarget) return;
    record();
    delete resizeTarget.dataset.resized;
    const kind = ['plot', 'fit', 'drawing'].find(k => resizeTarget.classList.contains(k));
    let w = Math.round(resizeTarget.naturalWidth / 2);
    if (kind === 'plot') w = window.ME_PLOT.DISPLAY_WIDTH;
    else if (kind === 'fit') w = window.ME_FIT.DISPLAY_WIDTH;
    else if (kind === 'drawing') w = Math.round(resizeTarget.naturalWidth / 2 * 0.82);
    else resizeTarget.removeAttribute('width');
    if (kind) resizeTarget.setAttribute('width', String(w));
    contentChanged(false);
    record();
    placeResizer();
  });

  // Copy & cut: plain text gets $…$ around formulas so it can be pasted elsewhere.
  function onCopy(e, cut) {
    if (inMathEditor(e.target)) return;
    const sel = window.getSelection();
    if (!sel.rangeCount || sel.isCollapsed) return;
    const range = sel.getRangeAt(0);
    if (!editor.contains(range.commonAncestorContainer)) return;
    const holder = document.createElement('div');
    holder.appendChild(range.cloneContents());
    $$('.math-editor', holder).forEach(w => w.remove());
    e.clipboardData.setData('text/plain', window.ME_LATEX.linesToPlainText(window.ME_LATEX.docToLines(holder)));
    e.clipboardData.setData('text/html', holder.innerHTML);
    e.preventDefault();
    if (cut) { document.execCommand('delete'); contentChanged(); }
  }
  editor.addEventListener('copy', e => onCopy(e, false));
  editor.addEventListener('cut', e => onCopy(e, true));

  function tokensToHtml(tokens) {
    return tokens.map(tok => {
      if (tok.type === 'math') {
        const l = escapeHtml(tok.latex);
        return '<img class="math" data-latex="' + l + '" alt="' + l + '">';
      }
      if (tok.type === 'image') {
        const kind = tok.plot ? 'plot' : tok.drawing ? 'drawing' : tok.fit ? 'fit' : '';
        const width = /^\d{1,4}$/.test(tok.width || '') ? ' width="' + tok.width + '"' : '';
        return '<img class="pasted' + (kind ? ' ' + kind : '') + '" src="' + escapeHtml(tok.src) + '"' + width + ' alt=""' +
          (kind ? ' data-' + kind + '="' + escapeHtml(tok[kind]) + '"' : '') + '>';
      }
      let html = escapeHtml(tok.text);
      if (tok.u) html = '<u>' + html + '</u>';
      if (tok.i) html = '<i>' + html + '</i>';
      if (tok.b) html = '<b>' + html + '</b>';
      return html;
    }).join('');
  }

  // Returns one HTML string per line.
  function plainTextToHtmlLines(text) {
    return text.replace(/\r\n?/g, '\n').split('\n').map(line =>
      window.ME_LATEX.splitTextAndMath(line).map(part =>
        part.type === 'math'
          ? tokensToHtml([part])
          : escapeHtml(part.text).replace(/\t/g, '    ')
      ).join('')
    );
  }

  function sanitizedHtmlLines(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const lines = window.ME_LATEX.docToLines(doc.body);
    return lines.map(line => tokensToHtml(line.filter(tok => tok.type !== 'image' || /^data:image\//.test(tok.src))));
  }

  // Inserts each line at the caret and splits paragraphs between them, so lines stay as <div>s.
  function insertHtmlAtCaret(htmlLines) {
    if (!Array.isArray(htmlLines)) htmlLines = [htmlLines];
    const range = getEditorRange();
    focusEditorAt(range);
    htmlLines.forEach((html, i) => {
      if (i > 0) document.execCommand('insertParagraph');
      if (html) document.execCommand('insertHTML', false, html);
    });
    refreshFormulas(true);
    contentChanged();
  }

  editor.addEventListener('paste', e => {
    if (inMathEditor(e.target)) return;
    const data = e.clipboardData;
    if (!data) return;
    const files = Array.from(data.files || []).filter(f => /^image\//.test(f.type));
    if (files.length) {
      e.preventDefault();
      files.forEach(insertImageFile);
      return;
    }
    const html = data.getData('text/html');
    if (html && /data-(?:latex|plot|drawing|fit)=/.test(html)) {
      e.preventDefault();
      insertHtmlAtCaret(sanitizedHtmlLines(html));
      return;
    }
    const text = data.getData('text/plain');
    if (text) {
      e.preventDefault();
      insertHtmlAtCaret(plainTextToHtmlLines(text));
    }
  });

  editor.addEventListener('dragover', e => {
    if (e.dataTransfer && Array.from(e.dataTransfer.types || []).indexOf('Files') >= 0) e.preventDefault();
  });
  editor.addEventListener('drop', e => {
    const files = Array.from((e.dataTransfer && e.dataTransfer.files) || []).filter(f => /^image\//.test(f.type));
    if (!files.length) return;
    e.preventDefault();
    let range = null;
    if (document.caretRangeFromPoint) range = document.caretRangeFromPoint(e.clientX, e.clientY);
    else if (document.caretPositionFromPoint) {
      const pos = document.caretPositionFromPoint(e.clientX, e.clientY);
      if (pos) { range = document.createRange(); range.setStart(pos.offsetNode, pos.offset); }
    }
    if (range && editor.contains(range.startContainer)) savedRange = range;
    files.forEach(insertImageFile);
  });

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  }

  async function insertImageFile(file) {
    const dataUrl = await new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result);
      fr.onerror = reject;
      fr.readAsDataURL(file);
    });
    let src = dataUrl;
    try {
      const img = await loadImage(dataUrl);
      const MAX = 1400;
      const keep = /^image\/(png|jpeg)$/.test(file.type) && img.naturalWidth <= MAX;
      if (!keep) {
        const scale = Math.min(1, MAX / img.naturalWidth);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.naturalWidth * scale);
        canvas.height = Math.round(img.naturalHeight * scale);
        const ctx = canvas.getContext('2d');
        if (file.type === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        src = file.type === 'image/jpeg' ? canvas.toDataURL('image/jpeg', 0.9) : canvas.toDataURL('image/png');
      }
    } catch (err) {
      console.warn('Image could not be processed', err);
    }
    insertHtmlAtCaret('<img class="pasted" src="' + src + '" alt="">');
  }

  titleInput.addEventListener('input', () => { syncTitle(); contentChanged(); });
  // Clicking the name selects it all, ready to be renamed.
  titleInput.addEventListener('focus', () => setTimeout(() => { if (document.activeElement === titleInput) titleInput.select(); }, 0));
  titleInput.addEventListener('keydown', e => {
    // Enter or Esc: back to where the caret was in the document.
    if (e.key === 'Enter' || e.key === 'Escape') {
      e.preventDefault();
      ensureStructure();
      focusEditorAt(getEditorRange());
    }
  });

  // A click on the page margins or below the text puts the caret at the end, as on a sheet of paper.
  $('.paper').addEventListener('mousedown', e => {
    if (e.target !== e.currentTarget || e.button !== 0) return;
    e.preventDefault();
    focusEditorAt(endOfDocumentRange());
  });

  document.addEventListener('keydown', e => {
    const mod = e.ctrlKey || e.metaKey;
    if (!mod) return;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    // Inside a dialog (graph, drawing …) these shortcuts must not reach the document behind it.
    if (e.target.closest && e.target.closest('dialog')) {
      if (key === 's' || key === 'e') e.preventDefault();
      return;
    }
    if (key === 's') { e.preventDefault(); openLatexDialog(); return; }
    if (key === 'e' && !editor.contains(e.target)) { e.preventDefault(); openMathEditorAtCaret(); return; }
    if (key === 'p') closeMathEditor({ caret: false });
  });

  /* ================= LaTeX and Markdown export ================= */

  let latexExport = null;

  function exportFormat() { return settings.exportFormat === 'md' ? 'md' : 'tex'; }

  // Markdown: $…$ formulas; pictures go to an images folder next to the .md file (a .zip),
  // pictures from the web keep their address.
  function buildMarkdownExport() {
    const lines = window.ME_LATEX.docToLines(editor);
    const images = [];
    const text = window.ME_MD.toMarkdown({
      title: titleInput.value,
      lines,
      imageName(tok) {
        if (/^https?:\/\//i.test(tok.src)) return tok.src.replace(/[ ()]/g, c => encodeURIComponent(c));
        const m = /^data:image\/(png|jpe?g|gif|webp)[^,]*,/.exec(tok.src);
        if (!m) return null;
        const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
        const path = 'images/image-' + (images.length + 1) + '.' + ext;
        images.push({ path, src: tok.src });
        return path;
      }
    });
    return { tex: text, images };
  }

  function buildExport() {
    return exportFormat() === 'md' ? buildMarkdownExport() : buildLatexExport();
  }

  function buildLatexExport() {
    const lines = window.ME_LATEX.docToLines(editor);
    const images = [];
    const editorWidth = editor.clientWidth || 700;
    const result = window.ME_LATEX.toLatexDocument({
      title: titleInput.value,
      lines,
      generatedBy: t('texGenerated'),
      cjkNote: t('texCjkNote'),
      imageName(tok) {
        const m = /^data:image\/(png|jpe?g|gif|webp)[^,]*,/.exec(tok.src);
        if (!m) return null;
        const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
        const path = 'images/image-' + (images.length + 1) + '.' + ext;
        images.push({ path, src: tok.src });
        const shown = tok.el ? tok.el.getBoundingClientRect().width : 0;
        const ratio = shown ? Math.min(1, shown / editorWidth) : 0.8;
        return { path, width: ratio.toFixed(2) };
      }
    });
    return { tex: result.tex, images };
  }

  function openLatexDialog() {
    const md = exportFormat() === 'md';
    latexExport = buildExport();
    const dialog = $('#latex-dialog');
    $('#latex-output').value = latexExport.tex;
    $$('#export-format [data-format]').forEach(b => b.setAttribute('aria-checked', String((b.dataset.format === 'md') === md)));
    $('#latex-title').textContent = md ? t('mdTitle') : t('latexTitle');
    $('#latex-hint').textContent = md ? t('mdHint') : t('latexHint');
    const hasImages = latexExport.images.length > 0;
    $('#latex-images-hint').hidden = !hasImages;
    $('#latex-images-hint').textContent = md ? t('mdImagesHint') : t('latexImagesHint');
    $('#btn-download-tex').textContent = hasImages ? t('downloadZip') : md ? t('downloadMd') : t('download');
    if (!dialog.open) dialog.showModal();
  }

  $$('#export-format [data-format]').forEach(b => b.addEventListener('click', () => {
    settings.exportFormat = b.dataset.format;
    saveSettings();
    openLatexDialog();
  }));

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
    } catch (err) {
      const ta = $('#latex-output');
      ta.focus();
      ta.select();
      document.execCommand('copy');
    }
    toast(t('copied'));
  }

  async function downloadLatex() {
    if (!latexExport) latexExport = buildExport();
    const base = fileBaseName();
    const kind = exportFormat();
    const asZip = latexExport.images.length > 0;
    try {
      const target = await chooseSaveTarget(base + (asZip ? '.zip' : '.' + kind), asZip ? 'zip' : kind);
      if (!target) return;
      let blob;
      if (!asZip) {
        blob = new Blob([latexExport.tex], { type: FILE_TYPES[kind].mime + ';charset=utf-8' });
      } else {
        await loadScript(LIBS.jszip);
        const zip = new window.JSZip();
        zip.file(base + '.' + kind, latexExport.tex);
        latexExport.images.forEach(img => {
          zip.file(img.path, img.src.slice(img.src.indexOf(',') + 1), { base64: true });
        });
        blob = await zip.generateAsync({ type: 'blob' });
      }
      const message = await target.write(blob);
      if (message) toast(message);
    } catch (err) {
      toast((err && err.message) || t('libFailed'), true);
    }
  }

  $('#btn-latex').addEventListener('click', openLatexDialog);
  $('#btn-copy-tex').addEventListener('click', () => copyText($('#latex-output').value));
  $('#btn-download-tex').addEventListener('click', downloadLatex);
  // A dialog may set dialog.beforeClose = () => false to stay open (the drawing asks first).
  const mayClose = d => !d.beforeClose || d.beforeClose() !== false;
  $$('[data-close]').forEach(btn => btn.addEventListener('click', () => {
    const d = btn.closest('dialog');
    if (mayClose(d)) d.close();
  }));
  $$('dialog').forEach(d => {
    d.addEventListener('cancel', e => { if (!mayClose(d)) e.preventDefault(); });
    // Close on a click on the backdrop, but not after a drag that only ended there.
    let downOnBackdrop = false;
    d.addEventListener('mousedown', e => {
      const r = d.getBoundingClientRect();
      const outside = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      downOnBackdrop = e.target === d && outside;
    });
    d.addEventListener('click', e => {
      if (e.target === d && downOnBackdrop && !d.hasAttribute('data-keep-open') && mayClose(d)) d.close();
      downOnBackdrop = false;
    });
  });

  /* ================= open .tex ================= */

  $('#btn-open').addEventListener('click', () => $('#file-open').click());
  $('#file-open').addEventListener('change', async e => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const isMd = /\.(md|markdown|mdown|mkd)$/i.test(file.name) || /markdown/.test(file.type);
      const parsed = isMd ? window.ME_MD.parseMarkdown(text, t('imageSkipped'))
        : window.ME_LATEX.parseDocument(text, t('imageSkipped'));
      // A file opens as a new document; the one that was open stays in "Documents".
      await newDocument({ title: parsed.title || file.name.replace(/\.[^.]+$/, ''), html: linesToHtml(parsed.lines) });
      toast(t('opened', { name: file.name }));
    } catch (err) {
      console.error(err);
      toast(t('openFailed'), true);
    }
  });

  function linesToHtml(lines) {
    return lines.map(line => '<div>' + (line.length ? tokensToHtml(line) : '<br>') + '</div>').join('') || '<div><br></div>';
  }

  /* ================= documents ================= */

  // Shows a stored document in the editor (nothing is saved here).
  function showDoc(rec) {
    if (mathSession) closeMathEditor({ caret: false });
    currentDoc = { id: rec.id, created: rec.created || rec.updated || Date.now() };
    titleInput.value = rec.title || '';
    syncTitle();
    editor.innerHTML = rec.html || '';
    ensureStructure();
    fixPictureSizes();
    refreshFormulas();
    history.stack = [];
    history.idx = -1;
    updateEmptyState();
    updateStats();
    record();
    clearTimeout(saveTimer);
    dirty = false;
    store.set(CURRENT_KEY, rec.id);
    if (!store.set(STORAGE_KEY, JSON.stringify(rec))) store.remove(STORAGE_KEY);
    setStatus('', false);
    initSnapshots(rec);
  }

  // Saves the open document before another one is shown. An empty document is not kept.
  async function leaveCurrent() {
    if (!currentDoc) return;
    if (mathSession) closeMathEditor({ caret: false });
    saveNow();
    await persistChain;
    if (!docsOk) return;
    const rec = buildRecord();
    try {
      if (isEmptyRecord(rec)) await window.ME_DB.deleteDoc(rec.id);
      else await maybeSnapshot(rec, 0);
    } catch (err) {
      console.warn(err);
    }
  }

  async function openDoc(id) {
    if (currentDoc && currentDoc.id === id) return true;
    await leaveCurrent();
    const rec = await window.ME_DB.getDoc(id);
    if (!rec) { toast(t('openFailed'), true); return false; }
    showDoc(rec);
    focusEditorAt(endOfDocumentRange());
    return true;
  }

  // Starts a new document, empty or with `init` ({ title, html }).
  async function newDocument(init) {
    if (!docsOk && currentDoc && !isEmptyRecord(buildRecord()) && !init && !window.confirm(t('confirmNew'))) return;
    await leaveCurrent();
    const now = Date.now();
    const rec = { id: newId(), created: now, updated: now, title: '', html: '<div><br></div>', preview: '', formulas: 0, chars: 0 };
    if (init) Object.assign(rec, init);
    showDoc(rec);
    if (init) {
      saveNow(true);
      titleInput.blur();
      focusEditorAt(endOfDocumentRange());
    } else {
      if (docsOk) window.ME_DB.putDoc(rec).catch(err => console.warn(err));
      focusEditorAt(endOfDocumentRange());
    }
  }

  $('#btn-new').addEventListener('click', () => newDocument());

  function formatWhen(ts) {
    const d = new Date(ts);
    const now = new Date();
    const loc = t('htmlLang');
    const time = d.toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' });
    if (d.toDateString() === now.toDateString()) return t('todayAt', { time });
    const y = new Date(now);
    y.setDate(now.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return t('yesterdayAt', { time });
    const date = d.toLocaleDateString(loc, { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
    return date + ' ' + time;
  }

  function formatDay(ts) {
    const d = new Date(ts);
    const now = new Date();
    if (d.toDateString() === now.toDateString()) return t('today');
    const y = new Date(now);
    y.setDate(now.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return t('yesterday');
    return d.toLocaleDateString(t('htmlLang'), { weekday: 'short', day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
  }

  let docsCache = [];

  async function openDocsDialog() {
    if (!docsOk) { toast(t('docsUnavailable'), true); return; }
    if (mathSession) closeMathEditor({ caret: false });
    saveNow();
    await persistChain;
    try {
      docsCache = await window.ME_DB.listDocs();
    } catch (err) {
      toast(t('docsUnavailable'), true);
      return;
    }
    $('#docs-search').value = '';
    renderDocsList();
    const dialog = $('#docs-dialog');
    if (!dialog.open) dialog.showModal();
  }

  function renderDocsList() {
    const list = $('#docs-list');
    const q = $('#docs-search').value.trim().toLowerCase();
    list.innerHTML = '';
    const docs = docsCache.filter(d => !q || (d.title || '').toLowerCase().includes(q) || (d.preview || '').toLowerCase().includes(q));
    $('#docs-empty').hidden = docs.length > 0;
    docs.forEach(d => {
      const li = document.createElement('li');
      li.className = 'doc-item' + (currentDoc && d.id === currentDoc.id ? ' current' : '');
      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'doc-open';
      const title = document.createElement('span');
      title.className = 'doc-title-line';
      title.textContent = (d.title || '').trim() || t('titlePlaceholder');
      if (currentDoc && d.id === currentDoc.id) {
        const tag = document.createElement('span');
        tag.className = 'doc-tag';
        tag.textContent = t('docsCurrent');
        title.appendChild(tag);
      }
      const preview = document.createElement('span');
      preview.className = 'doc-preview';
      preview.textContent = d.preview || t('docsBlank');
      const meta = document.createElement('span');
      meta.className = 'doc-meta';
      meta.textContent = formatWhen(d.updated) + ' · ' + t('stats', { formulas: d.formulas || 0, chars: d.chars || 0 });
      open.append(title, preview, meta);
      open.addEventListener('click', async () => {
        $('#docs-dialog').close();
        await openDoc(d.id);
      });

      const actions = document.createElement('span');
      actions.className = 'doc-actions';
      const dup = smallIconButton('<path d="M7.25 7.25h8.5v8.5h-8.5z"/><path d="M12.75 7.25v-3h-8.5v8.5h3"/>', t('docsDuplicate'));
      dup.addEventListener('click', () => duplicateDoc(d));
      const del = smallIconButton('<path d="M4.5 6h11M8 6V4.5h4V6M6 6l.7 9.5a1 1 0 0 0 1 .9h4.6a1 1 0 0 0 1-.9L14 6"/>', t('docsDelete'));
      del.classList.add('danger');
      del.addEventListener('click', () => deleteDoc(d));
      actions.append(dup, del);

      li.append(open, actions);
      list.appendChild(li);
    });
  }

  function smallIconButton(paths, label) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn plain icon-only';
    b.title = label;
    b.setAttribute('aria-label', label);
    b.innerHTML = '<svg class="ico" viewBox="0 0 20 20" aria-hidden="true">' + paths + '</svg>';
    return b;
  }

  async function duplicateDoc(d) {
    const now = Date.now();
    const copy = Object.assign({}, d, { id: newId(), created: now, updated: now, title: ((d.title || '').trim() || t('titlePlaceholder')) + ' ' + t('docsCopySuffix') });
    try {
      await window.ME_DB.putDoc(copy);
      docsCache = await window.ME_DB.listDocs();
      renderDocsList();
    } catch (err) {
      toast(t('docsUnavailable'), true);
    }
  }

  async function deleteDoc(d) {
    const name = (d.title || '').trim() || t('titlePlaceholder');
    if (!window.confirm(t('docsConfirmDelete', { name }))) return;
    const isCurrent = currentDoc && d.id === currentDoc.id;
    if (isCurrent) {
      // Stop saving the document that is being removed.
      if (mathSession) closeMathEditor({ caret: false });
      clearTimeout(saveTimer);
      dirty = false;
      await persistChain;
    }
    try {
      await window.ME_DB.deleteDoc(d.id);
      docsCache = await window.ME_DB.listDocs();
    } catch (err) {
      toast(t('docsUnavailable'), true);
      return;
    }
    if (isCurrent) {
      currentDoc = null;
      store.remove(STORAGE_KEY);
      if (docsCache.length) showDoc(docsCache[0]);
      else await newDocument();
      docsCache = await window.ME_DB.listDocs();
    }
    renderDocsList();
    toast(t('docsDeleted', { name }));
  }

  $('#btn-docs').addEventListener('click', openDocsDialog);
  $('#docs-search').addEventListener('input', renderDocsList);
  $('#docs-new').addEventListener('click', async () => {
    $('#docs-dialog').close();
    await newDocument();
  });

  /* ================= version history ================= */

  let historyItems = [];
  let historySelected = null;

  async function openHistoryDialog() {
    if (!docsOk) { toast(t('docsUnavailable'), true); return; }
    if (mathSession) closeMathEditor({ caret: false });
    saveNow();
    await persistChain;
    let snaps;
    try {
      snaps = await window.ME_DB.listSnapshots(currentDoc.id);
    } catch (err) {
      toast(t('docsUnavailable'), true);
      return;
    }
    const now = buildRecord();
    const nowHash = recordHash(now);
    // The newest version is often the same as what is open now; show it once.
    if (snaps.length && snaps[0].hash === nowHash) snaps = snaps.slice(1);
    historyItems = [Object.assign({ current: true, time: Date.now() }, now)].concat(snaps);
    renderHistoryList();
    selectHistoryItem(historyItems[1] || historyItems[0]);
    const dialog = $('#history-dialog');
    if (!dialog.open) dialog.showModal();
  }

  function renderHistoryList() {
    const list = $('#history-list');
    list.innerHTML = '';
    let lastDay = '';
    historyItems.forEach(item => {
      const day = new Date(item.time).toDateString();
      if (!item.current && day !== lastDay) {
        const h = document.createElement('li');
        h.className = 'history-day';
        h.textContent = formatDay(item.time);
        list.appendChild(h);
      }
      if (!item.current) lastDay = day;
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'history-item';
      const when = document.createElement('span');
      when.className = 'history-when';
      when.textContent = item.current ? t('historyCurrent')
        : new Date(item.time).toLocaleTimeString(t('htmlLang'), { hour: '2-digit', minute: '2-digit' });
      const meta = document.createElement('span');
      meta.className = 'history-meta';
      meta.textContent = t('stats', { formulas: item.formulas || 0, chars: item.chars || 0 });
      b.append(when, meta);
      b.addEventListener('click', () => selectHistoryItem(item));
      item.button = b;
      li.appendChild(b);
      list.appendChild(li);
    });
    $('#history-empty').hidden = historyItems.length > 1;
  }

  function selectHistoryItem(item) {
    historySelected = item;
    historyItems.forEach(it => it.button && it.button.setAttribute('aria-current', String(it === item)));
    const title = $('#history-title');
    title.textContent = (item.title || '').trim() || t('titlePlaceholder');
    title.classList.toggle('placeholder', !(item.title || '').trim());
    const body = $('#history-body');
    body.innerHTML = item.html || '';
    $$('img.math', body).forEach(img => {
      const latex = img.dataset.latex || img.alt;
      if (latex) renderLatex(latex).then(r => applyRender(img, r)).catch(() => {});
    });
    const restore = $('#history-restore');
    restore.disabled = !!item.current;
    $('#history-when').textContent = item.current ? t('historyCurrent') : formatWhen(item.time);
  }

  async function restoreVersion(item) {
    if (!item || item.current) return;
    if (mathSession) closeMathEditor({ caret: false });
    // Keep what is open now as a version, so restoring can be undone.
    saveNow();
    await persistChain;
    await maybeSnapshot(buildRecord(), 0);
    record();
    titleInput.value = item.title || '';
    syncTitle();
    editor.innerHTML = item.html || '';
    ensureStructure();
    refreshFormulas();
    contentChanged();
    record();
    saveNow();
    $('#history-dialog').close();
    focusEditorAt(endOfDocumentRange());
    toast(t('historyRestored', { time: formatWhen(item.time) }));
  }

  $('#btn-history').addEventListener('click', openHistoryDialog);
  $('#history-restore').addEventListener('click', () => restoreVersion(historySelected));

  /* ================= share link ================= */

  // The document travels inside the link (after #, which browsers never send to a server).
  function bytesToBase64Url(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function base64UrlToBytes(s) {
    let b = s.replace(/-/g, '+').replace(/_/g, '/');
    while (b.length % 4) b += '=';
    const bin = atob(b);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function pipeBytes(bytes, transform) {
    const stream = new Blob([bytes]).stream().pipeThrough(transform);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  const canCompress = typeof window.CompressionStream === 'function' && typeof window.DecompressionStream === 'function';

  async function encodeShare() {
    let skipped = 0;
    const lines = window.ME_LATEX.docToLines(editor).map(line => line.map(tok => {
      if (tok.type === 'text') {
        const f = (tok.b ? 'b' : '') + (tok.i ? 'i' : '') + (tok.u ? 'u' : '');
        return f ? { x: tok.text, f } : tok.text;
      }
      if (tok.type === 'math') return { m: tok.latex };
      if (tok.type === 'image') {
        try {
          const w = tok.el && tok.el.dataset.resized && /^\d{2,4}$/.test(tok.width || '') ? { w: Number(tok.width) } : {};
          if (tok.plot) return Object.assign({ p: JSON.parse(tok.plot) }, w);
          if (tok.drawing) return Object.assign({ d: JSON.parse(tok.drawing) }, w);
          if (tok.fit) return Object.assign({ q: JSON.parse(tok.fit) }, w);
        } catch (e) { /* treat as a picture */ }
        skipped++;
      }
      return null;
    }).filter(tok => tok !== null));
    const json = JSON.stringify({ v: 1, t: titleInput.value, l: lines });
    const raw = new TextEncoder().encode(json);
    let data = null;
    if (canCompress) {
      try {
        data = '1' + bytesToBase64Url(await pipeBytes(raw, new CompressionStream('deflate-raw')));
      } catch (err) {
        console.warn('Compression is not available; the link is made without it.', err);
      }
    }
    if (!data) data = '0' + bytesToBase64Url(raw); // older browsers: a longer link that still works
    return { data, skipped };
  }

  async function decodeShare(data) {
    const bytes = base64UrlToBytes(data.slice(1));
    let raw;
    if (data[0] === '1') {
      if (!canCompress) throw new Error('no DecompressionStream');
      raw = await pipeBytes(bytes, new DecompressionStream('deflate-raw'));
    } else if (data[0] === '0') raw = bytes;
    else throw new Error('unknown share format');
    const obj = JSON.parse(new TextDecoder().decode(raw));
    if (!obj || obj.v !== 1 || !Array.isArray(obj.l)) throw new Error('bad share data');
    return obj;
  }

  // Turns shared data back into editor HTML. Everything is escaped; graphs and drawings are redrawn.
  async function sharedToHtml(obj) {
    const lines = obj.l.slice(0, 20000);
    const out = [];
    for (const line of lines) {
      if (!Array.isArray(line)) continue;
      const parts = [];
      for (const tok of line.slice(0, 5000)) {
        if (typeof tok === 'string') parts.push(tokensToHtml([{ type: 'text', text: tok }]));
        else if (tok && typeof tok.x === 'string') {
          const f = String(tok.f || '');
          parts.push(tokensToHtml([{ type: 'text', text: tok.x, b: f.includes('b'), i: f.includes('i'), u: f.includes('u') }]));
        } else if (tok && typeof tok.m === 'string') parts.push(tokensToHtml([{ type: 'math', latex: tok.m.slice(0, 5000) }]));
        else if (tok && tok.p) {
          const spec = window.ME_PLOT.normalize(tok.p);
          spec.fns = spec.fns.filter(f => f.latex.trim());
          if (!spec.fns.length) continue;
          const res = await window.ME_PLOT.render(spec, { scale: 2 });
          parts.push(figureHtml('plot', spec, res.canvas.toDataURL('image/png'), window.ME_PLOT.DISPLAY_WIDTH, tok.w));
        } else if (tok && tok.d) {
          const spec = window.ME_DRAW.normalize(tok.d);
          const res = window.ME_DRAW.render(spec, 2);
          if (res) parts.push(figureHtml('drawing', spec, res.canvas.toDataURL('image/png'), res.width, tok.w));
        } else if (tok && tok.q) {
          const spec = window.ME_FIT.normalize(tok.q);
          if (!spec.rows.length) continue;
          const res = await window.ME_FIT.render(spec, { scale: 2 });
          parts.push(figureHtml('fit', spec, res.canvas.toDataURL('image/png'), window.ME_FIT.DISPLAY_WIDTH, tok.w));
        }
      }
      out.push('<div>' + (parts.join('') || '<br>') + '</div>');
    }
    return out.join('') || '<div><br></div>';
  }

  function shareBaseUrl() {
    return location.href.replace(/#.*$/, '');
  }

  async function openShareDialog() {
    if (mathSession) closeMathEditor({ caret: false });
    const input = $('#share-link');
    const info = $('#share-info');
    input.value = '';
    info.textContent = '';
    const dialog = $('#share-dialog');
    if (!dialog.open) dialog.showModal();
    try {
      const { data, skipped } = await encodeShare();
      const link = shareBaseUrl() + '#s=' + data;
      input.value = link;
      const notes = [t('shareLength', { n: link.length.toLocaleString(t('htmlLang')) })];
      if (skipped) notes.push(t('shareSkipped', { n: skipped }));
      if (link.length > 8000) notes.push(t('shareLong'));
      info.textContent = notes.join(' ');
      input.focus();
      input.select();
    } catch (err) {
      console.error(err);
      info.textContent = t('shareFailed');
    }
  }

  $('#btn-share').addEventListener('click', openShareDialog);
  $('#btn-copy-link').addEventListener('click', async () => {
    const input = $('#share-link');
    if (!input.value) return;
    try {
      await navigator.clipboard.writeText(input.value);
    } catch (err) {
      input.focus();
      input.select();
      document.execCommand('copy');
    }
    toast(t('linkCopied'));
  });

  // Opens a shared link (on load, or when a link is pasted into this tab) as a new document.
  let sharing = false;
  async function openSharedFromHash() {
    const m = /^#s=([01][A-Za-z0-9_-]+)$/.exec(location.hash);
    if (!m || sharing) return;
    sharing = true;
    window.history.replaceState(null, '', location.pathname + location.search);
    try {
      const obj = await decodeShare(m[1]);
      const title = typeof obj.t === 'string' ? obj.t.slice(0, 300) : '';
      const html = await sharedToHtml(obj);
      await newDocument({ title, html });
      toast(t('shareOpened', { name: title.trim() || t('titlePlaceholder') }));
    } catch (err) {
      console.error(err);
      toast(t('shareBroken'), true);
    } finally {
      sharing = false;
    }
  }
  window.addEventListener('hashchange', openSharedFromHash);

  /* ================= PDF & print ================= */

  function buildPrintable() {
    const lines = window.ME_LATEX.docToLines(editor);
    const page = document.createElement('div');
    page.className = 'pdf-page';
    // As in Google Docs, the name is the file name and is not printed on the page.
    lines.forEach(line => {
      const div = document.createElement('div');
      div.className = 'pl';
      if (!line.length) div.innerHTML = '&nbsp;';
      line.forEach(tok => {
        if (tok.type === 'text') {
          let node = document.createTextNode(tok.text);
          if (tok.u) { const u = document.createElement('u'); u.appendChild(node); node = u; }
          if (tok.i) { const i = document.createElement('i'); i.appendChild(node); node = i; }
          if (tok.b) { const b = document.createElement('b'); b.appendChild(node); node = b; }
          div.appendChild(node);
        } else if (tok.type === 'math') {
          const img = document.createElement('img');
          img.className = 'math';
          const cached = tok.el;
          if (cached && cached.getAttribute('src')) {
            img.src = cached.src;
            img.style.cssText = cached.style.cssText;
          } else {
            renderLatex(tok.latex).then(r => applyRender(img, r));
          }
          div.appendChild(img);
        } else if (tok.type === 'image') {
          const img = document.createElement('img');
          img.className = 'pasted';
          img.src = tok.src;
          if (tok.el && editor.clientWidth) {
            const ratio = Math.min(1, tok.el.getBoundingClientRect().width / editor.clientWidth);
            img.style.width = (ratio * 100).toFixed(1) + '%';
          }
          div.appendChild(img);
        }
      });
      page.appendChild(div);
    });
    return page;
  }

  let pdfBusy = false;
  async function exportPdf() {
    if (pdfBusy) return;
    if (mathSession) closeMathEditor({ caret: false });
    const filename = fileBaseName() + '.pdf';
    let target;
    try {
      target = await chooseSaveTarget(filename, 'pdf');
    } catch (err) {
      toast(t('pdfFailed', { msg: (err && err.message) || err }), true);
      return;
    }
    if (!target) return;

    pdfBusy = true;
    const button = $('#btn-pdf');
    button.disabled = true;
    toast(t('pdfWorking'));
    try {
      await Promise.all([loadScript(LIBS.html2pdf), refreshFormulas(true)]);
      const page = buildPrintable();
      await Promise.all($$('img', page).map(img => (img.complete && img.naturalWidth) ? null : new Promise(res => { img.onload = img.onerror = res; })));
      const blob = await window.html2pdf().set({
        margin: [16, 16, 16, 16],
        filename,
        image: { type: 'jpeg', quality: 0.96 },
        html2canvas: { scale: 2, backgroundColor: '#ffffff', useCORS: true, logging: false },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
        pagebreak: { mode: ['css'], avoid: ['.pl', 'h1'] }
      }).from(page).outputPdf('blob');
      const message = await target.write(blob);
      toast(message || t('pdfDone'));
    } catch (err) {
      console.error(err);
      toast(t('pdfFailed', { msg: (err && err.message) || err }), true);
    } finally {
      pdfBusy = false;
      button.disabled = false;
    }
  }

  $('#btn-pdf').addEventListener('click', exportPdf);
  $('#btn-print').addEventListener('click', () => {
    if (mathSession) closeMathEditor({ caret: false });
    window.print();
  });
  window.addEventListener('beforeprint', () => { if (mathSession) closeMathEditor({ caret: false }); });

  /* ================= help & language ================= */

  function buildHelp() {
    $('#help-intro').textContent = t('helpIntro');
    $('#help-save').textContent = t('helpSave');
    const tbody = $('#help-rows');
    tbody.innerHTML = '';
    t('helpRows').forEach(([keys, desc]) => {
      const tr = document.createElement('tr');
      const th = document.createElement('th');
      keys.split(/\s+\/\s+|\s{2,}/).forEach((part, i) => {
        if (i) th.appendChild(document.createTextNode(' / '));
        const kbd = document.createElement('kbd');
        kbd.textContent = part;
        th.appendChild(kbd);
      });
      const td = document.createElement('td');
      td.textContent = desc;
      tr.append(th, td);
      tbody.appendChild(tr);
    });
  }

  $('#btn-help').addEventListener('click', () => $('#help-dialog').showModal());
  $('#btn-settings').addEventListener('click', () => {
    renderSettings();
    $('#settings-dialog').showModal();
  });

  $('#save-location').addEventListener('change', async e => {
    const value = e.target.value;
    if (value === 'choose') {
      try {
        const dir = await window.showDirectoryPicker({ id: 'matheditor-folder', mode: 'readwrite', startIn: saveFolder || 'documents' });
        saveFolder = dir;
        settings.useFolder = true;
        savedThisSession.clear();
        try { await handleStore.set('saveFolder', dir); } catch (err) { /* works for this visit only */ }
      } catch (err) {
        if (!err || err.name !== 'AbortError') toast((err && err.message) || String(err), true);
      }
    } else {
      settings.useFolder = value === 'folder';
    }
    saveSettings();
    renderSettings();
  });

  $('#ask-each-time').addEventListener('change', e => {
    settings.askEachTime = e.target.checked;
    saveSettings();
    renderSettings();
  });
  $('#plot-enabled').addEventListener('change', e => {
    settings.plot = e.target.checked;
    saveSettings();
    applyToolSettings();
  });
  $('#fit-enabled').addEventListener('change', e => {
    settings.fit = e.target.checked;
    saveSettings();
    applyToolSettings();
  });
  $('#lang-select').addEventListener('change', e => {
    lang = window.ME_I18N[e.target.value] ? e.target.value : 'en';
    store.set(LANG_KEY, lang);
    applyI18n();
  });

  window.addEventListener('beforeunload', () => saveNow());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden' || !currentDoc) return;
    saveNow();
    // Leaving the page is a good moment for a version (at most one a minute).
    persistChain.then(() => maybeSnapshot(buildRecord(), 60 * 1000));
  });

  /* ================= start ================= */

  function readWorkingCopy() {
    try {
      const doc = JSON.parse(store.get(STORAGE_KEY) || 'null');
      return doc && typeof doc.html === 'string' ? doc : null;
    } catch (err) {
      return null;
    }
  }

  async function startDocuments() {
    // 1. Show the working copy from localStorage at once.
    const wip = readWorkingCopy();
    let migrated = false;
    if (wip) {
      if (!wip.id) { wip.id = newId(); wip.created = wip.updated || Date.now(); migrated = true; } // saved by an older version
      showDoc(wip);
    } else {
      currentDoc = { id: newId(), created: Date.now() };
      editor.innerHTML = '<div><br></div>';
    }
    focusEditorAt(endOfDocumentRange());

    // 2. Bring IndexedDB up to date (or load from it).
    try {
      await window.ME_DB.open();
    } catch (err) {
      console.warn('IndexedDB is not available; only one document is kept.', err);
      docsOk = false;
    }
    if (docsOk) {
      try {
        if (wip) {
          const rec = await window.ME_DB.getDoc(wip.id);
          if (migrated || !rec || (rec.updated || 0) < (wip.updated || 0)) {
            if (!dirty) { dirty = true; }
            saveNow();
          } else if ((rec.updated || 0) > (wip.updated || 0) && !dirty) {
            showDoc(rec); // changed in another tab since
            focusEditorAt(endOfDocumentRange());
          }
        } else if (!dirty) {
          const id = store.get(CURRENT_KEY);
          let rec = id ? await window.ME_DB.getDoc(id) : null;
          if (!rec) rec = (await window.ME_DB.listDocs())[0];
          if (rec && !dirty) {
            showDoc(rec);
            focusEditorAt(endOfDocumentRange());
          } else if (!rec) {
            const now = Date.now();
            await window.ME_DB.putDoc({ id: currentDoc.id, created: currentDoc.created, updated: now, title: '', html: '<div><br></div>', preview: '', formulas: 0, chars: 0 });
          }
        }
      } catch (err) {
        console.warn(err);
      }
    }
    $('#btn-docs').hidden = !docsOk;
    $('#btn-history').hidden = !docsOk;

    // 3. A shared link opens as a new document.
    await openSharedFromHash();
  }

  const figureEnv = {
    t,
    toast,
    MQ,
    renderLatex,
    locale: () => t('htmlLang'),
    loadZip: () => loadScript(LIBS.jszip).then(() => window.JSZip)
  };
  window.ME_PLOT.init(figureEnv);
  window.ME_DRAW.init(figureEnv);
  window.ME_FIT.init(figureEnv);

  buildToolbar();
  editor.innerHTML = '<div><br></div>';
  applyI18n();
  loadSaveFolder();
  updateToolbarMode();
  updateEmptyState();
  statusEl.textContent = '';
  editor.focus({ preventScroll: true });
  startDocuments();

  // For debugging in the browser console.
  window.mathEditor = {
    get session() { return mathSession; },
    get doc() { return currentDoc; },
    toLatex: () => buildLatexExport().tex,
    buildPrintable,
    history,
    openMathEditor,
    closeMathEditor,
    saveNow: () => saveNow(true)
  };
})();
