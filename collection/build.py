#!/usr/bin/env python3
"""Construit (et agrandit) la collection hardcore : data/hardcore.json.

Lancé par GitHub Actions (.github/workflows/collection.yml), car il faut un vrai accès réseau.
Bibliothèque standard Python seulement.

Méthode, pour chaque nom de domaine candidat :
  1. on invente le nom (mots de plusieurs langues, chiffres, lettres au hasard + extension au hasard),
     donc le site n'a pas besoin d'être indexé par un moteur de recherche ;
  2. DNS : le nom doit exister (adresse IPv4) ;
  3. filtre de sécurité : le DNS « familial » de Cloudflare (1.1.1.3) bloque le contenu adulte et les
     logiciels malveillants connus ; s'il répond 0.0.0.0, on jette le domaine. Plus une liste de mots interdits ;
  4. HTTP : la page d'accueil doit répondre en HTML (code 200) ;
  5. géolocalisation de l'IP (ip-api.com, par lots de 100) et détection des CDN.
Les pages parkées / à vendre et les pages par défaut de serveur sont gardées mais limitées et marquées « hint ».
"""
import argparse, concurrent.futures as cf, datetime, gzip, html, ipaddress, json, os, random, re, socket, ssl, sys, time
import urllib.parse, urllib.request, urllib.error, zlib

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "data", "hardcore.json")
UA = "Mozilla/5.0 (compatible; WebGuesserCollector/1.0; +https://godjdko.github.io/webguesser/)"

WORDS = open(os.path.join(HERE, "words.txt"), encoding="utf-8").read().split()
# Extensions pondérées : beaucoup de .com, mais aussi des pays du monde entier pour varier la carte.
TLDS = {
    "com": 30, "net": 8, "org": 8, "info": 3, "io": 2, "co": 2, "xyz": 2, "online": 1, "site": 1,
    "fr": 5, "de": 6, "nl": 3, "be": 2, "ch": 2, "at": 2, "it": 3, "es": 3, "pt": 2, "uk": 1, "co.uk": 3,
    "ie": 1, "se": 2, "no": 2, "dk": 2, "fi": 2, "pl": 3, "cz": 2, "sk": 1, "hu": 1, "ro": 2, "gr": 1,
    "ru": 3, "ua": 1, "tr": 1, "jp": 2, "kr": 1, "cn": 1, "tw": 1, "in": 2, "id": 1, "vn": 1, "th": 1,
    "com.au": 2, "nz": 1, "ca": 2, "us": 1, "mx": 1, "com.br": 2, "ar": 1, "cl": 1, "za": 1, "ng": 1, "ma": 1,
}
TLD_LIST, TLD_W = list(TLDS), list(TLDS.values())

BAD_WORDS = re.compile(r"porn|xxx|sex|nude|escort|cam(girl|s\b)|casino|betting|viagra|cialis|hentai|onlyfans|adult", re.I)
PARKED = re.compile(
    r"domain (name )?(is |may be )?for sale|buy this domain|this domain (is|has been) (parked|registered)|"
    r"parked (free|domain)|domain parking|sedo|dan\.com|afternic|hugedomains|bodis|parkingcrew|above\.com|"
    r"undeveloped\.com|domainmarket|may be for sale|domain for sale|4l\.com|is available for purchase|ce nom de domaine est à vendre|domain steht zum verkauf",
    re.I)
DEFAULT_PAGE = re.compile(
    r"apache2 \w+ default page|welcome to nginx|it works!|iis windows server|default web site page|"
    r"plesk|cpanel|web server's default page|test page for the|site under construction|coming soon|"
    r"index of /|page en construction|bientôt disponible", re.I)
CDN = re.compile(r"cloudflare|akamai|fastly|amazon|aws|cloudfront|google|vercel|netlify|github|microsoft|azure|"
                 r"edgecast|incapsula|imperva|bunny|cdn77|sucuri|stackpath|limelight", re.I)


