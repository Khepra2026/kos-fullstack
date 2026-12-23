import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const KHEPRA_KEYWORDS = [
  "audit",
  "conseil",
  "gouvernance",
  "conformite",
  "fiscal",
  "risque",
  "financier",
  "microfinance",
  "banque",
  "fintech",
  "prix de transfert",
  "BEPS",
  "BCEAO",
  "COBAC",
  "BEAC",
  "LBC/FT",
  "ESG",
  "due diligence",
  "levee de fonds",
  "inspection",
  "controle interne",
  "reglementaire",
  "regulation",
  "agrement",
  "SFD",
  "EMF",
  "consultant",
  "expert",
  "advisory",
  "formation",
  "assistance technique",
  "evaluation",
  "strategie",
  "transformation",
  "inclusion financiere",
  "digital",
  "IFRS",
  "provisionnement",
  "solvabilite",
  "reporting",
  "gestion des risques",
  "compliance",
  "blanchiment",
  "KYC",
  "LAB/FT",
  "protection donnees",
  "cybersecurite",
  "resilience",
  "continuite",
  "PCA",
  "PRA",
  "business plan",
  "etude de faisabilite"
];
function scoreRelevance(text, sourceKeywords) {
  const t = text.toLowerCase();
  let score = 0;
  const allKeywords = [
    ...new Set([
      ...sourceKeywords,
      ...KHEPRA_KEYWORDS
    ])
  ];
  for (const kw of allKeywords){
    if (t.includes(kw.toLowerCase())) score++;
  }
  return score;
}
function classify(score) {
  if (score >= 4) return "high";
  if (score >= 2) return "medium";
  return "low";
}
function extractDeadline(text) {
  const patterns = [
    /(?:date limite|deadline|cloture|limite|echeance|date de remise)[:\s]+(\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{2,4})/i,
    /(\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{2,4})\s*(?:à|at|avant|before)/i
  ];
  for (const pat of patterns){
    const m = text.match(pat);
    if (m) return m[1].trim();
  }
  return null;
}
function extractBudget(text) {
  const m = text.match(/(\d[\d\s]*)\s*(?:FCFA|F CFA|XOF)/i);
  if (m) {
    const num = parseInt(m[1].replace(/\s/g, ""), 10);
    if (num > 100000) return num;
  }
  return null;
}
function detectCountry(text, region) {
  const countries = [
    "Benin",
    "Burkina Faso",
    "Cameroun",
    "Cote d'Ivoire",
    "Côte d'Ivoire",
    "Gabon",
    "Guinee",
    "Guinée",
    "Mali",
    "Niger",
    "Senegal",
    "Sénégal",
    "Togo",
    "RDC",
    "Congo",
    "Tchad",
    "Centrafrique",
    "Mauritanie",
    "Ghana",
    "Nigeria",
    "Maroc",
    "Algerie",
    "Tunisie"
  ];
  const t = text.toLowerCase();
  for (const c of countries){
    if (t.includes(c.toLowerCase()) || t.includes(c.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase())) return c;
  }
  return region || null;
}
function determineType(sourceName, text) {
  const t = text.toLowerCase();
  if (t.includes("consultant individuel") || t.includes("individual consultant")) return "Consultant Individuel";
  if (t.includes("manifestation d'interet") || t.includes("manifestation d'intérêt") || t.includes(" eoi") || t.includes(" ami")) return "AMI";
  if (t.includes("appel d'offres") || t.includes("appel doffres") || t.includes("tender") || t.includes("rfp")) return "AO";
  if (t.includes("recrutement")) return "Recrutement";
  return "AO/AMI";
}
function stripHtml(s) {
  return s.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}
