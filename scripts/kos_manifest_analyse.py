import csv, re
from collections import defaultdict
from pathlib import Path
lignes = list(csv.DictReader(open(r"C:\Users\essoc\kos-fullstack\evidence\kos_local_manifest.csv", encoding="utf-8")))
par_hash = defaultdict(list)
for l in lignes:
    par_hash[l["sha256"]].append(l)
groupes = [g for g in par_hash.values() if len(g) > 1]
print(f"GROUPES_DOUBLONS {len(groupes)} FICHIERS_CONCERNES {sum(len(g) for g in groupes)}")
for g in groupes:
    zones = sorted({x["hub_code"] for x in g})
    print("DOUBLON", g[0]["sha256"][:12], zones, [x["fichier"][:60] for x in g])
print("--- TITRES HTML ---")
for l in lignes:
    if l["extension"] != ".html":
        continue
    texte = Path(l["chemin"]).read_text(encoding="utf-8", errors="ignore")[:20000]
    m = re.search(r"<title[^>]*>(.*?)</title>", texte, re.I | re.S)
    titre = re.sub(r"\s+", " ", m.group(1)).strip()[:110] if m else "SANS_TITRE"
    print(f"HTML {l['hub_code']} | {titre}")
