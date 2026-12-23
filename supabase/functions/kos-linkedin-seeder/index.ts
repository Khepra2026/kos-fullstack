import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS"
};
// Thèmes de contenu KOS → LinkedIn (rotation quotidienne)
const CONTENT_THEMES = [
  {
    topic: "Gouvernance bancaire",
    keywords: [
      "BCEAO",
      "OHADA",
      "Conseil d'Administration",
      "Gouvernance"
    ],
    slug_hint: "gouvernance"
  },
  {
    topic: "Conformité réglementaire",
    keywords: [
      "LCB/FT",
      "GAFI",
      "Conformité",
      "Audit"
    ],
    slug_hint: "conformite"
  },
  {
    topic: "Microfinance & SFD",
    keywords: [
      "Microfinance",
      "SFD",
      "Agrément",
      "BCEAO"
    ],
    slug_hint: "microfinance"
  },
  {
    topic: "ESG & Durabilité",
    keywords: [
      "ESG",
      "ISSB",
      "Durabilité",
      "Reporting"
    ],
    slug_hint: "esg"
  },
  {
    topic: "Risk Management",
    keywords: [
      "Risques",
      "Stress Test",
      "IFRS 9",
      "Provisionnement"
    ],
    slug_hint: "risque"
  },
  {
    topic: "FinTech & Innovation",
    keywords: [
      "FinTech",
      "Digitalisation",
      "API",
      "Innovation"
    ],
    slug_hint: "fintech"
  },
  {
    topic: "COBAC CEMAC",
    keywords: [
      "COBAC",
      "CEMAC",
      "Inspection",
      "Régulation"
    ],
    slug_hint: "cobac"
  },
  {
    topic: "Due Diligence",
    keywords: [
      "Due Diligence",
      "Acquisition",
      "Investissement",
      "KYC"
    ],
    slug_hint: "diligence"
  },
  {
    topic: "KOS Big Four",
    keywords: [
      "Big Four",
      "Remediation",
      "ISO 27001",
      "Quality"
    ],
    slug_hint: "bigfour"
  },
  {
    topic: "Leadership Africa",
    keywords: [
      "Leadership",
      "Afrique",
      "CEO",
      "Stratégie"
    ],
    slug_hint: "leadership"
  }
];
const HOOK_TEMPLATES = [
  "📊 {topic} — les exigences {year} que tout dirigeant doit connaître.",
  "⚠️ {topic} : {count} erreurs qui coûtent cher aux entreprises africaines.",
  "🔍 Notre analyse exclusive sur {topic} vient de tomber.",
  "💡 {topic} — le guide pratique pour les décideurs en Afrique.",
  "🚀 {topic} : comment {company} transforme le paysage réglementaire.",
  "📋 {topic} — la checklist ultime pour votre prochain board meeting.",
  "🎯 {topic} : ce que les régulateurs attendent vraiment de vous."
];
function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}
function generatePost(theme, articleTitle, articleExcerpt) {
  const hookTemplate = pick(HOOK_TEMPLATES);
  const hook = hookTemplate.replace("{topic}", theme.topic).replace("{year}", "2026").replace("{count}", String(Math.floor(Math.random() * 5) + 3)).replace("{company}", "KHEPRA EXPERTS");
  const body = `${hook}

${articleExcerpt.slice(0, 400)}

👉 Découvrez notre analyse complète sur khepraexperts.com

#KHEPRA #${theme.keywords.join(" #")} #Afrique #RegTech #Compliance`;
  return {
    title: `${theme.topic} — ${articleTitle.slice(0, 80)}`,
    content: body,
    hook,
    hashtags: [
      "KHEPRA",
      "Afrique",
      "RegTech",
      "Compliance",
      ...theme.keywords.slice(0, 4)
    ]
  };
}
Deno.serve(async (req)=>{
  if (req.method === "OPTIONS") return new Response("ok", {
    headers: corsHeaders
  });
  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false
      }
    });
    const url = new URL(req.url);
    const action = url.searchParams.get("action") || "seed";
    const count = parseInt(url.searchParams.get("count") || "5", 10);
    const force = url.searchParams.get("force") === "true";
    // ─── HEALTH ───
    if (action === "health") {
      const { count: queueCount } = await supabase.from("social_automation_queue").select("*", {
        count: "exact",
        head: true
      }).eq("platform", "linkedin").in("status", [
        "draft",
        "scheduled"
      ]);
      return new Response(JSON.stringify({
        status: "ok",
        engine: "kos-linkedin-seeder-v1.0",
        queue_drafts: queueCount || 0,
        themes: CONTENT_THEMES.length
      }), {
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json"
        }
      });
    }
    // ─── SEED ───
    if (action === "seed" && req.method === "POST") {
      console.log(`[SEEDER] Starting — count=${count}, force=${force}`);
      // Check existing queue to avoid flooding
      const { count: existingDrafts } = await supabase.from("social_automation_queue").select("*", {
        count: "exact",
        head: true
      }).eq("platform", "linkedin").in("status", [
        "draft",
        "scheduled"
      ]);
      if ((existingDrafts || 0) >= 20 && !force) {
        return new Response(JSON.stringify({
          success: true,
          generated: 0,
          reason: `Queue already has ${existingDrafts} drafts. Use ?force=true to override.`,
          queue_drafts: existingDrafts
        }), {
          headers: {
            ...corsHeaders,
            "Content-Type": "application/json"
          }
        });
      }
      // Fetch KOS articles from kb_pages
      const { data: articles, error: fetchErr } = await supabase.from("kb_pages").select("id, slug, title, content_html, meta_desc").not("content_html", "is", null).order("created_at", {
        ascending: false
      }).limit(count * 3);
      if (fetchErr) {
        console.error("[SEEDER] kb_pages fetch error:", fetchErr);
        return new Response(JSON.stringify({
          success: false,
          error: `Failed to fetch content: ${fetchErr.message}`
        }), {
          status: 500,
          headers: {
            ...corsHeaders,
            "Content-Type": "application/json"
          }
        });
      }
      // Fallback: use blog articles mock structure via hardcoded content
      const contentSources = articles && articles.length > 0 ? articles.map((a)=>({
          title: a.title || "Analyse KHEPRA",
          excerpt: (a.meta_desc || "").slice(0, 300) || (a.content_html || "").replace(/<[^>]*>/g, "").slice(0, 300),
          slug: a.slug
        })) : [
        {
          title: "Gouvernance SFD — Les 7 piliers BCEAO pour attirer les investisseurs",
          excerpt: "La BCEAO a renforcé les exigences de gouvernance pour les SFD avec 7 piliers stratégiques. Découvrez comment structurer votre conseil pour rassurer les investisseurs.",
          slug: "gouvernance-sfd-7-piliers"
        },
        {
          title: "Réforme du ratio de solvabilité UEMOA 2026",
          excerpt: "La nouvelle réforme du ratio de solvabilité en zone UEMOA impacte directement les banques. Voici ce que vous devez savoir.",
          slug: "reforme-ratio-solvabilite-uemoa"
        },
        {
          title: "LCB/FT — Nouvelles exigences GAFI 2026",
          excerpt: "Le GAFI a publié ses nouvelles recommandations LCB/FT. Les institutions financières africaines doivent s'y conformer rapidement.",
          slug: "lbcft-nouvelles-exigences-gafi-2026"
        },
        {
          title: "IFRS 9 — Provisionnement des créances en souffrance",
          excerpt: "Le dispositif prudentiel BCEAO exige un provisionnement strict des créances. Notre guide complet IFRS 9 pour les banques UEMOA.",
          slug: "provisionnement-ifrs9-creances-souffrance"
        },
        {
          title: "KOS Big Four Remediation — ISO 27001",
          excerpt: "KHEPRA EXPERTS finalise son alignement Big Four avec la certification ISO 27001. Retour sur notre démarche qualité.",
          slug: "kos-iso-27001"
        },
        {
          title: "FinTech Gabon — Agrément CEMAC 2026",
          excerpt: "Le cadre réglementaire FinTech dans la zone CEMAC évolue. Guide pratique pour obtenir votre agrément au Gabon.",
          slug: "fintech-gabon-cemac-agrement"
        },
        {
          title: "Stress Tests Climatiques Pilier 2 BCEAO",
          excerpt: "Les stress tests climatiques deviennent obligatoires pour les banques UEMOA. Méthodologie et préparation.",
          slug: "stress-tests-climatiques-pilier-2"
        },
        {
          title: "Protection des données personnelles — UEMOA RGPD",
          excerpt: "La BCEAO aligne son cadre sur le RGPD pour la protection des données dans le secteur financier UEMOA.",
          slug: "protection-donnees-personnelles-secteur-financier"
        }
      ];
      const generated = [];
      const now = new Date().toISOString();
      // Schedule posts over next 7 days, 1-2 per day
      for(let i = 0; i < Math.min(count, contentSources.length); i++){
        const source = contentSources[i];
        const theme = CONTENT_THEMES[i % CONTENT_THEMES.length];
        const post = generatePost(theme, source.title, source.excerpt);
        // Schedule: 1st post today, then spread over next days
        const daysAhead = Math.floor(i / 2); // 2 posts max per day
        const hourOffset = i % 2 === 0 ? 8 : 17; // 8am or 5pm UTC
        const scheduledDate = new Date();
        scheduledDate.setDate(scheduledDate.getDate() + daysAhead);
        scheduledDate.setUTCHours(hourOffset, 0, 0, 0);
        try {
          const { data: inserted, error: insertErr } = await supabase.from("social_automation_queue").insert({
            platform: "linkedin",
            post_type: "text",
            title: post.title,
            content: post.content,
            excerpt: source.excerpt.slice(0, 200),
            source_url: source.slug ? `https://khepraexperts.com/blog/${source.slug}` : null,
            hashtags: post.hashtags,
            status: "draft",
            priority: 5 - Math.floor(i / 3),
            scheduled_for: scheduledDate.toISOString(),
            agent_generated: "kos-linkedin-seeder-v1.0",
            generated_at: now,
            metadata: {
              theme: theme.topic,
              hook: post.hook,
              source_article: source.title,
              seed_batch: now
            },
            created_at: now,
            updated_at: now
          }).select("id").single();
          if (insertErr) {
            generated.push({
              title: post.title,
              theme: theme.topic,
              status: "error",
              error: insertErr.message
            });
          } else {
            generated.push({
              title: post.title,
              theme: theme.topic,
              status: "draft",
              id: inserted?.id
            });
            console.log(`[SEEDER] Created: "${post.title}" — scheduled ${scheduledDate.toISOString()}`);
          }
        } catch (e) {
          generated.push({
            title: post.title,
            theme: theme.topic,
            status: "error",
            error: String(e)
          });
        }
      }
      // Log the run
      try {
        await supabase.from("kos_execution_logs").insert({
          agent: "kos-linkedin-seeder",
          action: "seed",
          status: "completed",
          metadata: {
            generated,
            count_requested: count,
            count_generated: generated.filter((g)=>g.status === "draft").length
          },
          created_at: now
        });
      } catch (_) {}
      return new Response(JSON.stringify({
        success: true,
        generated: generated.filter((g)=>g.status === "draft").length,
        total: generated.length,
        posts: generated,
        queue_drafts_after: (existingDrafts || 0) + generated.filter((g)=>g.status === "draft").length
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
    console.error("[SEEDER] Fatal:", err);
    return new Response(JSON.stringify({
      success: false,
      error: err instanceof Error ? err.message : "Internal error"
    }), {
      status: 500,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json"
      }
    });
  }
});
