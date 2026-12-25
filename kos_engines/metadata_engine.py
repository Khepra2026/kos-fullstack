import json,urllib.request,os
ROOT=r"C:\Users\essoc\kos-fullstack"; env={}
for line in open(os.path.join(ROOT,".env.local"),encoding="utf-8",errors="ignore"):
    if "=" in line:
        k,v=line.split("=",1); env[k.strip()]=v.strip().strip('"')
U=env["NEXT_PUBLIC_SUPABASE_URL"].rstrip("/"); S=env["SUPABASE_SERVICE_ROLE_KEY"]
def rest(path,method="GET",body=None):
    r=urllib.request.Request(U+path,method=method,data=json.dumps(body).encode() if body is not None else None,headers={"apikey":S,"Authorization":"Bearer "+S,"Content-Type":"application/json","Prefer":"return=representation"})
    with urllib.request.urlopen(r,timeout=60) as rep: return json.loads(rep.read() or b"[]")
import fitz
docs=rest("/rest/v1/documents?select=id,storage_path,file_type&page_count=is.null&limit=1000")
print("NULL_PAGES",len(docs),flush=True)
ok=absent=http=err=html=0
for d in docs:
    p=d.get("storage_path") or ""
    if d.get("file_type")!="pdf": html+=1; continue
    if p.startswith("http"): http+=1; continue
    if not os.path.exists(p): absent+=1; continue
    try:
        with fitz.open(p) as pdf: n=len(pdf)
        rest("/rest/v1/documents?id=eq."+d["id"],"PATCH",{"page_count":n}); ok+=1
    except Exception as e: err+=1; print("ERR",p,e,flush=True)
print("RESULT ok",ok,"absent",absent,"http",http,"html",html,"err",err,flush=True)
