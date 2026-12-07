// Proxy WebGuesser pour Cloudflare Workers (offre gratuite : 100 000 requêtes par jour).
// Il récupère une page web et la renvoie au jeu, qui l'affiche lui-même dans l'iframe.
// Seul le site du jeu peut s'en servir (liste ALLOWED_ORIGINS), pour éviter qu'il serve de proxy à tout le monde.

const ALLOWED_ORIGINS = [
  "https://godjdko.github.io",
  "https://enzocetera.com",
  "http://localhost:8000",
  "http://127.0.0.1:8000",
];
const MAX_BYTES = 5 * 1024 * 1024;

export default {
  async fetch(request) {
    const origin = request.headers.get("Origin") || "";
    const allowed = ALLOWED_ORIGINS.includes(origin);
    const cors = {
      "Access-Control-Allow-Origin": allowed ? origin : ALLOWED_ORIGINS[0],
      "Access-Control-Expose-Headers": "X-Final-URL",
      "Vary": "Origin",
    };
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    if (!allowed) return new Response("Origine non autorisée", { status: 403, headers: cors });

    const target = new URL(request.url).searchParams.get("url");
    if (!target || !/^https?:\/\//i.test(target)) {
      return new Response("Paramètre url manquant ou invalide", { status: 400, headers: cors });
    }
    let res;
    try {
      res = await fetch(target, {
        redirect: "follow",
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; WebGuesser/1.0; +https://godjdko.github.io/webguesser/)",
          "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
          "Accept-Language": "fr,en;q=0.8",
        },
        cf: { cacheTtl: 3600 },
      });
    } catch (e) {
      return new Response("Site injoignable", { status: 502, headers: cors });
    }
    const length = Number(res.headers.get("Content-Length") || 0);
    if (length > MAX_BYTES) return new Response("Page trop lourde", { status: 413, headers: cors });
    return new Response(res.body, {
      status: res.status,
      headers: {
        ...cors,
        "Content-Type": res.headers.get("Content-Type") || "text/html; charset=utf-8",
        "X-Final-URL": res.url,
        "Cache-Control": "public, max-age=3600",
      },
    });
  },
};