def rand_name(rng):
    w = lambda: rng.choice(WORDS)
    r = rng.random()
    if r < 0.40: return w() + w()
    if r < 0.55: return w() + "-" + w()
    if r < 0.70: return w() + str(rng.randint(1, 99))
    if r < 0.80: return w()
    if r < 0.92: return "".join(rng.choice("abcdefghijklmnopqrstuvwxyz") for _ in range(rng.randint(3, 5)))
    return w() + w() + w()


def rand_domain(rng):
    return rand_name(rng) + "." + rng.choices(TLD_LIST, TLD_W)[0]


def resolve(domain):
    try:
        ips = [a[4][0] for a in socket.getaddrinfo(domain, 80, socket.AF_INET, socket.SOCK_STREAM)]
    except Exception:
        return None
    for ip in ips:
        try:
            if ipaddress.ip_address(ip).is_global: return ip
        except ValueError:
            pass
    return None


def family_blocked(domain):
    """True si le DNS familial de Cloudflare bloque le domaine (adulte / malveillant)."""
    url = f"https://family.cloudflare-dns.com/dns-query?name={domain}&type=A"
    req = urllib.request.Request(url, headers={"accept": "application/dns-json"})
    try:
        d = json.load(urllib.request.urlopen(req, timeout=8))
    except Exception:
        return True   # dans le doute, on jette
    return any(a.get("data") == "0.0.0.0" for a in d.get("Answer", []))


CTX = ssl.create_default_context()
CTX.check_hostname = False
CTX.verify_mode = ssl.CERT_NONE   # on veut juste lire la page, pas valider le certificat


def fetch_home(domain):
    for scheme in ("https", "http"):
        req = urllib.request.Request(f"{scheme}://{domain}/", headers={
            "User-Agent": UA, "Accept": "text/html,*/*;q=0.5", "Accept-Encoding": "gzip, deflate"})
        try:
            res = urllib.request.urlopen(req, timeout=10, context=CTX)
        except urllib.error.HTTPError:
            continue
        except Exception:
            continue
        if res.status != 200 or "html" not in (res.headers.get("Content-Type") or "").lower():
            continue
        raw = res.read(400_000)
        enc = (res.headers.get("Content-Encoding") or "").lower()
        try:
            if enc == "gzip": raw = gzip.decompress(raw)
            elif enc == "deflate": raw = zlib.decompress(raw)
        except Exception:
            pass
        text = raw.decode("utf-8", "replace")
        xfo = (res.headers.get("X-Frame-Options") or "").lower()
        csp = (res.headers.get("Content-Security-Policy") or "").lower()
        iframe = not (xfo in ("deny", "sameorigin") or "frame-ancestors" in csp)
        return {"url": res.geturl(), "html": text, "iframe": iframe}
    return None


def title_of(text):
    m = re.search(r"<title[^>]*>(.*?)</title>", text, re.I | re.S)
    return html.unescape(re.sub(r"\s+", " ", m.group(1))).strip()[:120] if m else ""


def check(domain):
    ip = resolve(domain)
    if not ip: return None
    if family_blocked(domain): return {"drop": "famille"}
    page = fetch_home(domain)
    if not page: return None
    text, title = page["html"], title_of(page["html"])
    visible = re.sub(r"<script.*?</script>|<style.*?</style>|<[^>]+>", " ", text, flags=re.S | re.I)
    visible = re.sub(r"\s+", " ", visible)
    if BAD_WORDS.search(domain) or BAD_WORDS.search(title) or len(BAD_WORDS.findall(visible[:20000])) >= 3:
        return {"drop": "mots"}
    final_host = urllib.parse.urlparse(page["url"]).hostname or domain
    hint = ""
    if PARKED.search(text[:60000]) or PARKED.search(title) or PARKED.search(final_host): hint = "parked"
    elif DEFAULT_PAGE.search(title) or len(visible) < 80: hint = "defaut"
    return {"d": domain, "u": page["url"], "ip": ip, "title": title, "iframe": page["iframe"], "hint": hint,
            "final_host": final_host}


