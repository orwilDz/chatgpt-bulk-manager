/*
 * Fake ChatGPT backend for test/mock.html.
 * Speaks the same window.postMessage protocol as src/page-bridge.js.
 */
(() => {
  const NS = 'cgbm';

  const TITLES = [
    'Refonte du site vitrine',
    'Idées de noms pour la marque',
    'Corriger une fuite mémoire en Rust',
    'Recette : tarte au citron meringuée',
    'Plan de révision pour l’examen',
    'Traduire un contrat en anglais',
    'Débat : tabs vs espaces',
    'Analyse de logs nginx',
    'Roadmap produit T3',
    'Expliquer les hooks React à ma sœur',
    'Itinéraire 3 jours à Lisbonne',
    'Optimiser une requête PostgreSQL',
    'Lettre de motivation — designer',
    'Résumé du livre « Deep Work »',
    'Comparatif des hébergeurs VPS',
    'Script bash pour sauvegardes',
    'Nom de domaine .fr ou .com ?',
    'Structurer un mémoire',
    'Corriger un bug de fuseau horaire',
    'Idées cadeaux moins de 30 €',
    'Explication de la relativité restreinte',
    'Configurer un VPN maison',
    'Choisir un clavier mécanique',
    'Réviser les bases de SQL',
    'Traduire une nouvelle de Borges',
    'Architecture d’une app mobile',
    'Tests unitaires avec Vitest',
    'Checklist déménagement',
    'Comment négocier un salaire',
    'Plan d’entraînement semi-marathon',
  ];

  const now = Math.floor(Date.now() / 1000);
  const list = TITLES.map((title, i) => ({
    id: `conv-${String(i + 1).padStart(4, '0')}`,
    title,
    create_time: now - (i + 1) * 86400,
    update_time: now - i * 3600,
    is_archived: false,
  }));

  window.__cgbmMock = { log: [], list };

  document.getElementById('history').innerHTML = list
    .slice(0, 14)
    .map(
      (c, i) => `
      <div class="row">
        <a class="item" href="/c/${c.id}">
          <span class="title">${c.title}</span>
        </a>
        <button class="dots" aria-label="Options">⋯</button>
      </div>`
    )
    .join('');

  // A project conversation lives under /g/<project>/c/<id>: it must get a
  // checkbox just like a regular chat.
  document.getElementById('history').insertAdjacentHTML(
    'beforeend',
    `
      <div class="row">
        <a class="item" href="/g/g-p-demo/c/conv-9001">
          <span class="title">Voyage au Japon — conversation de projet</span>
        </a>
        <button class="dots" aria-label="Options">⋯</button>
      </div>`
  );

  function reply(payload) {
    window.postMessage({ __cgbm: NS, dir: 'res', ...payload }, location.origin);
  }

  async function handle(action, payload) {
    const delay = (ms) => new Promise((r) => setTimeout(r, ms));

    if (action === 'ping') return { ok: true };
    if (action === 'list') return { items: list, total: list.length };

    const id = payload && payload.id;
    if (!/^conv-\d{4}$/.test(String(id))) throw new Error('bad-id');
    await delay(220);

    if (action === 'archive') {
      window.__cgbmMock.log.push({ action, id });
      return { archived: true };
    }
    if (action === 'unarchive') {
      window.__cgbmMock.log.push({ action, id });
      return { archived: false };
    }
    if (action === 'delete') {
      window.__cgbmMock.log.push({ action, id });
      return { via: 'PATCH' };
    }
    throw new Error('unknown-action');
  }

  window.addEventListener('message', (e) => {
    if (e.source !== window) return;
    const msg = e.data;
    if (!msg || msg.__cgbm !== NS || msg.dir !== 'req') return;
    handle(msg.action, msg.payload)
      .then((data) => reply({ id: msg.id, ok: true, data }))
      .catch((err) => reply({ id: msg.id, ok: false, error: String(err.message || err) }));
  });
})();
