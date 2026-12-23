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
  const mission=typeof body?.mission==="string"?body.mission.trim():"";
  const domain=typeof body?.domain==="string"?body.domain.toUpperCase():"BCEAO";
  if(!mission) return json({error:"mission requise"},400);
  try{
    const row=await enqueue("["+domain+"] "+mission);
    return json({agents_assigned:["kos-sovereign-worker"],status:row.status,
      request_id:row.id,latency_ms:Date.now()-t0},202);
  }catch(e){ return json({error:String(e),latency_ms:Date.now()-t0},500); }
});
