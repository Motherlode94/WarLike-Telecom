# WarLike Telecom

Le téléphone Internet de WarLike : une application de type smartphone pour appeler et écrire aux autres lignes WarLike, sans carte SIM, depuis un navigateur. Distincte de WarLike Networks (registre, routage, permissions) et de WarLike Chat (collaboration d'équipe).

## Ce que fait l'application

- **Clavier** : une ligne WarLike se compose avec ses neuf chiffres (`700000001`, le préfixe `WL-` est ajouté tout seul) ; favoris et contacts correspondants proposés sous le numéro ; appel audio WebRTC entre lignes WarLike.
- **Barre d'appel** : un appel entrant ou en cours reste visible sur tous les onglets, avec durée, micro et qualité (route, RTT, gigue, pertes).
- **Récents** : historique des appels, rappel et message en un geste, badge des appels manqués depuis la dernière consultation.
- **Noms des contacts** : partout où un numéro connu apparaît (appel entrant, fils, récents), le nom du contact est affiché avec lui.
- **Messages** : fils de conversation par correspondant, compteur de non-lus, lecture marquée à l'ouverture du fil, recherche par nom, numéro ou mot.
- **Contacts** : contacts synchronisés WarLike (favoris, blocage), contacts de l'appareil, vérification d'un numéro interne.
- **Ligne** : choix du micro et du haut-parleur (y compris en cours d'appel), sonneries et vibration (mémorisées sur l'appareil), notifications navigateur / Web Push pour les appels et les nouveaux messages, test relais TURN, déconnexion.
- Installable sur l'écran d'accueil (`manifest.webmanifest`).

## Limites actuelles

- Pas d'opérateur SIP/PSTN : les numéros publics `+…` sont reconnus mais **aucun appel ni SMS n'est émis vers le réseau téléphonique**.
- Pas de faux appels, de faux numéros publics ni de faux accusés de réception : « Enregistré » signifie stocké sur Networks, « Lu » vient du destinataire.
- La livraison Web Push en arrière-plan dépend de la configuration de Networks (voir `docs/push-revocation.md`).
- Appels audio uniquement ; la vidéo et les réunions sont dans WarLike Chat.

## Architecture

| Fichier | Rôle |
| --- | --- |
| `index.html`, `style.css`, `app.js` | Interface et logique client |
| `lib/dial.js` | Validation des numéros internes et publics |
| `lib/labels.js`, `lib/messages.js`, `lib/rtc-stats.js` | Libellés, fils de conversation, mesures WebRTC (sans DOM, testés) |
| `functions/api/[[path]].js` | Proxy Cloudflare Pages vers le service `NETWORKS` (liaison de service) |
| `sw.js` | Notifications et coque hors ligne (réseau d'abord, cache en secours ; l'API n'est jamais mise en cache) |

La veille des appels interroge Networks toutes les 2,5 s. Une erreur réseau passagère ne raccroche pas : l'appel n'est abandonné qu'après quatre échecs consécutifs, et une session expirée ramène à l'écran de connexion.

## Tests

```sh
npm test                       # unités et contrat HTML/JS
npm run test:browser           # parcours complet dans Chromium, API simulée (nécessite playwright)
```

Hébergement : Cloudflare Pages, avec la liaison de service `NETWORKS`.

## Version et politique de sécurité

Version 0.1.0 (`package.json`). Le site est servi avec la politique de `_headers` : scripts et styles de ce site uniquement, et l'application ne parle qu'à sa propre API. Les essais navigateur (`npm run test:browser`) servent maintenant les pages sous cette politique, et `npm test` lance `tests/policy.test.mjs`.
