import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE);
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  "Content-Type": "application/json"
};
const PILLARS = [
  {
    name: "Gouvernance",
    weight: 0.25
  },
  {
    name: "Conformité Réglementaire",
    weight: 0.30
  },
  {
    name: "Gestion des Risques",
    weight: 0.25
  },
  {
    name: "Reporting & Transparence",
    weight: 0.20
  }
];
function grade(score) {
  if (score >= 90) return "A+";
  if (score >= 85) return "A";
  if (score >= 80) return "A-";
  if (score >= 75) return "B+";
  if (score >= 70) return "B";
  if (score >= 65) return "B-";
  if (score >= 60) return "C+";
  if (score >= 55) return "C";
  return "D";
}
async function pillarCoverage(pillar, entityName) {
  try {
    const { data } = await supabase.rpc("kos_local_rag_v2", {
      p_query: `${pillar} ${entityName}`,
      p_limit: 5
    });
    const sources = data?.sources || [];
    const conf = typeof data?.confidence === "number" ? data.confidence : 0.4;
    const score = sources.length > 0 ? Math.min(95, Math.max(45, Math.round(conf * 100))) : 45;
    return {
      score,
      sources
    };
  } catch  {
    return {
      score: 45,
      sources: []
    };
  }
}
serve(async (req)=>{
  if (req.method === "OPTIONS") return new Response("ok", {
    headers: CORS
  });
  const url = new URL(req.url);
  const pathSegments = url.pathname.split("/").filter(Boolean);
  let entityId = "unknown";
  let entityName = "Entité non renseignée";
  if (req.method === "GET") {
    const last = pathSegments[pathSegments.length - 1] || "";
    if (last && last !== "score") entityId = decodeURIComponent(last);
    entityName = url.searchParams.get("name") || entityId;
  } else {
    const body = await req.json().catch(()=>null);
    entityId = body?.entity_id || entityId;
    entityName = body?.entity_name || entityId;
  }
  const pillars = [];
  const remediationPlan = [];
  for (const p of PILLARS){
    const { score, sources } = await pillarCoverage(p.name, entityName);
    pillars.push({
      name: p.name,
      score,
      max: 100,
      weight: p.weight
    });
    for (const s of sources.slice(0, 2)){
      remediationPlan.push({
        action: `Vérifier la conformité au regard de : ${s.title || p.name}`,
        priority: score < 65 ? "CRITICAL" : score < 80 ? "HIGH" : "MEDIUM",
        deadline: "2026-12-31",
        pillar: p.name
      });
    }
  }
  const global_score = Math.round(pillars.reduce((s, p)=>s + p.score * p.weight, 0));
  return new Response(JSON.stringify({
    entity_id: entityId,
    entity_name: entityName,
    date: new Date().toISOString().split("T")[0],
    global_score,
    grade: grade(global_score),
    pillars,
    remediation_plan: remediationPlan.slice(0, 8),
    note: "Pré-diagnostic réglementaire fondé sur le corpus KOS (kos_local_rag_v2). Ne remplace pas un audit certifié."
  }), {
    headers: CORS
  });
});
