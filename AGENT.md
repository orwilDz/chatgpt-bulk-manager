# AGENT.md — guide pour les agents de code

Extension Chrome (MV3) qui ajoute des cases à cocher dans la barre latérale de
ChatGPT pour archiver ou supprimer plusieurs conversations d'un coup.
Projet **autonome, sans dépendance** : pas de build JS, pas de package.json.

## Règles absolues

1. **Une seule permission : `storage`.** Ne jamais ajouter d'hôte, de `tabs`,
   d'`activeTab`, de `scripting` ni de requête réseau depuis l'extension.
   Tous les appels API partent du contexte de la page (voir architecture).
2. **Aucune donnée ne sort du navigateur.** Pas de télémétrie, pas de CDN,
   pas de police distante, pas de `fetch` vers un serveur tiers.
3. **Ne pas casser le DOM de ChatGPT.** Pas de wrapper autour des liens, pas de
   `innerHTML` sur des conteneurs React, pas de déplacement de nœuds gérés par
   React. On ajoute uniquement nos propres nœuds (`.cgbm-*`).
4. **Tout le CSS est scopé `.cgbm-*`** et chargé uniquement via le manifest.
   Ne jamais styler un sélecteur ChatGPT (classes obfusquées, instables).
5. **UI en français et anglais**, détection via `navigator.language`.
   Docs et messages utilisateur en français ; commentaires de code en anglais.
6. L'extension est **non officielle**, sans affiliation avec OpenAI : conserver
   cette mention dans toute fiche de store ou doc publique.

## Carte des fichiers

| Fichier | Rôle |
| --- | --- |
| `manifest.json` | MV3, `storage`, deux content scripts (`MAIN` + isolé), popup |
| `src/page-bridge.js` | Monde **MAIN** : session, liste, archive, delete. Aucun DOM. |
| `src/content.js` | Monde **isolé** : cases, barre d'actions, modale, progression, i18n |
| `src/content.css` | Styles `.cgbm-*` (cases, barre, modale, toast, toggle) |
| `src/popup.html/css/js` | Popup : interrupteur `enabled` (stocké dans `chrome.storage.local`) |
| `icons/` | Icônes générées par `tools/make_icons.py` |
| `tools/build.sh` | ZIP store (exclut `test/`, `dist/`, clés) |
| `test/mock.html`, `test/page-mock.js` | Faux ChatGPT + faux backend en `postMessage` |
| `test/e2e.html`, `test/server.py` | Test d'intégration : vraie extension + fausse API HTTPS |
| `README.md`, `PUBLISHING.md`, `privacy.md` | Docs utilisateur / store / confidentialité |

## Architecture : deux mondes

```
content.js (isolé)  --postMessage-->  page-bridge.js (MAIN)  --fetch-->  /backend-api
      UI                                  réseau
```

