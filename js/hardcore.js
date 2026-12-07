// Mode hardcore : collection finie de sites trouvés au hasard (data/hardcore.json, construite par
// collection/build.py), que les joueurs classent en jouant. Les votes reviennent dans le jeu :
// un site classé par les joueurs devient jouable en « Quel type de site ? ».

// Adresse du serveur de votes (dossier votes/, Cloudflare Worker). Vide = votes gardés dans ce navigateur.
const VOTES_API = "";

const HC_TYPES = { ...TYPES, parked: "Page parkée / à vendre", defaut: "Page par défaut / vide" };
const HC_REPORTS = { adulte: "Contenu adulte", arnaque: "Arnaque", choquant: "Choquant", mort: "Site mort" };
const HC_MIN_VOTES = 3;       // votes nécessaires pour qu'un site soit « classé »
const HC_MIN_SHARE = 0.6;     // part de la catégorie gagnante
const HC_LOCAL_KEY = "wg-hardcore-votes";

const HC = { sites: [], tallies: {}, loading: null, serverOK: false };

function loadHardcore() {
  if (HC.loading) return HC.loading;
  HC.loading = (async () => {
    try {
      const d = await fetchJSON("data/hardcore.json");
      HC.sites = (d.sites || []).filter(s => s.d && s.u && typeof s.lat === "number");
    } catch (e) { HC.sites = []; }
    await refreshTallies();
    return HC.sites;
  })();
  return HC.loading;
}

async function refreshTallies() {
  if (!VOTES_API) return;
  try {
    HC.tallies = await fetchJSON(VOTES_API.replace(/\/$/, "") + "/all");
    HC.serverOK = true;
  } catch (e) { HC.serverOK = false; }
}

function localVotes() {
  try { return JSON.parse(localStorage.getItem(HC_LOCAL_KEY) || "{}"); } catch (e) { return {}; }
}

// Totaux d'un site : ceux du serveur, ou à défaut le vote local du joueur.
function hcTally(d) {
  if (HC.serverOK) return HC.tallies[d] || { cats: {}, reports: {} };
  const v = localVotes()[d] || {};
  return { cats: v.cat ? { [v.cat]: 1 } : {}, reports: v.report ? { [v.report]: 1 } : {} };
}
function hcConsensus(d) {
  const cats = hcTally(d).cats;
  const total = Object.values(cats).reduce((a, b) => a + b, 0);
  if (total < HC_MIN_VOTES) return null;
  const [cat, n] = Object.entries(cats).sort((a, b) => b[1] - a[1])[0];
  return n / total >= HC_MIN_SHARE ? { cat, n, total } : null;
}
function hcExcluded(d) {
  const r = hcTally(d).reports;
  return (r.adulte || 0) + (r.arnaque || 0) + (r.choquant || 0) >= 2 || (r.mort || 0) >= 3;
}

// Tire un site de la collection. Renvoie null si la collection est vide.
async function pickHardcoreSite(question, used) {
  await loadHardcore();
  let pool = HC.sites.filter(s => !used.has(s.u) && !hcExcluded(s.d));
  if (!pool.length) return null;
  if (question === "where") {
    // Derrière un CDN, la position n'est pas celle du vrai serveur : on les évite tant qu'il en reste d'autres.
    const noCdn = pool.filter(s => !s.cdn);
    if (noCdn.length) pool = noCdn;
  } else {
    // Moitié sites déjà classés par les joueurs (vrais points), moitié sites à classer (les moins votés d'abord).
    const classified = pool.filter(s => hcConsensus(s.d));
    if (classified.length && Math.random() < 0.5) pool = classified;
    else {
      const votes = s => Object.values(hcTally(s.d).cats).reduce((a, b) => a + b, 0);
      const unclassified = pool.filter(s => !hcConsensus(s.d));
      if (unclassified.length) {
        const min = Math.min(...unclassified.map(votes));
        pool = unclassified.filter(s => votes(s) <= min + 1);
      }
    }
  }
  return pool[Math.floor(Math.random() * pool.length)];
}

function hcTruth(s) {
  return { lat: s.lat, lon: s.lon, city: s.city || "", country: s.country || s.cc || "", org: s.org || "",
           ip: s.ip || "", live: true, cdn: !!s.cdn, confidence: "" };
}

