// Affichage des sites "comme dans un vrai navigateur".
// Beaucoup de sites refusent d'être affichés dans une iframe (X-Frame-Options, CSP frame-ancestors).
// Ces règles s'appliquent quand le navigateur charge l'URL dans l'iframe, mais pas quand on récupère
// le HTML par un proxy puis qu'on l'injecte nous-mêmes dans l'iframe (srcdoc). C'est ce que fait ce fichier.
//
// Le HTML injecté reçoit une balise <base> pour que images, CSS et scripts se chargent depuis le vrai site,
// et un petit script qui renvoie les clics sur les liens au jeu (qui recharge la page par le proxy).
// L'iframe est isolée (sandbox sans allow-same-origin) : le site ne peut pas toucher au jeu.

// Proxy perso (recommandé) : déploie proxy/worker.js sur Cloudflare Workers (gratuit), puis mets son URL ici,
// par exemple "https://webguesser-proxy.ton-compte.workers.dev/?url=".
const OWN_PROXY = "";

// Proxys publics gratuits, essayés dans l'ordre. Ils peuvent être lents, limités ou disparaître.
const PUBLIC_PROXIES = [
  u => `https://api.allorigins.win/raw?url=${encodeURIComponent(u)}`,
  u => `https://api.codetabs.com/v1/proxy/?quest=${encodeURIComponent(u)}`,
  u => `https://corsproxy.io/?url=${encodeURIComponent(u)}`,
  u => `https://cors.eu.org/${u}`,
];
const PROXIES = (OWN_PROXY ? [u => OWN_PROXY + encodeURIComponent(u)] : []).concat(PUBLIC_PROXIES);
let preferredProxy = 0;   // on commence par le dernier proxy qui a marché

async function fetchWithTimeout(url, ms) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try { return await fetch(url, { signal: ctrl.signal, credentials: "omit", referrerPolicy: "no-referrer" }); }
  finally { clearTimeout(t); }
}

function decodeHtml(buf, contentType) {
  let charset = (/charset=([\w-]+)/i.exec(contentType || "") || [])[1];
  if (!charset) {
    const head = new TextDecoder("latin1").decode(buf.slice(0, 4096));
    charset = (/<meta[^>]+charset=["']?([\w-]+)/i.exec(head) || [])[1];
  }
  try { return new TextDecoder(charset || "utf-8").decode(buf); }
  catch (e) { return new TextDecoder("utf-8").decode(buf); }
}

// Récupère le HTML d'une page via les proxys. Renvoie le texte, ou lève une erreur si aucun proxy n'y arrive
// ou si la page est vide / n'est pas du HTML.
async function fetchPageHtml(url) {
  const order = PROXIES.map((_, i) => (preferredProxy + i) % PROXIES.length);
  let lastErr = "aucun proxy";
  let responded = 0;   // proxys qui ont répondu (même avec une erreur) : s'ils sont plusieurs, c'est le site qui est mort
  for (const i of order) {
    try {
      const res = await fetchWithTimeout(PROXIES[i](url), 12000);
      if (!res.ok) { lastErr = "HTTP " + res.status; if (![401, 403, 429].includes(res.status)) responded++; continue; }
      const ct = res.headers.get("content-type") || "";
      const html = decodeHtml(await res.arrayBuffer(), ct);
      if (!/<(html|head|body|div|p|a|title|!doctype)/i.test(html.slice(0, 5000))) { lastErr = "pas une page web"; responded++; continue; }
      preferredProxy = i;
      // Notre propre proxy indique l'adresse finale après redirection : utile pour la balise <base>.
      return { html, finalUrl: res.headers.get("x-final-url") || url };
    } catch (e) {
      lastErr = e.name === "AbortError" ? "délai dépassé" : (e.message || "erreur réseau");
    }
  }
  if (responded >= 2) throw new SiteError("le site ne répond pas");
  throw new Error(lastErr);
}
class SiteError extends Error {}

// Script injecté dans la page : les liens passent par le jeu, les formulaires sont bloqués.
const NAV_SCRIPT = `<script>(function(){
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a[href]");
    if (!a) return;
    var href = a.href;
    if (!/^https?:/i.test(href)) return;
    e.preventDefault();
    var here = document.baseURI.split("#")[0];
    if (href.split("#")[0] === here && href.indexOf("#") > -1) {
      var el = document.getElementById(decodeURIComponent(href.split("#")[1]));
      if (el) el.scrollIntoView();
      return;
    }
    parent.postMessage({ wg: "nav", href: href }, "*");
  }, true);
  document.addEventListener("submit", function (e) { e.preventDefault(); }, true);
})();<\/script>`;

function prepareHtml(html, url) {
  // Une page https ne peut pas charger de CSS ou de scripts en http : on tente leur version https.
  const safeUrl = url.replace(/^http:/i, "https:").replace(/"/g, "%22");
  // Une CSP déclarée dans la page bloquerait ses propres ressources une fois injectée : on l'enlève.
  html = html.replace(/<meta[^>]+http-equiv=["']?content-security-policy[^>]*>/gi, "");
  // Si la page a déjà un <base>, le nôtre (placé avant) gagne : le premier compte.
  const inject = `<base href="${safeUrl}">${NAV_SCRIPT}`;
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, m => m + inject);
  if (/<html[^>]*>/i.test(html)) return html.replace(/<html[^>]*>/i, m => m + "<head>" + inject + "</head>");
  return inject + html;
}

// Charge une page dans l'iframe via le proxy. Renvoie une promesse résolue quand le HTML est injecté.
async function showPageInFrame(frame, url) {
  const { html, finalUrl } = await fetchPageHtml(url);
  frame.removeAttribute("src");
  frame.setAttribute("sandbox", "allow-scripts");
  frame.srcdoc = prepareHtml(html, finalUrl);
}
