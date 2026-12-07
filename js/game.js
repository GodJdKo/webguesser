// Logique du jeu.
const ROUNDS = 5;
const MAX_POINTS = 5000;

const $ = sel => document.querySelector(sel);
const settings = { source: "safe", question: "where" };
let state = null;      // partie en cours
let roundId = 0;       // sert à ignorer les réponses réseau d'une manche déjà terminée
let map = null, guessMarker = null, resultLayers = [];
let SITES = SAFE_SITES.map(s => ({ ...s, mapOK: true, iframeOK: null, description: "", truth: null }));
let datasetLoaded = false;
loadDataset().then(list => { if (list && list.length) { SITES = list; datasetLoaded = true; } });

// ---------- Menu ----------
document.querySelectorAll(".choices").forEach(group => {
  group.addEventListener("click", e => {
    const btn = e.target.closest(".choice");
    if (!btn || btn.disabled) return;
    group.querySelectorAll(".choice").forEach(b => b.classList.remove("selected"));
    btn.classList.add("selected");
    settings[group.dataset.group] = btn.dataset.value;
    syncMenu();
  });
});
function syncMenu() {
  const hardcore = settings.source === "hardcore";
  $("#hardcore-warning").hidden = !hardcore;
}
$("#btn-start").onclick = () => {
  // Extension installée : la partie se joue dans cet onglet, l'interface flotte sur le vrai site.
  if (document.documentElement.dataset.webguesserExt) {
    window.postMessage({ wg: "ext-start", settings: { ...settings } }, "*");
    $("#btn-start").textContent = "Lancement…";
    return;
  }
  prepareSiteWindow();
  startGame();
};
// Indique dans le menu si l'extension est détectée (son script s'exécute après le chargement de la page).
setTimeout(() => {
  const ext = !!document.documentElement.dataset.webguesserExt;
  $("#ext-status").innerHTML = ext
    ? "✅ Extension détectée : le site s'ouvrira dans cet onglet, avec l'interface par-dessus."
    : 'Sans extension, le site s\'ouvre dans une fenêtre à part. <a href="https://github.com/GodJdKo/webguesser/tree/main/extension#readme" target="_blank" rel="noopener">Installer l\'extension</a> pour avoir l\'interface par-dessus le site.';
}, 800);
$("#btn-again").onclick = () => show("menu");

function show(name) {
  ["menu", "game", "end"].forEach(s => $("#screen-" + s).hidden = s !== name);
  $("#header").hidden = name === "game";
}

// ---------- Partie ----------
function startGame() {
  // En mode fenêtre, l'adresse est visible dans la barre de la fenêtre du site : pas de bouton ni de pénalité.
  $("#btn-reveal-url").hidden = POPUP_MODE;
  $("#btn-back").hidden = POPUP_MODE;
  $("#btn-view").textContent = POPUP_MODE ? "Rouvrir le site" : "Capture";
  state = { round: 0, total: 0, history: [], used: new Set() };
  show("game");
  $("#answer-where").hidden = settings.question !== "where";
  $("#answer-what").hidden = settings.question !== "what";
  $("#panel-title").textContent = settings.question === "where" ? "Où est hébergé ce site ? Clique sur la carte." : "Quel type de site est-ce ?";
  if (settings.question === "where") initMap();
  if (settings.question === "what") buildTypeButtons();
  nextRound();
}

function updateHud() {
  $("#hud-round").innerHTML = `Manche <b>${state.round}/${ROUNDS}</b>`;
  $("#hud-score").innerHTML = `Score <b>${state.total}</b>`;
}

const MAX_SKIPS = 6;
const USE_MARGINALIA = false;   // sites cassés remplacés d'affilée avant d'abandonner

// Remplace le site de la manche en cours par un autre, sans compter de manche.
function skipSite(reason) {
  const r = state.current;
  if (r?.url) state.used.add(r.url);
  state.skips = (state.skips || 0) + 1;
  if (state.skips > MAX_SKIPS) {
    roundId++;
    setLoading(`Trop de sites injoignables d'affilée (${escapeHtml(reason)}).<br><button class="small" onclick="state.skips=0;skipSite('nouvel essai')">Réessayer</button>`);
    return;
  }
  nextRound(true, reason);
}

