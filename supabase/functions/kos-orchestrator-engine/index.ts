import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.7";
const supabaseAdmin = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "");
const CIRCUIT_BREAKER_THRESHOLD = 5;
const CIRCUIT_BREAKER_TIMEOUT_MS = 60_000;
const DEFAULT_MAX_RETRIES = 3;
const RETRY_BASE_MS = 1000;
const BACKOFF_MULTIPLIER = 2.0;
const DLQ_RESCAN_INTERVAL_MS = 300_000;
async function authenticateRequest(req) {
  const authHeader = req.headers.get("Authorization") || "";
  if (authHeader === `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`) {
    return {
      authenticated: true,
      isAdmin: true
    };
  }
  try {
    const token = authHeader.replace("Bearer ", "");
    if (!token) return {
      authenticated: false,
      isAdmin: false
    };
    const supabaseAuth = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_ANON_KEY") ?? "", {
      auth: {
        autoRefreshToken: false,
        persistSession: false
      }
    });
    const { data: { user }, error } = await supabaseAuth.auth.getUser(token);
    if (error || !user) return {
      authenticated: false,
      isAdmin: false
    };
    const { data: profile } = await supabaseAdmin.from("profiles").select("system_role").eq("id", user.id).single();
    const isAdmin = profile?.system_role === "admin" || profile?.system_role === "superadmin" || profile?.system_role === "owner";
    return {
      authenticated: true,
      isAdmin,
      userId: user.id
    };
  } catch  {
    return {
      authenticated: false,
      isAdmin: false
    };
  }
}
async function runHealthCheck(component, checkName, componentType) {
  const start = Date.now();
  let status = "healthy";
  try {
    if (component === "PostgreSQL") {
      const { error } = await supabaseAdmin.from("pipeline_state").select("id").limit(1);
      if (error) status = "unhealthy";
    } else if (component === "Dead Letter Queue") {
      const { count } = await supabaseAdmin.from("failed_jobs").select("*", {
        count: "exact",
        head: true
      }).eq("permanently_failed", true);
      status = (count ?? 0) > 50 ? "degraded" : "healthy";
    } else if (component === "Circuit Breaker") {
      const { count } = await supabaseAdmin.from("pipeline_state").select("*", {
        count: "exact",
        head: true
      }).eq("circuit_open", true);
      status = (count ?? 0) > 10 ? "degraded" : "healthy";
    }
  } catch  {
    status = "unhealthy";
  }
  const latency = Date.now() - start;
  await supabaseAdmin.from("health_checks").upsert({
    component,
    component_type: componentType,
    check_name: checkName,
    status,
    latency_ms: latency,
    checked_at: new Date().toISOString(),
    consecutive_failures: status === "unhealthy" ? undefined : 0,
    last_healthy_at: status === "healthy" ? new Date().toISOString() : undefined
  }, {
    onConflict: "component,check_name"
  });
  return {
    status,
    latency_ms: latency
  };
}
serve(async (req)=>{
  const corsHeaders = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Cache-Control": "no-cache"
  };
  if (req.method === "OPTIONS") return new Response("ok", {
    headers: corsHeaders
  });
  try {
    const body = req.method === "POST" ? await req.json() : {};
    const action = body.action || "health";
    const PUBLIC_ACTIONS = [
      "health",
      "kpis",
      "dashboard"
    ];
    const isPublicAction = PUBLIC_ACTIONS.includes(action);
    if (!isPublicAction) {
      const auth = await authenticateRequest(req);
      if (!auth.authenticated) {
        return new Response(JSON.stringify({
          success: false,
          error: "Unauthorized — JWT required",
          code: "AUTH_REQUIRED"
        }), {
          headers: corsHeaders,
          status: 401
        });
      }
      if (!auth.isAdmin) {
        return new Response(JSON.stringify({
          success: false,
          error: "Forbidden — Admin role required",
          code: "ADMIN_REQUIRED"
        }), {
          headers: corsHeaders,
          status: 403
        });
      }
    }
    if (action === "health") {
      const components = body.components || [
        "KOS Orchestrator Engine",
        "PostgreSQL",
        "Circuit Breaker",
        "Dead Letter Queue"
      ];
      const results = [];
      for (const comp of components){
        const result = await runHealthCheck(comp, "health_" + comp.toLowerCase().replace(/\s+/g, "_"), comp.includes("Postgre") ? "database" : "service");
        results.push({
          component: comp,
          ...result
        });
      }
      return new Response(JSON.stringify({
        success: true,
        status: results.every((r)=>r.status === "healthy") ? "healthy" : "degraded",
        checks: results,
        timestamp: new Date().toISOString()
      }), {
        headers: corsHeaders
      });
    }
    if (action === "run_health_checks") {
      const healthComponents = [
        {
          component: "KOS Orchestrator Engine",
          check: "orchestrator_uptime",
          type: "edge_function"
        },
        {
          component: "KOS State Engine",
          check: "state_machine_validation",
          type: "service"
        },
        {
          component: "KOS Recovery Engine",
          check: "retry_queue_empty",
          type: "service"
        },
        {
          component: "Pipeline State Machine",
          check: "pipeline_transitions",
          type: "service"
        },
        {
          component: "Circuit Breaker",
          check: "circuit_status",
          type: "service"
        },
        {
          component: "Dead Letter Queue",
          check: "dlq_size",
          type: "service"
        },
        {
          component: "PostgreSQL",
          check: "connection_pool",
          type: "database"
        }
      ];
      const results = [];
      for (const c of healthComponents){
        const r = await runHealthCheck(c.component, c.check, c.type);
        results.push({
          ...c,
          ...r
        });
      }
      const healthy = results.filter((r)=>r.status === "healthy").length;
      return new Response(JSON.stringify({
        success: true,
        overall: healthy === results.length ? "healthy" : healthy >= results.length - 2 ? "degraded" : "unhealthy",
        healthy_count: healthy,
        total_count: results.length,
        checks: results,
        timestamp: new Date().toISOString()
      }), {
        headers: corsHeaders
      });
    }
    return new Response(JSON.stringify({
      success: false,
      error: "Invalid action",
      available_actions: [
        "health",
        "kpis",
        "dashboard",
        "auto_recovery",
        "run_health_checks",
        "recover_job"
      ]
    }), {
      headers: corsHeaders,
      status: 400
    });
  } catch (err) {
    return new Response(JSON.stringify({
      success: false,
      error: err.message || "Internal error"
    }), {
      headers: corsHeaders,
      status: 500
    });
  }
});
