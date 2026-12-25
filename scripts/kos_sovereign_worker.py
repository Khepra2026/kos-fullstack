#!/usr/bin/env python3
"""KOS worker souverain: 0 OpenAI, 0 embedding externe, Ollama local uniquement."""
import os,sys,json,time,re,urllib.request,urllib.error
sys.stdout.reconfigure(encoding="utf-8",errors="replace")
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
env={}
for line in open(os.path.join(ROOT,".env.local"),encoding="utf-8",errors="ignore"):
    if "=" in line:
        k,v=line.split("=",1);env[k.strip()]=v.strip()
U=env["NEXT_PUBLIC_SUPABASE_URL"];S=env["SUPABASE_SERVICE_ROLE_KEY"]
OLLAMA=os.environ.get("OLLAMA_HOST","http://127.0.0.1:11434")
EMBED=os.environ.get("KOS_EMBED_MODEL","mxbai-embed-large")
LLM=os.environ.get("KOS_LLM_MODEL","qwen2.5:3b")
SEUIL=float(os.environ.get("KOS_SEUIL","0.65"))
def req(path,method="GET",body=None,prefer=None):
    h={"apikey":S,"Authorization":"Bearer "+S,"Content-Type":"application/json"}
    if prefer: h["Prefer"]=prefer
    r=urllib.request.Request(U+path,method=method,
      data=json.dumps(body).encode() if body is not None else None,headers=h)
    for tentative in range(4):
        try:
            with urllib.request.urlopen(r,timeout=60) as x:
                b=x.read().decode("utf-8","ignore");return x.status,json.loads(b) if b else None
        except urllib.error.HTTPError as e: return e.code,e.read().decode("utf-8","ignore")
        except (TimeoutError,urllib.error.URLError) as e:
            print("REQ_RETRY",tentative+1,method,path[:60],e,flush=True)
            if tentative==3: raise
            time.sleep(5*(tentative+1))
def ollama(path,body):
    r=urllib.request.Request(OLLAMA+path,method="POST",
      data=json.dumps(body).encode(),headers={"Content-Type":"application/json"})
    with urllib.request.urlopen(r,timeout=300) as x: return json.load(x)