async function nextRound(reroll = false, reason = "") {
  if (!reroll) {
    if (state.round >= ROUNDS) return endGame();
    state.round++;
    state.skips = 0;
  }
  const id = ++roundId;
  const isCurrent = () => id === roundId;
  updateHud();
  resetRoundUI();

  const r = { url: null, type: null, truth: null, urlRevealed: false, guess: null, source: "" };
  state.current = r;

  try {
    if (settings.source === "hardcore") {
      setLoading("Tirage d'un site de la collection hardcore…");
      const site = await pickHardcoreSite(settings.question, state.used);
      if (!isCurrent()) return;
      if (site) {
        state.used.add(site.u);
        r.url = site.u;
        r.hc = site;
        r.iframeOK = site.iframe ?? null;
        r.source = `Collection hardcore (${HC.sites.length} sites trouvés au hasard)`;
        r.truth = Promise.resolve(hcTruth(site));
        setLoading("Vérification du site…");
        let ip;
        try { ip = await resolveA(site.d); } catch (e) { ip = "dns-injoignable"; }
        if (!isCurrent()) return;
        if (!ip) { hcVote(site.d, { report: "mort" }); return skipSite("domaine introuvable"); }
      } else if (settings.question === "where") {
        // Collection pas encore disponible : on cherche un domaine au hasard en direct.
        setLoading("Recherche d'un site au hasard…");
        const found = await findLiveDomain(n => isCurrent() && setLoading(`Exploration du web : ${n} domaines testés…`), isCurrent);
        if (!isCurrent()) return;
        if (!found) throw new Error("Aucun domaine trouvé, réessaie.");
        r.url = "http://" + found.domain + "/";
        r.source = "Domaine tiré au hasard";
        r.truth = geolocateIP(found.ip).then(g => ({ ...g, ip: found.ip, live: true, cdn: CDN_HINTS.test(g.org || "") }));
      } else {
        throw new Error("la collection hardcore n'est pas encore disponible");
      }
    } else {
      let site = null;
      // Marginalia : l'API publique ne répond plus (testé le 7 décembre 2026), désactivée pour l'instant.
      if (settings.question === "where" && USE_MARGINALIA && Math.random() < 0.5) {
        setLoading("Tirage d'un site du petit web…");
        const m = await marginaliaRandomSite();
        if (!isCurrent()) return;
        if (m && !state.used.has(m.url)) { site = { url: m.url }; r.source = "Marginalia (au hasard, position détectée en direct)"; }
      }
      if (!site) {
        site = pickSafeSite(settings.question === "where");
        r.source = datasetLoaded ? "Jeu de données du petit web (145 sites)" : "Liste de secours du prototype";
      }
      state.used.add(site.url);
      r.url = site.url;
      r.type = site.type || null;
      r.description = site.description || "";
      r.iframeOK = site.iframeOK ?? null;
      r.truth = site.truth ? Promise.resolve(site.truth) : locateSite(site.url, site.fallback);
      // Le domaine existe-t-il encore ? Sinon, on change de site tout de suite.
      setLoading("Vérification du site…");
      let ip;
      try { ip = await resolveA(hostnameOf(r.url)); } catch (e) { ip = "dns-injoignable"; }
      if (!isCurrent()) return;
      if (!ip) return skipSite("domaine introuvable");
    }
    r.truth.catch(() => {});
    if (r.guess != null) $("#btn-guess").disabled = false;  // évite une alerte "promesse non gérée" ; l'erreur est traitée à la validation
  } catch (e) {
    if (!isCurrent()) return;
    setLoading(`Impossible de trouver un site : ${e.message}<br><button class="small" onclick="state.round--;nextRound()">Réessayer</button>`);
    return;
  }

  // Affichage : le vrai site, en plein écran, récupéré par un proxy (contourne le blocage des iframes).
  // Si aucun proxy ne répond : iframe directe quand on sait que le site l'accepte, sinon capture d'écran.
  const prefix = reason ? `Site précédent injoignable (${escapeHtml(reason)}), on en prend un autre.<br>` : "";
  setLoading(prefix + "Chargement du site…");
  r.history = [r.url];
  if (POPUP_MODE) {
    // Le vrai site s'ouvre dans sa fenêtre ; ici, la capture sert d'aperçu et détecte les sites morts.
    openSite(r.url);
    setView("shot", true);
    return;
  }
  try {
    await showPageInFrame($("#frame"), r.url);
    if (!isCurrent()) return;
    setView("live");
  } catch (e) {
    if (!isCurrent()) return;
    if (e instanceof SiteError) return skipSite(e.message);
    if (r.iframeOK === true) {
      const frame = $("#frame");
      frame.removeAttribute("srcdoc");
      frame.setAttribute("sandbox", "allow-scripts allow-same-origin");
      frame.src = r.url;
      r.direct = true;
      setView("live");
    } else {
      setView("shot", true);
    }
  }
}

