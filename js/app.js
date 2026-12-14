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
  const settings = { useFolder: false, askEachTime: false, plot: true, fit: true, exportFormat: 'tex', pageNumbers: true, zoom: 1, outline: false };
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
    document.documentElement.style.setProperty('--pb-label', JSON.stringify(t('pageBreakLabel')));
    scheduleOutline();
    if (sideStatusKey) sideStatus.textContent = t(sideStatusKey);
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
  const paper = $('.paper');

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
    $('#mafy-enabled').checked = settings.mafy !== false;
    $('#page-numbers').checked = settings.pageNumbers !== false;
    applyToolSettings();
  }

  function applyToolSettings() {
    $('#btn-graph').hidden = settings.plot === false;
    $('#btn-fit').hidden = settings.fit === false;
    $('#btn-mafy').hidden = settings.mafy === false;
    if (settings.mafy === false && document.body.classList.contains('split')) setSide(false, { remember: false });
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
    // A page break is never the last thing: there is always a line after it to write on.
    if (last && last.nodeType === 1 && last.tagName === 'HR') {
      const line = document.createElement('div');
      line.innerHTML = '<br>';
      editor.appendChild(line);
      last = line;
    }
    while (last && last.nodeType === 1 && (last.tagName === 'UL' || last.tagName === 'OL') && last.lastChild) last = last.lastChild;
    if (last && last.nodeType === 1 && /^(DIV|LI|P|H[1-6])$/.test(last.tagName)) {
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
    let text = sel
      ? t('statsSelected', { chars: all.chars, formulas: all.formulas, selChars: sel.chars, selFormulas: sel.formulas })
      : t('statsBar', all);
    if (pageCount) text += ' · ' + (pageCount === 1 ? t('pagesOne') : t('pagesMany', { n: pageCount }));
    statsEl.textContent = text;
  }

  // Selecting text shows how long that part is (one answer of several, for example).
  let selStatsTimer = 0;
  document.addEventListener('selectionchange', () => {
    clearTimeout(selStatsTimer);
    selStatsTimer = setTimeout(updateStats, 120);
  });

  function updateEmptyState() {
    const empty = !editor.textContent.trim() && !editor.querySelector('img, .math-editor, hr, li, h1, h2, h3, h4, h5, h6');
    editor.classList.toggle('is-empty', empty);
  }

  function contentChanged(recordHistory = true) {
    updateEmptyState();
    updateStats();
    scheduleSave();
    if (recordHistory) scheduleRecord();
    schedulePaginate();
    scheduleOutline();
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
    paginateNow(); // before focusing and scrolling to it, so the formula is on its right page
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
    // Google Docs keys. (Ctrl+Alt is AltGr on Finnish keyboards, so it is left alone.)
    if (mod && !e.altKey && key === 'Enter') { e.preventDefault(); insertPageBreak(); return; }
    // The physical key counts (Shift changes the character on Finnish keyboards); the character
    // is a fallback for input that has no key code.
    const code = e.code || ({ '7': 'Digit7', '8': 'Digit8', '.': 'Period', '>': 'Period', ',': 'Comma', '<': 'Comma' })[e.key] || '';
    if (mod && e.shiftKey && !e.altKey && (code === 'Digit7' || code === 'Digit8')) {
      e.preventDefault();
      toggleList(code === 'Digit7' ? 'ol' : 'ul');
      return;
    }
    if (mod && e.shiftKey && !e.altKey && (code === 'Period' || code === 'Comma')) {
      e.preventDefault();
      stepFontSize(code === 'Period' ? 1 : -1);
      return;
    }
    // Tab in a list item nests it one level deeper, Shift+Tab moves it back out.
    if (key === 'Tab' && !mod && !e.altKey && caretListItem()) {
      e.preventDefault();
      document.execCommand(e.shiftKey ? 'outdent' : 'indent');
      liftBlocks();
      contentChanged();
      updateFormatState();
    }
  });

  editor.addEventListener('input', e => {
    if (inMathEditor(e.target)) return;
    if (ensureStructure()) placeCaret(editor.firstChild, 'inside');
    // Text typed after choosing a size with nothing selected.
    if (pendingSize) adoptFontSize(pendingSize);
    liftBlocks();
    contentChanged();
    // The browser scrolls the caret into view right after this event, so the pages must be
    // laid out by then (see paginateNow).
    paginateNow();
  });

  // A page break is selected as a whole with a click, ready for Delete.
  editor.addEventListener('mousedown', e => {
    const hr = e.target.closest && e.target.closest('hr.page-break');
    if (!hr || e.button !== 0) return;
    e.preventDefault();
    const r = document.createRange();
    r.selectNode(hr);
    focusEditorAt(r);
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

  /* ================= pages ================= */

  /*
   * The page view, as in Google Docs: the text sits on A4 sheets with the PDF's margins, and a line
   * that would be cut by the end of a page starts the next one. The breaks are worked out the way
   * html2pdf makes them in the PDF (every line is kept whole, a page break fills the rest of its page),
   * so the screen, the PDF and the page count agree. Nothing is written into the document: the space
   * before each page's first line is a style rule, and the gaps between sheets are drawn over the paper.
   * In a window too narrow for a whole A4 width the text reflows, and the paper is one long sheet.
   */
  const MM = 96 / 25.4;
  const PAGE_H = 297 * MM;
  const PAGE_MARGIN_Y = 18 * MM;           // top and bottom margin of the PDF and the print-out
  const PAGE_TEXT_W = 178 * MM;            // 210 mm less 16 mm on each side
  const PAGE_BODY = Math.floor(261 * MM);  // text height per page, in whole pixels as html2pdf counts it
  const SHEET_GAP = 12;                    // canvas between two sheets
  const SHEET = PAGE_H + SHEET_GAP;

  const pageStyle = document.createElement('style');
  document.head.appendChild(pageStyle);
  const printStyle = document.createElement('style');
  document.head.appendChild(printStyle);
  const pageLayer = document.createElement('div');
  pageLayer.className = 'page-layer';
  pageLayer.setAttribute('aria-hidden', 'true');
  const pageProbe = document.createElement('div');
  pageProbe.className = 'page-probe';
  pageProbe.setAttribute('aria-hidden', 'true');
  paper.append(pageLayer, pageProbe);

  let pageCount = 0;   // pages of the PDF; 0 while there is no page view
  let paginateFrame = 0;
  let sheetsDrawn = '';

  // How much the paper is scaled on screen (the zoom). Measured, so it is right in every browser.
  function paperScale() {
    return pageProbe.getBoundingClientRect().height / 100 || 1;
  }

  // The lines of a document in the order html2pdf visits them: blocks at the top level, list items
  // (nested ones too) and page breaks. Used for the screen and for the PDF.
  function collectUnits(root) {
    const units = [];
    (function visit(parent) {
      for (const el of Array.from(parent.children)) {
        const tag = el.tagName;
        if (tag === 'UL' || tag === 'OL') { visit(el); continue; }
        if (tag === 'HR') { if (el.classList.contains('page-break')) units.push({ el, pb: true }); continue; }
        units.push({ el });
        if (tag === 'LI') Array.from(el.children).forEach(c => { if (c.tagName === 'UL' || c.tagName === 'OL') visit(c); });
      }
    })(root);
    return units;
  }

  function cssPath(el) {
    const parts = [];
    for (let n = el; n && n !== editor; n = n.parentElement) {
      parts.unshift(':nth-child(' + (Array.prototype.indexOf.call(n.parentElement.children, n) + 1) + ')');
    }
    return '#editor > ' + parts.join(' > ');
  }

  function schedulePaginate() {
    if (!paginateFrame) paginateFrame = requestAnimationFrame(paginate);
  }

  // The rules are tied to the place of a line (nth-child). A new line takes the place of the line
  // after it, and with it that line's space before a page. Laid out in the next frame, the browser
  // would first scroll the caret into view as if the new line were on the next page, and the
  // window would jump down for nothing. So after an edit the pages are laid out at once.
  function paginateNow() {
    if (paginateFrame) { cancelAnimationFrame(paginateFrame); paginateFrame = 0; }
    paginate();
  }

  function paginate() {
    paginateFrame = 0;
    pageStyle.textContent = ''; // measure the text as it flows without breaks (the paper keeps its height)
    const scale = paperScale();
    const box = editor.getBoundingClientRect();
    const on = Math.abs(box.width / scale - PAGE_TEXT_W) < 2;
    paper.classList.toggle('paged', on);
    placeOutline();
    if (!on) {
      if (sheetsDrawn) { pageLayer.textContent = ''; sheetsDrawn = ''; }
      paper.style.minHeight = '';
      setPageCount(0);
      return;
    }
    const rules = [];
    let pdfShift = 0;   // space html2pdf puts before the lines so far
    let screenOnly = 0; // height of page breaks on screen (in the PDF they have none)
    let added = 0;      // space added on screen so far
    let end = 0;        // where the text ends in the PDF
    for (const u of collectUnits(editor)) {
      const r = u.el.getBoundingClientRect();
      const top0 = (r.top - box.top) / scale;
      const bottom0 = (r.bottom - box.top) / scale;
      let top = top0 - screenOnly + pdfShift;
      let bottom = u.pb ? top : bottom0 - screenOnly + pdfShift;
      // A line cut by the end of a page moves to the next page (a line taller than a page cannot).
      if (!u.pb && Math.floor(top / PAGE_BODY) !== Math.floor(bottom / PAGE_BODY) && bottom - top <= PAGE_BODY) {
        const pad = PAGE_BODY - top % PAGE_BODY;
        pdfShift += pad;
        top += pad;
        bottom += pad;
      }
      const page = Math.floor(top / PAGE_BODY + 1e-6);
      const want = page * SHEET + (top - page * PAGE_BODY);
      const now = top0 + added;
      if (Math.abs(want - now) > 0.25) {
        rules.push(cssPath(u.el) + ' { margin-top: ' + (want - now).toFixed(2) + 'px !important; }');
        added += want - now;
      }
      if (u.pb) {
        // After a page break the rest of its page stays empty.
        screenOnly += bottom0 - top0;
        const pad = PAGE_BODY - bottom % PAGE_BODY;
        pdfShift += pad;
        bottom += pad;
      }
      end = Math.max(end, bottom);
    }
    const pages = Math.max(1, Math.floor((end - 0.5) / PAGE_BODY) + 1);
    pageStyle.textContent = rules.length ? '@media screen {\n' + rules.join('\n') + '\n}' : '';
    paper.style.minHeight = (pages * SHEET - SHEET_GAP).toFixed(2) + 'px';
    drawSheets(pages);
    setPageCount(pages);
  }

  // The canvas between the sheets, and the page numbers at the foot of each sheet.
  function drawSheets(pages) {
    const numbers = settings.pageNumbers !== false;
    let html = '';
    for (let n = 0; n < pages; n++) {
      if (n) html += '<div class="sheet-gap" style="top:' + (n * SHEET - SHEET_GAP).toFixed(2) + 'px"></div>';
      if (numbers) html += '<div class="page-number" style="top:' + (n * SHEET + PAGE_H - PAGE_MARGIN_Y / 2).toFixed(2) + 'px">' + (n + 1) + ' / ' + pages + '</div>';
    }
    if (html !== sheetsDrawn) { pageLayer.innerHTML = html; sheetsDrawn = html; }
  }

  function setPageCount(n) {
    if (n === pageCount) return;
    pageCount = n;
    updateStats();
  }

  new ResizeObserver(schedulePaginate).observe(editor);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(schedulePaginate);

  // Page numbers in the print-out (browsers that support page margin boxes) follow the setting too.
  function applyPageNumbers() {
    printStyle.textContent = settings.pageNumbers !== false
      ? '@media print { @page { @bottom-center { content: counter(page) " / " counter(pages); font-size: 9pt; color: #6e6e6e; } } }'
      : '';
    sheetsDrawn = '';
    schedulePaginate();
  }

  // Starts a new page at the caret: what follows the caret goes to the next page.
  function insertPageBreak() {
    if (mathSession) closeMathEditor({ caret: 'after' });
    record();
    const range = getEditorRange();
    focusEditorAt(range);
    const topOf = node => { while (node && node.parentNode !== editor) node = node.parentNode; return node; };
    const line = topOf(range.startContainer);
    const hr = document.createElement('hr');
    hr.className = 'page-break';
    const breakAfter = block => {
      // The break goes after the block, with a new line to write on.
      const next = document.createElement('div');
      next.innerHTML = '<br>';
      editor.insertBefore(hr, block ? block.nextSibling : null);
      editor.insertBefore(next, hr.nextSibling);
      placeCaret(next, 'inside');
    };
    if (!line || line.nodeType !== 1 || /^(UL|OL|HR)$/.test(line.tagName)) {
      breakAfter(line); // in a list, or between blocks
    } else {
      const head = document.createRange();
      head.setStart(line, 0);
      head.setEnd(range.startContainer, range.startOffset);
      const atStart = range.collapsed && !head.toString() && !head.cloneContents().querySelector('img');
      const hasText = line.textContent.trim() || line.querySelector('img');
      if (atStart && hasText) {
        // At the start of a line: the whole line moves to the next page.
        editor.insertBefore(hr, line);
      } else {
        const count = editor.children.length;
        document.execCommand('insertParagraph');
        const sel = window.getSelection();
        const after = sel.rangeCount ? topOf(sel.getRangeAt(0).startContainer) : null;
        // The line was split: the break goes before the part after the caret.
        if (editor.children.length > count && after && after.parentNode === editor) editor.insertBefore(hr, after);
        else breakAfter(line);
      }
    }
    contentChanged();
  }

  /* ================= headings, lists, font size, zoom ================= */

  const styleSelect = $('#style-select');
  const fontInput = $('#font-size');
  const zoomSelect = $('#zoom-select');
  const ulButton = $('#btn-ul');
  const olButton = $('#btn-ol');
  const ZOOMS = [0.5, 0.75, 0.9, 1, 1.25, 1.5, 2];
  const MIN_SIZE = 6;
  const MAX_SIZE = 72;
  let pendingSize = 0;   // a size picked with nothing selected: it is for the text typed next
  let pendingCaret = null;

  function caretElement(atEnd) {
    const r = getEditorRange();
    let node = atEnd ? r.endContainer : r.startContainer;
    const offset = atEnd ? r.endOffset : r.startOffset;
    if (node.nodeType === 1 && node.childNodes.length) node = node.childNodes[Math.min(offset, node.childNodes.length - 1)];
    return node.nodeType === 3 ? node.parentElement : node;
  }

  function closestInEditor(el, selector) {
    const found = el && el.closest ? el.closest(selector) : null;
    return found && editor.contains(found) && found !== editor ? found : null;
  }

  function caretListItem() {
    return closestInEditor(caretElement(false), 'li');
  }

  // The size of the text at an element, in points (the editor's normal text is 12 pt; zoom aside).
  function sizeOf(el) {
    const px = parseFloat(getComputedStyle(el).fontSize);
    const base = parseFloat(getComputedStyle(editor).fontSize) || 16;
    return Math.round(px / base * 12 * 2) / 2;
  }

  function formatSize(pt) {
    return lang === 'fi' ? String(pt).replace('.', ',') : String(pt);
  }

  function caretKey() {
    const sel = window.getSelection();
    if (!sel.rangeCount) return null;
    const r = sel.getRangeAt(0);
    return r.collapsed ? { node: r.startContainer, offset: r.startOffset } : null;
  }

  // The style box, the list buttons and the size follow the caret, as in Docs.
  function updateFormatState() {
    const sel = window.getSelection();
    if (!sel.rangeCount) return;
    const r = sel.getRangeAt(0);
    if (!editor.contains(r.startContainer) || inMathEditor(r.startContainer)) return;
    const el = caretElement(false);
    const head = closestInEditor(el, 'h1, h2, h3, h4, h5, h6');
    styleSelect.value = head ? 'h' + Math.min(3, Number(head.tagName[1])) : 'p';
    const li = closestInEditor(el, 'li');
    const kind = li && li.parentElement ? li.parentElement.tagName : '';
    ulButton.setAttribute('aria-pressed', String(kind === 'UL'));
    olButton.setAttribute('aria-pressed', String(kind === 'OL'));
    if (document.activeElement !== fontInput) {
      const a = sizeOf(el);
      const b = r.collapsed ? a : sizeOf(caretElement(true));
      fontInput.value = pendingSize && r.collapsed ? formatSize(pendingSize) : a === b ? formatSize(a) : '';
    }
  }

  let formatFrame = 0;
  document.addEventListener('selectionchange', () => {
    if (pendingSize) {
      const k = caretKey();
      if (!k || !pendingCaret || k.node !== pendingCaret.node || k.offset !== pendingCaret.offset) pendingSize = 0;
    }
    if (!formatFrame) formatFrame = requestAnimationFrame(() => { formatFrame = 0; updateFormatState(); });
  });

  // Chrome puts a new list (or heading) inside the line it was made from: <div><ul>…</ul></div>.
  // The line is taken away again, so every list item and heading is a line of its own.
  function liftBlocks() {
    const sel = window.getSelection();
    const r = sel.rangeCount ? sel.getRangeAt(0) : null;
    const saved = r && editor.contains(r.startContainer) ? [r.startContainer, r.startOffset, r.endContainer, r.endOffset] : null;
    let changed = false;
    Array.from(editor.children).forEach(div => {
      if (div.tagName !== 'DIV' || div.classList.contains('math-editor')) return;
      const kids = Array.from(div.childNodes).filter(n => !(n.nodeType === 3 && !n.data.trim()) && !(n.nodeType === 1 && n.tagName === 'BR'));
      if (!kids.length || !kids.every(n => n.nodeType === 1 && /^(UL|OL|H[1-6]|HR)$/.test(n.tagName))) return;
      kids.forEach(k => editor.insertBefore(k, div));
      div.remove();
      changed = true;
    });
    if (changed && saved && editor.contains(saved[0]) && editor.contains(saved[2])) {
      try {
        const nr = document.createRange();
        nr.setStart(saved[0], saved[1]);
        nr.setEnd(saved[2], saved[3]);
        sel.removeAllRanges();
        sel.addRange(nr);
      } catch (e) { /* the caret stays where the browser put it */ }
    }
    return changed;
  }

  function applyBlockStyle(value) {
    if (mathSession) closeMathEditor({ caret: 'after' });
    focusEditorAt(getEditorRange());
    // A heading is not a list item: the line leaves its list first.
    const li = caretListItem();
    if (value !== 'p' && li) document.execCommand(li.parentElement.tagName === 'OL' ? 'insertOrderedList' : 'insertUnorderedList');
    document.execCommand('formatBlock', false, value === 'p' ? 'div' : value);
    liftBlocks();
    contentChanged();
    updateFormatState();
  }

  function toggleList(kind) {
    if (mathSession) closeMathEditor({ caret: 'after' });
    focusEditorAt(getEditorRange());
    if (closestInEditor(caretElement(false), 'h1, h2, h3, h4, h5, h6')) document.execCommand('formatBlock', false, 'div');
    document.execCommand(kind === 'ol' ? 'insertOrderedList' : 'insertUnorderedList');
    liftBlocks();
    contentChanged();
    updateFormatState();
  }

  // execCommand('fontSize') only knows the old HTML sizes 1–7, so it marks the text with size 7,
  // and the mark becomes the size in points here.
  function adoptFontSize(pt) {
    let found = false;
    $$('font[size="7"], [style*="xxx-large"]', editor).forEach(el => {
      el.removeAttribute('size');
      el.style.fontSize = pt + 'pt';
      // Sizes set earlier inside it would hide the new one.
      $$('[style*="font-size"]', el).forEach(inner => {
        inner.style.removeProperty('font-size');
        if (!inner.getAttribute('style')) inner.removeAttribute('style');
      });
      found = true;
    });
    return found;
  }

  function applyFontSize(pt) {
    if (!(pt > 0)) return;
    pt = Math.round(Math.min(MAX_SIZE, Math.max(MIN_SIZE, pt)) * 2) / 2;
    if (mathSession) closeMathEditor({ caret: 'after' });
    const range = getEditorRange();
    focusEditorAt(range);
    document.execCommand('styleWithCSS', false, false);
    document.execCommand('fontSize', false, '7');
    adoptFontSize(pt);
    pendingSize = range.collapsed ? pt : 0;
    pendingCaret = range.collapsed ? caretKey() : null;
    fontInput.value = formatSize(pt);
    contentChanged();
  }

  function stepFontSize(delta) {
    const current = parseFloat(fontInput.value.replace(',', '.')) || sizeOf(caretElement(false));
    applyFontSize(Math.floor(current) + (delta > 0 ? 1 : (current % 1 ? 0 : -1)));
  }

  styleSelect.addEventListener('change', () => applyBlockStyle(styleSelect.value));
  ulButton.addEventListener('click', () => toggleList('ul'));
  olButton.addEventListener('click', () => toggleList('ol'));
  $('#btn-pagebreak').addEventListener('click', insertPageBreak);
  $('#font-smaller').addEventListener('click', () => stepFontSize(-1));
  $('#font-bigger').addEventListener('click', () => stepFontSize(1));
  fontInput.addEventListener('focus', () => setTimeout(() => fontInput.select(), 0));
  fontInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const pt = parseFloat(fontInput.value.replace(',', '.'));
      if (pt > 0) applyFontSize(pt);
      else { focusEditorAt(getEditorRange()); updateFormatState(); }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      focusEditorAt(getEditorRange());
      updateFormatState();
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      stepFontSize(e.key === 'ArrowUp' ? 1 : -1);
    }
  });
  fontInput.addEventListener('blur', () => setTimeout(updateFormatState, 0));

  ZOOMS.forEach(z => {
    const o = document.createElement('option');
    o.value = String(z);
    o.textContent = Math.round(z * 100) + '%';
    zoomSelect.appendChild(o);
  });

  // A whole A4 sheet when there is room for one (at 100 %, or at the zoom when it is smaller);
  // otherwise the text follows the width of the window and the paper is one long sheet.
  const paperScroll = $('.paper-scroll');
  let paperRoom = -1;
  function fitPaper() {
    const cs = getComputedStyle(paperScroll);
    const room = paperScroll.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const z = Number(paper.style.zoom) || 1;
    paper.classList.toggle('a4', room >= 210 * MM * Math.min(z, 1) - 2);
  }
  // Only the room changes here; when the text gets another width, the editor's own observer
  // lays out the pages again. So a page that just moves over (the split view) costs nothing.
  new ResizeObserver(() => {
    if (paperScroll.clientWidth === paperRoom) return;
    paperRoom = paperScroll.clientWidth;
    fitPaper();
    placeOutline();
  }).observe(paperScroll);

  function applyZoom() {
    let z = Number(settings.zoom) || 1;
    if (ZOOMS.indexOf(z) < 0) z = 1;
    zoomSelect.value = String(z);
    paper.style.zoom = z === 1 ? '' : String(z);
    fitPaper();
    schedulePaginate();
    if (typeof placeResizer === 'function' && !resizer.hidden) placeResizer();
  }

  zoomSelect.addEventListener('change', () => {
    settings.zoom = Number(zoomSelect.value);
    saveSettings();
    applyZoom();
    focusEditorAt(getEditorRange());
  });

  /* ================= outline ================= */

  const outlineEl = $('#outline');
  const outlineList = $('#outline-list');
  const outlineButton = $('#btn-outline');
  const dock = $('.toolbar-dock');
  let outlineFrame = 0;

  // The sticky toolbar's height, so the outline and headings scrolled to stay below it.
  new ResizeObserver(() => {
    document.documentElement.style.setProperty('--dock-h', dock.offsetHeight + 'px');
  }).observe(dock);

  function headingText(h) {
    const clone = h.cloneNode(true);
    $$('.math-editor', clone).forEach(w => w.remove());
    $$('img.math', clone).forEach(img => img.replaceWith(' ' + (img.dataset.latex || img.alt || '') + ' '));
    return clone.textContent.replace(/\s+/g, ' ').trim();
  }

  function scheduleOutline() {
    if (!outlineFrame && !outlineEl.hidden) outlineFrame = requestAnimationFrame(buildOutline);
  }

  function buildOutline() {
    outlineFrame = 0;
    if (outlineEl.hidden) return;
    const heads = $$('h1, h2, h3, h4, h5, h6', editor);
    outlineList.textContent = '';
    heads.forEach(h => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'outline-item';
      b.dataset.level = String(Math.min(3, Number(h.tagName[1])));
      const text = headingText(h);
      b.textContent = text || t('outlineBlank');
      b.classList.toggle('blank', !text);
      b.title = text;
      b.addEventListener('click', () => goToHeading(h));
      b.heading = h;
      outlineList.appendChild(b);
    });
    $('#outline-empty').hidden = heads.length > 0;
    markCurrentHeading();
  }

  function goToHeading(h) {
    if (!editor.contains(h)) return;
    if (mathSession) closeMathEditor({ caret: false });
    const r = document.createRange();
    r.selectNodeContents(h);
    r.collapse(true);
    focusEditorAt(r);
    h.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    if (outlineEl.classList.contains('floating') && window.innerWidth <= 760) setOutline(false, false);
  }

  // The heading of the part being read is marked in the outline.
  function markCurrentHeading() {
    const items = Array.from(outlineList.children);
    if (!items.length) return;
    const limit = dock.getBoundingClientRect().bottom + 48;
    let current = items[0];
    for (const b of items) {
      if (b.heading.getBoundingClientRect().top <= limit) current = b;
      else break;
    }
    items.forEach(b => b.setAttribute('aria-current', String(b === current)));
  }

  let outlineScrollFrame = 0;
  window.addEventListener('scroll', () => {
    if (outlineEl.hidden || outlineScrollFrame) return;
    outlineScrollFrame = requestAnimationFrame(() => { outlineScrollFrame = 0; markCurrentHeading(); });
  }, { passive: true });

  // Beside the page when there is room, otherwise floating over its left edge.
  function placeOutline() {
    if (outlineEl.hidden) return;
    const free = paper.getBoundingClientRect().left - $('.workspace').getBoundingClientRect().left;
    outlineEl.classList.toggle('floating', free < 236);
  }
  window.addEventListener('resize', placeOutline);

  function setOutline(open, remember = true) {
    if (remember) {
      settings.outline = !!open;
      saveSettings();
    }
    outlineEl.hidden = !open;
    outlineButton.setAttribute('aria-pressed', String(!!open));
    if (open) { buildOutline(); placeOutline(); }
  }

  outlineButton.addEventListener('click', () => setOutline(outlineEl.hidden));
  $('#outline-close').addEventListener('click', () => setOutline(false));

  /* ================= split view: MAFY tables ================= */

  /*
   * mafytaulukot.fi beside the page, hanging from the toolbar (on a phone: a sheet over the lower
   * half of the screen). The site is loaded only when the split view is first opened. In its frame
   * it cannot take over this page, and it gets no address of ours.
   *
   * It moves on springs: a panel that is sliding in or out can be sent back at any moment from
   * where it is, and when a drag ends the motion goes on at the speed of the hand that let go.
   */
  const MAFY_URL = 'https://mafytaulukot.fi/';
  const SIDE_DEFAULT = 440;
  const SIDE_MIN = 300;
  const sidePanel = $('#side-panel');
  const sideHead = $('.side-head', sidePanel);
  const sideBody = $('#side-body');
  const sideStatus = $('#side-status');
  const sideResizer = $('#side-resizer');
  const mafyButton = $('#btn-mafy');
  const phoneLayout = window.matchMedia('(max-width: 760px)');
  const lessMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let sideFrame = null;
  let sideStatusKey = '';
  let sideFade = null;

  /*
   * A spring set the way Apple describes one: response (in seconds: how soon it gets there) and
   * damping (1: it settles without overshooting). Given a new target it starts from where it is,
   * at the speed it has, so the motion never jumps.
   */
  function makeSpring(apply, { response = 0.35, damping = 1 } = {}) {
    const stiffness = (2 * Math.PI / response) ** 2;
    const friction = 4 * Math.PI * damping / response;
    let x = 0, v = 0, goal = 0, frame = 0, last = 0, then = null;
    function step(now) {
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      const n = Math.max(1, Math.ceil(dt / 0.004));
      for (let i = 0; i < n; i++) {
        v += (-stiffness * (x - goal) - friction * v) * dt / n;
        x += v * dt / n;
      }
      if (Math.abs(x - goal) < 0.25 && Math.abs(v) < 5) {
        x = goal;
        v = 0;
        frame = 0;
        apply(x);
        const done = then;
        then = null;
        if (done) done();
        return;
      }
      apply(x);
      frame = requestAnimationFrame(step);
    }
    return {
      get value() { return x; },
      get target() { return goal; },
      // Put it somewhere without motion: a finger moves it, or motion is turned down.
      set(value) {
        if (frame) cancelAnimationFrame(frame);
        frame = 0;
        then = null;
        x = goal = value;
        v = 0;
        apply(x);
      },
      // Keep the speed but continue from another place (the page jumped under it in the layout).
      shift(value) { x = value; apply(x); },
      to(target, opts = {}) {
        goal = target;
        if (opts.velocity !== undefined) v = opts.velocity;
        then = opts.then || null;
        if (!frame) { last = performance.now(); frame = requestAnimationFrame(step); }
      },
    };
  }

  // Where a throw would come to rest, as a scroll view decelerates (Apple's projection).
  function project(velocity, rate = 0.99) {
    return velocity / 1000 * rate / (1 - rate);
  }

  // Past a limit the panel still follows, but less and less: it gives, it does not stop dead.
  function rubberband(over, size) {
    return over * size * 0.55 / (size + 0.55 * over);
  }

  // The speed of a drag over its last tenth of a second (per second).
  function makeTracker() {
    const pts = [];
    return {
      add(t, value) {
        pts.push({ t, value });
        while (pts.length > 2 && t - pts[0].t > 100) pts.shift();
      },
      speed(now) {
        if (pts.length < 2) return 0;
        const a = pts[0], b = pts[pts.length - 1];
        if (now - b.t > 60 || b.t === a.t) return 0; // the hand had stopped before letting go
        return (b.value - a.value) / (b.t - a.t) * 1000;
      },
    };
  }

  function sideMax() {
    return Math.max(SIDE_MIN, window.innerWidth - 360);
  }

  function sideWidth() {
    const w = Number(settings.sideWidth) || SIDE_DEFAULT;
    return Math.round(Math.max(SIDE_MIN, Math.min(w, sideMax())));
  }

  function setSideWidthPx(w) {
    document.documentElement.style.setProperty('--side-w', w.toFixed(1) + 'px');
    sideResizer.setAttribute('aria-valuenow', String(Math.round(w)));
  }

  const widthMotion = makeSpring(setSideWidthPx, { response: 0.3 });

  /*
   * While the width changes, the site keeps its layout under a frosted cover, as apps do in split
   * view on an iPad: laying a whole website out again on every frame makes the motion stutter (the
   * first time it gets wider it can take a second). It takes the new width once, when the motion ends.
   */
  let siteFrozen = false;
  function freezeSite() {
    if (siteFrozen) return;
    siteFrozen = true;
    if (sideFrame) sideFrame.style.width = sideFrame.offsetWidth + 'px';
    sideBody.classList.add('frozen');
  }
  function thawSite() {
    if (!siteFrozen) return;
    siteFrozen = false;
    if (sideFrame) sideFrame.style.width = '';
    // The cover lifts once the site has drawn itself at the new width.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (!siteFrozen) sideBody.classList.remove('frozen');
    }));
  }
  function settleWidth() {
    thawSite();
    placeOutline();
  }
  // Every change of width that moves on a spring goes through here.
  function springWidth(target, velocity) {
    if (lessMotion.matches) { widthMotion.set(target); settleWidth(); return; }
    freezeSite();
    widthMotion.to(target, { velocity, then: settleWidth });
  }

  function applySideWidth() {
    sideResizer.setAttribute('aria-valuemin', String(SIDE_MIN));
    sideResizer.setAttribute('aria-valuemax', String(sideMax()));
    widthMotion.set(sideWidth());
    thawSite();
  }

  // The panel slides out to the right (on a phone: down) by this much.
  const sideShift = makeSpring(x => {
    sidePanel.style.transform = x ? (phoneLayout.matches ? 'translateY(' : 'translateX(') + x.toFixed(2) + 'px)' : '';
  }, { response: 0.36 });

  function sideDistance() {
    return phoneLayout.matches ? sidePanel.offsetHeight : sidePanel.offsetWidth + 8;
  }

  // When the panel comes or goes the page moves over: it glides there from where it was.
  const paperShift = makeSpring(x => {
    paperScroll.style.transform = x ? 'translateX(' + x.toFixed(2) + 'px)' : '';
    if (!resizer.hidden) placeResizer();
  }, { response: 0.4 });

  function paperCenter() {
    const r = paper.getBoundingClientRect();
    return r.left + r.width / 2;
  }

  // While the title bar is in view the panel reaches past the bottom of the window; the site's
  // frame stops at the window's edge. Set as the page scrolls (the panel itself needs no help).
  let sideLift = -1;
  function placeSide() {
    if (sidePanel.hidden) return;
    const lift = Math.max(0, Math.round(dock.getBoundingClientRect().top));
    if (lift === sideLift) return;
    sideLift = lift;
    sidePanel.style.setProperty('--side-lift', lift + 'px');
  }

  function showSideStatus(key) {
    sideStatusKey = key;
    sideStatus.textContent = key ? t(key) : '';
    sideStatus.hidden = !key;
  }

  function loadSideFrame() {
    if (sideFrame) return;
    if (navigator.onLine === false) { showSideStatus('sideOffline'); return; }
    showSideStatus('sideLoading');
    sideFrame = document.createElement('iframe');
    sideFrame.title = 'MAFY-taulukot';
    sideFrame.referrerPolicy = 'no-referrer';
    // Everything the site needs, but it cannot navigate this page away from the document.
    sideFrame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-modals allow-downloads allow-popups allow-popups-to-escape-sandbox');
    sideFrame.setAttribute('allow', 'clipboard-write');
    sideFrame.addEventListener('load', () => {
      showSideStatus('');
      sideFrame.classList.add('ready');
    });
    sideFrame.src = MAFY_URL;
    sideBody.appendChild(sideFrame);
  }

  /*
   * Opens or closes the split view. velocity: the speed of the hand that threw or let go of the
   * panel (px per second, in the direction it closes), so the slide carries on from it.
   */
  function setSide(open, { remember = true, animate = true, velocity } = {}) {
    open = !!open;
    if (remember) {
      settings.side = open;
      saveSettings();
    }
    mafyButton.setAttribute('aria-pressed', String(open));
    const wasHidden = sidePanel.hidden;
    const wasSplit = document.body.classList.contains('split');
    const glide = animate && !lessMotion.matches;
    const before = paperCenter();
    if (open) {
      if (wasHidden) applySideWidth();
      sidePanel.hidden = false;
      sideLift = -1;
      placeSide();
      loadSideFrame();
    }
    document.body.classList.toggle('split', open);

    if (sideFade) { sideFade.cancel(); sideFade = null; }
    if (glide) {
      if (open && wasHidden) sideShift.set(sideDistance());
      sideShift.to(open ? 0 : sideDistance(), {
        velocity,
        then: open ? null : () => { sidePanel.hidden = true; sideShift.set(0); thawSite(); },
      });
      if (open !== wasSplit) {
        // The page keeps its place on screen for now and glides to the new one.
        paperShift.shift(paperShift.value + before - paperCenter());
        paperShift.to(0, { then: placeOutline });
      }
    } else {
      // Less motion: no sliding, a short fade (from wherever a finger left the sheet).
      paperShift.set(0);
      if (animate && !open && !wasHidden) {
        sideFade = sidePanel.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, easing: 'ease-in', fill: 'forwards' });
        const fade = sideFade;
        fade.onfinish = () => {
          sidePanel.hidden = true;
          sideShift.set(0);
          thawSite();
          fade.cancel();
          if (sideFade === fade) sideFade = null;
        };
      } else {
        sideShift.set(0);
        sidePanel.hidden = !open;
        if (animate && open && wasHidden) {
          sideFade = sidePanel.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' });
        }
      }
      placeOutline();
    }
    if (!resizer.hidden) requestAnimationFrame(placeResizer);
  }

  mafyButton.addEventListener('click', () => setSide(sideShift.target !== 0 || sidePanel.hidden));
  $('#side-close').addEventListener('click', () => setSide(false));
  $('#side-home').addEventListener('click', () => {
    if (!sideFrame) { loadSideFrame(); return; }
    sideFrame.src = MAFY_URL;
  });
  window.addEventListener('online', () => {
    if (!sidePanel.hidden && !sideFrame) loadSideFrame();
  });

  window.addEventListener('scroll', placeSide, { passive: true });
  window.addEventListener('resize', () => {
    if (sidePanel.hidden) return;
    applySideWidth();
    placeSide();
  });
  new ResizeObserver(() => { sideLift = -1; placeSide(); }).observe(dock);

  /*
   * The grip left of the panel: the width follows the hand one to one. Past the narrowest or the
   * widest it gives a little and springs back; thrown (or pulled far) to the right, the tables close.
   * A double click gives the usual width.
   */
  let sideDrag = null;
  sideResizer.addEventListener('pointerdown', e => {
    if (e.button !== 0 || sideShift.target !== 0) return;
    e.preventDefault();
    sideResizer.setPointerCapture(e.pointerId);
    const w = sidePanel.offsetWidth;
    widthMotion.set(w); // caught in mid-motion: it stays where it is
    sideDrag = { x: e.clientX, w, from: sideWidth(), finger: makeTracker(), width: makeTracker(), raw: w, moved: false };
    sideDrag.finger.add(e.timeStamp, e.clientX);
    sideDrag.width.add(e.timeStamp, w);
    document.body.classList.add('resizing-side');
  });
  sideResizer.addEventListener('pointermove', e => {
    if (!sideDrag) return;
    const raw = sideDrag.w + sideDrag.x - e.clientX;
    // A press alone (the first half of a double click) leaves the site uncovered.
    if (!sideDrag.moved) {
      if (Math.abs(raw - sideDrag.w) < 3) return;
      sideDrag.moved = true;
      freezeSite();
    }
    const lo = SIDE_MIN, hi = sideMax();
    let w = raw;
    if (raw < lo) w = lo - rubberband(lo - raw, lo);
    else if (raw > hi) w = hi + rubberband(raw - hi, hi);
    sideDrag.raw = raw;
    sideDrag.finger.add(e.timeStamp, e.clientX);
    sideDrag.width.add(e.timeStamp, w);
    widthMotion.set(w);
  });
  const endSideDrag = e => {
    if (!sideDrag) return;
    const drag = sideDrag;
    sideDrag = null;
    document.body.classList.remove('resizing-side');
    const fingerSpeed = drag.finger.speed(e.timeStamp); // to the right: closing
    if (e.type === 'pointerup' && drag.raw - project(fingerSpeed) < SIDE_MIN - 160) {
      // Thrown away: it slides out at the speed it was thrown, and opens again at its old width.
      settings.sideWidth = drag.from;
      setSide(false, { velocity: Math.max(0, fingerSpeed) });
      return;
    }
    if (!drag.moved) {
      // Caught in mid-motion and let go again: it settles where it was stopped.
      if (siteFrozen) springWidth(Math.max(SIDE_MIN, Math.min(widthMotion.value, sideMax())));
      return;
    }
    const target = Math.max(SIDE_MIN, Math.min(widthMotion.value, sideMax()));
    settings.sideWidth = Math.round(target);
    saveSettings();
    springWidth(target, drag.width.speed(e.timeStamp));
  };
  sideResizer.addEventListener('pointerup', endSideDrag);
  sideResizer.addEventListener('pointercancel', endSideDrag);
  sideResizer.addEventListener('dblclick', () => {
    settings.sideWidth = SIDE_DEFAULT;
    saveSettings();
    springWidth(sideWidth());
  });
  sideResizer.addEventListener('keydown', e => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    settings.sideWidth = widthMotion.target + (e.key === 'ArrowLeft' ? 24 : -24);
    settings.sideWidth = sideWidth();
    saveSettings();
    springWidth(settings.sideWidth);
  });

  // On a phone: the sheet's top bar follows the finger down; let go low enough or fast enough
  // and the sheet goes away, otherwise it springs back up.
  let sheetDrag = null;
  sideHead.addEventListener('pointerdown', e => {
    if (!phoneLayout.matches || e.button !== 0 || e.target.closest('button, a')) return;
    sideHead.setPointerCapture(e.pointerId);
    const from = sideShift.value;
    sideShift.set(from); // caught in mid-motion
    sheetDrag = { y: e.clientY, from, size: sidePanel.offsetHeight, speed: makeTracker() };
    sheetDrag.speed.add(e.timeStamp, from);
    document.body.classList.add('dragging-sheet');
  });
  sideHead.addEventListener('pointermove', e => {
    if (!sheetDrag) return;
    const d = sheetDrag.from + e.clientY - sheetDrag.y;
    // Upwards it is already as high as it goes: it gives a little, and less the further it is pulled.
    const y = d >= 0 ? d : -rubberband(-d, sheetDrag.size / 4);
    sheetDrag.speed.add(e.timeStamp, y);
    sideShift.set(y);
  });
  const endSheetDrag = e => {
    if (!sheetDrag) return;
    const drag = sheetDrag;
    sheetDrag = null;
    document.body.classList.remove('dragging-sheet');
    const speed = drag.speed.speed(e.timeStamp);
    const away = sideShift.value + project(speed) > drag.size / 2;
    setSide(!away, { velocity: speed });
  };
  sideHead.addEventListener('pointerup', endSheetDrag);
  sideHead.addEventListener('pointercancel', endSheetDrag);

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
    // Widths are kept in the page's own pixels; the zoom only changes how big they look.
    const scale = paperScale();
    resizeDrag = { x: e.clientX, w: resizeTarget.getBoundingClientRect().width / scale, scale, moved: false };
    resizer.classList.add('dragging');
    document.body.classList.add('resizing-picture');
  });
  resizer.addEventListener('pointermove', e => {
    if (!resizeDrag || !resizeTarget) return;
    const max = editor.getBoundingClientRect().width / resizeDrag.scale || 2000;
    const w = Math.round(Math.max(MIN_PICTURE, Math.min(max, resizeDrag.w + (e.clientX - resizeDrag.x) / resizeDrag.scale)));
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

  // A font size other than the normal 12 pt.
  function withSize(html, size) {
    const pt = Number(size);
    return pt >= MIN_SIZE && pt <= MAX_SIZE && pt !== 12 ? '<span style="font-size: ' + pt + 'pt">' + html + '</span>' : html;
  }

  function tokensToHtml(tokens) {
    return tokens.map(tok => {
      if (tok.type === 'math') {
        const l = escapeHtml(tok.latex);
        return withSize('<img class="math" data-latex="' + l + '" alt="' + l + '">', tok.s);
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
      return withSize(html, tok.s);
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
    const dropped = Array.from((e.dataTransfer && e.dataTransfer.files) || []);
    // A measurement file opens the data window with its numbers in the table.
    const data = dropped.find(f => /\.(cmbl|gambl|qmbl|xmbl|ods|csv|tsv)$/i.test(f.name));
    if (data && settings.fit !== false) {
      e.preventDefault();
      const at = dropCaret(e);
      if (at) selectRange(at); // the chart goes where the file was dropped
      openFit(null);
      window.ME_FIT.importFile(data);
      return;
    }
    const files = dropped.filter(f => /^image\//.test(f.type));
    if (!files.length) return;
    e.preventDefault();
    dropCaret(e);
    files.forEach(insertImageFile);
  });

  // What is dropped goes where it was dropped.
  function dropCaret(e) {
    let range = null;
    if (document.caretRangeFromPoint) range = document.caretRangeFromPoint(e.clientX, e.clientY);
    else if (document.caretPositionFromPoint) {
      const pos = document.caretPositionFromPoint(e.clientX, e.clientY);
      if (pos) { range = document.createRange(); range.setStart(pos.offsetNode, pos.offset); }
    }
    if (!range || !editor.contains(range.startContainer)) return null;
    savedRange = range;
    return range;
  }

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
    return wrapLines(lines.map(line => Object.assign({ html: line.length ? tokensToHtml(line) : '' }, window.ME_LATEX.lineMeta(line))));
  }

  // Editor HTML from lines: [{ html, h, list, depth, pb }]. Nested lists sit inside their parent list,
  // as the browser makes them when Tab indents an item.
  function wrapLines(entries) {
    let out = '';
    const open = [];
    const closeTo = n => { while (open.length > n) out += '</' + open.pop() + '>'; };
    entries.forEach(e => {
      if (e.list) {
        const tag = e.list === 'ol' ? 'ol' : 'ul';
        const d = Math.max(0, Math.min(8, e.depth | 0));
        closeTo(d + 1);
        if (open.length === d + 1 && open[d] !== tag) closeTo(d);
        while (open.length < d + 1) { out += '<' + tag + '>'; open.push(tag); }
        out += '<li>' + (e.html || '<br>') + '</li>';
        return;
      }
      closeTo(0);
      if (e.pb) out += '<hr class="page-break">';
      else if (e.h) {
        const tag = 'h' + Math.max(1, Math.min(3, e.h | 0));
        out += '<' + tag + '>' + (e.html || '<br>') + '</' + tag + '>';
      } else out += '<div>' + (e.html || '<br>') + '</div>';
    });
    closeTo(0);
    if (!out || /<hr class="page-break">$/.test(out)) out += '<div><br></div>';
    return out;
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

  // A heading, list item or page break says so in a first token { k } (older links simply have none).
  function shareLine(line, toks) {
    const meta = window.ME_LATEX.lineMeta(line);
    if (meta.pb) toks.unshift({ k: 'pb' });
    else if (meta.list) toks.unshift(meta.depth ? { k: meta.list, d: meta.depth } : { k: meta.list });
    else if (meta.h) toks.unshift({ k: 'h' + meta.h });
    return toks;
  }

  function sharedSize(s) {
    const pt = Number(s);
    return pt >= MIN_SIZE && pt <= MAX_SIZE ? pt : undefined;
  }

  async function encodeShare() {
    let skipped = 0;
    const lines = window.ME_LATEX.docToLines(editor).map(line => shareLine(line, line.map(tok => {
      if (tok.type === 'text') {
        const f = (tok.b ? 'b' : '') + (tok.i ? 'i' : '') + (tok.u ? 'u' : '');
        if (!f && !tok.s) return tok.text;
        const o = { x: tok.text };
        if (f) o.f = f;
        if (tok.s) o.s = tok.s;
        return o;
      }
      if (tok.type === 'math') return tok.s ? { m: tok.latex, s: tok.s } : { m: tok.latex };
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
    }).filter(tok => tok !== null)));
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
      const entry = {};
      for (const tok of line.slice(0, 5000)) {
        if (tok && typeof tok.k === 'string') {
          if (tok.k === 'pb') entry.pb = true;
          else if (tok.k === 'ul' || tok.k === 'ol') { entry.list = tok.k; entry.depth = Math.max(0, Math.min(8, Number(tok.d) | 0)); }
          else if (/^h[1-3]$/.test(tok.k)) entry.h = Number(tok.k[1]);
          continue;
        }
        if (typeof tok === 'string') parts.push(tokensToHtml([{ type: 'text', text: tok }]));
        else if (tok && typeof tok.x === 'string') {
          const f = String(tok.f || '');
          parts.push(tokensToHtml([{ type: 'text', text: tok.x, b: f.includes('b'), i: f.includes('i'), u: f.includes('u'), s: sharedSize(tok.s) }]));
        } else if (tok && typeof tok.m === 'string') parts.push(tokensToHtml([{ type: 'math', latex: tok.m.slice(0, 5000), s: sharedSize(tok.s) }]));
        else if (tok && tok.p) {
          const spec = window.ME_PLOT.normalize(tok.p);
          spec.fns = spec.fns.filter(f => f.latex.trim());
          if (!spec.fns.length) continue;
          const res = await window.ME_PLOT.render(spec, { scale: 2 });
          parts.push(figureHtml('plot', spec, res.canvas.toDataURL('image/png'), window.ME_PLOT.DISPLAY_WIDTH, tok.w));
        } else if (tok && tok.d) {
          const spec = window.ME_DRAW.normalize(tok.d);
          await window.ME_DRAW.prepare(spec);
          const res = window.ME_DRAW.render(spec, 2);
          if (res) parts.push(figureHtml('drawing', spec, res.canvas.toDataURL('image/png'), res.width, tok.w));
        } else if (tok && tok.q) {
          const spec = window.ME_FIT.normalize(tok.q);
          if (!spec.rows.length) continue;
          const res = await window.ME_FIT.render(spec, { scale: 2 });
          parts.push(figureHtml('fit', spec, res.canvas.toDataURL('image/png'), window.ME_FIT.DISPLAY_WIDTH, tok.w));
        }
      }
      entry.html = parts.join('');
      out.push(entry);
    }
    return wrapLines(out);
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

  // The PDF is made from a copy of the page itself, so lines, headings, lists, sizes and pictures
  // come out as they are on screen; every line is kept whole across page ends, as the page view shows.
  // As in Google Docs, the name is the file name and is not printed on the page.
  function buildPrintable() {
    const page = document.createElement('div');
    page.className = 'pdf-page';
    const copy = editor.cloneNode(true);
    $$('.math-editor', copy).forEach(w => w.remove());
    $$('[contenteditable]', copy).forEach(el => el.removeAttribute('contenteditable'));
    $$('img.math', copy).forEach(img => {
      if (img.getAttribute('src')) return;
      const latex = img.dataset.latex || img.alt;
      if (latex) renderLatex(latex).then(r => applyRender(img, r)).catch(() => {});
    });
    while (copy.firstChild) page.appendChild(copy.firstChild);
    collectUnits(page).forEach(u => { if (!u.pb) u.el.classList.add('pl'); });
    return page;
  }

  // "1 / 3" in the middle of each page's bottom margin, as on screen.
  function addPageNumbers(pdf) {
    const n = pdf.internal.getNumberOfPages();
    const w = pdf.internal.pageSize.getWidth();
    const h = pdf.internal.pageSize.getHeight();
    for (let i = 1; i <= n; i++) {
      pdf.setPage(i);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(9);
      pdf.setTextColor(110, 110, 110);
      pdf.text(i + ' / ' + n, w / 2, h - 9, { align: 'center', baseline: 'middle' });
    }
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
        margin: [18, 16, 18, 16],
        filename,
        image: { type: 'jpeg', quality: 0.96 },
        // scrollX/Y 0: otherwise a scrolled page shifts the picture down, leaving blank pages and cutting the end.
        html2canvas: { scale: 2, backgroundColor: '#ffffff', useCORS: true, logging: false, scrollX: 0, scrollY: 0 },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
        pagebreak: { mode: ['css'], avoid: ['.pl'] }
      }).from(page).toPdf().get('pdf').then(pdf => {
        if (settings.pageNumbers !== false) addPageNumbers(pdf);
      }).outputPdf('blob');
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
  $('#mafy-enabled').addEventListener('change', e => {
    settings.mafy = e.target.checked;
    saveSettings();
    applyToolSettings();
  });
  $('#page-numbers').addEventListener('change', e => {
    settings.pageNumbers = e.target.checked;
    saveSettings();
    applyPageNumbers();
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
    toMathQuill,
    isLossy,
    locale: () => t('htmlLang'),
    loadZip: () => loadScript(LIBS.jszip).then(() => window.JSZip)
  };
  window.ME_PLOT.init(figureEnv);
  window.ME_DRAW.init(figureEnv);
  window.ME_FIT.init(figureEnv);

  buildToolbar();
  editor.innerHTML = '<div><br></div>';
  applyZoom();
  applyPageNumbers();
  // On a phone the outline would cover the page, so it opens only when asked for.
  setOutline(!!settings.outline && window.innerWidth > 760, false);
  // The same for the split view.
  setSide(!!settings.side && settings.mafy !== false && window.innerWidth > 760, { remember: false, animate: false });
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
