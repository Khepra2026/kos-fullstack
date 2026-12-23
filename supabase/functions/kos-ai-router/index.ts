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
  const t0=Date.now();
  const body=await req.json().catch(()=>null);
  if(!body) return json({error:"body JSON requis"},400);
  if(body.operation==="embedding"){
    return json({error:"embedding externe interdit: worker local Ollama uniquement",
      fallback:"kos-sovereign-worker",embedding:null,model:"local-ollama"},503);
  }
  const prompt=typeof body.prompt==="string"?body.prompt.trim():"";
  const question=prompt||(body.prompt_name?"[prompt:"+body.prompt_name+"] "+
    JSON.stringify(body.variables??{}):"");
  if(!question) return json({error:"prompt ou prompt_name requis"},400);
  try{
    const row=await enqueue(question);
    return json({output:null,provider:"kos-automaton",model:"local-ollama",
      status:row.status,request_id:row.id,tokens:{input:0,output:0,total:0},
      cost_usd:0,latency_ms:Date.now()-t0},202);
  }catch(e){ return json({error:String(e),answer:null,model:"local-ollama"},503); }
});