// ---------- Visionneuse : site en direct ou capture ----------
function setView(view, skipOnFail = false) {
  const r = state?.current;
  if (!r?.url) return;
  r.view = view;
  const img = $("#shot"), frame = $("#frame");
  if (!POPUP_MODE) $("#btn-view").textContent = view === "live" ? "Capture" : "Site en direct";
  if (view === "live") {
    img.hidden = true;
    frame.hidden = false;
    $("#loading").hidden = true;
    return;
  }
  frame.hidden = true;
  if (r.shotReady) { img.hidden = false; $("#loading").hidden = true; return; }
  setLoading("Capture d'écran en cours… (la première fois, ça peut prendre 10 à 30 secondes)");
  if (r.shotStarted) return;
  r.shotStarted = true;
  const id = roundId;
  loadScreenshot(img, r.url, (status, n) => {
    if (status === "ok") {
      r.shotReady = true;
      if (r.view === "shot") { img.hidden = false; $("#loading").hidden = true; }
    } else if (status === "waiting") {
      if (r.view === "shot") setLoading(`Capture d'écran en cours… (essai ${n + 1}/8)`);
    } else if (skipOnFail) {
      skipSite("le site ne répond pas");
    } else if (r.view === "shot") {
      setLoading("La capture n'a pas pu être générée.");
    }
  }, () => id === roundId);
}

$("#btn-view").onclick = () => {
  const r = state?.current;
  if (!r?.url) return;
  if (POPUP_MODE) { siteWin = null; openSite(r.url, true); return; }
  if (r.view === "live") setView("shot");
  else if ($("#frame").srcdoc || r.direct) setView("live");
  else loadInFrame(r.url, false);
};

