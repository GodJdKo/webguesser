// Arrière-plan de l'extension : il mène la partie (choix des sites, navigation de l'onglet, score).
// L'état est gardé dans storage.local, car le navigateur peut endormir ce script entre deux actions.
if (typeof importScripts === "function" && typeof TYPES === "undefined") importScripts("shared.js");

let datasetCache = null;
async function loadDataset() {
  if (datasetCache) return datasetCache;
  const d = await (await fetch(api.runtime.getURL("data/sites.json"))).json();
  datasetCache = (d.sites || []).map(x => {
    const h = x.hebergement || {};
    return {
      url: x.url, type: CATEGORY_MAP[x.categorie] || null, description: x.description || "",
      mapOK: x.jouable_carte === true && typeof h.lat === "number",
      truth: typeof h.lat === "number" ? {
        lat: h.lat, lon: h.lon, city: h.ville || "", country: h.pays_nom || h.pays || "",
        org: h.reseau || "", ip: h.ip || "", live: true, cdn: !!h.cdn, confidence: h.confiance || "",
      } : null,
    };
  }).filter(s => s.url && s.type);
  return datasetCache;
}

async function getState() { return (await api.storage.local.get("wg")).wg || null; }
async function setState(s) { await api.storage.local.set({ wg: s }); broadcast(); }
function broadcast() {
  // Prévient l'interface (page de l'extension dans l'iframe) que l'état a changé.
  try { const p = api.runtime.sendMessage({ wg: "state-changed" }); if (p && p.catch) p.catch(() => {}); } catch (e) {}
}
// Ce que l'interface a le droit de voir : pas la bonne réponse avant la validation.
function publicState(s) {
  if (!s) return null;
  const c = s.current || {};
  const cur = { url: c.url, source: c.source, guess: c.guess, result: c.result || null };
  if (c.result) Object.assign(cur, { type: c.type, description: c.description, truth: c.truth });
  return {
    active: s.active, phase: s.phase, round: s.round, total: s.total, settings: s.settings,
    history: s.history, hidden: s.hidden, current: cur, message: s.message || "",
  };
}

async function startGame(settings, tabId) {
  const s = {
    active: true, tabId, settings: { source: settings.source === "hardcore" ? "hardcore" : "safe", question: settings.question === "what" ? "what" : "where" },
    round: 0, total: 0, history: [], used: [], skips: 0, hidden: false, phase: "loading", current: {}, message: "",
  };
  if (s.settings.source === "hardcore") s.settings.question = "where";
  await setState(s);
  try { await api.tabs.sendMessage(tabId, { wg: "inject" }); } catch (e) { /* page sans script (about:blank…) */ }
  await newRound(false, "");
}

let roundToken = 0;
async function newRound(reroll, reason) {
  const token = ++roundToken;
  const s = await getState();
  if (!s || !s.active) return;
  if (!reroll) {
    if (s.round >= ROUNDS) { s.phase = "end"; await setState(s); return; }
    s.round++; s.skips = 0;
  } else {
    s.skips++;
    if (s.skips > MAX_SKIPS) { s.phase = "error"; s.message = "Trop de sites injoignables d'affilée."; await setState(s); return; }
  }
  s.phase = "loading";
  s.message = reason ? `Site précédent injoignable (${reason}), on en prend un autre…` : "Recherche d'un site…";
  s.current = {};
  await setState(s);

  try {
    let cur;
    if (s.settings.source === "hardcore") {
      cur = await findHardcoreSite(token);
    } else {
      const all = await loadDataset();
      const base = s.settings.question === "where" ? all.filter(x => x.mapOK) : all;
      let pool = base.filter(x => !s.used.includes(x.url));
      if (!pool.length) pool = base;
      const site = pool[Math.floor(Math.random() * pool.length)];
      cur = { url: site.url, type: site.type, description: site.description, truth: site.truth, source: "Petit web (145 sites)" };
      // Domaine encore vivant ?
      let ip = "ok";
      try { ip = await resolveA(new URL(site.url).hostname); } catch (e) { /* DNS injoignable : on tente quand même */ }
      if (!ip) { s.used.push(site.url); await setState(s); if (token === roundToken) return newRound(true, "domaine introuvable"); return; }
    }
    if (token !== roundToken) return;
    const s2 = await getState();
    s2.used.push(cur.url);
    s2.current = cur;
    s2.phase = "guessing";
    s2.message = "";
    await setState(s2);
    await api.tabs.update(s2.tabId, { url: cur.url });
  } catch (e) {
    if (token !== roundToken) return;
    const s3 = await getState();
    s3.phase = "error"; s3.message = "Impossible de trouver un site : " + e.message;
    await setState(s3);
  }
}

