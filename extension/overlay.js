// Interface du jeu affichée par-dessus le site (page de l'extension, dans une iframe isolée du site).
const $ = s => document.querySelector(s);
const send = msg => new Promise(res => { try { api.runtime.sendMessage(msg, r => { void api.runtime.lastError; res(r); }); } catch (e) { res(null); } });

let state = null, map = null, guessLL = null, guessMarker = null, resultLayers = [], pendingType = null, hovering = false;

const SMALL = { w: 360, h: 340 }, BIG = { w: 680, h: 580 };
function resize() {
  const big = hovering || (state && (state.phase === "result" || state.phase === "end"));
  const size = big ? BIG : SMALL;
  parent.postMessage({ wg: "size", w: size.w, h: size.h }, "*");
  if (map) setTimeout(() => map.invalidateSize(), 60);
}
document.addEventListener("mouseenter", () => { hovering = true; resize(); });
document.addEventListener("mouseleave", () => { hovering = false; resize(); });

function initMap() {
  if (map) return;
  map = L.map("map", { worldCopyJump: true, minZoom: 1, maxZoom: 7, attributionControl: true }).setView([25, 10], 1);
  fetch("data/countries-50m.json").then(r => r.json()).then(topo => {
    L.geoJSON(topojson.feature(topo, topo.objects.countries), {
      style: { color: "#7a8396", weight: 0.6, fillColor: "#e9e4d8", fillOpacity: 1 }, interactive: false,
    }).addTo(map);
  });
  map.attributionControl.setPrefix(false).addAttribution("Natural Earth");
  map.on("click", e => {
    if (!state || state.phase !== "guessing") return;
    const ll = e.latlng.wrap();
    guessLL = [ll.lat, ll.lng];
    if (guessMarker) guessMarker.setLatLng(ll);
    else guessMarker = L.circleMarker(ll, { radius: 8, color: "#b3261e", fillColor: "#ef6b6b", fillOpacity: 1 }).addTo(map);
    $("#btn-guess").disabled = false;
  });
}

function buildTypes() {
  const box = $("#types");
  if (box.childElementCount) return;
  for (const [key, label] of Object.entries(TYPES)) {
    const b = document.createElement("button");
    b.className = "type"; b.dataset.type = key; b.textContent = label;
    b.onclick = () => {
      if (!state || state.phase !== "guessing") return;
      box.querySelectorAll(".type").forEach(x => x.classList.remove("selected"));
      b.classList.add("selected");
      pendingType = key;
      $("#btn-guess").disabled = false;
    };
    box.appendChild(b);
  }
}

function clearRound() {
  guessLL = null; pendingType = null;
  if (map) {
    if (guessMarker) { map.removeLayer(guessMarker); guessMarker = null; }
    resultLayers.forEach(l => map.removeLayer(l)); resultLayers = [];
    map.setView([25, 10], 1);
  }
  document.querySelectorAll(".type").forEach(b => b.className = "type");
}

let lastKey = "";
async function refresh() {
  state = await send({ wg: "get-state" });
  if (!state || !state.active) { $("#msg").textContent = "Pas de partie en cours."; return; }
  const where = state.settings.question === "where";
  const key = state.round + ":" + (state.current.url || "") + ":" + state.phase;
  const newSite = lastKey.split(":").slice(0, 2).join(":") !== key.split(":").slice(0, 2).join(":");
  lastKey = key;
  if (newSite) clearRound();

  $("#hud").textContent = `Manche ${state.round}/${ROUNDS} · ${state.total.toLocaleString("fr-FR")} pts`;
  $("#msg").textContent = state.phase === "loading" || state.phase === "error" ? state.message
    : state.phase === "guessing" ? (where ? "Où est hébergé ce site ? Clique sur la carte." : "Quel type de site est-ce ?") : "";
  const playing = state.phase === "guessing" || state.phase === "result";
  $("#map-wrap").hidden = !(where && playing);
  $("#types").hidden = !(!where && playing);
  $("#btn-guess").hidden = state.phase !== "guessing";
  if (state.phase === "guessing" && !guessLL && !pendingType) $("#btn-guess").disabled = true;
  $("#btn-skip").hidden = !(state.phase === "guessing" || state.phase === "error");
  $("#result").hidden = state.phase !== "result";
  $("#end").hidden = state.phase !== "end";
  if (where) initMap(); else buildTypes();

  if (state.phase === "result") showResult();
  if (state.phase === "end") showEnd();
  resize();
}