// Navigation dans le site : les clics sur les liens arrivent ici depuis l'iframe.
window.addEventListener("message", e => {
  if (e.source !== $("#frame").contentWindow || !e.data || e.data.wg !== "nav") return;
  const href = String(e.data.href || "");
  if (!/^https?:\/\//i.test(href)) return;
  loadInFrame(href, true);
});
async function loadInFrame(url, push) {
  const r = state?.current;
  if (!r?.url) return;
  const id = roundId;
  setLoading("Chargement de la page…");
  try {
    await showPageInFrame($("#frame"), url);
    if (id !== roundId) return;
    if (push) r.history.push(url);
    $("#btn-back").disabled = r.history.length < 2;
    setView("live");
  } catch (e) {
    if (id !== roundId) return;
    setLoading(`Cette page n'a pas pu être chargée (${escapeHtml(e.message)}).<br><button class="small" onclick="setView('live')">Revenir</button>`);
  }
}
$("#btn-back").onclick = () => {
  const r = state?.current;
  if (!r || r.history.length < 2) return;
  r.history.pop();
  $("#btn-back").disabled = r.history.length < 2;
  loadInFrame(r.history[r.history.length - 1], false);
};

$("#btn-quit").onclick = () => { roundId++; closeSiteWindow(); toggleUi(false); show("menu"); };

// ---------- Fenêtre du site (mode sans proxy) ----------
// Le vrai site s'ouvre dans une fenêtre à part, réutilisée à chaque manche. Les navigateurs n'autorisent
// l'ouverture d'une fenêtre que juste après un clic : on l'ouvre donc vide au moment du clic (Jouer,
// Manche suivante, Changer de site), puis on y charge le site quand il est choisi.
const POPUP_MODE = !OWN_PROXY;
const SITE_WIN_NAME = "webguesser-site";
let siteWin = null;

function siteWindowFeatures() {
  const w = Math.round(screen.availWidth * 0.62), h = screen.availHeight;
  return `popup=yes,width=${w},height=${h},left=0,top=0`;
}
function prepareSiteWindow() {
  if (!POPUP_MODE) return;
  // Si on a perdu le lien avec la fenêtre (certains sites coupent ce lien avec l'en-tête
  // Cross-Origin-Opener-Policy), on essaie de la retrouver par son nom. Une URL vide ne recharge rien.
  const fresh = !siteWin || siteWin.closed;
  if (fresh) siteWin = window.open("", SITE_WIN_NAME, siteWindowFeatures());
  if (!siteWin) return;
  try { siteWin.location.replace("about:blank"); } catch (e) { /* on chargera le site directement */ }
  try { siteWin.opener = null; } catch (e) { /* fenêtre d'un autre site : déjà sans lien */ }
  if (fresh) {
    try {
      siteWin.document.title = "WebGuesser";
      siteWin.document.body.style.cssText = "background:#0f1115;color:#9097a6;font:16px system-ui;display:flex;align-items:center;justify-content:center;height:100vh;margin:0";
      siteWin.document.body.textContent = "WebGuesser : chargement du site…";
    } catch (e) { /* rien */ }
  }
}
function openSite(url, fromClick = false) {
  if (siteWin && !siteWin.closed) {
    try { siteWin.location.href = url; siteWin.focus?.(); hidePopupHint(); return; } catch (e) { /* rouvrir */ }
  }
  if (fromClick) {
    siteWin = window.open(url, SITE_WIN_NAME, siteWindowFeatures());
    if (siteWin) { try { siteWin.opener = null; } catch (e) {} hidePopupHint(); return; }
  }
  showPopupHint();
}
function showPopupHint() { $("#popup-hint").hidden = false; }
function hidePopupHint() { $("#popup-hint").hidden = true; }
function closeSiteWindow() { try { siteWin && !siteWin.closed && siteWin.close(); } catch (e) {} siteWin = null; }
// Masquer / afficher l'interface (bouton ou touche H).
function toggleUi(force) {
  const hide = force ?? !document.body.classList.contains("ui-hidden");
  document.body.classList.toggle("ui-hidden", hide);
  if (map && !hide) setTimeout(() => map.invalidateSize(), 50);
}
$("#btn-hide-ui").onclick = () => toggleUi(true);
$("#btn-show-ui").onclick = () => toggleUi(false);
document.addEventListener("keydown", e => {
  if ($("#screen-game").hidden || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target.closest && e.target.closest("input, textarea")) return;
  if (e.key === "h" || e.key === "H") toggleUi();
});

$("#btn-open-site").onclick = () => { const r = state?.current; if (r?.url) { siteWin = null; openSite(r.url, true); } };
$("#btn-panel").onclick = () => {
  $("#panel").classList.toggle("min");
  $("#btn-panel").textContent = $("#panel").classList.contains("min") ? "▴" : "▾";
};
$("#panel").addEventListener("transitionend", () => map && map.invalidateSize());

function pickSafeSite(needMap) {
  const base = needMap ? SITES.filter(s => s.mapOK) : SITES;
  let pool = base.filter(s => !state.used.has(s.url));
  if (!pool.length) pool = base;
  return pool[Math.floor(Math.random() * pool.length)];
}

function resetRoundUI() {
  $("#shot").hidden = true;
  $("#shot").removeAttribute("src");
  const frame = $("#frame");
  frame.hidden = true;
  frame.removeAttribute("src");
  frame.removeAttribute("srcdoc");
  $("#btn-back").disabled = true;
  $("#btn-view").textContent = POPUP_MODE ? "Rouvrir le site" : "Capture";
  hidePopupHint();
  $("#panel").classList.remove("open");
  $("#site-url").textContent = POPUP_MODE ? "Le site s'ouvre dans une fenêtre à part" : "🔒 adresse cachée";
  $("#btn-reveal-url").hidden = POPUP_MODE;
  $("#btn-skip").hidden = false;
  $("#btn-guess").disabled = true;
  $("#btn-guess").hidden = false;
  $("#result").hidden = true;
  $("#vote").hidden = true;
  document.querySelectorAll(".type").forEach(b => b.className = "type");
  if (map) {
    if (guessMarker) { map.removeLayer(guessMarker); guessMarker = null; }
    resultLayers.forEach(l => map.removeLayer(l)); resultLayers = [];
    map.setView([25, 10], 2);
  }
}

function setLoading(html) {
  const el = $("#loading");
  el.innerHTML = html;
  el.hidden = false;
}

$("#btn-skip").onclick = () => { if (state?.current && $("#result").hidden) { prepareSiteWindow(); skipSite("changé à la main"); } };

$("#btn-reveal-url").onclick = () => {
  const r = state.current;
  if (!r?.url) return;
  r.urlRevealed = true;
  showUrl(r.url);
};
function showUrl(url) {
  const safe = url.replace(/"/g, "%22");
  $("#site-url").innerHTML = `<a href="${safe}" target="_blank" rel="noopener noreferrer">${escapeHtml(url)}</a>`;
  $("#btn-reveal-url").hidden = true;
}
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// ---------- Réponse : carte ----------
function initMap() {
  if (!map) {
    map = L.map("map", { worldCopyJump: true, minZoom: 1, maxZoom: 7, maxBounds: [[-85, -400], [85, 400]] }).setView([25, 10], 2);
    // Carte 100 % ouverte et sans clé : frontières Natural Earth (via world-atlas), servies par le dépôt lui-même.
    // Pas de noms de pays ni de villes, pour ne pas trop aider.
    fetch("vendor/countries-50m.json").then(r => r.json()).then(topo => {
      L.geoJSON(topojson.feature(topo, topo.objects.countries), {
        style: { color: "#7a8396", weight: 0.6, fillColor: "#e9e4d8", fillOpacity: 1 },
        interactive: false,
      }).addTo(map);
    }).catch(() => {
      // Repli : tuiles OpenStreetMap standard (avec noms).
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>', maxZoom: 8,
      }).addTo(map);
    });
    map.attributionControl.addAttribution('Frontières : <a href="https://www.naturalearthdata.com/">Natural Earth</a>');
    map.on("click", e => {
      if (!$("#result").hidden) return;
      const ll = e.latlng.wrap();
      if (guessMarker) guessMarker.setLatLng(ll); else guessMarker = L.marker(ll).addTo(map);
      state.current.guess = [ll.lat, ll.lng];
      $("#btn-guess").disabled = !state.current.url;
    });
  }
  setTimeout(() => map.invalidateSize(), 50);
}

