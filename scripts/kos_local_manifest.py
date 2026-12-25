import csv, hashlib
from pathlib import Path
racine = Path(r"D:\KOS-SEEDING\00_RAW")
sortie = Path(r"C:\Users\essoc\kos-fullstack\evidence\kos_local_manifest.csv")
lignes = []
for f in sorted(racine.rglob("*")):
    if not f.is_file():
        continue
    rel = f.relative_to(racine)
    zone = rel.parts[0] if len(rel.parts) > 1 else "RACINE"
    h = hashlib.sha256(f.read_bytes()).hexdigest()
    lignes.append({"hub_code": zone, "fichier": f.name, "chemin": str(f),
                   "extension": f.suffix.lower(), "octets": f.stat().st_size,
                   "sha256": h})
with sortie.open("w", newline="", encoding="utf-8") as fh:
    w = csv.DictWriter(fh, fieldnames=list(lignes[0].keys()))
    w.writeheader(); w.writerows(lignes)
from collections import Counter
print("MANIFESTE", len(lignes), sortie)
print(Counter(l["hub_code"] for l in lignes))
print("DOUBLONS_HASH", len(lignes) - len({l["sha256"] for l in lignes}))
