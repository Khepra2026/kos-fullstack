import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS"
};
const LINKEDIN_AUTH_URL = "https://www.linkedin.com/oauth/v2/authorization";
const LINKEDIN_TOKEN_URL = "https://www.linkedin.com/oauth/v2/accessToken";
function getRedirectUri() {
  return "https://khepraexperts.com/linkedin-callback";
}
// MODE STABLE - Personne uniquement en attendant approbation Community Management API
const SCOPES = [
  "openid",
  "profile",
  "email",
  "w_member_social"
];
serve(async (req)=>{
  if (req.method === "OPTIONS") return new Response(null, {
    headers: corsHeaders
  });
  const url = new URL(req.url);
  const action = url.searchParams.get("action") || "status";
  const supabase = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
  const clientId = Deno.env.get("LINKEDIN_CLIENT_ID");
  const clientSecret = Deno.env.get("LINKEDIN_CLIENT_SECRET");
  if (action === "authorize") {
    const state = crypto.randomUUID();
    await supabase.from("oauth_states").insert({
      state,
      provider: "linkedin",
      created_at: new Date().toISOString()
    });
    const redirectUri = getRedirectUri();
    const params = new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: redirectUri,
      state,
      scope: SCOPES.join(" ")
    });
    return new Response(JSON.stringify({
      success: true,
      auth_url: `${LINKEDIN_AUTH_URL}?${params.toString()}`,
      state,
      scopes: SCOPES,
      redirect_uri: redirectUri
    }), {
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json"
      }
    });
  }
  if (action === "status") {
    const { data } = await supabase.from("social_api_tokens").select("*").eq("provider", "linkedin").eq("token_name", "metadata").maybeSingle();
    if (!data) return new Response(JSON.stringify({
      expired: false,
      has_refresh: false,
      needs_reauth: true,
      credentials_configured: !!clientId,
      organization_id: "111941349",
      scopes: null,
      provider: "linkedin"
    }), {
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json"
      }
    });
    try {
      const meta = JSON.parse(data.token_value);
      return new Response(JSON.stringify({
        connected: true,
        expired: false,
        has_refresh: !!meta.refresh_token,
        needs_reauth: false,
        credentials_configured: true,
        organization_id: meta.org_id || "111941349",
        scopes: meta.scope,
        expires_at: meta.expires_at,
        provider: "linkedin",
        mode: "PERSON_ONLY_STABLE"
      }), {
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json"
        }
      });
    } catch  {
      return new Response(JSON.stringify({
        connected: true,
        scopes: data.token_value,
        provider: "linkedin"
      }), {
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json"
        }
      });
    }
  }
  if (action === "callback") {
    const code = url.searchParams.get("code");
    if (!code) return new Response(JSON.stringify({
      success: false,
      error: "Missing code"
    }), {
      status: 400,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json"
      }
    });
    const redirectUri = getRedirectUri();
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      client_id: clientId,
      client_secret: clientSecret
    });
    const tokenRes = await fetch(LINKEDIN_TOKEN_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body
    });
    const tokenData = await tokenRes.json();
    if (!tokenRes.ok) return new Response(JSON.stringify({
      success: false,
      error: tokenData
    }), {
      status: 400,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json"
      }
    });
    const expiresAt = new Date(Date.now() + tokenData.expires_in * 1000).toISOString();
    await supabase.from("social_api_tokens").upsert({
      provider: "linkedin",
      token_name: "access_token",
      token_value: tokenData.access_token,
      is_active: true,
      expires_at: expiresAt
    }, {
      onConflict: "provider,token_name"
    });
    await supabase.from("social_api_tokens").upsert({
      provider: "linkedin",
      token_name: "metadata",
      token_value: JSON.stringify({
        scope: tokenData.scope,
        expires_at: expiresAt,
        refresh_token: tokenData.refresh_token,
        org_id: "111941349"
      }),
      is_active: true
    }, {
      onConflict: "provider,token_name"
    });
    if (tokenData.refresh_token) await supabase.from("social_api_tokens").upsert({
      provider: "linkedin",
      token_name: "refresh_token",
      token_value: tokenData.refresh_token,
      is_active: true
    }, {
      onConflict: "provider,token_name"
    });
    return new Response(null, {
      status: 302,
      headers: {
        ...corsHeaders,
        Location: `https://khepraexperts.com/linkedin-connect?success=true&scopes=${encodeURIComponent(tokenData.scope)}`
      }
    });
  }
  return new Response(JSON.stringify({
    success: false,
    error: "Action inconnue",
    action
  }), {
    status: 400,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json"
    }
  });
});
