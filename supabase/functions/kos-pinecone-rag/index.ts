const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type"};
function json(body:unknown,status=200){return new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});}
async function enqueue(question:string){
  const url=Deno.env.get("SUPABASE_URL"); const key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!key) throw new Error("env manquante");
  const r=await fetch(url+"/rest/v1/kos_rag_requests",{method:"POST",
    headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json",Prefer:"return=representation"},
    body:JSON.stringify({question})});
  if(!r.ok) throw new Error("enqueue HTTP "+r.status);
  const rows=await r.json(); return rows[0];
}Deno.serve(async(req)=>{
  if(req.method==="OPTIONS") return new Response("ok",{headers:cors});
  if(req.method!=="POST") return json({error:"POST requis"},405);
  const body=await req.json().catch(()=>null);
  const query=typeof body?.query==="string"?body.query.trim():"";
  if(!query) return json({error:"query requis"},400);
  return json({error:"index vectoriel externe desactive: souverainete KOS",
    fallback:"kos_rag_requests + worker local Ollama",results:[],
    totalCandidates:0,rerankedCount:0,embedding_provider:"local-ollama"},410);
});
