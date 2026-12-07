/*
 * ChatGPT Bulk Manager — content script (isolated world)
 *
 * Adds a checkbox in front of every conversation in the sidebar and a floating
 * action bar (archive / delete). All API work happens in page-bridge.js, in the
 * page's own context.
 */
(() => {
  'use strict';
  if (window.__cgbmContent) return;
  window.__cgbmContent = true;

  const NS = 'cgbm';
  const STORE_KEY = 'enabled';
  const REQ_DELAY = 130;
  const hasChrome = typeof chrome !== 'undefined' && !!(chrome.storage && chrome.storage.local);

  const LANG = String(navigator.language || document.documentElement.lang || 'en')
    .toLowerCase()
    .startsWith('fr')
    ? 'fr'
    : 'en';

  const DICT = {
    fr: {
      toggle: 'Sélection',
      hint: 'Sélection multiple — archiver / supprimer en lot',
      selected: (n) => (n === 1 ? '1 conversation sélectionnée' : `${n} conversations sélectionnées`),
      all: 'Tout',
      allTitle: 'Sélectionner toutes les conversations non archivées',
      none: 'Aucun',
      noneTitle: 'Tout désélectionner',
      archive: 'Archiver',
      archiveTitle: 'Archiver les conversations sélectionnées',
      del: 'Supprimer',
      delTitle: 'Supprimer définitivement les conversations sélectionnées',
      clear: 'Vider la sélection',
      selectTitle: 'Sélectionner cette conversation',
      confirm: (n) => (n === 1 ? 'Supprimer cette conversation ?' : `Supprimer ${n} conversations ?`),
      confirmBody:
        'Cette action est définitive : les conversations seront supprimées de votre compte ChatGPT et ne pourront pas être restaurées.',
      cancel: 'Annuler',
      confirmBtn: (n) => (n === 1 ? 'Supprimer' : `Supprimer ${n}`),
      archiving: 'Archivage',
      deleting: 'Suppression',
      stop: 'Arrêter',
      doneA: (n) => (n === 1 ? '1 conversation archivée' : `${n} conversations archivées`),
      doneD: (n) => (n === 1 ? '1 conversation supprimée' : `${n} conversations supprimées`),
      partial: (ok, fail) => `${ok} réussie(s) · ${fail} échec(s)`,
      stopped: (n) => `Interrompu — ${n} conversation(s) traitée(s)`,
      listFail: 'Liste complète indisponible : seules les conversations affichées ont été sélectionnées.',
      noSession: 'Session ChatGPT introuvable. Vérifiez que vous êtes connecté, puis rechargez la page.',
      noBridge: 'Connexion à la page impossible. Rechargez chatgpt.com.',
      nothing: 'Aucune conversation sélectionnée',
    },
    en: {
      toggle: 'Select',
      hint: 'Multi-select — bulk archive / delete',
      selected: (n) => (n === 1 ? '1 conversation selected' : `${n} conversations selected`),
      all: 'All',
      allTitle: 'Select every non-archived conversation',
      none: 'None',
      noneTitle: 'Clear the selection',
      archive: 'Archive',
      archiveTitle: 'Archive selected conversations',
      del: 'Delete',
      delTitle: 'Permanently delete selected conversations',
      clear: 'Clear selection',
      selectTitle: 'Select this conversation',
      confirm: (n) => (n === 1 ? 'Delete this conversation?' : `Delete ${n} conversations?`),
      confirmBody:
        'This cannot be undone. The conversations will be deleted from your ChatGPT account and cannot be restored.',
      cancel: 'Cancel',
      confirmBtn: (n) => (n === 1 ? 'Delete' : `Delete ${n}`),
      archiving: 'Archiving',
      deleting: 'Deleting',
      stop: 'Stop',
      doneA: (n) => (n === 1 ? '1 conversation archived' : `${n} conversations archived`),
      doneD: (n) => (n === 1 ? '1 conversation deleted' : `${n} conversations deleted`),
      partial: (ok, fail) => `${ok} succeeded · ${fail} failed`,
      stopped: (n) => `Stopped — ${n} conversation(s) processed`,
      listFail: 'Full list unavailable: only the conversations currently displayed were selected.',
      noSession: 'ChatGPT session not found. Make sure you are signed in, then reload the page.',
      noBridge: 'Could not reach the page. Reload chatgpt.com.',
      nothing: 'No conversation selected',
    },
  };

  const T = (key, ...args) => {
    const v = DICT[LANG][key];
    return typeof v === 'function' ? v(...args) : v;
  };

  /* ------------------------------------------------------------------ state */

  let enabled = true;
  let running = false;
  let abort = false;
  let selectingAll = false;
  const selected = new Set();
  let allIds = null; // full active history, fetched on demand
  let allIdsAt = 0;
  const removedIds = new Set(); // already archived/deleted, keep their rows hidden

  /* ---------------------------------------------------------------- helpers */

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const mk = (tag, cls, html) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  };
  // Conversation URLs come in two shapes: /c/<id> for a regular chat and
  // /g/<project>/c/<id> for a chat stored inside a project. Both must be
  // selectable, otherwise project chats silently have no checkbox.
  const CONV_HREF = /^\/(?:c|g\/[^/]+\/c)\/([^/?#]+)/;
  const CONV_LINK_SEL = 'a[href^="/c/"], a[href^="/g/"]';
  const convId = (a) => {
    const m = (a.getAttribute('href') || '').match(CONV_HREF);
    return m ? m[1] : null;
  };
  const convAnchors = (root) => Array.from(root.querySelectorAll(CONV_LINK_SEL)).filter((a) => convId(a));
  /* --------------------------------------------------------------- settings */

  const store = {
    get() {
      return new Promise((resolve) => {
        try {
          if (hasChrome) {
            chrome.storage.local.get({ [STORE_KEY]: true }, (v) => resolve(v[STORE_KEY] !== false));
          } else {
            resolve(localStorage.getItem(NS + '-enabled') !== '0');
          }
        } catch {
          resolve(true);
        }
      });
    },
    set(value) {
      try {
        if (hasChrome) chrome.storage.local.set({ [STORE_KEY]: value });
        else localStorage.setItem(NS + '-enabled', value ? '1' : '0');
      } catch {
        /* ignore */
      }
    },
  };

  /* ----------------------------------------------------------- page bridge */

  let seq = 0;
  const pending = new Map();

  function pageCall(action, payload, timeout = 45000) {
    return new Promise((resolve, reject) => {
      const id = `${++seq}-${Math.random().toString(36).slice(2, 8)}`;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error('bridge-timeout'));
      }, timeout);
      pending.set(id, { resolve, reject, timer });
      window.postMessage({ __cgbm: NS, dir: 'req', id, action, payload }, location.origin);
    });
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const msg = event.data;
    if (!msg || msg.__cgbm !== NS || msg.dir !== 'res') return;
    const waiter = pending.get(msg.id);
    if (!waiter) return;
    clearTimeout(waiter.timer);
    pending.delete(msg.id);
    if (msg.ok) waiter.resolve(msg.data);
    else waiter.reject(new Error(msg.error || 'bridge-error'));
  });

  /* ------------------------------------------------------------------ theme */

  function isDark() {
    const root = document.documentElement;
    if (root.classList.contains('dark') || root.dataset.theme === 'dark') return true;
    if (root.dataset.theme === 'light' || root.classList.contains('light')) return false;
    const bg = getComputedStyle(document.body).backgroundColor;
    const parts = bg.match(/[\d.]+/g);
    if (!parts || parts.length < 3) return false;
    const [r, g, b] = parts.map(Number);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b < 110;
  }

  function applyTheme() {
    const dark = isDark();
    document.documentElement.classList.toggle('cgbm-dark', dark);
    document.documentElement.classList.toggle('cgbm-light', !dark);
  }

  /* ------------------------------------------------------- sidebar scraping */

  function sidebarLinks() {
    const out = [];
    const maxLeft = Math.min(560, window.innerWidth * 0.6);
    for (const a of document.querySelectorAll(CONV_LINK_SEL)) {
      if (a.closest('.cgbm-ui')) continue;
      if (a.closest('main, article, [role="main"]')) continue;
      if (!convId(a)) continue;
      const r = a.getBoundingClientRect();
      if (r.width < 40 || r.height < 8) continue;
      // Left of the content area, or clearly inside the history navigation.
      // The second case keeps sidebars docked on the right (and narrow windows)
      // working: the old geometry test alone could reject every row.
      const inNav = a.closest('nav, [role="navigation"], #history, [data-testid*="history"]');
      if (r.left > maxLeft && !inNav) continue;
      out.push(a);
    }
    return out;
  }

  function injectBox(anchor) {
    const id = convId(anchor);
    if (!id) return;

    let box = anchor.querySelector(':scope > .cgbm-box');
    if (!box || box.dataset.cgbmId !== id) {
      if (box) box.remove();
      box = mk('span', 'cgbm-box');
      box.dataset.cgbmId = id;
      const input = mk('input', 'cgbm-check');
      input.type = 'checkbox';
      input.tabIndex = -1;
      input.setAttribute('aria-label', T('selectTitle'));
      box.appendChild(input);
      anchor.prepend(box);
      anchor.classList.add('cgbm-has-box');

      // The box is an absolutely positioned strip covering the left edge of
      // the row (see content.css): the whole strip is a dead zone, so a click
      // "next to" the checkbox can never fall through to the link.
      if (getComputedStyle(anchor).position === 'static') anchor.classList.add('cgbm-pos');

      // Belt and braces for mouse, touch and drag gestures.
      for (const type of ['pointerdown', 'mousedown', 'mouseup', 'dblclick']) {
        box.addEventListener(
          type,
          (e) => {
            e.stopPropagation();
          },
          true
        );
      }
      box.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const input2 = box.querySelector('input');
        const next = !input2.checked;
        input2.checked = next;
        setSelected(id, next);
      });
    }

    const input = box.querySelector('input');
    if (input) input.checked = selected.has(id);
    box.classList.toggle('cgbm-on', selected.has(id));
    anchor.classList.toggle('cgbm-selected', selected.has(id));
  }

  /* -------------------------------------------------------------- selection */

  function setSelected(id, on) {
    if (on) selected.add(id);
    else selected.delete(id);
    syncBoxes();
    renderBar();
    updateToggleCount();
  }

  function syncBoxes() {
    for (const box of document.querySelectorAll('.cgbm-box')) {
      const id = box.dataset.cgbmId;
      const on = selected.has(id);
      const input = box.querySelector('input');
      if (input) input.checked = on;
      box.classList.toggle('cgbm-on', on);
      const anchor = box.parentElement;
      if (anchor) anchor.classList.toggle('cgbm-selected', on);
    }
  }

  /* ------------------------------------------------------------------ toast */

  let toastTimer = null;
  function toast(message, kind = 'ok', ms = 6500) {
    let node = document.getElementById('cgbm-toast');
    if (!node) {
      node = mk('div', 'cgbm-ui cgbm-toast');
      node.id = 'cgbm-toast';
      document.body.appendChild(node);
    }
    node.textContent = message;
    node.dataset.kind = kind;
    node.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      node.hidden = true;
    }, ms);
  }

  /* -------------------------------------------------------------------- bar */

  function ensureBar() {
    let node = document.getElementById('cgbm-bar');
    if (node && node.isConnected) return node;

    node = mk('div', 'cgbm-ui cgbm-bar');
    node.id = 'cgbm-bar';
    node.hidden = true;
    node.innerHTML = `
      <span class="cgbm-count"></span>
      <div class="cgbm-actions">
        <button type="button" data-act="archive" title="${esc(T('archiveTitle'))}">${esc(T('archive'))}</button>
        <button type="button" data-act="delete" class="cgbm-danger" title="${esc(T('delTitle'))}">${esc(T('del'))}</button>
        <button type="button" data-act="clear" class="cgbm-icon" title="${esc(T('clear'))}" aria-label="${esc(T('clear'))}">✕</button>
      </div>
      <div class="cgbm-progress" hidden>
        <span class="cgbm-progress-label"></span>
        <div class="cgbm-line"><i></i></div>
        <button type="button" data-act="stop">${esc(T('stop'))}</button>
      </div>`;

    node.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-act]');
      if (!btn) return;
      e.preventDefault();
      const act = btn.dataset.act;
      if (act === 'archive') doAll('archive');
      else if (act === 'delete') doAll('delete');
      else if (act === 'clear') {
        selected.clear();
        syncBoxes();
        renderBar();
        updateToggleCount();
      } else if (act === 'stop') {
        abort = true;
        btn.disabled = true;
      }
    });

    document.body.appendChild(node);
    return node;
  }

  function barParts() {
    const node = ensureBar();
    return {
      node,
      count: node.querySelector('.cgbm-count'),
      actions: node.querySelector('.cgbm-actions'),
      progress: node.querySelector('.cgbm-progress'),
      progressLabel: node.querySelector('.cgbm-progress-label'),
      line: node.querySelector('.cgbm-line i'),
    };
  }

  function renderBar() {
    if (running) return;
    const { node, count, actions, progress } = barParts();
    const n = selected.size;
    node.hidden = !enabled || n === 0;
    actions.hidden = false;
    progress.hidden = true;
    updateAllButton();
    if (n === 0) {
      count.textContent = '';
      return;
    }
    count.textContent = T('selected', n);
  }

  function renderProgress(done, total, kind) {
    const { node, count, actions, progress, progressLabel, line } = barParts();
    node.hidden = false;
    actions.hidden = true;
    progress.hidden = false;
    count.textContent = T(kind === 'delete' ? 'deleting' : 'archiving');
    progressLabel.textContent = `${done} / ${total}`;
    line.style.width = (total ? (done / total) * 100 : 0) + '%';
  }

  /* --------------------------------------------------------------- toggle UI */

  function updateToggleCount() {
    const node = document.getElementById('cgbm-toggle-el');
    if (!node) return;
    const counter = node.querySelector('.cgbm-toggle-count');
    if (!counter) return;
    counter.textContent = selected.size ? String(selected.size) : '';
    counter.hidden = selected.size === 0;
  }

  function buildToggle() {
    const node = mk('div', 'cgbm-ui cgbm-toggle');
    node.id = 'cgbm-toggle-el';
    node.title = T('hint');
    node.innerHTML = `
      <label class="cgbm-switch">
        <input type="checkbox" class="cgbm-master" ${enabled ? 'checked' : ''} />
        <span class="cgbm-track" aria-hidden="true"><span class="cgbm-dot"></span></span>
        <span class="cgbm-label">${esc(T('toggle'))}</span>
      </label>
      <span class="cgbm-toggle-count" hidden></span>
      <button type="button" class="cgbm-all" data-act="all" title="${esc(T('allTitle'))}">${esc(T('all'))}</button>`;

    node.addEventListener('click', (e) => {
      const all = e.target.closest('[data-act="all"]');
      if (all) {
        e.preventDefault();
        e.stopPropagation();
        toggleAll();
        return;
      }
      if (e.target.closest('.cgbm-switch')) return;
      const master = node.querySelector('.cgbm-master');
      master.checked = !master.checked;
      setEnabled(master.checked);
    });

    node.addEventListener('change', (e) => {
      if (e.target.classList.contains('cgbm-master')) setEnabled(e.target.checked);
    });

    return node;
  }

  function ensureToggle(links) {
    let node = document.getElementById('cgbm-toggle-el');
    if (node && node.isConnected) {
      node.querySelector('.cgbm-master').checked = enabled;
      updateToggleCount();
      return;
    }
    if (!links.length) return;

    node = buildToggle();

    // Insert right above the first conversation row.
    let anchorNode = links[0];
    const peers = links.slice(1, 8);
    while (
      anchorNode.parentElement &&
      anchorNode.parentElement !== document.body &&
      !peers.every((p) => anchorNode.parentElement.contains(p))
    ) {
      anchorNode = anchorNode.parentElement;
    }
    const parent = anchorNode.parentElement;
    if (!parent || parent === document.body) {
      node.classList.add('cgbm-toggle-float');
      document.body.appendChild(node);
      return;
    }
    parent.insertBefore(node, anchorNode);
    updateToggleCount();
  }

  function setEnabled(value) {
    enabled = value;
    store.set(value);
    scan();
  }

  /* ------------------------------------------------------------------ modal */

  function confirmDelete(n) {
    return new Promise((resolve) => {
      const overlay = mk('div', 'cgbm-ui cgbm-overlay');
      const card = mk('div', 'cgbm-card');
      card.setAttribute('role', 'dialog');
      card.setAttribute('aria-modal', 'true');
      card.innerHTML = `
        <h3>${esc(T('confirm', n))}</h3>
        <p>${esc(T('confirmBody'))}</p>
        <div class="cgbm-modal-actions">
          <button type="button" class="cgbm-btn" data-v="0">${esc(T('cancel'))}</button>
          <button type="button" class="cgbm-btn cgbm-danger" data-v="1">${esc(T('confirmBtn', n))}</button>
        </div>`;
      overlay.appendChild(card);
      document.body.appendChild(overlay);
      applyTheme();

      const close = (value) => {
        overlay.remove();
        document.removeEventListener('keydown', onKey, true);
        resolve(value);
      };
      const onKey = (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          close(false);
        }
      };
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) close(false);
      });
      card.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-v]');
        if (btn) close(btn.dataset.v === '1');
      });
      document.addEventListener('keydown', onKey, true);
      setTimeout(() => card.querySelector('.cgbm-danger')?.focus(), 40);
    });
  }

  /* ---------------------------------------------------------------- actions */

  function hideRow(anchor) {
    if (!anchor || !anchor.isConnected) return;

    // Climb to the outer row element. A row may contain several links to the
    // *same* conversation (duplicated link for the hover menu), so compare ids,
    // not link count.
    let row = anchor;
    for (let i = 0; i < 4; i++) {
      const parent = row.parentElement;
      if (!parent || parent === document.body) break;
      if (parent.querySelector('.cgbm-bar, .cgbm-toggle')) break;
      const ids = new Set();
      for (const a of convAnchors(parent)) {
        const id = convId(a);
        if (id) ids.add(id);
      }
      if (ids.size > 1) break;
      row = parent;
    }
    row.classList.add('cgbm-hidden');

    // Some layouts keep the row's outer box in the flow (padding, hover menu):
    // collapse those wrappers too, as long as no other conversation lives there.
    let box = row.parentElement;
    for (let i = 0; i < 3 && box && box !== document.body; i++) {
      if (box.querySelector('.cgbm-bar, .cgbm-toggle')) break;
      if (convAnchors(box).some((a) => !a.closest('.cgbm-hidden'))) break;
      const rect = box.getBoundingClientRect();
      if (rect.height < 4 || rect.height > 220) break;
      box.classList.add('cgbm-hidden');
      box = box.parentElement;
    }
  }

  function buildRowIndex() {
    const index = new Map();
    for (const a of convAnchors(document)) {
      const id = convId(a);
      if (id && !index.has(id)) index.set(id, a);
    }
    return index;
  }

  function currentConversationId() {
    const m = location.pathname.match(/^\/(?:c|g\/[^/]+\/c)\/([^/?#]+)/);
    return m ? m[1] : null;
  }

  function goToNewChat() {
    const direct = document.querySelector(
      'a[data-testid="create-new-chat-button"], button[data-testid="create-new-chat-button"], #create-new-chat-button'
    );
    if (direct) {
      direct.click();
      return;
    }

    for (const node of document.querySelectorAll('a, button')) {
      const text = (node.textContent || '').replace(/\s+/g, ' ').trim();
      if (text !== 'Nouveau chat' && text !== 'New chat' && text !== 'Nouveau Chat') continue;
      const rect = node.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        node.click();
        return;
      }
    }
    // No control found: doAll() falls back to a real navigation once the run is over.
  }

  function everythingSelected() {
    if (!allIds || allIds.size === 0) return false;
    if (selected.size === 0) return false;
    for (const id of allIds) if (!selected.has(id)) return false;
    for (const a of sidebarLinks()) {
      const id = convId(a);
      if (id && !selected.has(id)) return false;
    }
    return true;
  }

  function updateAllButton() {
    const btn = document.querySelector('#cgbm-toggle-el [data-act="all"]');
    if (!btn || selectingAll) return;
    const all = everythingSelected();
    btn.textContent = all ? T('none') : T('all');
    btn.title = all ? T('noneTitle') : T('allTitle');
    btn.setAttribute('aria-pressed', all ? 'true' : 'false');
  }

  async function toggleAll() {
    if (selectingAll || running) return;
    selectingAll = true;

    const allBtn = document.querySelector('#cgbm-toggle-el [data-act="all"]');
    if (allBtn) {
      allBtn.disabled = true;
      allBtn.textContent = '…';
    }

    // Everything currently rendered (works in every view, incl. archived).
    const rendered = sidebarLinks().map((a) => convId(a)).filter(Boolean);

    // Fetch the full active history once, so virtualized / scrolled-out rows
    // count too. Cached for two minutes, reset after a bulk run.
    if (!allIds || Date.now() - allIdsAt > 120000) {
      try {
        const data = await pageCall('list', { archived: false }, 60000);
        const ids = (data && Array.isArray(data.items) ? data.items : [])
          .map((c) => c && c.id)
          .filter(Boolean)
          .map(String);
        if (!ids.length) throw new Error('empty-list');
        allIds = new Set(ids);
        rendered.forEach((id) => allIds.add(id));
        allIdsAt = Date.now();
      } catch (err) {
        console.warn('[CGBM] list failed', err);
        allIds = new Set(rendered);
        allIdsAt = Date.now();
        toast(T('listFail'), 'warn', 8000);
      }
    } else {
      rendered.forEach((id) => allIds.add(id));
    }

    const all = everythingSelected();
    if (all) selected.clear();
    else allIds.forEach((id) => selected.add(id));

    selectingAll = false;
    if (allBtn) allBtn.disabled = false;
    syncBoxes();
    renderBar();
    updateToggleCount();
    updateAllButton();
  }

  async function doAll(kind) {
    if (running || selectingAll) return;
    const ids = Array.from(selected);
    if (!ids.length) {
      toast(T('nothing'), 'warn');
      return;
    }

    if (kind === 'delete') {
      const confirmed = await confirmDelete(ids.length);
      if (!confirmed) return;
    }

    running = true;
    abort = false;
    renderProgress(0, ids.length, kind);

    const failures = [];
    const rows = buildRowIndex();
    let ok = 0;

    for (let i = 0; i < ids.length; i++) {
      if (abort) break;
      const id = ids[i];
      try {
        await pageCall(kind === 'delete' ? 'delete' : 'archive', { id });
        ok += 1;
        selected.delete(id);
        removedIds.add(id);
        const anchor = rows.get(id);
        if (anchor) hideRow(anchor);
        if (kind === 'delete' && currentConversationId() === id) goToNewChat();
      } catch (err) {
        failures.push({ id, error: String((err && err.message) || err) });
        console.warn('[CGBM]', kind, id, err);
      }
      renderProgress(i + 1, ids.length, kind);
      if (i < ids.length - 1 && !abort) await sleep(REQ_DELAY + Math.random() * 70);
    }

    running = false;
    allIds = null; // the history changed: refetch on the next "All"

    // Safety net: some layouts have no reachable "New chat" control, in which
    // case we are still displaying a conversation that no longer exists.
    const stillOpen = currentConversationId();
    if (stillOpen && removedIds.has(stillOpen)) {
      setTimeout(() => {
        if (currentConversationId() === stillOpen) location.replace('/');
      }, 500);
    }

    if (failures.length === 0) {
      toast(abort ? T('stopped', ok) : kind === 'delete' ? T('doneD', ok) : T('doneA', ok), abort ? 'warn' : 'ok');
    } else if (ok === 0 && failures.length === 1 && /session|bridge|timeout|no-token/i.test(failures[0].error)) {
      toast(/bridge|timeout/i.test(failures[0].error) ? T('noBridge') : T('noSession'), 'err', 9000);
    } else {
      toast(T('partial', ok, failures.length), failures.length ? 'err' : 'ok', 9000);
    }

    renderBar();
    updateToggleCount();
  }

  /* ------------------------------------------------------------------- scan */

  function scan() {
    if (!document.body) return;
    applyTheme();

    const links = sidebarLinks();

    if (enabled) {
      document.documentElement.classList.add('cgbm-enabled');
      for (const link of links) {
        const id = convId(link);
        if (id && removedIds.has(id)) {
          hideRow(link);
          continue;
        }
        injectBox(link);
      }
    } else {
      document.documentElement.classList.remove('cgbm-enabled');
      document.querySelectorAll('.cgbm-box').forEach((b) => b.remove());
      document.querySelectorAll('.cgbm-has-box').forEach((a) => {
        a.classList.remove('cgbm-has-box', 'cgbm-selected', 'cgbm-pos');
      });
    }

    ensureToggle(links);

    if (document.getElementById('cgbm-bar')) renderBar();
  }

  /* --------------------------------------------------------------- observers */

  let scanTimer = null;
  function scheduleScan() {
    if (scanTimer) return;
    scanTimer = setTimeout(() => {
      scanTimer = null;
      if (!running) scan();
    }, 120);
  }

  function startObservers() {
    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type === 'attributes') {
          if (m.target.tagName === 'A') {
            scheduleScan();
            return;
          }
          continue;
        }
        const nodes = [...m.addedNodes, ...m.removedNodes];
        for (const n of nodes) {
          if (n.nodeType !== 1) continue;
          if (n.classList && (n.classList.contains('cgbm-ui') || n.classList.contains('cgbm-box'))) continue;
          scheduleScan();
          return;
        }
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['href'],
    });

    // ChatGPT switches theme by toggling classes on <html>.
    new MutationObserver(applyTheme).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-theme', 'style'],
    });

    window.addEventListener('resize', scheduleScan, { passive: true });

    // Virtualized sidebars render rows while scrolling: pick them up quickly,
    // without rescanning on every scroll of the (long) conversation thread.
    window.addEventListener(
      'scroll',
      (e) => {
        const t = e.target;
        if (!t || t.nodeType !== 1) return;
        if (t.closest('nav, [role="navigation"], #history')) return scheduleScan();
        if (t.querySelector(':scope a[href^="/c/"], :scope a[href^="/g/"]')) scheduleScan();
      },
      { passive: true, capture: true }
    );

    // Safety net: sidebars can open/close with CSS only, React sometimes
    // replaces the whole list without telling us, and rows can be inserted
    // after a delay (new chat, project expansion).
    setInterval(() => {
      if (!running && enabled) scan();
    }, 1200);
  }

  /* ---------------------------------------------------------------- startup */

  async function init() {
    enabled = await store.get();
    applyTheme();
    scan();
    startObservers();

    if (hasChrome && chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local' || !changes[STORE_KEY]) return;
        enabled = changes[STORE_KEY].newValue !== false;
        scan();
      });
    }
  }

  init();
})();
