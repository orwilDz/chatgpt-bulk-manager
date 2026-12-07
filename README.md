# ChatGPT Bulk Manager

Sélectionnez plusieurs conversations ChatGPT et **archivez-les** ou **supprimez-les** en un clic.
Gratuit, local, sans compte, sans serveur — et open source.

> Extension Chrome (Manifest V3) non officielle, non affiliée à OpenAI.

---

## Le problème

Supprimer 200 conversations depuis l'interface ChatGPT, c'est ouvrir 200 menus, cliquer 200 fois sur « Supprimer », puis confirmer 200 fois. Cette extension ajoute une case à cocher devant chaque conversation, plus une barre d'actions pour traiter toute une sélection d'un coup.

## Fonctionnalités

- ✅ **Case à cocher à gauche de chaque conversation** de la barre latérale, y compris les conversations rangées dans un projet. La case occupe une bande cliquable pleine hauteur : cliquer à côté ne ouvre jamais le chat par erreur.
- 🔁 **Sélection persistante** : elle survit au scroll et aux re-rendus de la page.
- 🗂️ **« Tout »** sélectionne tout l'historique actif (pas seulement les lignes affichées) ; le bouton devient **« Aucun »** pour tout décocher d'un clic.
- 📦 **Archiver** (réversible) et 🗑️ **Supprimer** (définitif, avec confirmation).
- 📊 Barre de progression, bouton **Arrêter**, journal des échecs dans la console.
- 🌗 Thème clair/sombre automatique, interface **français/anglais** automatique.
- 🔒 Zéro collecte : aucune donnée ne quitte votre navigateur (voir [privacy.md](privacy.md)).

## Installation

### Depuis le Chrome Web Store

*Lien à venir après publication.*

### En mode développeur (2 minutes)

1. Téléchargez ce dossier (ou `git clone`).
2. Ouvrez `chrome://extensions`.
3. Activez **Mode développeur** (en haut à droite).
4. Cliquez **Charger l'extension non empaquetée** et choisissez le dossier `chatgpt-bulk-manager`.
5. Ouvrez [chatgpt.com](https://chatgpt.com) et rechargez la page.

Pour mettre à jour : bouton **Actualiser** sur la carte de l'extension, puis rechargez l'onglet ChatGPT.

## Utilisation

1. Dans la barre latérale, au-dessus de l'historique, laissez **« Sélection »** activé.
2. Cochez les conversations voulues (ou cliquez **Tout** ; le bouton devient **Aucun** pour tout décocher).
3. Cliquez **Archiver** ou **Supprimer**, puis confirmez.

Le compteur affiche le nombre réel de conversations sélectionnées, y compris celles qui ne sont pas affichées à l'écran.

**Archiver** est réversible dans ChatGPT : *Paramètres → Chats archivés*.
**Supprimer** est définitif.

## Comment ça marche

Deux scripts travaillent ensemble :

| Fichier | Monde | Rôle |
| --- | --- | --- |
| `src/content.js` | isolé | cases à cocher, barre d'actions, confirmation, progression |
| `src/page-bridge.js` | page (MAIN) | appels API avec la session du site |

Toutes les requêtes partent du contexte de la page, exactement comme le fait ChatGPT, avec vos cookies existants :

```
GET    /api/auth/session                       → accessToken
GET    /backend-api/conversations?offset=…     → liste paginée
PATCH  /backend-api/conversation/{id}          → { "is_archived": true }
DELETE /backend-api/conversation/{id}          → suppression
       (repli : PATCH { "is_visible": false })
```

Les requêtes sont séquentielles (≈130 ms d'intervalle), avec nouvelle tentative et back-off exponentiel en cas de `429`/`5xx`. Les lignes traitées sont masquées immédiatement.

## Limites et avertissements

- **Non officiel.** L'API interne utilisée par le site peut changer sans préavis : l'extension peut cesser de fonctionner jusqu'à une mise à jour.
- **La suppression est définitive.** Relisez le compteur avant de confirmer.
- L'injection des cases dépend du DOM de la barre latérale (liens `a[href^="/c/"]`) — stable depuis longtemps, mais pas contractuel.
- Un très grand lot peut déclencher une limitation temporaire côté OpenAI (`429`). Utilisez **Arrêter** et réessayez plus tard.
- L'archivage ne supprime rien : les conversations restent accessibles dans les chats archivés.

## Développement

Le dossier `test/` contient une fausse page ChatGPT (faux DOM + faux backend) pour travailler sans compte :

```bash
python3 -m http.server 8765
# http://127.0.0.1:8765/test/mock.html
```

Paramètres de démo : `?demo=select`, `?demo=modal`, `?demo=progress`, `?demo=e2e`, `?demo=e2e-delete`, `?theme=light`.

Tests de bout en bout en navigateur headless :

```bash
chromium --headless=new --no-sandbox --virtual-time-budget=60000 \
  --dump-dom "http://127.0.0.1:8765/test/mock.html?demo=e2e" | grep data-result
```

Celui-ci vérifie : sélection de tout l'historique (31 conversations, dont une conversation rangée dans un projet), archivage réel, masquage des lignes, message de fin. `?demo=e2e-delete` vérifie la modale de confirmation et la suppression.

### Test d'intégration (vraie extension + vrai Chrome)

`test/server.py` sert une fausse API ChatGPT en HTTPS et `test/e2e.html` une fausse barre latérale. L'extension est chargée par Chrome comme en production, `page-bridge.js` s'exécute bien dans le monde MAIN et les requêtes sont réellement émises.

```bash
mkdir -p test/keys
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=chatgpt.com" \
  -keyout test/keys/key.pem -out test/keys/cert.pem
python3 test/server.py 8443            # CGBM_DELETE=missing pour tester le repli PATCH

chromium --headless=new --no-sandbox --ignore-certificate-errors \
  --disable-extensions-except="$PWD" --load-extension="$PWD" \
  --host-resolver-rules="MAP chatgpt.com 127.0.0.1:8443" \
  --virtual-time-budget=25000 \
  --dump-dom "https://chatgpt.com/test/e2e.html" | grep data-result
```

`?mode=delete` teste la suppression (`DELETE`, puis repli `PATCH {"is_visible":false}` quand le serveur répond 405).
`?mode=boxes` vérifie que **toutes** les conversations ont une case, y compris celles d'un projet (`/g/<projet>/c/<id>`) et une ligne insérée après le premier rendu. `?mode=strip` vérifie que la case est une bande pleine hauteur, qu'un clic à côté sélectionne sans ouvrir la conversation, et que le titre reste cliquable avec un écart suffisant.

Construction du ZIP pour le store :

```bash
tools/build.sh   # → dist/chatgpt-bulk-manager-<version>.zip
python3 tools/make_icons.py   # régénère les icônes
```

## Structure

```
chatgpt-bulk-manager/
├── manifest.json
├── icons/                 # 16/32/48/128/512 px
├── src/
│   ├── content.js         # UI + logique de sélection
│   ├── content.css
│   ├── page-bridge.js     # accès API dans le contexte de la page
│   ├── popup.html/.css/.js
├── test/                  # faux ChatGPT + faux backend
├── tools/                 # icônes + build
├── AGENT.md               # guide des agents de code (architecture, tests, pièges)
├── privacy.md
└── LICENSE (MIT)
```

## Licence

MIT — voir [LICENSE](LICENSE). Vous pouvez l'utiliser, la modifier et la redistribuer librement.
