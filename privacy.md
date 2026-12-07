# Politique de confidentialité — ChatGPT Bulk Manager

Dernière mise à jour : 7 décembre 2026

## En résumé

ChatGPT Bulk Manager ne collecte, ne stocke et ne transmet **aucune donnée personnelle**.
L'extension fonctionne entièrement dans votre navigateur.

## Données traitées

- **Aucune donnée n'est envoyée à l'auteur de l'extension ni à un tiers.**
- L'extension lit les identifiants des conversations affichées dans la barre latérale de `chatgpt.com` uniquement pour vous permettre de les sélectionner.
- Les actions demandées (archiver, supprimer) sont envoyées directement à `chatgpt.com`, avec la session déjà ouverte dans votre navigateur, comme le ferait le site lui-même.
- Le seul élément stocké localement est un booléen (`enabled`) qui mémorise si l'affichage des cases à cocher est actif. Il est conservé dans `chrome.storage.local` et ne quitte jamais votre appareil.

## Autorisations

| Autorisation | Pourquoi |
| --- | --- |
| `storage` | Mémoriser l'option d'affichage des cases à cocher. |
| Accès à `https://chatgpt.com/*` et `https://chat.openai.com/*` | Injecter les cases à cocher et les boutons, et appeler l'API du site pour archiver/supprimer les conversations sélectionnées. |

Aucun accès n'est demandé aux autres sites, à l'historique de navigation, aux onglets, au presse-papiers ou aux données de formulaire.

## Absence de suivi

Pas d'analytics, pas de télémétrie, pas de publicité, pas de cookies propres, pas de compte, pas de serveur de l'auteur.

## Suppression des données

Désinstaller l'extension supprime l'option stockée localement. Les conversations supprimées via l'extension sont supprimées du compte ChatGPT de l'utilisateur et sont soumises à la politique de confidentialité d'OpenAI.

## Contact

Ouvrez une issue sur le dépôt du projet pour toute question.

---

Cette extension est indépendante et n'est ni affiliée à OpenAI ni approuvée par OpenAI. « ChatGPT » est une marque d'OpenAI.
