import re,json,hashlib,urllib.request,urllib.parse,urllib.error,os,sys
ROOT=r"C:\Users\essoc\kos-fullstack"
env={}
for line in open(os.path.join(ROOT,".env.local"),encoding="utf-8",errors="ignore"):
    if "=" in line:
        k,v=line.split("=",1); env[k.strip()]=v.strip().strip('"')
U=env["NEXT_PUBLIC_SUPABASE_URL"].rstrip("/"); S=env["SUPABASE_SERVICE_ROLE_KEY"]
def rest(path,method="GET",body=None):
    r=urllib.request.Request(U+path,method=method,data=json.dumps(body).encode() if body is not None else None,headers={"apikey":S,"Authorization":"Bearer "+S,"Content-Type":"application/json","Prefer":"return=representation"})
    try:
        rep=urllib.request.urlopen(r,timeout=120)
    except urllib.error.HTTPError as e:
        raise RuntimeError("HTTP "+str(e.code)+" "+e.read().decode("utf-8","ignore")[:500])
    with rep:
        t=rep.read().decode(); return json.loads(t) if t else []
def safe_url(u):
    x=urllib.parse.urlsplit(u); return urllib.parse.urlunsplit((x.scheme,x.netloc,urllib.parse.quote(x.path),urllib.parse.quote(x.query,safe='=&%'),x.fragment))

def fetch(url):
    url=safe_url(url)
    r=urllib.request.Request(url,headers={"User-Agent":"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36","Accept":"text/html,application/pdf,*/*","Accept-Language":"fr-FR,fr;q=0.9,en;q=0.8"})
    with urllib.request.urlopen(r,timeout=60) as rep:
        return rep.read(),rep.headers.get_content_type(),rep.geturl()
def decouper(t):
    t=re.sub(r"\s+"," ",t).strip(); out=[]; i=0
    while i<len(t):
        j=min(i+800,len(t))
        if j<len(t):
            k=t.rfind(". ",i+400,j)
            if k>0: j=k+1
        out.append(t[i:j].strip()); i=j-100 if j<len(t) else j
    return [c for c in out if len(c)>=80]
CACHE=os.path.join(ROOT,"evidence","embed-cache.jsonl")
def embed(m):
    cache={}
    if os.path.exists(CACHE):
        for line in open(CACHE,encoding="utf-8"):
            try:
                d=json.loads(line); cache[d["h"]]=d["v"]
            except Exception: pass
    hashes=[hashlib.sha256(x.encode()).hexdigest() for x in m]
    manquants=[i for i,h in enumerate(hashes) if h not in cache]
    print("EMBED_CACHE hits",len(m)-len(manquants),"/",len(m),flush=True)
    fait=0
    with open(CACHE,"a",encoding="utf-8") as fh:
        for i in range(0,len(manquants),16):
            idx=manquants[i:i+16]; lot=[m[j] for j in idx]
            r=urllib.request.Request("http://127.0.0.1:11434/api/embed",method="POST",data=json.dumps({"model":"mxbai-embed-large","input":lot}).encode(),headers={"Content-Type":"application/json"})
            vec=json.loads(urllib.request.urlopen(r,timeout=300).read())["embeddings"]
            assert len(vec)==len(lot) and len(vec[0])==1024
            for j,v in zip(idx,vec):
                cache[hashes[j]]=v
                fh.write(json.dumps({"h":hashes[j],"v":v})+chr(10))
            fh.flush(); os.fsync(fh.fileno())
            fait+=len(idx); print("EMBED",fait,"/",len(manquants),"restant",len(manquants)-fait,flush=True)
    return [cache[h] for h in hashes]
