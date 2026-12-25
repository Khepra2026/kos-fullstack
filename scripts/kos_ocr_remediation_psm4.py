import os, re, json, csv, hashlib, subprocess, tempfile, urllib.request, urllib.error, collections, datetime
import fitz
ROOT = r"C:\Users\essoc\kos-fullstack"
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
def chiffres(t): return len(re.sub(r"[^0-9]", "", t))
def ocr_psm4(chemin):
    doc = fitz.open(chemin); pages = []
    with tempfile.TemporaryDirectory() as td:
        for n, page in enumerate(doc):
            img = os.path.join(td, f"p{n}.png")
            page.get_pixmap(dpi=400).save(img)
            out = subprocess.run(["tesseract", img, "stdout", "-l", "fra", "--psm", "4"],
                                 capture_output=True, text=True, encoding="utf-8", errors="replace")
            pages.append(out.stdout)
    return "\n".join(pages)
docs = rest("/rest/v1/documents?select=id,file_name,metadata&metadata->>ocr_conf=not.is.null&limit=500")
print("DOCS_OCR", len(docs))
stats = collections.Counter(); journal = []
for idx, d in enumerate(docs, 1):
    meta = d.get("metadata") or {}
    if str(meta.get("ocr_psm")) == "4":
        stats["deja_remedie"] += 1; continue
    chemin = meta.get("local_path") or ""
    if not os.path.exists(chemin):
        stats["fichier_absent"] += 1; print("ABSENT", d["file_name"]); continue
    anciens = rest(f"/rest/v1/chunks?select=content&document_id=eq.{d['id']}&limit=1000")
    ch_avant = sum(chiffres(c["content"]) for c in anciens)
    texte = ocr_psm4(chemin)
    ch_apres = chiffres(texte)
    morceaux = decouper(texte)
    ligne = {"file_name": d["file_name"], "chiffres_avant": ch_avant,
             "chiffres_apres": ch_apres, "chunks_avant": len(anciens), "chunks_apres": len(morceaux)}
    if not morceaux or ch_apres <= ch_avant:
        stats["conserve"] += 1; ligne["decision"] = "CONSERVE"
        print(idx, "/", len(docs), "CONSERVE", ch_avant, "->", ch_apres, d["file_name"][:55])
        journal.append(ligne); continue
    vecteurs = []
    for i in range(0, len(morceaux), 16): vecteurs += embed(morceaux[i:i+16])
    assert len(vecteurs) == len(morceaux) and len(vecteurs[0]) == 1024
    rest(f"/rest/v1/chunks?document_id=eq.{d['id']}", "DELETE")
    rest("/rest/v1/chunks", "POST", [{
        "document_id": d["id"], "chunk_index": i, "strategy": "recursive",
        "content": c, "token_count": max(1, len(c) // 4),
        "embedding": v, "embedding_model": "mxbai-embed-large",
        "content_hash": hashlib.sha256(c.encode()).hexdigest(),
        "metadata": {"hub": meta.get("hub"), "zone": meta.get("zone"), "verbatim": True, "ocr_psm": 4}}
        for i, (c, v) in enumerate(zip(morceaux, vecteurs))])
    meta["ocr_psm"] = 4
    meta["ocr_remediation"] = datetime.datetime.now(datetime.timezone.utc).isoformat()
    rest(f"/rest/v1/documents?id=eq.{d['id']}", "PATCH", {"metadata": meta, "status": "embedded"})
    stats["remplaces"] += 1; stats["chunks"] += len(morceaux); ligne["decision"] = "REMPLACE"
    print(idx, "/", len(docs), "REMPLACE", ch_avant, "->", ch_apres, len(morceaux), "chunks", d["file_name"][:55])
    journal.append(ligne)
with open(os.path.join(ROOT, r"evidence\seeding\ocr-remediation-psm4.csv"), "w", newline="", encoding="utf-8") as f:
    w = csv.DictWriter(f, fieldnames=["file_name","chiffres_avant","chiffres_apres","chunks_avant","chunks_apres","decision"])
    w.writeheader(); w.writerows(journal)
print("RESULTAT", dict(stats))
