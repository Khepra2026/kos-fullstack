import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const TIMEOUT_MS = 1500;
const MAX_ERRORS = 3;
async function logRouting(supabase, functionName, providerUsed, latencyMs, status, isFailover, errorMessage) {
  try {
    await supabase.from('kos_routing_log').insert({
      function_name: functionName,
      provider_used: providerUsed,
      latency_ms: Math.round(latencyMs),
      status,
      is_failover: isFailover,
      error_message: errorMessage ?? null
    });
  } catch  {
  // log non bloquant
  }
}
function isInternalHostname(url) {
  if (!url) return true;
  return url.includes('n8n:5678') || url.includes('vllm:8000') || url.includes('localhost') || url.includes('127.0.0.1') || url.includes('host.docker.internal');
}
async function callEdgeFunction(supabase, route, payload, start) {
  const edgeName = route.edge_function_name || route.function_name;
  const { data, error } = await supabase.functions.invoke(edgeName, {
    body: payload
  });
  const latency = performance.now() - start;
  await logRouting(supabase, route.function_name, 'edge_function', latency, error ? 'error' : 'success', true, error?.message);
  if (error) {
    return new Response(JSON.stringify({
      error: error.message,
      provider_used: 'edge_function'
    }), {
      status: 502,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/json',
        'X-Routing-Latency': Math.round(latency).toString(),
        'X-Routing-Provider': 'edge_function',
        'X-Routing-Failover': 'true'
      }
    });
  }
  return new Response(JSON.stringify({
    data
  }), {
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
      'X-Routing-Latency': Math.round(latency).toString(),
      'X-Routing-Provider': 'edge_function',
      'X-Routing-Primary': route.primary_provider,
      'X-Routing-Failover': 'true'
    }
  });
}
serve(async (req)=>{
  const start = performance.now();
  if (req.method === 'OPTIONS') {
    return new Response('ok', {
      headers: corsHeaders
    });
  }
  let functionName = '';
  let payload = {};
  try {
    const body = await req.json();
    functionName = body.function_name;
    payload = body.payload ?? {};
  } catch  {
    return new Response(JSON.stringify({
      error: 'Invalid JSON body. Expected { function_name, payload }'
    }), {
      status: 400,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/json'
      }
    });
  }
  if (!functionName) {
    return new Response(JSON.stringify({
      error: 'Missing required field: function_name'
    }), {
      status: 400,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/json'
      }
    });
  }
  const supabase = createClient(Deno.env.get('SUPABASE_URL'), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'));
  const { data: route, error: routeError } = await supabase.from('v_kos_active_routing').select('*').eq('function_name', functionName).single();
  if (routeError || !route) {
    const latency = performance.now() - start;
    await logRouting(supabase, functionName, 'not_found', latency, 'error', false, 'Function not found in routing table');
    return new Response(JSON.stringify({
      error: `Function '${functionName}' not found in routing table`,
      provider_used: 'not_found',
      latency_ms: Math.round(latency)
    }), {
      status: 404,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/json'
      }
    });
  }
  const maxErrors = route.max_errors_before_fallback ?? MAX_ERRORS;
  const currentProvider = route.current_provider ?? route.primary_provider ?? 'edge_function';
  if (currentProvider !== 'n8n' || isInternalHostname(route.n8n_webhook_url)) {
    return await callEdgeFunction(supabase, route, payload, start);
  }
  if ((route.error_count ?? 0) >= maxErrors) {
    const latency = performance.now() - start;
    await logRouting(supabase, functionName, 'circuit_open', latency, 'error', false, `Circuit open: ${route.error_count}/${maxErrors} errors`);
    return await callEdgeFunction(supabase, route, payload, start);
  }
  try {
    const res = await fetch(route.n8n_webhook_url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const latency = performance.now() - start;
    await supabase.from('kos_function_routing').update({
      error_count: 0,
      last_routed_at: new Date().toISOString()
    }).eq('function_name', functionName);
    await logRouting(supabase, functionName, 'n8n', latency, 'success', false);
    return new Response(JSON.stringify({
      data
    }), {
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/json',
        'X-Routing-Latency': Math.round(latency).toString(),
        'X-Routing-Provider': 'n8n',
        'X-Routing-Primary': route.primary_provider,
        'X-Routing-Failover': 'false'
      }
    });
  } catch (e) {
    const errMsg = e instanceof Error ? e.message : String(e);
    console.error(`[KOS Routing] Primary n8n FAILED for ${functionName}:`, errMsg.slice(0, 200));
    await supabase.from('kos_function_routing').update({
      error_count: (route.error_count ?? 0) + 1,
      last_error_at: new Date().toISOString()
    }).eq('function_name', functionName);
    return await callEdgeFunction(supabase, route, payload, start);
  }
});