- Pourquoi deux mondes : les requêtes doivent partir **de la page** (origine,
  cookies et métadonnées `fetch` identiques à l'app). Un `fetch` depuis le monde
  isolé n'est pas équivalent et l'archivage échoue.
- Protocole : `{ __cgbm: 'cgbm', dir: 'req'|'res', id, action, payload }`,
  `window.postMessage(..., location.origin)`. Un `id` par requête, `pending`
  côté `content.js`, timeout de 45 s.
- Actions : `ping`, `list { archived }`, `archive { id }`, `unarchive { id }`,
  `delete { id }`.

### API interne utilisée (peut changer sans préavis)

- `GET /api/auth/session` → `accessToken` (Bearer), mis en cache 4 min.
- `GET /backend-api/conversations?offset=&limit=100&order=updated[&is_archived=true]`
  → `{ items, total }`, pagination jusqu'à 5000.
- `PATCH /backend-api/conversation/{id}` `{ is_archived: true|false }` → `{ success: true }`
  (un 200 avec `success:false` est un échec).
- `DELETE /backend-api/conversation/{id}` ; repli `PATCH { is_visible: false }`
  si le DELETE n'est pas accepté (405/404).
- Retries : back-off exponentiel sur `429`/`5xx` et erreurs réseau, rafraîchis-
  sement du token sur `401` (une fois).

## Sélecteurs et invariants UI (partie fragile)

### Liens de conversation

```js
const CONV_HREF = /^\/(?:c|g\/[^/]+\/c)\/([^/?#]+)/;
const CONV_LINK_SEL = 'a[href^="/c/"], a[href^="/g/"]';
```

- `/c/<id>` = chat normal ; `/g/<projet>/c/<id>` = chat dans un projet.
  **Les deux doivent matcher partout** (`sidebarLinks`, `buildRowIndex`,
  `hideRow`, `currentConversationId`).
- Les classes ChatGPT sont obfusquées : ne jamais s'y fier. On filtre par
  position (à gauche du contenu) ou par présence dans `nav`/`#history`, en
  excluant `main, article, [role="main"]`.
- `location.pathname` pour le chat ouvert, jamais le texte du titre.

### Case à cocher = bande pleine hauteur

C'est le point le plus délicat. La case **n'est pas dans le flux** :

- `a.cgbm-has-box { padding-left: 36px !important; }` libère la gouttière.
- `.cgbm-box` est `position: absolute` (36 × 36 px, pleine hauteur) au bord
  gauche, `z-index: 2`. **Toute la bande est une zone morte** : un clic à côté
  de la case ne doit jamais ouvrir le chat.
- Si l'ancre est `position: static`, `injectBox` ajoute `.cgbm-pos`
  (`position: relative !important`) pour servir de référentiel.
- `pointerdown/mousedown/mouseup/dblclick` sont stoppés, `click` fait
  `preventDefault` + `stopPropagation` puis bascule la sélection.
- L'input a `pointer-events: none` : c'est la bande qui reçoit les clics.
- La case est réutilisée si `box.dataset.cgbmId` correspond ; sinon recréée.
  Ne pas supposer qu'un re-render React la conserve : le scan réinjecte.

### Masquage des lignes traitées

- `hideRow(anchor)` remonte jusqu'au conteneur de ligne en comparant les **ids**
  (un chat peut avoir plusieurs liens) puis masque aussi les boîtes résiduelles
  qui gardent de la hauteur (garde-fou : hauteur 4–220 px, jamais une section).
- `removedIds` mémorise les chats déjà traités : les lignes re-rendues restent
  masquées.
- Si le chat **ouvert** est supprimé : `goToNewChat()` clique
  `[data-testid="create-new-chat-button"]` sinon un lien « Nouveau chat » /
  « New chat » ; filet de sécurité `location.replace('/')` en fin de lot.

### Divers

- « Tout » est une bascule **Tout / Aucun** : elle ajoute les liens rendus + la
  liste complète de l'API (`list`), pour couvrir les lignes virtualisées.
  `allIds` est invalidé après un lot.
- Le toggle de la barre latérale s'insère au-dessus de l'historique.
- Ne pas oublier : `.cgbm-ui[hidden] { display: none !important; }` — un
  `display: flex` sur le nœud écrase sinon l'attribut `hidden` (bug déjà vu).

## Commandes

```bash
# Fausse page + faux backend (aucune extension nécessaire)
python3 -m http.server 8765
# http://127.0.0.1:8765/test/mock.html?demo=select|modal|progress|e2e|e2e-delete|all&theme=light

# Tests e2e du mock (headless)
chromium --headless=new --no-sandbox --virtual-time-budget=40000 \
  --dump-dom "http://127.0.0.1:8765/test/mock.html?demo=e2e" | grep data-result
```

Test d'intégration : **la vraie extension est chargée par Chrome** contre une
fausse API HTTPS.

```bash
mkdir -p test/keys
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=chatgpt.com" \
  -keyout test/keys/key.pem -out test/keys/cert.pem
python3 test/server.py 8443            # CGBM_DELETE=missing → teste le repli PATCH

chromium --headless=new --no-sandbox --ignore-certificate-errors \
  --disable-extensions-except="$PWD" --load-extension="$PWD" \
  --host-resolver-rules="MAP chatgpt.com 127.0.0.1:8443" \
  --virtual-time-budget=30000 --dump-dom \
  "https://chatgpt.com/test/e2e.html" | grep data-result
```

Modes de `test/e2e.html` (résultat JSON dans `body[data-result]`) :

| URL | Vérifie |
| --- | --- |
| *(défaut)* | « Tout/Aucun », archivage réel, masquage, toast |
| `?mode=boxes` | case sur **toutes** les lignes, projet `/g/.../c/...` et ligne tardive |
| `?mode=strip` | bande ≥ 30 px, clic dans la bande = sélection sans navigation, titre cliquable |
| `?mode=delete` | modale + `DELETE` (ou repli `PATCH {is_visible:false}` en 405) |
| `?mode=delete-gap` | plus de trou dans la sidebar après suppression |
| `?mode=delete-current` | chat ouvert supprimé → retour à `/` |

```bash
tools/build.sh            # → dist/chatgpt-bulk-manager-<version>.zip
python3 tools/make_icons.py
```

## Pièges connus

- `location.origin` vaut `"null"` en `file://` : le bridge exige HTTP(S), servir
  la page de test via un serveur local.
- Chrome headless : sans `--virtual-time-budget` suffisant, le test s'arrête
  avant la fin des requêtes ; `--user-data-dir` neuf sinon l'extension n'est pas
  rechargée.
- `--pack-extension` râle si le dossier contient `test/keys/key.pem` : valider
  le paquet depuis le **contenu du ZIP**, pas depuis le dossier de travail.
- `test/keys/` (clé privée) et `dist/` sont gitignorés et **exclus du ZIP**.
  Ne jamais les publier.
- Les requêtes sont séquentielles (~130 ms + jitter). Ne pas paralléliser : le
  backend limite et renvoie `429`.
- Ne pas se fier aux libellés visibles pour trouver les boutons de ChatGPT
  (« Nouveau chat » change de langue) : préférer `data-testid`, puis un repli.

## Conventions

- JS vanilla, IIFE, `'use strict'`, aucun framework, aucune dépendance.
- Gardes d'idempotence (`window.__cgbmContent`, `window.__cgbmBridge`).
- Code défensif : `.closest`, `?.`, try/catch autour du DOM et du storage.
- Commentaires en anglais, texte utilisateur via `T('clé')` (jamais en dur).
- Pas de `eval`, pas de `innerHTML` avec des données distantes non échappées
  (`esc()` existe pour ça).

## Release

1. Mettre à jour `version` dans `manifest.json`.
2. `node --check src/content.js src/page-bridge.js src/popup.js`
3. Lancer les tests ci-dessus (mock + intégration), puis `tools/build.sh`.
4. Vérifier que le ZIP ne contient ni `test/`, ni `dist/`, ni clé.
5. Mettre à jour `README.md` / `PUBLISHING.md` si le comportement change.
