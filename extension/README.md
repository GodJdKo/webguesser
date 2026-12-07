# Extension WebGuesser (Chrome, Edge, Brave, Firefox)

Avec l'extension, le site à deviner s'ouvre **dans l'onglet**, comme une navigation normale, et l'interface du jeu
(carte ou types, score, boutons) flotte par-dessus, en bas à droite. La touche **H** la masque ou l'affiche.
« Manche suivante » et « Changer » chargent le site suivant dans le même onglet, et un site qui ne charge pas est remplacé tout seul.

## Installer

Télécharge [webguesser-extension.zip](https://godjdko.github.io/webguesser/webguesser-extension.zip) et dézippe-le.

**Chrome / Edge / Brave**
1. Ouvre `chrome://extensions` (ou `edge://extensions`).
2. Active le **Mode développeur** (en haut à droite).
3. Clique sur **Charger l'extension non empaquetée** et choisis le dossier dézippé.

**Firefox**
1. Ouvre `about:debugging#/runtime/this-firefox`.
2. **Charger un module complémentaire temporaire** et choisis le fichier `manifest.json` du dossier dézippé.
   (Firefox l'enlève quand on le ferme. Pour une installation permanente, il faudra publier l'extension sur addons.mozilla.org.)

## Jouer

- Va sur https://godjdko.github.io/webguesser/, choisis tes options, clique sur **Jouer** : la partie se lance dans cet onglet.
- Ou clique sur l'icône de l'extension, puis **Jouer dans cet onglet**.

## Ce que l'extension peut faire

Elle demande l'accès à tous les sites, parce que le site à deviner peut être n'importe lequel. Elle n'ajoute son interface
que dans l'onglet de la partie, et ne lit ni n'envoie rien des pages visitées. L'interface est une page de l'extension
dans une iframe : le site ne peut pas la lire ni la modifier.
