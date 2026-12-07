// Serveur de votes WebGuesser (Cloudflare Worker + base D1, offre gratuite).
// Les joueurs classent les sites hardcore dans des catégories ; le jeu relit les totaux pour s'en servir.
//
//   POST /vote   {"d":"exemple.com","cat":"blog"}       -> enregistre (1 vote par joueur et par site, modifiable)
//   POST /vote   {"d":"exemple.com","report":"adulte"}  -> signale un site (adulte, arnaque, choquant, mort)
//   GET  /stats?d=a.com,b.org                            -> totaux de ces sites
//   GET  /all                                            -> totaux de tous les sites (le jeu le lit au démarrage)
//
// Le joueur est identifié par une empreinte de son IP (hachée, jamais stockée en clair).

const ALLOWED_ORIGINS = [
  "https://godjdko.github.io",
  "https://enzocetera.com",
  "http://localhost:8000",
  "http://127.0.0.1:8000",
];
const CATS = ["experience", "blog", "perso", "entreprise", "boutique", "forum", "wiki", "opensource", "outil",
              "media", "institution", "parked", "defaut"];
const REPORTS = ["adulte", "arnaque", "choquant", "mort"];

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS votes (domain TEXT NOT NULL, voter TEXT NOT NULL, cat TEXT, report TEXT,
     ts INTEGER NOT NULL, PRIMARY KEY (domain, voter))`,
  `CREATE INDEX IF NOT EXISTS votes_domain ON votes(domain)`,
];
let ready = false;
async function init(db) {
  if (ready) return;
  for (const q of SCHEMA) await db.prepare(q).run();
  ready = true;
}

async function voterId(request, env) {
  const ip = request.headers.get("CF-Connecting-IP") || "?";
  const salt = env.SALT || "webguesser";
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(salt + ip));
  return [...new Uint8Array(buf)].slice(0, 12).map(b => b.toString(16).padStart(2, "0")).join("");
}

function json(data, cors, status = 200, cache = 0) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...cors, "Content-Type": "application/json", "Cache-Control": cache ? `public, max-age=${cache}` : "no-store" },
  });
}

// Regroupe les lignes (domain, cat, report, n) en { domaine: { cats: {blog: 3}, reports: {adulte: 1} } }
function tally(rows) {
  const out = {};
  for (const r of rows) {
    const t = out[r.domain] ||= { cats: {}, reports: {} };
    if (r.cat) t.cats[r.cat] = (t.cats[r.cat] || 0) + r.n;
    if (r.report) t.reports[r.report] = (t.reports[r.report] || 0) + r.n;
  }
  return out;
}

const DOMAIN_RE = /^[a-z0-9.-]{3,253}$/;

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const allowed = ALLOWED_ORIGINS.includes(origin);
    const cors = {
      "Access-Control-Allow-Origin": allowed ? origin : ALLOWED_ORIGINS[0],
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Vary": "Origin",
    };
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    const url = new URL(request.url);
    if (!env.DB) return json({ error: "Base D1 non reliée (binding DB manquant)" }, cors, 500);
    await init(env.DB);

    if (request.method === "GET" && url.pathname === "/all") {
      const { results } = await env.DB.prepare(
        "SELECT domain, cat, report, COUNT(*) AS n FROM votes GROUP BY domain, cat, report").all();
      return json(tally(results), cors, 200, 60);
    }
    if (request.method === "GET" && url.pathname === "/stats") {
      const ds = (url.searchParams.get("d") || "").toLowerCase().split(",").filter(d => DOMAIN_RE.test(d)).slice(0, 50);
      if (!ds.length) return json({}, cors);
      const { results } = await env.DB.prepare(
        `SELECT domain, cat, report, COUNT(*) AS n FROM votes WHERE domain IN (${ds.map(() => "?").join(",")})
         GROUP BY domain, cat, report`).bind(...ds).all();
      return json(tally(results), cors);
    }
    if (request.method === "POST" && url.pathname === "/vote") {
      if (!allowed) return json({ error: "Origine non autorisée" }, cors, 403);
      let body;
      try { body = await request.json(); } catch (e) { return json({ error: "JSON invalide" }, cors, 400); }
      const d = String(body.d || "").toLowerCase();
      const cat = CATS.includes(body.cat) ? body.cat : null;
      const report = REPORTS.includes(body.report) ? body.report : null;
      if (!DOMAIN_RE.test(d) || (!cat && !report)) return json({ error: "Vote invalide" }, cors, 400);
      const voter = await voterId(request, env);
      // Un seul vote par joueur et par site : un nouveau vote remplace l'ancien (catégorie et signalement gardés à part).
      await env.DB.prepare(
        `INSERT INTO votes (domain, voter, cat, report, ts) VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(domain, voter) DO UPDATE SET cat = COALESCE(?3, cat), report = COALESCE(?4, report), ts = ?5`
      ).bind(d, voter, cat, report, Date.now()).run();
      const { results } = await env.DB.prepare(
        "SELECT domain, cat, report, COUNT(*) AS n FROM votes WHERE domain = ? GROUP BY domain, cat, report").bind(d).all();
      return json(tally(results)[d] || { cats: {}, reports: {} }, cors);
    }
    return json({ error: "Introuvable" }, cors, 404);
  },
};
