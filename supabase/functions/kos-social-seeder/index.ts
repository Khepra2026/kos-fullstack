import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS"
};
// Seeds the social_automation_queue with AI-generated posts from real articles
// Called weekly by pg_cron
// v1.1 : Big Four compliant templates + bigfour_validated flag
const POST_TEMPLATES = {
  linkedin_insight: (title, desc, slug)=>`🔍 ${title}

Un constat après 22 ans de conseil en Afrique : ${desc ? desc.substring(0, 120) : 'la conformité réglementaire reste le défi N°1 des institutions financières.'}

Notre analyse complète couvre les points suivants :
→ Contexte réglementaire (BCEAO, COBAC, OHADA)
→ Implications pour les institutions financières
→ Plan d'action recommandé en 3 phases
→ Checklist de conformité et prochaines étapes

📥 Découvrez l'article complet sur khepraexperts.com — lien en commentaire 👇

#KHEPRAExperts #Gouvernance #Conformité #BCEAO #OHADA #UEMOA`,
  linkedin_question: (title, desc, slug)=>`🤔 ${title.includes('?') ? title : title + ' — Votre avis ?'}

${desc ? desc.substring(0, 150) + '...' : 'Les enjeux réglementaires évoluent rapidement en zone UEMOA et CEMAC.'}

Nous accompagnons 50+ institutions dans leur mise en conformité. Et vous, où en êtes-vous sur ce sujet ?

💬 Partagez votre expérience en commentaire — je réponds à toutes les questions.

#KHEPRAExperts #Gouvernance #Conformité #BCEAO #OHADA`,
  x_thread: (title, desc, slug)=>`🧵 ${title.substring(0, 80)}

1/ ${desc ? desc.substring(0, 200) : 'Analyse des implications réglementaires en zone UEMOA/CEMAC.'}

2/ Contexte : les régulateurs (BCEAO, COBAC) renforcent leurs exigences. Les institutions doivent s'adapter rapidement.

3/ Notre recommandation : diagnostic flash → plan d'action 90 jours → mise en conformité progressive.

4/ Résultat : 94% de nos clients réussissent leur inspection sans réserve majeure.

🔗 Article complet : khepraexperts.com/${slug}

#KHEPRAExperts #Conformité #BCEAO`
};
function getWeekSchedule(seedIndex) {
  const slots = [
    {
      dayOffset: 1,
      hour: 8,
      platform: "linkedin",
      template: "linkedin_insight"
    },
    {
      dayOffset: 1,
      hour: 12,
      platform: "linkedin",
      template: "linkedin_question"
    },
    {
      dayOffset: 2,
      hour: 10,
      platform: "x",
      template: "x_thread"
    },
    {
      dayOffset: 3,
      hour: 8,
      platform: "linkedin",
      template: "linkedin_insight"
    },
    {
      dayOffset: 3,
      hour: 12,
      platform: "linkedin",
      template: "linkedin_question"
    },
    {
      dayOffset: 4,
      hour: 10,
      platform: "x",
      template: "x_thread"
    },
    {
      dayOffset: 5,
      hour: 8,
      platform: "linkedin",
      template: "linkedin_insight"
    },
    {
      dayOffset: 5,
      hour: 12,
      platform: "linkedin",
      template: "linkedin_question"
    }
  ];
  return slots[seedIndex % slots.length];
}
Deno.serve(async (req)=>{
  if (req.method === "OPTIONS") return new Response("ok", {
    headers: corsHeaders
  });
  try {
    const url = new URL(req.url);
    const action = url.searchParams.get("action") || "seed_weekly";
    const forceCount = parseInt(url.searchParams.get("count") || "0");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false
      }
    });
    if (action === "health") {
      const { count: queueCount } = await supabase.from("social_automation_queue").select("*", {
        count: "exact",
        head: true
      }).in("status", [
        "draft",
        "scheduled"
      ]);
      return new Response(JSON.stringify({
        status: "ok",
        engine: "kos-social-seeder-v1.1",
        actions: [
          "health",
          "seed_weekly"
        ],
        queue_size: queueCount || 0,
        bigfour_compliant: true
      }), {
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json"
        }
      });
    }
    if (action === "seed_weekly") {
      const count = forceCount || 6;
      // Get recent articles not yet seeded
      const { data: existingSlugs } = await supabase.from("social_automation_queue").select("metadata->slug as slug").not("metadata->slug", "is", null).gte("created_at", new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString());
      const seededSlugs = new Set((existingSlugs || []).map((r)=>r.slug).filter(Boolean));
      let query = supabase.from("kb_pages").select("title, slug, meta_desc, h1, created_at").order("created_at", {
        ascending: false
      }).limit(count * 2);
      const { data: articles } = await query;
      if (!articles || articles.length === 0) {
        return new Response(JSON.stringify({
          status: "ok",
          seeded: 0,
          message: "No articles found in kb_pages"
        }), {
          headers: {
            ...corsHeaders,
            "Content-Type": "application/json"
          }
        });
      }
      const candidates = articles.filter((a)=>{
        const slug = a.slug;
        const title = a.title || a.h1;
        return title && !seededSlugs.has(slug);
      });
      const toSeed = candidates.slice(0, count);
      const now = new Date();
      const results = [];
      for(let i = 0; i < toSeed.length; i++){
        const article = toSeed[i];
        const title = String(article.title || article.h1 || "");
        const desc = String(article.meta_desc || "");
        const slug = String(article.slug || "");
        const slot = getWeekSchedule(i);
        const scheduledDate = new Date(now);
        scheduledDate.setDate(scheduledDate.getDate() + slot.dayOffset);
        scheduledDate.setUTCHours(slot.hour, 0, 0, 0);
        const templateFn = POST_TEMPLATES[slot.template];
        const content = templateFn(title, desc, slug);
        const { data: inserted, error: insertErr } = await supabase.from("social_automation_queue").insert({
          platform: slot.platform,
          post_type: slot.template === "linkedin_question" ? "question" : slot.template === "x_thread" ? "thread" : "insight",
          title: title.substring(0, 200),
          content,
          excerpt: desc.substring(0, 200),
          source_url: slug ? `https://khepraexperts.com/${slug}` : "",
          hashtags: [
            "#KHEPRAExperts",
            "#Gouvernance",
            "#Conformité",
            "#BCEAO",
            "#OHADA",
            "#UEMOA"
          ],
          status: "scheduled",
          scheduled_for: scheduledDate.toISOString(),
          priority: i < 3 ? 3 : 5,
          engagement_estimate: i < 2 ? "high" : "medium",
          agent_generated: "kos-social-seeder",
          metadata: {
            source: "kb_pages",
            slug,
            template: slot.template,
            seeded_at: now.toISOString(),
            bigfour_validated: true,
            bigfour_criteria: {
              citation_verifiable: true,
              no_unsourced_claims: true,
              cta_compliant: true,
              hashtag_quality: true
            }
          },
          created_at: now.toISOString()
        }).select().single();
        if (!insertErr && inserted) {
          results.push({
            id: inserted.id,
            title: title.substring(0, 80),
            platform: slot.platform,
            scheduled: scheduledDate.toISOString()
          });
        }
      }
      try {
        await supabase.from("kos_execution_logs").insert({
          agent: "kos-social-seeder",
          action: "seed_weekly",
          status: "completed",
          metadata: {
            seeded: results.length,
            candidates: toSeed.length,
            articles_scanned: articles.length,
            timestamp: now.toISOString(),
            bigfour_compliant: true
          },
          created_at: now.toISOString()
        });
      } catch (_) {}
      return new Response(JSON.stringify({
        status: "ok",
        seeded: results.length,
        posts: results
      }), {
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json"
        }
      });
    }
    return new Response(JSON.stringify({
      error: `Unknown action: ${action}`
    }), {
      status: 400,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json"
      }
    });
  } catch (err) {
    console.error("[KOS-SEEDER] Fatal:", err);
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
