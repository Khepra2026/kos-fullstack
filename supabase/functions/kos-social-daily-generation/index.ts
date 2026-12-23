import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS"
};
// KOS SOCIAL DAILY GENERATION — CRON JOB v2
// Phase 1: Activate scheduled posts (draft → scheduled)
// Phase 2: Trigger publishing of due posts via kos-social-publisher
Deno.serve(async (req)=>{
  if (req.method === "OPTIONS") return new Response("ok", {
    headers: corsHeaders
  });
  try {
    const url = new URL(req.url);
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false
      }
    });
    const today = url.searchParams.get("date") || new Date().toISOString().slice(0, 10);
    const todayStart = `${today}T00:00:00Z`;
    const todayEnd = `${today}T23:59:59Z`;
    const now = new Date().toISOString();
    if (url.searchParams.get("action") === "health") {
      const { count: draftCount } = await supabase.from("social_automation_queue").select("*", {
        count: "exact",
        head: true
      }).eq("status", "draft");
      const { count: schedCount } = await supabase.from("social_automation_queue").select("*", {
        count: "exact",
        head: true
      }).eq("status", "scheduled");
      const { count: pubCount } = await supabase.from("social_automation_queue").select("*", {
        count: "exact",
        head: true
      }).eq("status", "published");
      return new Response(JSON.stringify({
        status: "ok",
        engine: "kos-social-daily-generation-v2",
        queue: {
          draft: draftCount,
          scheduled: schedCount,
          published: pubCount
        },
        actions: [
          "health",
          "activate",
          "publish_due"
        ]
      }), {
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json"
        }
      });
    }
    // PHASE 1: Activate drafts → scheduled
    if (url.searchParams.get("action") === "activate" || !url.searchParams.get("action")) {
      const { data: draftPosts, error: fetchErr } = await supabase.from("social_automation_queue").select("*").in("status", [
        "draft"
      ]).order("scheduled_for", {
        ascending: true
      }).limit(20);
      if (fetchErr) {
        console.error(`[KOS-SOCIAL-DAILY] Fetch error:`, fetchErr);
      } else if (draftPosts && draftPosts.length > 0) {
        let activated = 0;
        for (const post of draftPosts){
          const { error: updateErr } = await supabase.from("social_automation_queue").update({
            status: "scheduled",
            updated_at: now
          }).eq("id", post.id);
          if (!updateErr) activated++;
        }
        console.log(`[KOS-SOCIAL-DAILY] Activated ${activated}/${draftPosts.length} drafts`);
      }
    }
    // PHASE 2: Trigger publisher for due posts
    if (url.searchParams.get("action") === "publish_due" || !url.searchParams.get("action")) {
      try {
        const pubRes = await fetch(`${supabaseUrl}/functions/v1/kos-social-publisher?action=publish_due`, {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${serviceRoleKey}`
          }
        });
        const pubData = await pubRes.json();
        console.log(`[KOS-SOCIAL-DAILY] Publisher result:`, JSON.stringify(pubData).substring(0, 200));
      } catch (pubErr) {
        console.error(`[KOS-SOCIAL-DAILY] Publisher error:`, pubErr);
      }
    }
    return new Response(JSON.stringify({
      status: "ok",
      date: today,
      message: "Daily activation + publish cycle completed"
    }), {
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json"
      }
    });
  } catch (err) {
    console.error(`[KOS-SOCIAL-DAILY] Fatal:`, err);
    return new Response(JSON.stringify({
      status: "error",
      error: String(err)
    }), {
      status: 500,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json"
      }
    });
  }
});