// ---------- Réponse : type de site ----------
function buildTypeButtons() {
  const box = $("#types");
  box.innerHTML = "";
  for (const [key, label] of Object.entries(settings.source === "hardcore" ? HC_TYPES : TYPES)) {
    const b = document.createElement("button");
    b.className = "type";
    b.dataset.type = key;
    b.textContent = label;
    b.onclick = () => {
      if (!$("#result").hidden) return;
      box.querySelectorAll(".type").forEach(x => x.classList.remove("selected"));
      b.classList.add("selected");
      state.current.guess = key;
      $("#btn-guess").disabled = !state.current.url;
    };
    box.appendChild(b);
  }
}

// ---------- Validation et score ----------
$("#btn-guess").onclick = async () => {
  const r = state.current;
  if (!r?.url || r.guess == null) return;
  const id = roundId;
  $("#btn-guess").disabled = true;
  let points = 0, title = "", details = "";

  if (settings.question === "what" && r.hc) {
    let correct;
    ({ points, title, details, correct } = await hcScoreWhat(r));
    if (id !== roundId) return;
    if (correct) {
      document.querySelector(`.type[data-type="${correct}"]`)?.classList.add("correct");
      if (correct !== r.guess) document.querySelector(`.type[data-type="${r.guess}"]`)?.classList.add("wrong");
    }
  } else if (settings.question === "what") {
    const ok = r.guess === r.type;
    points = ok ? MAX_POINTS : 0;
    document.querySelector(`.type[data-type="${r.type}"]`).classList.add("correct");
    if (!ok) document.querySelector(`.type[data-type="${r.guess}"]`).classList.add("wrong");
    title = ok ? "Bien vu !" : "Raté";
    details = `C'était : <b>${TYPES[r.type]}</b>.`;
    if (r.description) details += `<br>${escapeHtml(r.description)}`;
  } else {
    $("#btn-guess").textContent = "Localisation du serveur…";
    let t;
    try { t = await r.truth; }
    catch (e) {
      if (id !== roundId) return;
      $("#btn-guess").textContent = "Valider";
      title = "Serveur introuvable";
      details = "Impossible de géolocaliser ce site (services de localisation injoignables). Manche annulée, 0 point.";
      return finishRound(r, 0, title, details);
    }
    if (id !== roundId) return;
    $("#btn-guess").textContent = "Valider";
    const km = haversineKm(r.guess[0], r.guess[1], t.lat, t.lon);
    points = Math.round(MAX_POINTS * Math.exp(-km / 2000));
    const where = [t.city, t.country].filter(Boolean).join(", ") || "position estimée";
    title = `${Math.round(km).toLocaleString("fr-FR")} km d'écart`;
    details = `Serveur : <b>${escapeHtml(where)}</b>`;
    if (t.ip) details += `<br>IP ${escapeHtml(t.ip)}${t.org ? " · " + escapeHtml(t.org) : ""}`;
    if (!t.live) details += `<br><span class="tag">estimé</span> La détection en direct a échoué : position approximative tirée de la liste du prototype.`;
    if (r.description) details += `<br>${escapeHtml(r.description)}`;
    if (t.confidence === "moyenne") details += `<br><span class="tag">position moyennement sûre</span>`;
    if (t.cdn) details += `<br><span class="tag">CDN</span> Ce site passe par un réseau de diffusion : la position est celle du CDN, pas forcément celle du serveur d'origine.`;
    // Affichage sur la carte
    const truthLL = [t.lat, t.lon];
    const truthMarker = L.circleMarker(truthLL, { radius: 9, color: "#0a7d4f", fillColor: "#5ad19a", fillOpacity: 1 }).addTo(map);
    const line = L.polyline([r.guess, truthLL], { color: "#ef6b6b", dashArray: "6 6" }).addTo(map);
    resultLayers.push(truthMarker, line);
    map.fitBounds(L.latLngBounds([r.guess, truthLL]).pad(0.3), { maxZoom: 5 });
  }

  if (r.urlRevealed) { points = Math.floor(points / 2); details += "<br><small>Adresse révélée : points divisés par deux.</small>"; }
  finishRound(r, points, title, details);
};