def geolocate(ips):
    out = {}
    fields = "status,country,countryCode,city,lat,lon,isp,org,as,hosting,query"
    for i in range(0, len(ips), 100):
        chunk = ips[i:i + 100]
        req = urllib.request.Request(f"http://ip-api.com/batch?fields={fields}", data=json.dumps(chunk).encode(),
                                     headers={"Content-Type": "application/json", "User-Agent": UA})
        for attempt in range(3):
            try:
                for g in json.load(urllib.request.urlopen(req, timeout=20)):
                    if g.get("status") == "success": out[g["query"]] = g
                break
            except Exception as e:
                print("géoloc : nouvel essai", e, file=sys.stderr)
                time.sleep(10)
        time.sleep(4.5)   # 15 lots par minute au maximum (offre gratuite)
    return out




def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--new", type=int, default=1500, help="sites à ajouter à cette exécution")
    ap.add_argument("--cap", type=int, default=20000, help="taille maximale de la collection")
    ap.add_argument("--minutes", type=float, default=25, help="budget de temps")
    ap.add_argument("--seed", type=int, default=None)
    a = ap.parse_args()

    data = {"version": 1, "sites": []}
    if os.path.exists(OUT):
        data = json.load(open(OUT, encoding="utf-8"))
    known = {s["d"] for s in data["sites"]}
    per_ip = {}
    for s in data["sites"]: per_ip[s["ip"]] = per_ip.get(s["ip"], 0) + 1
    target = min(a.new, a.cap - len(data["sites"]))
    rng = random.Random(a.seed)
    deadline = time.time() + a.minutes * 60
    found, tested, dropped, hint_count = [], 0, {"famille": 0, "mots": 0, "ip": 0, "hint": 0}, 0
    socket.setdefaulttimeout(8)
    with cf.ThreadPoolExecutor(96) as pool:
        while len(found) < target and time.time() < deadline:
            batch = {rand_domain(rng) for _ in range(400)} - known
            known |= batch
            for r in pool.map(check, batch):
                tested += 1
                if not r: continue
                if "drop" in r: dropped[r["drop"]] += 1; continue
                if per_ip.get(r["ip"], 0) >= 3: dropped["ip"] += 1; continue   # fermes de parking
                if r["hint"] and hint_count >= 0.2 * max(target, 1): dropped["hint"] += 1; continue
                per_ip[r["ip"]] = per_ip.get(r["ip"], 0) + 1
                hint_count += bool(r["hint"])
                found.append(r)
            print(f"{tested} testés, {len(found)}/{target} gardés, rejets {dropped}", flush=True)

    geo = geolocate(sorted({r["ip"] for r in found}))
    today = datetime.date.today().isoformat()
    added = 0
    for r in found[:target]:
        g = geo.get(r["ip"])
        if not g: continue
        org = " ".join(x for x in (g.get("org"), g.get("isp"), g.get("as")) if x)
        data["sites"].append({
            "d": r["d"], "u": r["u"], "ip": r["ip"], "title": r["title"],
            "lat": g["lat"], "lon": g["lon"], "city": g.get("city", ""), "cc": g.get("countryCode", ""),
            "country": g.get("country", ""), "org": g.get("org") or g.get("isp", ""),
            "cdn": bool(CDN.search(org)), "iframe": r["iframe"], "hint": r["hint"], "seen": today,
        })
        added += 1
    data.update({
        "version": 1, "updated": today,
        "method": "Noms de domaine inventés au hasard, gardés s'ils existent (DNS), passent le DNS familial "
                  "Cloudflare et répondent en HTML. Lieu : ip-api.com. Voir collection/build.py.",
        "count": len(data["sites"]),
    })
    tmp = OUT + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, OUT)
    print(f"Ajoutés : {added}. Total : {len(data['sites'])}. Testés : {tested}. Rejets : {dropped}")


if __name__ == "__main__":
    main()
