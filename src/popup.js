/* Popup: mirrors the "enabled" flag and explains the 3-step flow. */
const KEY = 'enabled';

const COPY = {
  fr: {
    sub: 'Sélection multiple pour ChatGPT',
    rowTitle: 'Cases à cocher',
    rowSub: 'Afficher une case devant chaque conversation',
    steps: [
      'Ouvrez <strong>chatgpt.com</strong> et connectez-vous.',
      'Dans la barre latérale, gardez «&nbsp;Sélection multiple&nbsp;» activé.',
      'Cochez des conversations, puis <strong>Archiver</strong> ou <strong>Supprimer</strong>.',
    ],
    note: 'Tout se passe dans votre navigateur. Aucune donnée n’est envoyée à un serveur tiers.',
    footer: 'Gratuit &amp; open source',
  },
  en: {
    sub: 'Multi-select for ChatGPT',
    rowTitle: 'Checkboxes',
    rowSub: 'Show a checkbox in front of every conversation',
    steps: [
      'Open <strong>chatgpt.com</strong> and sign in.',
      'In the sidebar, keep “Multi-select” enabled.',
      'Tick conversations, then <strong>Archive</strong> or <strong>Delete</strong>.',
    ],
    note: 'Everything happens in your browser. No data is sent to any third-party server.',
    footer: 'Free &amp; open source',
  },
};

const lang = String(navigator.language || 'en').toLowerCase().startsWith('fr') ? 'fr' : 'en';
const copy = COPY[lang];

document.documentElement.lang = lang;
document.getElementById('sub').textContent = copy.sub;
document.getElementById('rowTitle').textContent = copy.rowTitle;
document.getElementById('rowSub').textContent = copy.rowSub;
document.getElementById('steps').innerHTML = copy.steps.map((s) => `<li>${s}</li>`).join('');
document.getElementById('note').textContent = copy.note;
document.getElementById('footerNote').innerHTML = copy.footer;

const box = document.getElementById('enabled');
const hasStorage = typeof chrome !== 'undefined' && !!(chrome.storage && chrome.storage.local);

if (hasStorage) {
  chrome.storage.local.get({ [KEY]: true }, (value) => {
    box.checked = value[KEY] !== false;
  });

  box.addEventListener('change', () => {
    chrome.storage.local.set({ [KEY]: box.checked });
  });
}