import sys; sys.stdout.reconfigure(encoding="utf-8",errors="replace"); sys.stderr.reconfigure(encoding="utf-8",errors="replace")
import fitz
MAXD=int(sys.argv[1]); SLUGS=sys.argv[2].split(",")
cibles=[c for c in rest("/rest/v1/kos_crawl_targets?select=*&is_active=eq.true&order=slug") if c["slug"] in SLUGS]
print("CIBLES",[c["slug"] for c in cibles],flush=True)
faits=0
for c in cibles:
    faits_cible=0
    page=urllib.parse.urljoin(c["base_url"].rstrip("/")+"/",(c.get("crawl_path") or "/").lstrip("/"))
    try: data,ctype,final=fetch(page)
    except Exception as e: print("FETCH_KO",c["slug"],page,repr(e)[:160],flush=True); continue
    liens=[]
    for href in re.findall(r'href=["\']([^"\']+)["\']',data.decode("utf-8",errors="ignore"),re.I):
        u=urllib.parse.urljoin(final,href).split("#")[0]
        if urllib.parse.urlparse(u).netloc==urllib.parse.urlparse(final).netloc: liens.append(u)
    pdfs=[u for u in dict.fromkeys(liens) if u.lower().split("?")[0].endswith(".pdf")]; pdfs=list(dict.fromkeys(pdfs+[u.replace(chr(92)+"/","/") for u in re.findall("https?://[^"+chr(34)+chr(39)+chr(92)+" ]+[.]pdf",data.decode("utf-8",errors="ignore"))])); pdfs.sort(key=lambda u:max([int(x) for x in re.findall(r"20[0-9][0-9]",u)]+[0]),reverse=True)
    if not pdfs:
        sous=[u for u in dict.fromkeys(liens) if re.search(r"acte|texte|reglement|publication|standard|document",u,re.I) and not u.lower().split("?")[0].endswith((".pdf",".jpg",".png",".css",".js"))][:25]
        for su in sous:
            try: d3,ct3,f3=fetch(su)
            except Exception as e: print("N2_KO",su,repr(e)[:120],flush=True); continue
            for href in re.findall(r'href=["\']([^"\']+)["\']',d3.decode("utf-8",errors="ignore"),re.I):
                u2=urllib.parse.urljoin(f3,href).split("#")[0]
                if u2.lower().split("?")[0].endswith(".pdf") and u2 not in pdfs: pdfs.append(u2)
            print("N2",su[:120],"pdf_cumules",len(pdfs),flush=True)
            if len(pdfs)>=20: break
        pdfs.sort(key=lambda u:max([int(x) for x in re.findall(r"20[0-9][0-9]",u)]+[0]),reverse=True)
    print("CIBLE",c["slug"],final,"liens",len(set(liens)),"pdf",len(pdfs),flush=True)
    rest("/rest/v1/kos_crawl_targets?id=eq."+c["id"],"PATCH",{"last_crawled_at":"now()"})
    for u in pdfs:
        u=u.replace(chr(92)+"/","/")
        if u.rfind("https://")>0: u=u[u.rfind("https://"):]
        if "///" in u[8:]: u="https://"+u.split("///",1)[1]
        _m=re.search(r"pdfviewer\|\|([0-9a-f]{64})\|\|(.+\.pdf)$",urllib.parse.unquote(u))
        if _m: u="https://apisec.giaba.org/api/storage/f/"+_m.group(1)+"/"+_m.group(2)
        _n=u.lower()
        if any(x in _n for x in ["programme","modalite","recrutement","sponsoring","hotels","catalogue","bourses","avis-de-selection","avis-recrutement","fiche-de-poste","modern-slavery","trade-mark","offres-de","offres_de","dao_","avis_dao","questions-reponses","dsc-ohada","formation","partenariat","agenda","newsletter","lecho"]):
            print("SKIP_EXCLU",u,flush=True); continue
        if faits_cible>=MAXD: break
        if rest("/rest/v1/kos_crawled_docs?select=id&url=eq."+urllib.parse.quote(u,safe="")): print("DEJA_CRAWLE",u,flush=True); continue
        try: d2,ct2,f2=fetch(u)
        except Exception as e: print("PDF_KO",u,repr(e)[:160],flush=True); continue
        if d2[:4]!=b"%PDF": print("NON_PDF",u,ct2,d2[:20],flush=True); continue
        sha=hashlib.sha256(d2).hexdigest()
        if rest("/rest/v1/documents?select=id&checksum_sha256=eq."+sha): print("DEJA_DOC",u,flush=True); continue
        try:
            d=fitz.open(stream=d2,filetype="pdf"); texte="\n".join(p.get_text() for p in d); pages=len(d)
        except Exception as e: print("PARSE_KO",u,repr(e)[:160],flush=True); continue
        morceaux=decouper(texte)
        if not morceaux: print("TEXTE_VIDE",u,"pages",pages,flush=True); continue
        nom=urllib.parse.unquote(u.rstrip("/").split("/")[-1])[:180] or c["slug"]+".pdf"
        print("PDF",nom.encode("ascii","ignore").decode(),"pages",pages,"chunks",len(morceaux),u,flush=True); vec=embed(morceaux)
        try: doc=rest("/rest/v1/documents","POST",{"source_org":{"iasb":"IASB_ISSB","cobit":"COBIT_ISACA","isaca":"COBIT_ISACA","bcbs-239":"BCBS","bis":"BCBS","imf":"FMI","oecd":"OCDE","worldbank":"BM"}.get(c["slug"],c["slug"].upper() if c["slug"].upper() in ["BCEAO","BEAC","COBAC","OHADA","UEMOA","CEMAC","FATF","BM","FMI","BAD","IFC","OCDE","UE","ONU","BCBS","IASB_ISSB","IOSCO","FSB","IAIS","COSO","GABAC","GIABA","COBIT_ISACA","AMF_UMOA"] else "AUTRE"),"title":nom,"file_name":nom,"file_type":"pdf","file_size":len(d2),"storage_path":u,"language":c.get("lang") or "fr","category":"REGLEMENTATION","sector":"FINANCE","page_count":pages,"checksum_sha256":sha,"status":"pending","metadata":{"hub":c["slug"].upper(),"source_url_status":"http","zone":c.get("region"),"provenance":"crawl-engine-v25","source_url":u,"page_url":final,"verbatim":True,"checksum_type":"file_sha256"}})[0]
        except Exception as e: print("INSERT_KO",c["slug"],u,repr(e)[:400],flush=True); continue
        _rows=[{"document_id":doc["id"],"chunk_index":i,"strategy":"recursive","content":m,"token_count":max(1,len(m)//4),"embedding":v,"embedding_local":v,"embedding_model":"mxbai-embed-large","content_hash":hashlib.sha256(m.encode()).hexdigest(),"metadata":{"hub":c["slug"].upper(),"source_url_status":"http","source_url":u,"verbatim":True}} for i,(m,v) in enumerate(zip(morceaux,vec))]
        for _i in range(0,len(_rows),50):
            rest("/rest/v1/chunks","POST",_rows[_i:_i+50]); print("CHUNKS_POST",min(_i+50,len(_rows)),"/",len(_rows),flush=True)
        rest("/rest/v1/documents?id=eq."+doc["id"],"PATCH",{"status":"embedded"})
        rest("/rest/v1/kos_crawled_docs","POST",{"target_id":c["id"],"url":u,"title":nom,"content_hash":sha,"is_indexed":True,"source":c["slug"],"category":"REGLEMENTATION","metadata":{"document_id":doc["id"],"chunks":len(morceaux)}})
        faits+=1; faits_cible+=1; rest("/rest/v1/kos_crawl_targets?id=eq."+c["id"],"PATCH",{"docs_count":(c.get("docs_count") or 0)+faits_cible}); print("INGERE",c["slug"],doc["id"],"chunks",len(morceaux),u,flush=True)
print("FIN ingeres",faits,flush=True)

