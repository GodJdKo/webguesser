# Serveur de votes (mode hardcore)

Les joueurs classent les sites hardcore (« c'est un blog », « page parkée »…) et peuvent les signaler.
Les votes sont stockés dans une petite base Cloudflare D1, gratuite (5 millions de lectures et 100 000 écritures par jour).
Sans ce serveur, le jeu marche quand même : les votes restent dans ton navigateur.

## Installation (5 minutes, compte Cloudflare gratuit, le même que pour le proxy)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/GodJdKo/webguesser/tree/main/votes)

Le bouton crée le worker `webguesser-votes` et sa base D1. Les tables se créent toutes seules au premier vote.
Note l'adresse du worker (par exemple `https://webguesser-votes.ton-nom.workers.dev`).

Optionnel : dans les réglages du worker, ajoute une variable secrète `SALT` (n'importe quel texte) pour que
les empreintes des joueurs ne soient pas devinables.

## Ensuite

Envoie l'adresse à Claude, ou mets-la dans `js/hardcore.js` :
`const VOTES_API = "https://webguesser-votes.ton-nom.workers.dev";`

## Comment les votes reviennent dans le jeu

- Au début d'une partie hardcore, le jeu lit `/all` (totaux de tous les sites).
- Un site est « classé » quand il a au moins 3 votes et qu'une catégorie en a au moins 60 %.
  Il devient alors jouable en hardcore « Quel type de site ? » avec de vrais points.
- Un site pas encore classé donne une « manche de classement » : ton choix compte comme vote.
- Un site signalé par 2 joueurs (adulte, arnaque, choquant) ou 3 fois mort sort du jeu.
