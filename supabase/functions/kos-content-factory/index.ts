import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "*",
  "Access-Control-Allow-Methods": "*"
};
const THEMATIQUES = [
  {
    id: "bceao360",
    title: "Evaluation Conformite BCEAO 360",
    lead: "Checklist 48 points pre-inspection",
    lang: [
      "fr",
      "en"
    ]
  },
  {
    id: "dscr",
    title: "DSCR et Data Room investisseurs",
    lead: "Modele DSCR + data room template",
    lang: [
      "fr",
      "en"
    ]
  },
  {
    id: "beps",
    title: "Prix de Transfert BEPS Action 13",
    lead: "Guide documentation BEPS",
    lang: [
      "fr"
    ]
  },
  {
    id: "esg-issb",
    title: "Double Materialite ESG ISSB S1/S2",
    lead: "Grille ESG 78%",
    lang: [
      "fr",
      "en",
      "ewe"
    ]
  }
];
serve(async (req)=>{
  if (req.method === "OPTIONS") return new Response("ok", {
    headers: cors
  });
  const { action, lang = "fr" } = await req.json().catch(()=>({
      action: "list"
    }));
  if (action === "list" || req.method === "GET") return new Response(JSON.stringify(THEMATIQUES.filter((t)=>t.lang.includes(lang))), {
    headers: {
      ...cors,
      "Content-Type": "application/json"
    }
  });
  return new Response(JSON.stringify({
    ok: true,
    actions: [
      "list"
    ]
  }), {
    headers: {
      ...cors,
      "Content-Type": "application/json"
    }
  });
});
