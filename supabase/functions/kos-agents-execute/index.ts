import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const ANTHROPIC_API_KEY = Deno.env.get("ANTHROPIC_API_KEY") ?? "";
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE);
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
};
const DOMAIN_AGENTS = {
  BCEAO: [
    "Expert Prudentiel BCEAO",
    "Analyste Conformité UEMOA",
    "Spécialiste Solvabilité IFRS 9"
  ],
  OHADA: [
    "Expert Droit OHADA",
    "Analyste Gouvernance d'Entreprise",
    "Spécialiste Actes Uniformes"
  ],
  CENTIF: [
    "Expert LBC/FT",
    "Analyste KYC / Due Diligence",
    "Spécialiste Sanctions GAFI"
  ],
  DGI: [
    "Expert Fiscalité",
    "Analyste Prix de Transfert BEPS",
    "Spécialiste Contentieux Fiscal"
  ],
  ARCOP: [
    "Expert Marchés Publics",
    "Analyste Appels d'Offres",
    "Spécialiste Conformité UEMOA"
  ],
  CEMAC: [
    "Expert COBAC",
    "Analyste Prudentiel CEMAC",
    "Spécialiste BEAC"
  ],
  ESG: [
    "Expert ESG ISSB",
    "Analyste Finance Durable",
    "Spécialiste Reporting GRI"
  ],
  IFRS: [
    "Expert Normes IFRS",
    "Analyste Comptable",
    "Spécialiste Audit & Certification"
  ]
};
const DEFAULT_AGENTS = [
  "Expert Réglementaire",
  "Analyste Conformité",
  "Spécialiste Risques"
];
async function ragSearch(query) {
  try {
    const { data, error } = await supabase.rpc("kos_local_rag_v2", {
      p_query: query,
      p_limit: 5
    });
    if (error) return {
      sources: [],
      answer: "",
      confidence: 0
    };
    const sources = data?.sources || [];
    return {
      sources,
      answer: typeof data?.answer === "string" ? data.answer : "",
      confidence: typeof data?.confidence === "number" ? data.confidence : 0.5
    };
  } catch  {
    return {
      sources: [],
      answer: "",
      confidence: 0
    };
  }
}
function riskFromScore(s) {
  if (s >= 80) return "FAIBLE";
  if (s >= 60) return "MODÉRÉ";
  return "ÉLEVÉ";
}
function buildGroundedAnalysis(sources, fallback) {
  if (sources.length === 0) {
    return fallback || "Aucun document réglementaire exactement concordant n'a été trouvé dans la base de connaissances.";
  }
  const cited = sources.slice(0, 3).map((s)=>`• ${s.source} — ${s.title || "Document réglementaire"}`).join("\n");
  return `${fallback ? fallback + "\n\n" : ""}Sources vérifiées :\n${cited}`;
}
async function claudeSynthesis(mission, domain, sources) {
  if (!ANTHROPIC_API_KEY || sources.length === 0) return null;
  const context = sources.map((s)=>`[${s.source}] ${s.title}: ${s.content}`).join("\n\n");
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json"
      },
      body: JSON.stringify({
        model: "claude-3-5-sonnet-20241022",
        max_tokens: 1500,
        messages: [
          {
            role: "user",
            content: `Tu es le CEO de KOS RegTech AI. Produis une synthèse exécutive (5 à 8 lignes, en français) de la mission réglementaire suivante, en t'appuyant UNIQUEMENT sur les sources fournies. Cite les sources entre crochets. Si une information n'est pas dans les sources, dis-le explicitement.\n\nMission : ${mission}\nDomaine : ${domain}\n\nSources :\n${context}`
          }
        ]
      })
    });
    const data = await res.json();
    return data?.content?.[0]?.text || null;
  } catch  {
    return null;
  }
}
serve(async (req)=>{
  if (req.method === "OPTIONS") return new Response("ok", {
    headers: CORS
  });
  const start = Date.now();
  try {
    const body = await req.json().catch(()=>null);
    const mission = typeof body?.mission === "string" ? body.mission.trim() : "";
    const domain = typeof body?.domain === "string" ? body.domain.toUpperCase() : "BCEAO";
    if (!mission) {
      return new Response(JSON.stringify({
        error: "Mission manquante"
      }), {
        status: 400,
        headers: CORS
      });
    }
    const agents = DOMAIN_AGENTS[domain] || DEFAULT_AGENTS;
    const globalRag = await ragSearch(`${domain} ${mission}`);
    const responses = [];
    for (const agent of agents){
      const r = await ragSearch(`${agent} ${mission}`);
      const conf = r.sources.length > 0 ? Math.min(0.95, Math.max(0.45, r.confidence)) : 0.4;
      const score = Math.round(conf * 100);
      responses.push({
        agent,
        analysis: buildGroundedAnalysis(r.sources, r.answer),
        score,
        risk: riskFromScore(score)
      });
    }
    const global_score = responses.length > 0 ? Math.round(responses.reduce((s, r)=>s + r.score, 0) / responses.length) : 0;
    const risque_global = riskFromScore(global_score);
    const synthese_ceo = await claudeSynthesis(mission, domain, globalRag.sources) ?? buildGroundedAnalysis(globalRag.sources, globalRag.answer);
    const remediation = globalRag.sources.slice(0, 3).map((s)=>`Prioriser la mise en conformité au regard de : ${s.title || s.source}`);
    remediation.push("Planifier un audit de suivi pour valider la correction des écarts identifiés");
    return new Response(JSON.stringify({
      mission,
      domain,
      agents_assigned: agents,
      responses,
      synthese_ceo,
      global_score,
      risque_global,
      remediation,
      latency_ms: Date.now() - start
    }), {
      headers: CORS
    });
  } catch (err) {
    return new Response(JSON.stringify({
      error: err?.message || "Erreur interne"
    }), {
      status: 500,
      headers: CORS
    });
  }
});
