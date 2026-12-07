// Tout ce qui touche au réseau : DNS, géolocalisation d'IP, captures d'écran, recherche de sites.
// Tous ces services sont gratuits, sans clé, et appelables depuis un navigateur (CORS).

const NET_TIMEOUT = 8000;

async function fetchJSON(url, options = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), NET_TIMEOUT);
  try {
    const res = await fetch(url, { ...options, signal: ctrl.signal });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function hostnameOf(url) {
  return new URL(url).hostname;
}

// Résout un nom de domaine en adresse IPv4 (DNS-over-HTTPS). Renvoie null si le domaine n'existe pas.
async function resolveA(name) {
  const providers = [
    () => fetchJSON(`https://dns.google/resolve?name=${encodeURIComponent(name)}&type=A`),
    () => fetchJSON(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=A`,
                    { headers: { accept: "application/dns-json" } }),
  ];
  for (const query of providers) {
    try {
      const data = await query();
      if (data.Status !== 0 || !data.Answer) return null;   // NXDOMAIN ou pas de réponse
      const a = data.Answer.filter(r => r.type === 1);
      return a.length ? a[a.length - 1].data : null;
    } catch (e) { /* on essaie le fournisseur suivant */ }
  }
  throw new Error("DNS injoignable");
}

// Géolocalise une IP. Renvoie { lat, lon, city, country, org }.
async function geolocateIP(ip) {
  const providers = [
    async () => {
      const d = await fetchJSON(`https://ipwho.is/${ip}`);
      if (!d.success) throw new Error(d.message);
      return { lat: d.latitude, lon: d.longitude, city: d.city, country: d.country, org: d.connection?.org || d.connection?.isp };
    },
    async () => {
      const d = await fetchJSON(`https://ipapi.co/${ip}/json/`);
      if (d.error) throw new Error(d.reason);
      return { lat: d.latitude, lon: d.longitude, city: d.city, country: d.country_name, org: d.org };
    },
    async () => {
      const d = await fetchJSON(`https://free.freeipapi.com/api/json/${ip}`);
      return { lat: d.latitude, lon: d.longitude, city: d.cityName, country: d.countryName, org: d.asName || "" };
    },
  ];
  for (const p of providers) {
    try {
      const r = await p();
      if (typeof r.lat === "number" && typeof r.lon === "number") return r;
    } catch (e) { /* suivant */ }
  }
  throw new Error("Géolocalisation injoignable");
}

const CDN_HINTS = /cloudflare|akamai|fastly|amazon|aws|cloudfront|google|vercel|netlify|github|microsoft|azure|edgecast|incapsula|imperva|bunny|cdn77|sucuri/i;

// Trouve où un site est hébergé. Si ça échoue, utilise la position de secours (marquée comme estimée).
async function locateSite(url, fallback) {
  try {
    const ip = await resolveA(hostnameOf(url));
    if (!ip) throw new Error("pas d'IP");
    const geo = await geolocateIP(ip);
    return { ...geo, ip, live: true, cdn: CDN_HINTS.test(geo.org || "") };
  } catch (e) {
    if (!fallback) throw e;
    return { lat: fallback[0], lon: fallback[1], city: "", country: "", org: "", ip: "", live: false, cdn: false };
  }
}

// Capture d'écran via le service mShots de WordPress (gratuit, sans clé).
// La première demande renvoie souvent une image d'attente : on réessaie jusqu'à avoir la vraie capture.
const SHOT_W = 1280, SHOT_H = 960;
function screenshotURL(url, bust) {
  return `https://s.wordpress.com/mshots/v1/${encodeURIComponent(url)}?w=${SHOT_W}&h=${SHOT_H}` + (bust ? `&_=${bust}` : "");
}
function loadScreenshot(img, url, onStatus, isCurrent) {
  let tries = 0;
  const attempt = () => {
    if (!isCurrent()) return;
    tries++;
    img.onload = () => {
      if (!isCurrent()) return;
      if (img.naturalWidth === SHOT_W) { onStatus("ok"); return; }
      if (tries >= 10) { onStatus("timeout"); return; }
      onStatus("waiting", tries);
      setTimeout(attempt, 3000);
    };
    img.onerror = () => isCurrent() && onStatus("error");
    img.src = screenshotURL(url, tries > 1 ? Date.now() : 0);
  };
  attempt();
}

// Petit web façon Marginalia : on cherche un mot au hasard sur l'API publique de Marginalia
// et on prend un résultat au hasard. Si l'API ne répond pas, on renvoie null (le jeu utilise la liste).
async function marginaliaRandomSite() {
  const word = HC_WORDS[Math.floor(Math.random() * HC_WORDS.length)];
  try {
    const d = await fetchJSON(`https://api.marginalia.nu/public/search/${encodeURIComponent(word)}?count=30`);
    const results = (d.results || []).filter(r => r.url && /^https?:\/\//.test(r.url));
    if (!results.length) return null;
    const pick = results[Math.floor(Math.random() * results.length)];
    return { url: pick.url, title: pick.title || "" };
  } catch (e) {
    return null;
  }
}

// Hardcore : invente des noms de domaine et garde le premier qui existe vraiment dans le DNS.
function randomDomain() {
  const w = () => HC_WORDS[Math.floor(Math.random() * HC_WORDS.length)];
  const tld = HC_TLDS[Math.floor(Math.random() * HC_TLDS.length)];
  const r = Math.random();
  let name;
  if (r < 0.45) name = w() + w();
  else if (r < 0.7) name = w() + "-" + w();
  else if (r < 0.85) name = w() + Math.floor(Math.random() * 100);
  else name = w();
  return name + "." + tld;
}
async function findLiveDomain(onProgress, isCurrent, maxTries = 150) {
  let tested = 0;
  while (tested < maxTries && isCurrent()) {
    const batch = Array.from({ length: 8 }, randomDomain);
    const results = await Promise.all(batch.map(async d => {
      try { return { d, ip: await resolveA(d) }; } catch (e) { return { d, ip: null, err: true }; }
    }));
    tested += batch.length;
    onProgress(tested);
    if (results.every(r => r.err)) throw new Error("DNS injoignable");
    const hit = results.find(r => r.ip);
    if (hit) return { domain: hit.d, ip: hit.ip };
  }
  return null;
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

// Charge le jeu de données de 145 sites (data/sites.json). Renvoie null si indisponible.
async function loadDataset() {
  try {
    const d = await fetchJSON("data/sites.json");
    return (d.sites || []).map(x => {
      const h = x.hebergement || {};
      return {
        url: x.url,
        type: CATEGORY_MAP[x.categorie] || null,
        description: x.description || "",
        mapOK: x.jouable_carte === true && typeof h.lat === "number",
        iframeOK: x.iframe ? x.iframe.autorise : null,
        truth: typeof h.lat === "number" ? {
          lat: h.lat, lon: h.lon, city: h.ville || "", country: h.pays_nom || h.pays || "",
          org: h.reseau || "", ip: h.ip || "", live: true, cdn: !!h.cdn, confidence: h.confiance || "",
        } : null,
      };
    }).filter(s => s.url && s.type);
  } catch (e) {
    return null;
  }
}
