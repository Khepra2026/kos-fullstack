import csv, os, re, json, html, hashlib, urllib.request, urllib.error, collections
ROOT = r"C:\Users\essoc\kos-fullstack"; RAW = r"D:\KOS-SEEDING\00_RAW"
env = {}
for line in open(os.path.join(ROOT, ".env.local"), encoding="utf-8", errors="ignore"):
    if "=" in line:
        k, v = line.split("=", 1); env[k.strip()] = v.strip()
U = env["NEXT_PUBLIC_SUPABASE_URL"].rstrip("/"); S = env["SUPABASE_SERVICE_ROLE_KEY"]
def rest(path, method="GET", body=None):
    r = urllib.request.Request(U + path, method=method,
        data=json.dumps(body).encode() if body is not None else None,
        headers={"apikey": S, "Authorization": "Bearer " + S,
                 "Content-Type": "application/json", "Prefer": "return=representation"})
    try:
        with urllib.request.urlopen(r, timeout=120) as rep:
            t = rep.read().decode(); return json.loads(t) if t else []
    except urllib.error.HTTPError as e:
        print("HTTP", e.code, path, e.read().decode()[:500]); raise
def embed(textes):
    r = urllib.request.Request("http://127.0.0.1:11434/api/embed", method="POST",
        data=json.dumps({"model": "mxbai-embed-large", "input": textes}).encode(),
        headers={"Content-Type": "application/json"})
    return json.loads(urllib.request.urlopen(r, timeout=300).read())["embeddings"]
def decouper(t, taille=800, rec=100):
    t = re.sub(r"\s+", " ", t).strip(); out = []; i = 0
    while i < len(t):
        j = min(i + taille, len(t))
        if j < len(t):
            k = t.rfind(". ", i + taille // 2, j)
            if k > 0: j = k + 1
        out.append(t[i:j].strip()); i = j - rec if j < len(t) else j
    return [c for c in out if len(c) >= 80]
def texte_html(p):
    s = open(p, encoding="utf-8", errors="ignore").read()
    s = re.sub(r"(?is)<(script|style).*?</\1>", " ", s)
    return html.unescape(re.sub(r"\s+", " ", re.sub(r"(?s)<[^>]+>", " ", s)))
ORG = {"BEAC": "BEAC", "BCEAO": "BCEAO", "OHADA": "OHADA", "AMF_UMOA": "UEMOA", "AMF-UMOA": "UEMOA"}
rapport = {r["chemin"]: r for r in csv.DictReader(open(os.path.join(ROOT, r"evidence\seeding\ocr-rapport.csv"), encoding="utf-8"))}
rows = list(csv.DictReader(open(os.path.join(ROOT, r"evidence\seeding\manquants-noms.csv"), encoding="utf-8")))
existants = {d["file_name"] for d in rest("/rest/v1/documents?select=file_name&limit=1000")}
stats = collections.Counter()
for idx, r in enumerate(rows, 1):
    nom = os.path.basename(r["chemin"])
    if nom in existants: stats["deja_present"] += 1; continue
    if r["ext"] == ".pdf" and float(rapport[r["chemin"]]["conf_moy"]) < 70:
        stats["quarantaine_ocr"] += 1; print("QUARANTAINE", nom); continue
    if r["ext"] == ".pdf":
        texte = open(os.path.join(ROOT, r"evidence\seeding\ocr", os.path.splitext(nom)[0] + ".txt"), encoding="utf-8").read()
    else:
        texte = texte_html(os.path.join(RAW, r["chemin"]))
    morceaux = decouper(texte)
    if not morceaux: stats["texte_vide"] += 1; print("VIDE", nom); continue
    sous = r["chemin"].split("\\")[1] if "\\" in r["chemin"] else ""
    org = ORG.get(sous, "AUTRE")
    doc = rest("/rest/v1/documents", "POST", {
        "source_org": org, "title": nom, "file_name": nom,
        "file_type": r["ext"].lstrip("."), "file_size": int(r["taille"]),
        "storage_path": os.path.join(RAW, r["chemin"]),
        "storage_path": os.path.join(RAW, r["chemin"]),
        "language": "fr", "category": "REGLEMENTATION", "sector": "FINANCE",
        "checksum_sha256": r["sha256"], "status": "pending",
        "metadata": {"hub": sous, "zone": r["hub"], "provenance": "seeding-local",
                     "local_path": os.path.join(RAW, r["chemin"]), "verbatim": True,
                     "checksum_type": "file_sha256",
                     "ocr_conf": rapport[r["chemin"]]["conf_moy"] if r["ext"] == ".pdf" else None}})[0]
    vecteurs = []
    for i in range(0, len(morceaux), 16): vecteurs += embed(morceaux[i:i+16])
    assert len(vecteurs) == len(morceaux) and len(vecteurs[0]) == 1024
    rest("/rest/v1/chunks", "POST", [{
        "document_id": doc["id"], "chunk_index": i, "strategy": "recursive",
        "content": c, "token_count": max(1, len(c) // 4),
        "embedding": v, "embedding_model": "mxbai-embed-large",
        "content_hash": hashlib.sha256(c.encode()).hexdigest(),
        "metadata": {"hub": sous, "zone": r["hub"], "verbatim": True}}
        for i, (c, v) in enumerate(zip(morceaux, vecteurs))])
    rest("/rest/v1/documents?id=eq." + doc["id"], "PATCH", {"status": "embedded"})
    stats["ingeres"] += 1; stats["chunks"] += len(morceaux)
    print(idx, "/", len(rows), org, len(morceaux), "chunks", nom[:60])
print("RESULTAT", dict(stats))
