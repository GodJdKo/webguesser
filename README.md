# WebGuesser (prototype)

On t'envoie sur un site au hasard : devine **où il est hébergé** (clic sur une carte du monde) ou **quel type de site c'est**.

## Lancer le jeu

Aucune installation. Le jeu est 100 % navigateur (HTML/CSS/JS, pas de build).

- **Le plus simple :** double-clique sur `index.html`.
- **Si quelque chose ne charge pas en local :** lance un petit serveur dans ce dossier, par exemple `python3 -m http.server 8000`, puis ouvre http://localhost:8000.
- **GitHub Pages :** pousse ce dossier dans un dépôt, puis Settings > Pages > Deploy from branch > `main` / racine.

## Comment jouer

1. Choisis la **source** :
   - **Petit web** : sites indépendants et safe. Pour la question « Où ? », le jeu tire un site au hasard via l'API publique de Marginalia, et sinon dans la liste du prototype (32 sites étiquetés).
   - **Hardcore** : le jeu invente des noms de domaine et garde le premier qui existe vraiment dans le DNS. Aucun filtre, aucune indexation. Question « Où ? » uniquement.
2. Choisis la **question** : « Où est-il hébergé ? » ou « Quel type de site ? ».
3. 5 manches, 5 000 points max par manche.
   - « Où ? » : points = 5000 × e^(−distance/2000 km).
   - « Type ? » : 5000 si c'est juste, 0 sinon.
   - Révéler l'adresse du site divise les points de la manche par deux.

## Sites cassés

Si le domaine n'existe plus ou si aucune capture n'arrive, le jeu prend automatiquement un autre site, sans compter de manche. Le bouton « Changer de site » fait pareil à la main.

## Extension (recommandé)

Avec l'extension (dossier `extension/`, voir son README), le site s'ouvre dans l'onglet et l'interface du jeu flotte par-dessus. Le bouton « Jouer » du site la détecte tout seul.

## Afficher les vrais sites (sans extension)

Par défaut (sans proxy perso), chaque site s'ouvre en vrai dans une fenêtre à côté du jeu, réutilisée à chaque manche. Le jeu garde la carte, le score et une capture en aperçu. Si le navigateur bloque la fenêtre, un bouton « Ouvrir le site » apparaît. L'adresse est alors visible dans la fenêtre du site, donc il n'y a pas de pénalité pour la voir.

## Mode plein écran par proxy (si un proxy perso est configuré)

Beaucoup de sites interdisent d'être affichés dans une iframe (`X-Frame-Options`, CSP `frame-ancestors`).
Le jeu contourne ça : il récupère le HTML de la page par un proxy, puis l'injecte lui-même dans une iframe plein écran
(`srcdoc`) avec une balise `<base>`, pour que les images, CSS et scripts se chargent depuis le vrai site.
Les clics sur les liens repassent par le jeu, donc on peut naviguer dans le site (bouton ← pour revenir).
L'iframe est isolée (sandbox sans `allow-same-origin`) : le site ne peut ni toucher au jeu ni ouvrir de fenêtres.

- Proxys : des proxys publics gratuits par défaut, ou ton propre proxy Cloudflare (voir `proxy/README.md`), plus fiable.
- Si aucun proxy ne répond : iframe directe quand le site l'accepte, sinon capture d'écran (mShots). Le bouton « Capture » bascule à la main.
- Limites : les sites très dynamiques (applications JavaScript qui appellent leur propre API) peuvent s'afficher incomplets, et les formulaires sont désactivés.

## D'où vient la « vraie » position du serveur

En direct, dans le navigateur : DNS-over-HTTPS (Google, puis Cloudflare) pour obtenir l'IP, puis géolocalisation de l'IP (ipwho.is, puis ipapi.co, puis freeipapi.com).

- Si le site est derrière un CDN (Cloudflare, Akamai, Vercel…), le jeu l'indique : la position est celle du CDN, pas forcément celle du serveur d'origine.
- Si la détection en direct échoue, le jeu utilise une position de secours de la liste, marquée **« estimé »**. Ces positions sont des approximations, pas des faits vérifiés.

## Fichiers

- `index.html`, `style.css` : l'interface
- `js/data.js` : types de sites, liste du petit web, mots pour le mode hardcore
- `js/net.js` : DNS, géolocalisation, captures d'écran, Marginalia, générateur de domaines
- `js/proxy.js` : affichage des sites par proxy dans l'iframe plein écran
- `proxy/` : code du proxy perso pour Cloudflare Workers
- `js/game.js` : déroulé des manches, carte (Leaflet), score
- `data/sites.json` : jeu de données de 145 sites étiquetés
- `vendor/` : frontières des pays (Natural Earth via world-atlas) et topojson-client, licences ISC. La carte n'a besoin d'aucune clé d'API.

## Limites connues du prototype

- Non testé dans un vrai navigateur pour l'instant. Les services externes (Marginalia, ipwho.is, mShots) n'ont pas pu être vérifiés depuis l'environnement de développement : si l'un d'eux bloque, le jeu passe au suivant ou à la liste.
- Le mode hardcore tombe souvent sur des pages parkées (domaines achetés mais vides).
- La liste « type de site » ne fait que 32 sites.
