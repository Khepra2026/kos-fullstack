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
serve(async (req)=>{
  if (req.method === "OPTIONS") return new Response("ok", {
    headers: CORS
  });
  const start = Date.now();
  try {
    const body = await req.json().catch(()=>null);
    const query = typeof body?.query === "string" ? body.query.trim() : "";
    const domain = typeof body?.domain === "string" ? body.domain : "";
    if (!query) {
      return new Response(JSON.stringify({
        error: "Question manquante"
      }), {
        status: 400,
        headers: CORS
      });
    }
    const { data, error } = await supabase.rpc("kos_local_rag_v2", {
      p_query: `${domain} ${query}`.trim(),
      p_limit: 5
    });
    if (error) throw new Error(error.message);
    const sources = data?.sources || [];
    const confidence = typeof data?.confidence === "number" ? data.confidence : 0.5;
    let answer = typeof data?.answer === "string" ? data.answer : "";
    if (ANTHROPIC_API_KEY && sources.length > 0) {
      try {
        const context = sources.map((s)=>`[${s.source}] ${s.title}: ${s.content}`).join("\n\n");
        const res = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: {
            "x-api-key": ANTHROPIC_API_KEY,
            "anthropic-version": "2023-06-01",
            "content-type": "application/json"
          },
          body: JSON.stringify({
            model: "claude-3-5-sonnet-20241022",
            max_tokens: 1200,
            messages: [
              {
                role: "user",
                content: `Réponds en français, précisément, en t'appuyant UNIQUEMENT sur les sources ci-dessous. Cite chaque source entre [crochets].\n\nQuestion : ${query}\n\nSources :\n${context}`
              }
            ]
          })
        });
        const claudeData = await res.json();
        const claudeText = claudeData?.content?.[0]?.text;
        if (claudeText) answer = claudeText;
      } catch  {}
    }
    const citations = sources.map((s)=>({
        relevance: Math.min(1, Math.max(0.3, confidence)),
        source: s.source,
        section: s.title || "Document réglementaire"
      }));
    return new Response(JSON.stringify({
      answer: answer || "Aucune réponse fiable n'a pu être produite à partir du corpus réglementaire pour cette question.",
      citations,
      level: sources.length >= 3 ? "EXPERT" : "STANDARD",
      cached: false,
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
