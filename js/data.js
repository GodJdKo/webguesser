// Données du prototype.
// "fallback" = position approximative utilisée seulement si la détection en direct
// (DNS + géolocalisation de l'IP) échoue. Ces positions sont des estimations, pas des faits vérifiés.

const TYPES = {
  experience:  "Expérience / jeu web",
  blog:        "Blog",
  perso:       "Page perso / portfolio",
  entreprise:  "Site d'entreprise",
  boutique:    "Boutique en ligne",
  forum:       "Forum / communauté",
  wiki:        "Wiki / archive",
  opensource:  "Projet open source",
  outil:       "Outil / moteur / annuaire",
  media:       "Média / webcomic",
  institution: "Institution / association",
};

// Catégories du jeu de données (data/sites.json) -> catégories affichées dans le jeu.
const CATEGORY_MAP = {
  "experience": "experience", "jeu": "experience",
  "blog": "blog",
  "page perso": "perso", "portfolio": "perso",
  "entreprise": "entreprise",
  "boutique": "boutique",
  "forum": "forum", "communaute": "forum",
  "wiki": "wiki", "archive": "wiki",
  "projet open source": "opensource",
  "outil": "outil", "moteur de recherche": "outil", "annuaire": "outil",
  "webcomic": "media",
  "institution": "institution",
};

// Liste de secours, utilisée seulement si data/sites.json ne charge pas (par exemple en ouvrant index.html en local).
const SAFE_SITES = [
  { url: "https://neal.fun/",                         type: "experience",  fallback: [37.77, -122.42] },
  { url: "https://www.windows93.net/",                type: "experience",  fallback: [48.86, 2.35] },
  { url: "https://www.cameronsworld.net/",            type: "experience",  fallback: [37.77, -122.42] },
  { url: "https://pointerpointer.com/",               type: "experience",  fallback: [52.37, 4.90] },
  { url: "https://solar.lowtechmagazine.com/",        type: "media",       fallback: [41.39, 2.17] },
  { url: "https://text.npr.org/",                     type: "media",       fallback: [38.90, -77.04] },
  { url: "https://www.lemonde.fr/",                   type: "media",       fallback: [48.86, 2.35] },
  { url: "https://danluu.com/",                       type: "blog",        fallback: [37.77, -122.42] },
  { url: "https://jvns.ca/",                          type: "blog",        fallback: [37.77, -122.42] },
  { url: "https://www.gwern.net/",                    type: "blog",        fallback: [37.77, -122.42] },
  { url: "https://sive.rs/",                          type: "blog",        fallback: [40.71, -74.01] },
  { url: "https://www.marginalia.nu/",                type: "blog",        fallback: [59.33, 18.07] },
  { url: "https://news.ycombinator.com/",             type: "forum",       fallback: [32.72, -117.16] },
  { url: "https://lobste.rs/",                        type: "forum",       fallback: [40.71, -74.01] },
  { url: "https://www.metafilter.com/",               type: "forum",       fallback: [39.04, -77.49] },
  { url: "https://forum.hardware.fr/",                type: "forum",       fallback: [48.86, 2.35] },
  { url: "https://tildes.net/",                       type: "forum",       fallback: [43.65, -79.38] },
  { url: "https://www.berkshirehathaway.com/",        type: "entreprise",  fallback: [41.26, -95.94] },
  { url: "https://www.hetzner.com/",                  type: "entreprise",  fallback: [49.45, 11.08] },
  { url: "https://www.ovhcloud.com/fr/",              type: "entreprise",  fallback: [50.69, 3.18] },
  { url: "https://www.lingscars.com/",                type: "boutique",    fallback: [54.91, -1.38] },
  { url: "https://www.arngren.net/",                  type: "boutique",    fallback: [59.91, 10.75] },
  { url: "https://www.mcmaster.com/",                 type: "boutique",    fallback: [41.88, -87.63] },
  { url: "https://www.decathlon.fr/",                 type: "boutique",    fallback: [50.63, 3.06] },
  { url: "https://wiby.me/",                          type: "outil",       fallback: [40.71, -74.01] },
  { url: "https://search.marginalia.nu/",             type: "outil",       fallback: [59.33, 18.07] },
  { url: "https://www.timeanddate.com/",              type: "outil",       fallback: [58.97, 5.73] },
  { url: "https://archive.org/",                      type: "institution", fallback: [37.78, -122.47] },
  { url: "https://www.fsf.org/",                      type: "institution", fallback: [42.36, -71.06] },
  { url: "https://www.inria.fr/",                     type: "institution", fallback: [48.71, 2.17] },
  { url: "https://www.legifrance.gouv.fr/",           type: "institution", fallback: [48.86, 2.35] },
  { url: "https://www.gov.uk/",                       type: "institution", fallback: [51.51, -0.13] },
];

// Hardcore : briques pour fabriquer des noms de domaine au hasard.
const HC_WORDS = (
  "sun moon star blue red green black white river lake stone wood iron gold silver cloud rain snow " +
  "fox wolf bear owl crow cat dog fish bird bee tree leaf rose oak pine sea wave sand rock hill " +
  "north south east west city town home house farm shop cafe bar club band studio lab works tech " +
  "data code byte pixel net web soft micro mega nova astro geo eco bio photo art design media " +
  "music radio video game play fun travel food wine beer tea coffee bread cake pizza garden " +
  "maison soleil lune bleu rouge vert noir blanc pierre bois chat chien loup ours mer vague ville " +
  "atelier boutique cuisine jardin voyage musique photo velo moto auto ecole livre papier " +
  "haus sonne mond stadt wald berg kunst buch blau rot grun"
).split(" ");
const HC_TLDS = ["com", "net", "org", "fr", "de", "nl", "be", "ch", "it", "es", "se", "no", "pl", "cz", "co.uk", "jp", "info", "io"];