def traiter(row):
    q=row["question"]
    v=ollama("/api/embed",{"model":EMBED,"input":q})["embeddings"][0]
    s,rows=req("/rest/v1/rpc/hybrid_search","POST",
               {"query_text":q,"query_embedding":v,"match_count":8})
    if s!=200 or not rows: raise RuntimeError("hybrid_search %s %s"%(s,str(rows)[:200]))
    m=re.match(r"\[([A-Za-z_]+)\]\s*(.*)",q)
    if m:
        org=m.group(1).upper()
        filtres=[r for r in rows if org in str(r.get("source_org") or "").upper()
                 or org in str(r.get("title") or "").upper()]
        if filtres: rows=filtres
    rows=rows[:5]
    rows.sort(key=lambda r: 0 if ('sultats' in r['title'] or 'RESULTATS' in r['title']) else 1)
    top=max(r["similarity"] for r in rows)
    sources=[{"n":i,"chunk_id":r["chunk_id"],"document_id":r["document_id"],
              "title":r.get("title"),"source_org":r.get("source_org"),
              "page_number":r.get("page_number"),"similarity":r["similarity"]}
             for i,r in enumerate(rows,1)]
    if top<SEUIL and max(r.get("rank_score") or 0 for r in rows)<0.80:
        return {"status":"refused","top_similarity":top,"sources":sources,
                "answer":"Sources insuffisantes (similarite max %.3f < %.2f). Aucune reponse generee."%(top,SEUIL)}
    ctx="\n\n".join("[%d] (%s) %s"%(i,r.get("source_org"),r["content"][:1200])
                    for i,r in enumerate(rows,1))
    prompt=("Reponds en francais uniquement a partir des sources, en 4 phrases maximum. "
            "Regles strictes: 1) chaque montant est cite avec l'entite exacte a laquelle la source l'attache (banques, etablissements financiers de credit, etc.), sans melanger les entites; "
            "2) n'ajoute aucune devise (FCFA, euro, dollar) si elle n'est pas ecrite dans la meme phrase de la source que le montant; "
            "3) ne reformule ni les dates d'effet ni les delais: recopie-les tels quels ou omets-les; "
            "4) distingue avis de lancement et communique de resultats: un montant annonce ou mis en adjudication n'est jamais le montant servi, cite chaque montant avec son libelle exact de la source; 5) si la reponse n'est pas dans les sources, reponds exactement: Aucune information dans les sources.\n\n"
            "SOURCES:\n"+ctx+"\n\nQUESTION: "+q)
    d=ollama("/api/generate",{"model":LLM,"prompt":prompt,"stream":False,
             "options":{"temperature":0.1,"num_ctx":4096,"num_predict":300}})
    citations="\n".join("[%d] %s | %s | sim %.3f"%(x["n"],x["source_org"],x["title"],x["similarity"])
                        for x in sources)
    ans=d["response"].strip()
    ctx_norm=re.sub(r"\s+"," ",ctx.lower()).replace(" %","%")
    montants=re.findall(r"(\d[\d\s.,]*)\s*(milliards?|millions?|fcfa|euros?|%)",ans.lower())
    def present(a,u):
        a=re.sub(r"\s+"," ",a.strip())
        variantes=[a+" "+u, a+" "+u.rstrip("s"), a+" "+u.rstrip("s")+"s", a+u, a+",00"+u, a+",00 "+u, a+",0"+u]
        if any(v in ctx_norm for v in variantes): return True
        u0=u.rstrip("s")
        return bool(re.search(r"\b"+re.escape(a)+r"\b[^.]{0,25}\b"+u0+r"s?\b",ctx_norm) or re.search(r"\b"+u0+r"s?\b[^.]{0,25}\b"+re.escape(a)+r"\b",ctx_norm))
    inventes=[a.strip()+" "+u for a,u in montants if not present(a,u)]
    for devise in ("euro","dollar","livre sterling"):
        if devise in ans.lower() and devise not in ctx_norm:
            inventes.append("devise:"+devise)
    if re.match(r"(?i)je suis d.sol.|je ne peux pas|les sources ne|aucune information|je n.ai trouv.|je n.ai pas trouv.",ans):
        return {"status":"refused","top_similarity":top,"sources":sources,
                "answer":"Sources insuffisantes pour repondre sans invention. Aucune reponse publiee."}
    if inventes:
        return {"status":"refused","top_similarity":top,"sources":sources,
                "answer":"Reponse rejetee: montant(s) absent(s) des sources: "
                         +", ".join(inventes)+". Aucune reponse publiee."}
    return {"status":"done","top_similarity":top,"sources":sources,
            "answer":ans+"\n\nSources:\n"+citations}
def boucle(once=False):
    while True:
        s,rows=req("/rest/v1/kos_rag_requests?status=eq.pending&order=created_at&limit=1")
        if s!=200:
            print("POLL_GAP",s,str(rows)[:200],flush=True);sys.exit(1) if once else time.sleep(10)
        elif rows:
            row=rows[0]
            s,claimed=req("/rest/v1/kos_rag_requests?id=eq.%s&status=eq.pending"%row["id"],
                          "PATCH",{"status":"processing"},"return=representation")
            if claimed:
                print("CLAIM",row["id"],row["question"][:80],flush=True)
                try: out=traiter(row)
                except Exception as e: out={"status":"error","error_message":str(e)[:500]}
                out.update({"model_embed":EMBED,"model_llm":LLM,
                            "processed_at":time.strftime("%Y-%m-%dT%H:%M:%SZ",time.gmtime())})
                s,_=req("/rest/v1/kos_rag_requests?id=eq.%s"%row["id"],"PATCH",out)
                print("DONE",row["id"],out["status"],"patch",s,flush=True)
            if once: return
        else:
            if once: print("FILE VIDE");return
            time.sleep(5)
if __name__=="__main__":
    boucle(once="--once" in sys.argv)

