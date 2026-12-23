import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
// KOS Keepalive — ping la stack API consolidée.
// Origine canonique unique : api.khepraexperts.com (fly.dev = NXDOMAIN, interdit).
// Appelé par pg_cron toutes les 10 minutes.
const PRIMARY_URL = "https://kos.khepraexperts.com/api/v1/sources";
const BACKUP_URL = "https://api.khepraexperts.com/api/v1/sources";
const DIAGNOSTIC_URL = "https://kos.khepraexperts.com/api/v1/diagnostic";
function tokenShape(t) {
  if (!t) return "empty";
  const head = t.slice(0, 12);
  const dots = (t.match(/\./g) || []).length;
  return `len=${t.length} head=${head} dots=${dots}`;
}
async function ping(url, source, keyLen) {
  const controller = new AbortController();
  const timer = setTimeout(()=>controller.abort(), 10000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: "application/json"
      }
    });
    const body = await res.text();
    let parsed = {};
    try {
      parsed = JSON.parse(body);
    } catch  {
    // corps non-JSON ignoré
    }
    const status = parsed.status ?? (res.ok ? "ok" : "error");
    return {
      source,
      status: String(status),
      ok: res.ok,
      url_len: url.length,
      key_len: keyLen,
      http: res.status
    };
  } catch (err) {
    return {
      source,
      status: "error",
      ok: false,
      url_len: url.length,
      key_len: keyLen,
      error: err instanceof Error ? err.message : String(err)
    };
  } finally{
    clearTimeout(timer);
  }
}
serve(async ()=>{
  const startedAt = Date.now();
  const anonKeyLen = (Deno.env.get("SUPABASE_ANON_KEY") ?? "").length;
  const logs = [];
  const primary = await ping(PRIMARY_URL, "primary", anonKeyLen);
  logs.push(primary);
  let operational = primary.ok && primary.status !== "error";
  if (!operational) {
    const backup = await ping(BACKUP_URL, "backup", anonKeyLen);
    logs.push(backup);
    operational = backup.ok && backup.status !== "error";
  }
  const diagnostic = await ping(DIAGNOSTIC_URL, "diagnostic", anonKeyLen);
  logs.push(diagnostic);
  let persisted = 0;
  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (supabaseUrl && serviceKey) {
      const client = createClient(supabaseUrl, serviceKey);
      const rows = logs.map((l)=>({
          timestamp: new Date().toISOString(),
          source: l.source,
          status: l.status,
          url_len: l.url_len,
          key_len: l.key_len
        }));
      const { error } = await client.from("api_logs").insert(rows);
      if (!error) persisted = rows.length;
      else console.error("api_logs insert failed:", error.message);
    }
  } catch (err) {
    console.error("api_logs persist failed:", err);
  }
  return new Response(JSON.stringify({
    status: operational ? "operational" : "down",
    duration_ms: Date.now() - startedAt,
    persisted,
    anon_key_len: anonKeyLen,
    logs
  }), {
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*"
    }
  });
});
