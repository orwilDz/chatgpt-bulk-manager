# Publier l'extension (gratuitement pour les utilisateurs)

L'extension est gratuite pour tout le monde. Une seule dépense est imposée par Google si vous voulez publier sur le **Chrome Web Store** : des **frais uniques de 5 $** pour créer un compte développeur (vérification d'identité). Ce n'est pas un abonnement, et cela ne concerne pas les utilisateurs.

Des alternatives **sans frais** existent, avec le même ZIP : **Microsoft Edge Add-ons** et **Opera Add-ons** (tous deux basés sur Chromium, l'extension fonctionne telle quelle).

---

## 1. Construire le ZIP

```bash
tools/build.sh
# → dist/chatgpt-bulk-manager-1.0.0.zip
```

## 2. Chrome Web Store

1. Créer un compte développeur : <https://chrome.google.com/webstore/devconsole> (5 $ une fois).
2. **New item** → téléverser le ZIP.
3. Remplir la fiche :

   - **Nom** (75 car. max) : `ChatGPT Bulk Manager — Bulk Archive & Delete`
   - **Description courte** (132 car. max) :
     `Cochez plusieurs conversations ChatGPT et archivez-les ou supprimez-les en un clic. Gratuit, sans compte, 100 % local.`
   - **Description détaillée** :
     ```
     Supprimer ou archiver des conversations ChatGPT une par une est interminable.
     Cette extension ajoute une case à cocher devant chaque conversation de la barre latérale,
     puis une barre d'actions pour traiter toute la sélection d'un coup.

     • Cases à cocher devant chaque conversation
     • « Tout » sélectionne l'historique complet (y compris les lignes hors écran)
     • Archiver (réversible) ou Supprimer (avec confirmation)
     • Barre de progression et bouton Arrêter
     • Français / anglais, thème clair / sombre
     • Aucune donnée collectée, aucun serveur, aucun compte

     Non officiel et non affilié à OpenAI.
     ```
   - **Catégorie** : Productivité → Outils.
   - **Langue** : Français (ajoutez l'anglais si vous le souhaitez).
4. **Captures d'écran** : 1 minimum, format 1280×800 (ou 640×400). Faites-les sur votre vrai compte avec 2–3 conversations cochées, la barre d'actions visible, puis la modale de confirmation. Ne montrez pas de contenu sensible.
5. **Icône** : déjà fournie (`icons/icon128.png`).
6. Onglet **Confidentialité** :
   - *Single purpose* : « Gérer en masse (archiver/supprimer) les conversations ChatGPT de l'utilisateur. »
   - *Justification des permissions* :
     - `storage` — mémoriser l'option d'affichage des cases à cocher.
     - Hôte `chatgpt.com` — injecter les cases et appeler l'API du site pour les actions demandées.
   - *Utilisation des données* : ne cocher **aucune** case de collecte. L'extension ne collecte ni ne transmet aucune donnée.
   - *Politique de confidentialité* : hébergez `privacy.md` (GitHub Pages, Gist, Notion public…) et collez l'URL.
7. **Submit for review**. Comptez de quelques heures à quelques jours.

> ⚠️ Marque : le nom contient « ChatGPT ». C'est très courant sur le store, mais en cas de refus pour usage de marque, renommez simplement en `Bulk Manager for ChatGPT` et précisez « non affilié à OpenAI » dès la première ligne de la description.

## 3. Edge Add-ons (gratuit)

1. <https://partner.microsoft.com/dashboard/microsoftedge> → compte développeur gratuit.
2. **New extension** → même ZIP, même fiche, même politique de confidentialité.

## 4. Opera Add-ons (gratuit)

<https://addons.opera.com/developer/> → nouveau produit → même ZIP.

## 5. Firefox

Le ZIP Chrome n'est **pas** directement compatible : Firefox MV3 ne gère pas `"world": "MAIN"` dans `content_scripts`.
Il faut soit injecter `page-bridge.js` via `scripting.executeScript({ world: 'MAIN' })` (Firefox 128+), soit passer par un `<script>` injecté dans la page. Le reste du code (UI, sélection) est réutilisable. À faire seulement si vous visez Firefox.

---

## Mises à jour

1. Incrémentez `"version"` dans `manifest.json`.
2. `tools/build.sh`
3. Dans la console du store : **Package → Upload new package**, puis soumettez.

## Vérifications avant publication

```bash
node --check src/content.js
node --check src/page-bridge.js
node --check src/popup.js
python3 -c "import json;json.load(open('manifest.json'))"
tools/build.sh
```

Chargez aussi l'extension non empaquetée (`chrome://extensions`) sur un vrai compte, testez un archivage de 2 conversations et une suppression de 1 conversation de test.
