/*
 * ChatGPT Bulk Manager — page bridge (MAIN world)
 *
 * Runs in the page's own JavaScript context so every request is made exactly
 * like the ChatGPT app itself would: real origin, real cookies, real fetch
 * metadata. The isolated content script orchestrates the UI and talks to this
 * file through window.postMessage.
 *
 * Actions:
 *   ping                      -> { ok: true }
 *   list    { archived }      -> { items: [{ id, title, create_time, update_time, is_archived }] }
 *   archive { id }            -> PATCH { is_archived: true }
 *   unarchive { id }          -> PATCH { is_archived: false }
 *   delete  { id }            -> DELETE, fallback to PATCH { is_visible: false }
 */
(() => {
  'use strict';
  if (window.__cgbmBridge) return;
  window.__cgbmBridge = true;

  const NS = 'cgbm';
  const API = '/backend-api';
  const ID_RE = /^[0-9A-Za-z_-]{8,128}$/;

  let token = null;
  let tokenExp = 0;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function getToken(force) {
    if (!force && token && Date.now() < tokenExp) return token;
    const res = await fetch('/api/auth/session', {
      credentials: 'include',
      cache: 'no-store',
      headers: { accept: 'application/json' },
    });
    if (!res.ok) throw new Error('session-http-' + res.status);
    const data = await res.json();
    if (!data || typeof data.accessToken !== 'string' || !data.accessToken) {
      throw new Error('no-session-token');
    }
    token = data.accessToken;
    tokenExp = Date.now() + 4 * 60 * 1000;
    return token;
  }

  async function api(path, options = {}) {
    const { method = 'GET', body, retries = 3 } = options;
    let attempt = 0;
    let refreshed = false;

    for (;;) {
      const bearer = await getToken(refreshed);
      refreshed = false;

      let res;
      try {
        res = await fetch(path, {
          method,
          credentials: 'include',
          cache: 'no-store',
          headers: {
            accept: 'application/json',
            authorization: 'Bearer ' + bearer,
            ...(body ? { 'content-type': 'application/json' } : {}),
          },
          ...(body ? { body: JSON.stringify(body) } : {}),
        });
      } catch (err) {
        if (attempt++ < retries) {
          await sleep(500 * Math.pow(2, attempt - 1));
          continue;
        }
        throw new Error('network: ' + (err && err.message ? err.message : err));
      }

      if (res.status === 401 && !refreshed) {
        refreshed = true;
        token = null;
        continue;
      }

      if ((res.status === 429 || res.status >= 500) && attempt++ < retries) {
        await sleep(600 * Math.pow(2, attempt - 1));
        continue;
      }

      const text = await res.text();
      let data = null;
      if (text) {
        try {
          data = JSON.parse(text);
        } catch {
          data = text;
        }
      }
      return { ok: res.ok, status: res.status, data };
    }
  }

  function successOf(result) {
    // The endpoint answers with { success: true } — a 200 with success:false is a failure.
    if (!result.ok) return false;
    const d = result.data;
    if (d && typeof d === 'object' && d.success === false) return false;
    return true;
  }

  async function listConversations({ archived = false } = {}) {
    const items = [];
    const limit = 100;
    const max = 5000;
    let offset = 0;

    for (;;) {
      const qs = new URLSearchParams({
        offset: String(offset),
        limit: String(limit),
        order: 'updated',
      });
      if (archived) qs.set('is_archived', 'true');

      const res = await api(`${API}/conversations?${qs}`);
      if (!res.ok) throw new Error('list-http-' + res.status);

      const page = res.data && Array.isArray(res.data.items) ? res.data.items : [];
      for (const c of page) {
        if (!c || !c.id) continue;
        items.push({
          id: String(c.id),
          title: typeof c.title === 'string' ? c.title : '',
          create_time: c.create_time || null,
          update_time: c.update_time || null,
          is_archived: !!c.is_archived,
        });
      }

      const total = typeof res.data?.total === 'number' ? res.data.total : null;
      offset += page.length;
      if (!page.length || page.length < limit) break;
      if (total !== null && offset >= total) break;
      if (items.length >= max) break;
      await sleep(80);
    }

    return { items, total: items.length };
  }

  async function setArchived(id, archived) {
    const res = await api(`${API}/conversation/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: { is_archived: !!archived },
    });
    if (!successOf(res)) throw new Error('archive-http-' + res.status);
    return { archived: !!archived };
  }

  async function removeConversation(id) {
    const path = `${API}/conversation/${encodeURIComponent(id)}`;

    const first = await api(path, { method: 'DELETE' });
    if (successOf(first)) return { via: 'DELETE' };

    // Older / alternate backend versions only expose the hide endpoint.
    const second = await api(path, { method: 'PATCH', body: { is_visible: false } });
    if (successOf(second)) return { via: 'PATCH' };

    throw new Error(`delete-http-${first.status}/${second.status}`);
  }

  function reply(payload) {
    window.postMessage({ __cgbm: NS, dir: 'res', ...payload }, location.origin);
  }

  async function handle(action, payload) {
    if (action === 'ping') return { ok: true };

    if (action === 'list') {
      return await listConversations({ archived: !!(payload && payload.archived) });
    }

    if (action === 'archive' || action === 'unarchive') {
      const id = payload && payload.id;
      if (!ID_RE.test(String(id || ''))) throw new Error('bad-id');
      return await setArchived(String(id), action === 'archive');
    }

    if (action === 'delete') {
      const id = payload && payload.id;
      if (!ID_RE.test(String(id || ''))) throw new Error('bad-id');
      return await removeConversation(String(id));
    }

    throw new Error('unknown-action');
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    if (event.origin !== location.origin) return;
    const msg = event.data;
    if (!msg || msg.__cgbm !== NS || msg.dir !== 'req') return;

    const { id, action, payload } = msg;
    if (!id) return;

    Promise.resolve()
      .then(() => handle(action, payload))
      .then((data) => reply({ id, ok: true, data }))
      .catch((err) => reply({ id, ok: false, error: String((err && err.message) || err) }));
  });
})();
