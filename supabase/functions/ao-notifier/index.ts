import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
serve(async ()=>{
  const supabase = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
  // 1. Fetch BOAMP / JOUE / AWS
  // 2. RAG match avec profils clients
  // 3. Insert notifications + push
  const { data } = await supabase.from("ao_veille").select("*").limit(5);
  return new Response(JSON.stringify({
    ok: true,
    count: data?.length || 0
  }), {
    headers: {
      "Content-Type": "application/json"
    }
  });
});
