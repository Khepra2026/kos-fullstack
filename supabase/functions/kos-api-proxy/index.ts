import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.3";
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS"
};
const PRIMARY_API = Deno.env.get("KOS_API_PRIMARY") || "https://api.khepraexperts.com";
Deno.serve(async (req)=>{
  if (req.method === "OPTIONS") return new Response("ok", {
    headers: corsHeaders
  });
  const supabase = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "");
  const url = new URL(req.url);
  const action = url.searchParams.get("action") || "health";
  const fallbacks = {
    health: async ()=>{
      const { count } = await supabase.from("kos_veille_reglementaire").select("*", {
        count: "exact",
        head: true
      });
      return {
        status: "ok",
        version: "KOS-SUPABASE-LIVE-v3903",
        documents: count || 0
      };
    },
    veille: async ()=>{
      const { data } = await supabase.from("kos_veille_reglementaire").select("*").order("published_at", {
        ascending: false
      }).limit(12);
      return {
        items: data
      };
    }
  };
  try {
    const fn = fallbacks[action];
    if (!fn) return new Response(JSON.stringify({
      error: "unknown " + action
    }), {
      status: 400,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json"
      }
    });
    const result = await fn();
    return new Response(JSON.stringify({
      status: "ok",
      action,
      data: result
    }), {
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json",
        "X-KOS-Source": "supabase-live-v3903"
      }
    });
  } catch (e) {
    return new Response(JSON.stringify({
      error: String(e)
    }), {
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json"
      }
    });
  }
});
