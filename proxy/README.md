# Proxy perso (optionnel, recommandé)

Le jeu affiche les sites en récupérant leur HTML par un proxy. Par défaut il utilise des proxys publics gratuits,
qui peuvent être lents ou limités. Ton propre proxy, gratuit, est plus fiable.

1. Crée un compte gratuit sur https://dash.cloudflare.com, puis va dans **Workers & Pages > Create > Create Worker**.
2. Nomme-le `webguesser-proxy`, clique sur **Deploy**, puis **Edit code**.
3. Remplace tout le code par le contenu de `worker.js`, puis **Deploy**.
4. Copie l'adresse du worker (par exemple `https://webguesser-proxy.ton-nom.workers.dev`).
5. Dans `js/proxy.js`, mets : `const OWN_PROXY = "https://webguesser-proxy.ton-nom.workers.dev/?url=";`
   (ou envoie l'adresse à Claude, qui fera la modification).
