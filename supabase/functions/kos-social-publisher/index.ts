import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "*",
  "Access-Control-Allow-Methods": "*"
};
serve(async (req)=>{
  if (req.method === "OPTIONS") return new Response("ok", {
    headers: cors
  });
  const { channel, content } = await req.json();
  const supabase = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
  const log = await supabase.from("kos_publication_log").insert({
    channel,
    content,
    status: "queued"
  }).select();
  return new Response(JSON.stringify({
    queued: true,
    log
  }), {
    headers: {
      ...cors,
      "Content-Type": "application/json"
    }
  });
});
