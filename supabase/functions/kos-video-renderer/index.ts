import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "*",
  "Access-Control-Allow-Methods": "*"
};
const SCRIPTS = {
  bceao360: {
    hook: "48% des etablissements echouent a la premiere inspection BCEAO",
    youtube_title: "BCEAO 360°: Les 6 KPI qui evitent l'echec d'inspection",
    shorts: [
      "KPI #1: Croissance CA",
      "KPI #2: Marge op",
      "KPI #3: Tresorerie"
    ],
    linkedin_doc: "Carousel 10 slides BCEAO"
  },
  dscr: {
    hook: "DSCR <1.2x = dossier rejete",
    youtube_title: "DSCR: Comment securiser votre levee de fonds"
  },
  beps: {
    hook: "82% non conformes BEPS",
    youtube_title: "BEPS Action 13 UEMOA"
  },
  "esg-issb": {
    hook: "78% non pretes ISSB",
    youtube_title: "ESG ISSB Roadmap 90j"
  }
};
serve(async (req)=>{
  if (req.method === "OPTIONS") return new Response("ok", {
    headers: cors
  });
  const { id = "bceao360", lang = "fr" } = await req.json().catch(()=>({}));
  const script = SCRIPTS[id] || SCRIPTS.bceao360;
  const supabase = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
  await supabase.from("kos_publication_log").insert({
    channel: "video-renderer",
    content: {
      id,
      lang,
      script
    },
    status: "scripted"
  });
  return new Response(JSON.stringify({
    id,
    lang,
    script,
    lead_magnet: `${id} PDF`,
    tts_ready: true
  }), {
    headers: {
      ...cors,
      "Content-Type": "application/json"
    }
  });
});
