// Code partagé par le service d'arrière-plan et l'interface de l'extension.
// On utilise le nom « chrome » partout : Firefox le fournit aussi, avec les mêmes fonctions de rappel.
var api = chrome;

var ROUNDS = 5;
var MAX_POINTS = 5000;
var MAX_SKIPS = 6;
var GAME_SITE = "https://godjdko.github.io/webguesser/";

var TYPES = {
  experience: "Expérience / jeu web",
  blog: "Blog",
  perso: "Page perso / portfolio",
  entreprise: "Site d'entreprise",
  boutique: "Boutique en ligne",
  forum: "Forum / communauté",
  wiki: "Wiki / archive",
  opensource: "Projet open source",
  outil: "Outil / moteur / annuaire",
  media: "Média / webcomic",
  institution: "Institution / association",
};
var CATEGORY_MAP = {
  "experience": "experience", "jeu": "experience", "blog": "blog",
  "page perso": "perso", "portfolio": "perso", "entreprise": "entreprise", "boutique": "boutique",
  "forum": "forum", "communaute": "forum", "wiki": "wiki", "archive": "wiki",
  "projet open source": "opensource", "outil": "outil", "moteur de recherche": "outil",
  "annuaire": "outil", "webcomic": "media", "institution": "institution",
};

var HC_WORDS = (
  "sun moon star blue red green black white river lake stone wood iron gold silver cloud rain snow " +
  "fox wolf bear owl crow cat dog fish bird bee tree leaf rose oak pine sea wave sand rock hill " +
  "north south east west city town home house farm shop cafe bar club band studio lab works tech " +
  "data code byte pixel net web soft micro mega nova astro geo eco bio photo art design media " +
  "music radio video game play fun travel food wine beer tea coffee bread cake pizza garden " +
  "maison soleil lune bleu rouge vert noir blanc pierre bois chat chien loup ours mer vague ville " +
  "atelier boutique cuisine jardin voyage musique photo velo moto auto ecole livre papier " +
  "haus sonne mond stadt wald berg kunst buch blau rot grun"
).split(" ");
var HC_TLDS = ["com", "net", "org", "fr", "de", "nl", "be", "ch", "it", "es", "se", "no", "pl", "cz", "co.uk", "jp", "info", "io"];
var CDN_HINTS = /cloudflare|akamai|fastly|amazon|aws|cloudfront|google|vercel|netlify|github|microsoft|azure|edgecast|incapsula|imperva|bunny|cdn77|sucuri|automattic/i;

async function fetchJSON(url, options, ms) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms || 8000);
  try {
    const res = await fetch(url, Object.assign({}, options, { signal: ctrl.signal }));
    if (!res.ok) throw new Error("HTTP " + res.status);
    return await res.json();
  } finally { clearTimeout(t); }
}

async function resolveA(name) {
  const providers = [
    () => fetchJSON(`https://dns.google/resolve?name=${encodeURIComponent(name)}&type=A`),
    () => fetchJSON(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=A`, { headers: { accept: "application/dns-json" } }),
  ];
  for (const q of providers) {
    try {
      const d = await q();
      if (d.Status !== 0 || !d.Answer) return null;
      const a = d.Answer.filter(r => r.type === 1);
      return a.length ? a[a.length - 1].data : null;
    } catch (e) { /* suivant */ }
  }
  throw new Error("DNS injoignable");
}

async function geolocateIP(ip) {
  const providers = [
    async () => { const d = await fetchJSON(`https://ipwho.is/${ip}`); if (!d.success) throw 0;
      return { lat: d.latitude, lon: d.longitude, city: d.city, country: d.country, org: (d.connection && (d.connection.org || d.connection.isp)) || "" }; },
    async () => { const d = await fetchJSON(`https://ipapi.co/${ip}/json/`); if (d.error) throw 0;
      return { lat: d.latitude, lon: d.longitude, city: d.city, country: d.country_name, org: d.org || "" }; },
  ];
  for (const p of providers) {
    try { const r = await p(); if (typeof r.lat === "number") return Object.assign(r, { ip, live: true, cdn: CDN_HINTS.test(r.org) }); }
    catch (e) { /* suivant */ }
  }
  throw new Error("Géolocalisation injoignable");
}

function randomDomain() {
  const w = () => HC_WORDS[Math.floor(Math.random() * HC_WORDS.length)];
  const tld = HC_TLDS[Math.floor(Math.random() * HC_TLDS.length)];
  const r = Math.random();
  const name = r < 0.45 ? w() + w() : r < 0.7 ? w() + "-" + w() : r < 0.85 ? w() + Math.floor(Math.random() * 100) : w();
  return name + "." + tld;
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