function showResult() {
  const c = state.current, r = c.result;
  $("#result-title").textContent = `${r.title} · +${r.points} pts`;
  const box = $("#result-lines");
  box.innerHTML = "";
  for (const line of r.lines) { const p = document.createElement("p"); p.textContent = line; box.appendChild(p); }
  const p = document.createElement("p"); const a = document.createElement("a");
  a.href = c.url; a.textContent = c.url; a.target = "_blank"; a.rel = "noopener noreferrer";
  p.append("Site : ", a); box.appendChild(p);
  $("#btn-next").textContent = state.round >= ROUNDS ? "Voir le score final" : "Manche suivante";
  if (state.settings.question === "where" && c.truth && map && !resultLayers.length) {
    const t = [c.truth.lat, c.truth.lon];
    resultLayers.push(L.circleMarker(t, { radius: 9, color: "#0a7d4f", fillColor: "#5ad19a", fillOpacity: 1 }).addTo(map));
    if (c.guess) {
      resultLayers.push(L.polyline([c.guess, t], { color: "#ef6b6b", dashArray: "6 6" }).addTo(map));
      if (!guessMarker) guessMarker = L.circleMarker(c.guess, { radius: 8, color: "#b3261e", fillColor: "#ef6b6b", fillOpacity: 1 }).addTo(map);
      setTimeout(() => { map.invalidateSize(); map.fitBounds(L.latLngBounds([c.guess, t]).pad(0.3), { maxZoom: 5 }); }, 120);
    }
  }
  if (state.settings.question === "what") {
    document.querySelector(`.type[data-type="${c.type}"]`)?.classList.add("correct");
    if (c.guess !== c.type) document.querySelector(`.type[data-type="${c.guess}"]`)?.classList.add("wrong");
  }
}

function showEnd() {
  $("#end-score").textContent = `${state.total.toLocaleString("fr-FR")} / ${(ROUNDS * MAX_POINTS).toLocaleString("fr-FR")} pts`;
  const ol = $("#end-list"); ol.innerHTML = "";
  for (const h of state.history) {
    const li = document.createElement("li"); const a = document.createElement("a");
    a.href = h.url; a.textContent = h.url; a.target = "_blank"; a.rel = "noopener noreferrer";
    li.append(a, ` : ${h.points} pts`); ol.appendChild(li);
  }
}

$("#btn-guess").onclick = async () => {
  if (!state || state.phase !== "guessing") return;
  const guess = state.settings.question === "where" ? guessLL : pendingType;
  if (guess == null) return;
  $("#btn-guess").disabled = true;
  $("#btn-guess").textContent = "Vérification…";
  await send({ wg: "guess", guess });
  $("#btn-guess").textContent = "Valider";
};
$("#btn-next").onclick = () => send({ wg: "next" });
$("#btn-skip").onclick = () => send({ wg: "skip" });
$("#btn-hide").onclick = () => send({ wg: "set-hidden", hidden: true });
$("#btn-quit").onclick = () => send({ wg: "quit" });
$("#btn-replay").onclick = () => send({ wg: "replay" });
$("#btn-menu").onclick = () => send({ wg: "menu" });
document.addEventListener("keydown", e => {
  if ((e.key === "h" || e.key === "H") && !e.ctrlKey && !e.metaKey && !e.altKey) send({ wg: "set-hidden", hidden: true });
});

api.runtime.onMessage.addListener(msg => { if (msg && msg.wg === "state-changed") refresh(); });
refresh();
