# Règles du dépôt — WarLike Telecom

## Ce dépôt

Le téléphone Internet de WarLike : une application de type smartphone pour appeler et écrire aux autres lignes WarLike depuis un navigateur, sans carte SIM. Elle s'installe et s'ouvre hors ligne (`sw.js`). Le registre des numéros, le routage et les permissions vivent dans WarLike Networks ; ici, l'interface, les appels WebRTC et un relais d'API (`functions/api/`).

## Avant de proposer un changement

```sh
npm test
npm run test:browser     # Playwright ; l'API Networks est simulée
```

## Interdit ici

- Annoncer un appel ou un SMS vers le réseau téléphonique public : les lignes sont internes à WarLike (WL-HONEST-001).
- Enregistrer un appel, ou garder le contenu d'un message ailleurs que là où l'utilisateur l'attend ; journaliser un numéro complet, un message ou une description de session WebRTC.
- Activer le micro ou la caméra sans geste de l'utilisateur, ou les laisser ouverts après la fin d'un appel (WL-WEB-007).
- Décider côté navigateur de qui peut appeler qui : les permissions sont vérifiées par Networks.
- Mettre un identifiant TURN ou un secret dans la page ou le dépôt.
- Servir depuis le service worker une version périmée sans moyen de se mettre à jour : un changement de fichiers en cache change le nom du cache.
- Un script ou un style écrit dans la page, un `onclick="…"` ou une ressource d'un autre site : la politique est `script-src 'self'`, `style-src 'self'`, `connect-src 'self'` (WL-WEB-004). Les essais navigateur servent la page sous cette politique.

## Autorisations

- Travail sur branche dédiée ; cinq pull requests ouvertes au plus (WL-PR-005).
- Ouvrir une PR, fusionner, modifier `main`, déployer ou toucher à Cloudflare : autorisation explicite du propriétaire (WL-PR-006).

## Règles communes

Ce dépôt suit la bible de production WarLike (dépôt `WarLike-Bible-`). Quand les capacités changent, le README et la version changent dans la même PR (WL-WORK-004).
