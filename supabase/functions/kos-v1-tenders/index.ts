import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-dry-run",
  "Content-Type": "application/json"
};
serve(async (req)=>{
  if (req.method === "OPTIONS") return new Response(null, {
    status: 204,
    headers: CORS
  });
  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const supabase = createClient(supabaseUrl, serviceKey);
  const url = new URL(req.url);
  const correlationId = crypto.randomUUID();
  /* ── Query params ─────────────────────────────────────────── */ const limit = Math.min(parseInt(url.searchParams.get("limit") ?? "20"), 100);
  const offset = parseInt(url.searchParams.get("offset") ?? "0");
  const relevance = url.searchParams.get("relevance") ?? ""; // high|medium|low
  const region = url.searchParams.get("region") ?? "";
  const country = url.searchParams.get("country") ?? "";
  const type = url.searchParams.get("type") ?? ""; // AO|AMI|Consultant
  const dryRun = req.headers.get("x-dry-run") === "true" || url.searchParams.get("dry_run") === "true";
  const source = url.searchParams.get("source") ?? "tender_alerts"; // tender_alerts | ao_ami | both
  const startTime = Date.now();
  const executionLog = {
    correlation_id: correlationId,
    dry_run: dryRun,
    source_table: source,
    filters: {
      limit,
      offset,
      relevance: relevance || null,
      region: region || null,
      country: country || null,
      type: type || null
    },
    started_at: new Date().toISOString()
  };
  try {
    /* ── Fetch from tender_alerts ─────────────────────────────── */ let items = [];
    let total = 0;
    if (source === "ao_ami" || source === "both") {
      let q = supabase.from("ao_ami").select("*", {
        count: "exact"
      }).order("crawled_at", {
        ascending: false
      });
      if (region) q = q.ilike("pays", `%${region}%`);
      if (country) q = q.ilike("pays", `%${country}%`);
      if (type) q = q.ilike("type", `%${type}%`);
      if (!dryRun) q = q.range(offset, offset + limit - 1);
      const { data, count, error } = await q;
      if (error) throw new Error(`ao_ami query: ${error.message}`);
      total += count ?? 0;
      items = [
        ...items,
        ...(data ?? []).map((r)=>({
            id: r.id,
            title: r.titre,
            source: r.source,
            type: r.type ?? "AO/AMI",
            country: r.pays,
            region: r.pays,
            deadline: r.deadline,
            url: r.url,
            budget_fcfa: r.montant_usd ? Math.round(r.montant_usd * 600) : null,
            budget_usd: r.montant_usd,
            relevance_class: null,
            relevance_score: null,
            expertise_tags: r.secteurs ?? [],
            crawled_at: r.crawled_at,
            table: "ao_ami"
          }))
      ];
    }
    if (source === "tender_alerts" || source === "both") {
      let q = supabase.from("tender_alerts").select("*", {
        count: "exact"
      }).order("created_at", {
        ascending: false
      });
      if (relevance) q = q.eq("relevance_class", relevance);
      if (region) q = q.ilike("region", `%${region}%`);
      if (country) q = q.ilike("country", `%${country}%`);
      if (type) q = q.ilike("tender_type", `%${type}%`);
      if (!dryRun) q = q.range(offset, offset + limit - 1);
      const { data, count, error } = await q;
      if (error) throw new Error(`tender_alerts query: ${error.message}`);
      total += count ?? 0;
      items = [
        ...items,
        ...(data ?? []).map((r)=>({
            id: r.id,
            title: r.title,
            source: r.source_name,
            type: r.tender_type ?? "AO",
            country: r.country,
            region: r.region,
            deadline: r.deadline,
            url: r.source_url,
            description: r.description?.slice(0, 500),
            budget_fcfa: r.estimated_budget_fcfa,
            budget_usd: r.estimated_budget_fcfa ? Math.round(r.estimated_budget_fcfa / 600) : null,
            relevance_class: r.relevance_class,
            relevance_score: r.relevance_score,
            expertise_tags: r.expertise_tags ?? [],
            notified: r.notified,
            published_at: r.published_at,
            created_at: r.created_at,
            table: "tender_alerts"
          }))
      ];
    }
    const duration = ((Date.now() - startTime) / 1000).toFixed(2);
    executionLog.duration_seconds = parseFloat(duration);
    executionLog.total_records = total;
    executionLog.items_returned = dryRun ? 0 : items.length;
    executionLog.status = "success";
    executionLog.finished_at = new Date().toISOString();
    /* ── Response ─────────────────────────────────────────────── */ return new Response(JSON.stringify({
      meta: {
        correlation_id: correlationId,
        dry_run: dryRun,
        source_table: source,
        total,
        limit: dryRun ? 0 : limit,
        offset,
        returned: dryRun ? 0 : items.length,
        duration_seconds: parseFloat(duration),
        filters_applied: {
          relevance: relevance || null,
          region: region || null,
          country: country || null,
          type: type || null
        },
        api_version: "v1",
        generated_at: new Date().toISOString()
      },
      data: dryRun ? [] : items,
      log: dryRun ? executionLog : undefined
    }), {
      headers: CORS
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    executionLog.status = "error";
    executionLog.error = msg;
    executionLog.duration_seconds = parseFloat(((Date.now() - startTime) / 1000).toFixed(2));
    return new Response(JSON.stringify({
      meta: {
        correlation_id: correlationId,
        dry_run: dryRun,
        status: "error"
      },
      error: msg,
      log: executionLog
    }), {
      status: 500,
      headers: CORS
    });
  }
});
