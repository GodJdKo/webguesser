# Proxy perso (nécessaire pour afficher les vrais sites dans le jeu)

Le jeu affiche les sites en récupérant leur HTML par un proxy. Les proxys publics gratuits ne marchent plus
(testé le 7 décembre 2026 : bloqués ou payants), donc il faut le tien. C'est gratuit (100 000 requêtes par jour).

## Le plus simple : bouton de déploiement

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/GodJdKo/webguesser/tree/main/proxy)

Connecte-toi (ou crée un compte Cloudflare gratuit), valide, et note l'adresse du worker
(par exemple `https://webguesser-proxy.ton-nom.workers.dev`).

## À la main

1. https://dash.cloudflare.com > **Workers & Pages > Create > Create Worker**, nomme-le `webguesser-proxy`, **Deploy**.
2. **Edit code**, remplace tout par le contenu de `worker.js`, **Deploy**.

## Ensuite

Envoie l'adresse du worker à Claude, ou mets dans `js/proxy.js` :
`const OWN_PROXY = "https://webguesser-proxy.ton-nom.workers.dev/?url=";`

Le worker n'accepte que les requêtes venant du jeu (liste `ALLOWED_ORIGINS` dans `worker.js`).
