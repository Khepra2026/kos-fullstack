import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "*",
  "Access-Control-Allow-Methods": "*"
};
const LEADS = {
  bceao360: {
    title: "Checklist 48 points BCEAO 360",
    file: "BCEAO-360-Checklist-48-points.pdf",
    points: 48
  },
  dscr: {
    title: "Modele DSCR + Data Room",
    file: "DSCR-Data-Room-Template.pdf",
    points: 22
  },
  beps: {
    title: "Guide BEPS Action 13",
    file: "BEPS-Prix-Transfert-Guide.pdf",
    points: 15
  },
  "esg-issb": {
    title: "Grille ESG ISSB S1/S2",
    file: "ESG-Double-Materialite-ISSB.pdf",
    points: 18
  }
};
serve(async (req)=>{
  if (req.method === "OPTIONS") return new Response("ok", {
    headers: cors
  });
  const url = new URL(req.url);
  const id = url.searchParams.get("id") || "bceao360";
  const lang = url.searchParams.get("lang") || "fr";
  const supabase = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
  // Si fichier n'existe pas, on le cree avec contenu minimal
  const lead = LEADS[id] || LEADS.bceao360;
  const { data: exists } = await supabase.storage.from("kos-leads").list("", {
    search: lead.file
  });
  if (!exists || exists.length === 0) {
    const pdfContent = `%PDF-1.4 fake for ${lead.title} - KOS ${id} ${lang} - 48 points checklist BCEAO 360`;
    const blob = new Blob([
      pdfContent
    ], {
      type: "application/pdf"
    });
    await supabase.storage.from("kos-leads").upload(lead.file, blob, {
      upsert: true,
      contentType: "application/pdf"
    });
  }
  await supabase.from("kos_publication_log").insert({
    channel: "lead-magnet",
    content: {
      id,
      lang,
      title: lead.title
    },
    status: "downloaded"
  });
  return new Response(JSON.stringify({
    lead,
    download_url: `/storage/v1/object/public/kos-leads/${lead.file}`,
    public_url: `https://pgfwhahiwqvqeahpirjx.supabase.co/storage/v1/object/public/kos-leads/${lead.file}`,
    lang,
    auto_generated: true
  }), {
    headers: {
      ...cors,
      "Content-Type": "application/json"
    }
  });
});