function decodeEntities(s) {
  return s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, " ");
}
async function fetchText(url, timeoutMs = 6000) {
  const controller = new AbortController();
  const timer = setTimeout(()=>controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; KOS-TenderBot/5.0; +https://khepraexperts.com)",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "fr-FR,fr;q=0.9,en-US;q=0.8,en;q=0.7"
      }
    });
    if (!res.ok) return "";
    return await res.text();
  } catch  {
    return "";
  } finally{
    clearTimeout(timer);
  }
}
function parseRss(xml, base) {
  const blocks = xml.match(/<(item|entry)[^>]*>[\s\S]*?<\/(item|entry)>/gi) || [];
  const items = [];
  for (const b of blocks){
    const title = decodeEntities(stripHtml((b.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || ""));
    const descRaw = (b.match(/<(?:description|summary|content)[^>]*>([\s\S]*?)<\/(?:description|summary|content)>/i) || [])[1] || "";
    const description = stripHtml(decodeEntities(descRaw));
    const linkRaw = (b.match(/<link[^>]*>([\s\S]*?)<\/link>/i) || [])[1] || (b.match(/<link[^>]*href="([^"]*)"/i) || [])[1] || "";
    const url = linkRaw.trim() || base;
    const pub = (b.match(/<(?:pubDate|published|updated)[^>]*>([\s\S]*?)<\/(?:pubDate|published|updated)>/i) || [])[1] || null;
    if (title.length >= 15) items.push({
      title,
      description,
      url,
      published_at: pub
    });
  }
  return items;
}
function parseHtml(html, base) {
  const items = [];
  const seen = new Set();
  const headings = html.match(/<h[2-4][^>]*>[\s\S]*?<\/h[2-4]>/gi) || [];
  for (const h of headings){
    const title = decodeEntities(stripHtml(h));
    if (title.length < 15 || title.length > 250 || seen.has(title.slice(0, 60))) continue;
    seen.add(title.slice(0, 60));
    const idx = html.indexOf(h);
    const context = stripHtml(decodeEntities(html.slice(idx, idx + 2000)));
    const linkMatch = html.slice(idx, idx + 300).match(/href="([^"]+)"/) || h.match(/href="([^"]+)"/);
    const url = linkMatch ? linkMatch[1].trim() : base;
    items.push({
      title,
      description: context.slice(0, 1000),
      url,
      published_at: null
    });
  }
  return items.slice(0, 10);
}
serve(async (req)=>{
  if (req.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
        "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type"
      }
    });
  }
  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const supabase = createClient(supabaseUrl, supabaseServiceKey);
  const url = new URL(req.url);
  let dryRun = false;
  let autoNotify = true;
  if (req.method === "POST") {
    try {
      const b = await req.json();
      dryRun = b.dry_run === true;
      autoNotify = b.auto_notify !== false;
    } catch  {}
  } else {
    dryRun = url.searchParams.get("dry_run") === "true";
    autoNotify = url.searchParams.get("auto_notify") !== "false";
  }
  const startTime = Date.now();
  let sources = [];
  if (supabaseUrl && supabaseServiceKey) {
    try {
      const { data } = await supabase.from("tender_sources").select("id, name, region, url, rss_url, source_type, keywords").eq("status", "active");
      sources = (data || []).map((s)=>({
          id: s.id,
          name: s.name,
          region: s.region,
          url: s.url || "",
          rss_url: s.rss_url || null,
          keywords: Array.isArray(s.keywords) ? s.keywords.filter((k)=>typeof k === "string") : []
        }));
    } catch  {}
  }
  const allTenders = [];
  const breakdown = [];
  // Sequential processing to stay within edge function memory budget
  for (const src of sources){
    const fetchTarget = src.rss_url || src.url;
    if (!fetchTarget) {
      breakdown.push({
        source: src.name,
        count: 0,
        status: "no_url",
        method: "skip"
      });
      continue;
    }
    const body = await fetchText(fetchTarget, 6000);
    if (!body) {
      breakdown.push({
        source: src.name,
        count: 0,
        status: "fetch_failed",
        method: src.rss_url ? "rss" : "html"
      });
      continue;
    }
    const items = src.rss_url ? parseRss(body, src.url) : parseHtml(body, src.url);
    let count = 0;
    for (const it of items){
      const combined = `${it.title} ${it.description}`;
      const score = scoreRelevance(combined, src.keywords);
      if (score < 1) continue;
      const tags = [
        ...new Set([
          ...src.keywords,
          ...KHEPRA_KEYWORDS
        ].filter((kw)=>combined.toLowerCase().includes(kw.toLowerCase())))
      ];
      allTenders.push({
        title: it.title.slice(0, 250),
        description: it.description.slice(0, 1000),
        source: src.name,
        region: src.region,
        url: it.url,
        published_at: it.published_at,
        deadline: extractDeadline(combined),
        relevance_score: score,
        relevance_class: classify(score),
        expertise_tags: tags.slice(0, 8),
        country: detectCountry(combined, src.region),
        estimated_budget_fcfa: extractBudget(combined),
        tender_type: determineType(src.name, combined)
      });
      count++;
    }
    breakdown.push({
      source: src.name,
      count,
      status: "ok",
      method: src.rss_url ? "rss" : "html"
    });
  }
  allTenders.sort((a, b)=>b.relevance_score - a.relevance_score);
  const highRelevance = allTenders.filter((t)=>t.relevance_class === "high");
  let insertedAlerts = 0;
  let insertedAOAMI = 0;
  if (!dryRun && supabaseUrl && supabaseServiceKey) {
    for (const src of sources){
      const count = allTenders.filter((t)=>t.source === src.name).length;
      try {
        await supabase.from("tender_sources").update({
          last_scan: new Date().toISOString(),
          active_tenders: count
        }).eq("id", src.id);
      } catch  {}
    }
    for (const t of allTenders.slice(0, 60)){
      try {
        await supabase.from("tender_alerts").upsert({
          title: t.title,
          description: t.description,
          source_name: t.source,
          region: t.region,
          source_url: t.url,
          published_at: t.published_at,
          deadline: t.deadline,
          relevance_score: t.relevance_score,
          relevance_class: t.relevance_class,
          expertise_tags: t.expertise_tags,
          tender_type: t.tender_type,
          country: t.country,
          estimated_budget_fcfa: t.estimated_budget_fcfa,
          notified: false
        }, {
          onConflict: "title,source_name"
        });
        insertedAlerts++;
      } catch  {}
    }
    for (const t of allTenders.slice(0, 40)){
      try {
        await supabase.from("ao_ami").upsert({
          source: t.source,
          titre: t.title,
          pays: t.country || t.region,
          url: t.url,
          deadline: t.deadline ? new Date(t.deadline).toISOString() : null,
          montant_usd: t.estimated_budget_fcfa ? Math.round(t.estimated_budget_fcfa / 600) : null,
          type: t.tender_type,
          secteurs: t.expertise_tags,
          notified: false,
          crawled_at: new Date().toISOString()
        }, {
          onConflict: "titre,source"
        });
        insertedAOAMI++;
      } catch  {}
    }
  }
  let notifyResult = null;
  if (!dryRun && autoNotify && highRelevance.length > 0) {
    try {
      const r = await fetch(`${supabaseUrl}/functions/v1/kos-tender-email-notify`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${supabaseServiceKey}`
        },
        body: JSON.stringify({
          min_relevance: "high",
          limit: 20
        })
      });
      notifyResult = await r.json();
    } catch (e) {
      notifyResult = {
        sent: false,
        error: e.message
      };
    }
  }
  const duration = ((Date.now() - startTime) / 1000).toFixed(1);
  return new Response(JSON.stringify({
    scanned_at: new Date().toISOString(),
    duration_seconds: parseFloat(duration),
    sources_scanned: sources.length,
    total_found: allTenders.length,
    high_relevance: highRelevance.length,
    inserted_alerts: dryRun ? 0 : insertedAlerts,
    inserted_ao_ami: dryRun ? 0 : insertedAOAMI,
    auto_notify: notifyResult,
    source_breakdown: breakdown,
    top_tenders: allTenders.slice(0, 10).map((t)=>({
        title: t.title.slice(0, 120),
        source: t.source,
        type: t.tender_type,
        relevance: t.relevance_class,
        score: t.relevance_score
      }))
  }, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*"
    }
  });
});