// Enregistre un vote ({cat} ou {report}). Renvoie les nouveaux totaux du site.
async function hcVote(d, vote) {
  const all = localVotes();
  all[d] = { ...(all[d] || {}), ...vote };
  try { localStorage.setItem(HC_LOCAL_KEY, JSON.stringify(all)); } catch (e) { /* stockage plein ou interdit */ }
  if (!VOTES_API) return hcTally(d);
  try {
    const res = await fetch(VOTES_API.replace(/\/$/, "") + "/vote", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ d, ...vote }),
    });
    if (res.ok) { HC.tallies[d] = await res.json(); HC.serverOK = true; }
  } catch (e) { /* le vote reste au moins dans ce navigateur */ }
  return hcTally(d);
}

// Score d'une manche « Quel type ? » en hardcore. Le choix du joueur compte toujours comme vote.
async function hcScoreWhat(r) {
  const d = r.hc.d, guess = r.guess;
  const before = hcTally(d).cats;
  const total = Object.values(before).reduce((a, b) => a + b, 0);
  const consensus = hcConsensus(d);
  hcVote(d, { cat: guess });
  let points, title, details;
  if (consensus) {
    const ok = guess === consensus.cat;
    points = ok ? MAX_POINTS : 0;
    title = ok ? "Bien vu !" : "Raté";
    details = `Les joueurs disent : <b>${HC_TYPES[consensus.cat]}</b> (${consensus.n} votes sur ${consensus.total}).`;
  } else if (total) {
    // Pas encore classé : points selon l'accord avec les votes déjà là.
    points = Math.round(1000 + 2000 * (before[guess] || 0) / total);
    title = "Manche de classement";
    details = `Ce site n'est pas encore classé, ton choix compte comme vote. Votes avant toi : ${hcBreakdown(before)}.`;
  } else {
    points = 1000;
    title = "Manche de classement";
    details = "Tu es le premier à classer ce site : ton choix compte comme vote (+1000 pts de pionnier).";
  }
  if (r.hc.title) details += `<br>Titre de la page : « ${escapeHtml(r.hc.title)} »`;
  return { points, title, details, correct: consensus?.cat };
}

function hcBreakdown(cats) {
  return Object.entries(cats).sort((a, b) => b[1] - a[1])
    .map(([c, n]) => `${escapeHtml(HC_TYPES[c] || c)} ${n}`).join(", ") || "aucun";
}

// Bloc de vote affiché après la réponse : classer le site (en mode « Où ? ») et le signaler.
function hcShowVoteBox(r, withCats) {
  const box = document.querySelector("#vote");
  if (!box || !r.hc) return;
  const d = r.hc.d;
  const mine = localVotes()[d] || {};
  const cats = withCats ? `<p class="hint">Aide à classer ce site : c'est quoi ?</p><div class="types vote-cats">` +
    Object.entries(HC_TYPES).map(([k, v]) =>
      `<button class="type${mine.cat === k ? " selected" : ""}" data-cat="${k}">${escapeHtml(v)}</button>`).join("") +
    `</div>` : "";
  const reports = `<p class="hint vote-report">Signaler : ` + Object.entries(HC_REPORTS).map(([k, v]) =>
    `<button class="small${mine.report === k ? " selected" : ""}" data-report="${k}">${v}</button>`).join(" ") + `</p>`;
  const status = `<p class="hint vote-status">${VOTES_API ? "" : "Votes gardés dans ce navigateur (serveur de votes pas encore installé)."}</p>`;
  box.innerHTML = cats + reports + status;
  box.hidden = false;
  box.onclick = async e => {
    const b = e.target.closest("button");
    if (!b) return;
    const vote = b.dataset.cat ? { cat: b.dataset.cat } : { report: b.dataset.report };
    box.querySelectorAll(b.dataset.cat ? "[data-cat]" : "[data-report]").forEach(x => x.classList.remove("selected"));
    b.classList.add("selected");
    const t = await hcVote(d, vote);
    box.querySelector(".vote-status").innerHTML = "Merci ! Votes sur ce site : " + hcBreakdown(t.cats);
  };
}

loadHardcore();