async function findHardcoreSite(token) {
  for (let tested = 0; tested < 150 && token === roundToken; tested += 8) {
    const batch = Array.from({ length: 8 }, randomDomain);
    const res = await Promise.all(batch.map(async d => { try { return { d, ip: await resolveA(d) }; } catch (e) { return { d, ip: null, err: true }; } }));
    if (res.every(r => r.err)) throw new Error("DNS injoignable");
    const hit = res.find(r => r.ip);
    if (hit) {
      let truth = null;
      try { truth = await geolocateIP(hit.ip); } catch (e) { /* calculé plus tard */ }
      return { url: "http://" + hit.d + "/", ip: hit.ip, truth, source: "Domaine tiré au hasard" };
    }
  }
  throw new Error("aucun domaine trouvé");
}

async function submitGuess(guess) {
  const s = await getState();
  if (!s || s.phase !== "guessing") return;
  const c = s.current;
  c.guess = guess;
  let points = 0, title = "", lines = [];
  if (s.settings.question === "what") {
    const ok = guess === c.type;
    points = ok ? MAX_POINTS : 0;
    title = ok ? "Bien vu !" : "Raté";
    lines.push(`C'était : ${TYPES[c.type]}.`);
  } else {
    if (!c.truth) {
      try { c.truth = await geolocateIP(c.ip || await resolveA(new URL(c.url).hostname)); } catch (e) { c.truth = null; }
    }
    if (!c.truth) {
      title = "Serveur introuvable"; lines.push("Impossible de géolocaliser ce site. Manche annulée, 0 point.");
    } else {
      const t = c.truth;
      const km = haversineKm(guess[0], guess[1], t.lat, t.lon);
      points = Math.round(MAX_POINTS * Math.exp(-km / 2000));
      title = `${Math.round(km).toLocaleString("fr-FR")} km d'écart`;
      lines.push("Serveur : " + ([t.city, t.country].filter(Boolean).join(", ") || "position inconnue"));
      if (t.ip) lines.push(`IP ${t.ip}${t.org ? " · " + t.org : ""}`);
      if (t.confidence === "moyenne") lines.push("Position moyennement sûre.");
      if (t.cdn) lines.push("Ce site passe par un CDN : la position est celle du CDN, pas forcément du serveur d'origine.");
    }
  }
  if (c.description) lines.push(c.description);
  c.result = { points, title, lines };
  s.total += points;
  s.history.push({ url: c.url, points });
  s.phase = "result";
  await setState(s);
}

async function quitGame() {
  const s = await getState();
  roundToken++;
  if (s) { s.active = false; await setState(s); }
  if (s && s.tabId != null) { try { await api.tabs.sendMessage(s.tabId, { wg: "remove" }); } catch (e) {} }
}

// Un site qui ne charge pas du tout (DNS, connexion refusée, certificat…) : on passe au suivant.
api.webNavigation.onErrorOccurred.addListener(async d => {
  if (d.frameId !== 0) return;
  const s = await getState();
  if (!s || !s.active || d.tabId !== s.tabId || s.phase !== "guessing") return;
  if (/ERR_ABORTED|NS_BINDING_ABORTED/i.test(d.error || "")) return;
  const cur = s.current && s.current.url;
  if (!cur || new URL(d.url).hostname.replace(/^www\./, "") !== new URL(cur).hostname.replace(/^www\./, "")) return;
  newRound(true, "le site ne répond pas");
});

// Si l'onglet de la partie est fermé, la partie s'arrête.
api.tabs.onRemoved.addListener(async tabId => {
  const s = await getState();
  if (s && s.active && s.tabId === tabId) { s.active = false; await setState(s); }
});

api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    const s = await getState();
    switch (msg && msg.wg) {
      case "start": {
        let tabId = msg.tabId != null ? msg.tabId : sender.tab && sender.tab.id;
        if (tabId == null) { const t = await api.tabs.create({ url: "about:blank" }); tabId = t.id; }
        await startGame(msg.settings || {}, tabId);
        return { ok: true };
      }
      case "is-game-tab":
        return { game: !!(s && s.active && sender.tab && sender.tab.id === s.tabId), hidden: !!(s && s.hidden) };
      case "get-state": return publicState(s);
      case "guess": await submitGuess(msg.guess); return { ok: true };
      case "next": if (s && s.phase === "result") await newRound(false, ""); return { ok: true };
      case "skip": if (s && (s.phase === "guessing" || s.phase === "error")) { if (s.phase === "error") { s.skips = 0; await setState(s); } await newRound(true, "changé à la main"); } return { ok: true };
      case "replay": if (s) { const tab = s.tabId; await startGame(s.settings, tab); } return { ok: true };
      case "quit": await quitGame(); return { ok: true };
      case "menu": { const tab = s && s.tabId; await quitGame(); if (tab != null) await api.tabs.update(tab, { url: GAME_SITE }); return { ok: true }; }
      case "set-hidden": if (s) { s.hidden = !!msg.hidden; await setState(s); if (s.tabId != null) { try { await api.tabs.sendMessage(s.tabId, { wg: "hidden", hidden: s.hidden }); } catch (e) {} } } return { ok: true };
      default: return null;
    }
  })().then(sendResponse, e => sendResponse({ error: String(e) }));
  return true;
});
