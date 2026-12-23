import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.3";
const PRIMARY_URL = "https://kos.khepraexperts.com/api/v1/sources";
const BACKUP_URL = "https://api.khepraexperts.com/api/v1/sources";
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type"
};
function pick(obj, keys) {
  if (!obj || typeof obj !== "object") return "";
  const o = obj;
  for (const k of keys){
    const v = o[k];
    if (typeof v === "string" && v.trim() !== "") return v.trim();
    if (typeof v === "number") return String(v);
  }
  return "";
}
function extractSources(payload) {
  if (Array.isArray(payload)) return payload;
  const o = payload;
  if (!o) return [];
  for (const key of [
    "sources",
    "data",
    "items",
    "results"
  ]){
    if (Array.isArray(o[key])) return o[key];
  }
  if (o.data && typeof o.data === "object") {
    const d = o.data;
    if (Array.isArray(d.sources)) return d.sources;
    if (Array.isArray(d.items)) return d.items;
  }
  return [];
}
async function sha256(text) {
  const data = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest)).map((b)=>b.toString(16).padStart(2, "0")).join("");
}
Deno.serve(async (req)=>{
  if (req.method === "OPTIONS") return new Response("ok", {
    headers: corsHeaders
  });
  const supabase = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "");
  // 1) Fetch primary → backup si down
  let res = await fetch(PRIMARY_URL, {
    headers: {
      Accept: "application/json"
    }
  });
  let sourceUrl = PRIMARY_URL;
  if (!res.ok) {
    const backup = await fetch(BACKUP_URL, {
      headers: {
        Accept: "application/json"
      }
    });
    if (backup.ok) {
      res = backup;
      sourceUrl = BACKUP_URL;
    }
  }
  if (!res.ok) {
    return new Response(JSON.stringify({
      status: "error",
      http: res.status,
      message: "sources unreachable (primary + backup)"
    }), {
      status: 502,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json"
      }
    });
  }
  const rawText = await res.text();
  let payload = {};
  try {
    payload = JSON.parse(rawText);
  } catch  {
  /* corps non-JSON ignoré */ }
  const sources = extractSources(payload);
  const inserted = [];
  const skipped = [];
  for (const src of sources){
    const name = pick(src, [
      "name",
      "source_name",
      "title",
      "label",
      "regulator",
      "slug"
    ]);
    const url = pick(src, [
      "url",
      "official_url",
      "link",
      "href",
      "endpoint"
    ]);
    let hash = pick(src, [
      "hash",
      "document_hash",
      "sha256",
      "sha",
      "checksum"
    ]);
    if (!name) {
      skipped.push("(missing name)");
      continue;
    }
    if (!hash) hash = await sha256(`${name}|${url}`);
    // Upsert par document_hash (pas de contrainte unique → select then insert)
    const { data: existing } = await supabase.from("kos_source_registry").select("id").eq("document_hash", hash).limit(1);
    if (existing && existing.length > 0) {
      skipped.push(`${name} (déjà présent)`);
      continue;
    }
    const { error } = await supabase.from("kos_source_registry").insert({
      source_name: name,
      official_url: url || "https://kos.khepraexperts.com",
      document_hash: hash,
      parsing_status: "PENDING"
    });
    if (error) skipped.push(`${name}: ${error.message}`);
    else inserted.push(name);
  }
  return new Response(JSON.stringify({
    status: "ok",
    source_url: sourceUrl,
    sources_found: sources.length,
    inserted: inserted.length,
    inserted_names: inserted,
    skipped,
    raw_preview: rawText.slice(0, 1500)
  }), {
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json"
    }
  });
});
