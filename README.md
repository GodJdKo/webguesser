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

## Le problème des iframes, et la solution choisie

Beaucoup de sites interdisent d'être affichés dans une iframe (`X-Frame-Options`, CSP), et les sites en `http://` sont bloqués dans une page `https://`.
Le jeu affiche donc par défaut une **capture d'écran** générée à la volée par mShots (service gratuit de WordPress, sans clé). La première capture d'un site peut prendre 10 à 30 secondes. L'onglet « Site en direct » tente l'iframe quand même (verrouillée en hardcore : pas de scripts ni de formulaires).

## D'où vient la « vraie » position du serveur

En direct, dans le navigateur : DNS-over-HTTPS (Google, puis Cloudflare) pour obtenir l'IP, puis géolocalisation de l'IP (ipwho.is, puis ipapi.co, puis freeipapi.com).

- Si le site est derrière un CDN (Cloudflare, Akamai, Vercel…), le jeu l'indique : la position est celle du CDN, pas forcément celle du serveur d'origine.
- Si la détection en direct échoue, le jeu utilise une position de secours de la liste, marquée **« estimé »**. Ces positions sont des approximations, pas des faits vérifiés.

## Fichiers

- `index.html`, `style.css` : l'interface
- `js/data.js` : types de sites, liste du petit web, mots pour le mode hardcore
- `js/net.js` : DNS, géolocalisation, captures d'écran, Marginalia, générateur de domaines
- `js/game.js` : déroulé des manches, carte (Leaflet), score
- `data/sites.json` : jeu de données de 145 sites étiquetés
- `vendor/` : frontières des pays (Natural Earth via world-atlas) et topojson-client, licences ISC. La carte n'a besoin d'aucune clé d'API.

## Limites connues du prototype

- Non testé dans un vrai navigateur pour l'instant. Les services externes (Marginalia, ipwho.is, mShots) n'ont pas pu être vérifiés depuis l'environnement de développement : si l'un d'eux bloque, le jeu passe au suivant ou à la liste.
- Le mode hardcore tombe souvent sur des pages parkées (domaines achetés mais vides).
- La liste « type de site » ne fait que 32 sites.
