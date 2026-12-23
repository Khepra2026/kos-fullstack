#!/usr/bin/env python3
"""KOS worker souverain: 0 OpenAI, 0 embedding externe, Ollama local uniquement."""
import os,sys,json,time,urllib.request,urllib.error
sys.stdout.reconfigure(encoding="utf-8",errors="replace")
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
env={}
for line in open(os.path.join(ROOT,".env.local"),encoding="utf-8",errors="ignore"):
    if "=" in line:
        k,v=line.split("=",1);env[k.strip()]=v.strip()
U=env["NEXT_PUBLIC_SUPABASE_URL"];S=env["SUPABASE_SERVICE_ROLE_KEY"]
OLLAMA=os.environ.get("OLLAMA_HOST","http://127.0.0.1:11434")
EMBED=os.environ.get("KOS_EMBED_MODEL","mxbai-embed-large")
LLM=os.environ.get("KOS_LLM_MODEL","qwen2.5:1.5b")
SEUIL=float(os.environ.get("KOS_SEUIL","0.65"))
def req(path,method="GET",body=None,prefer=None):
    h={"apikey":S,"Authorization":"Bearer "+S,"Content-Type":"application/json"}
    if prefer: h["Prefer"]=prefer
    r=urllib.request.Request(U+path,method=method,
      data=json.dumps(body).encode() if body is not None else None,headers=h)
    try:
        with urllib.request.urlopen(r,timeout=120) as x:
            b=x.read().decode("utf-8","ignore");return x.status,json.loads(b) if b else None
    except urllib.error.HTTPError as e: return e.code,e.read().decode("utf-8","ignore")
def ollama(path,body):
    r=urllib.request.Request(OLLAMA+path,method="POST",
      data=json.dumps(body).encode(),headers={"Content-Type":"application/json"})
    with urllib.request.urlopen(r,timeout=300) as x: return json.load(x)
def traiter(row):
    q=row["question"]
    v=ollama("/api/embed",{"model":EMBED,"input":q,"keep_alive":0})["embeddings"][0]
    s,rows=req("/rest/v1/rpc/hybrid_search","POST",
               {"query_text":q,"query_embedding":v,"match_count":3})
    if s!=200 or not rows: raise RuntimeError("hybrid_search %s %s"%(s,str(rows)[:200]))
    top=rows[0]["similarity"]
    sources=[{"n":i,"chunk_id":r["chunk_id"],"document_id":r["document_id"],
              "title":r.get("title"),"source_org":r.get("source_org"),
              "page_number":r.get("page_number"),"similarity":r["similarity"]}
             for i,r in enumerate(rows,1)]
    if top<SEUIL:
        return {"status":"refused","top_similarity":top,"sources":sources,
                "answer":"Sources insuffisantes (similarite max %.3f < %.2f). Aucune reponse generee."%(top,SEUIL)}
    ctx="\n\n".join("[%d] (%s) %s"%(i,r.get("source_org"),r["content"][:800])
                    for i,r in enumerate(rows,1))
    prompt=("Reponds en francais uniquement a partir des sources. "
            "N'invente aucun montant, date ou reference. Reprends unite et reference exacte si presentes. Si absent, dis-le.\n\n"
            "SOURCES:\n"+ctx+"\n\nQUESTION: "+q)
    d=ollama("/api/generate",{"model":LLM,"prompt":prompt,"stream":False,
             "options":{"temperature":0.1,"num_ctx":4096,"num_predict":300}})
    citations="\n".join("[%d] %s | %s | sim %.3f"%(x["n"],x["source_org"],x["title"],x["similarity"])
                        for x in sources)
    return {"status":"done","top_similarity":top,"sources":sources,
            "answer":d["response"].strip()+"\n\nSources:\n"+citations}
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

