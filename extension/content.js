// Script injecté dans chaque page. Il ne fait quelque chose que dans l'onglet de la partie
// (il y ajoute l'interface du jeu) et sur le site du jeu (pour lancer une partie).
(() => {
  const api = chrome;
  const send = msg => new Promise(res => { try { api.runtime.sendMessage(msg, r => { void api.runtime.lastError; res(r); }); } catch (e) { res(null); } });

  // Sur le site du jeu : on signale que l'extension est là, et on relaie le bouton « Jouer ».
  const onGameSite = /(^|\.)godjdko\.github\.io$|(^|\.)enzocetera\.com$|^localhost$|^127\.0\.0\.1$/.test(location.hostname)
    && location.pathname.startsWith("/webguesser");
  if (onGameSite) {
    document.documentElement.dataset.webguesserExt = "1";
    window.addEventListener("message", e => {
      if (e.source !== window || !e.data || e.data.wg !== "ext-start") return;
      inject(false);
      send({ wg: "start", settings: e.data.settings || {} });
    });
  }

  let host = null, frame = null, pill = null, hidden = false;

  function inject(startHidden) {
    if (host) return;
    host = document.createElement("div");
    host.style.cssText = "all:initial;position:fixed;right:12px;bottom:12px;z-index:2147483647;";
    const root = host.attachShadow({ mode: "closed" });
    frame = document.createElement("iframe");
    frame.src = api.runtime.getURL("overlay.html");
    frame.allow = "";
    frame.style.cssText = "display:block;border:0;width:360px;height:340px;border-radius:12px;box-shadow:0 8px 30px rgba(0,0,0,.4);background:transparent;color-scheme:normal;";
    pill = document.createElement("button");
    pill.textContent = "WebGuesser (H)";
    pill.style.cssText = "display:none;font:600 13px system-ui,sans-serif;color:#e8e8ea;background:rgba(15,17,21,.9);border:1px solid #2a2f3a;border-radius:999px;padding:8px 14px;cursor:pointer;";
    pill.onclick = () => setHidden(false);
    root.append(frame, pill);
    (document.body || document.documentElement).appendChild(host);
    applyHidden(startHidden);
  }
  function remove() { if (host) host.remove(); host = frame = pill = null; }
  function applyHidden(h) {
    hidden = !!h;
    if (!host) return;
    frame.style.display = hidden ? "none" : "block";
    pill.style.display = hidden ? "block" : "none";
  }
  function setHidden(h) { applyHidden(h); send({ wg: "set-hidden", hidden: h }); }

  // L'interface demande à changer de taille (petite, agrandie au survol, plus grande pour le résultat).
  window.addEventListener("message", e => {
    if (!frame || e.source !== frame.contentWindow || !e.data || e.data.wg !== "size") return;
    const w = Math.min(Number(e.data.w) || 360, window.innerWidth - 24);
    const h = Math.min(Number(e.data.h) || 340, window.innerHeight - 24);
    frame.style.width = w + "px";
    frame.style.height = h + "px";
  });

  // Touche H : masquer / afficher l'interface (sauf quand on tape dans un champ du site).
  document.addEventListener("keydown", e => {
    if (!host || e.ctrlKey || e.metaKey || e.altKey || (e.key !== "h" && e.key !== "H")) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(input|textarea|select)$/i.test(t.tagName))) return;
    setHidden(!hidden);
  }, true);

  api.runtime.onMessage.addListener(msg => {
    if (!msg) return;
    if (msg.wg === "remove") remove();
    if (msg.wg === "inject") inject(false);
    if (msg.wg === "hidden") applyHidden(msg.hidden);
    if (msg.wg === "toggle-hidden") setHidden(!hidden);
  });

  send({ wg: "is-game-tab" }).then(r => { if (r && r.game) inject(r.hidden); });
})();