function finishRound(r, points, title, details) {
  state.total += points;
  state.history.push({ url: r.url, points, type: r.type });
  updateHud();
  showUrl(r.url);
  $("#result-title").textContent = `${title} · +${points} pts`;
  $("#result-details").innerHTML = details + `<br><small>Source : ${escapeHtml(r.source)}</small>`;
  $("#btn-guess").hidden = true;
  $("#btn-skip").hidden = true;
  $("#result").hidden = false;
  $("#panel").classList.add("open");
  $("#panel").classList.remove("min");
  $("#btn-panel").textContent = "▾";
  if (r.hc) hcShowVoteBox(r, settings.question === "where");
  $("#btn-next").textContent = state.round >= ROUNDS ? "Voir le score final" : "Manche suivante";
}
$("#btn-next").onclick = () => { if (state.round < ROUNDS) prepareSiteWindow(); nextRound(); };

function endGame() {
  roundId++;
  closeSiteWindow();
  show("end");
  $("#end-score").textContent = `${state.total.toLocaleString("fr-FR")} / ${(ROUNDS * MAX_POINTS).toLocaleString("fr-FR")} pts`;
  $("#end-list").innerHTML = state.history.map(h =>
    `<li><a href="${h.url.replace(/"/g, "%22")}" target="_blank" rel="noopener noreferrer">${escapeHtml(h.url)}</a> : ${h.points} pts</li>`
  ).join("");
}
