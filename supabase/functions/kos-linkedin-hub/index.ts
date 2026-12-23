import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS"
};
function getSupabaseClient() {
  return createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
}
async function saveToken(supabase, name, value) {
  const { data: existing } = await supabase.from("platform_credentials").select("id").eq("platform", "linkedin").eq("credential_name", name).maybeSingle();
  if (existing) {
    await supabase.from("platform_credentials").update({
      credential_value: value,
      updated_at: new Date().toISOString()
    }).eq("id", existing.id);
  } else {
    await supabase.from("platform_credentials").insert({
      platform: "linkedin",
      credential_name: name,
      credential_value: value,
      is_active: true
    });
  }
}
async function getCredentials(supabase) {
  const { data } = await supabase.from("platform_credentials").select("credential_name, credential_value").eq("platform", "linkedin").eq("is_active", true);
  if (!data?.length) return null;
  const creds = {};
  data.forEach((r)=>{
    creds[r.credential_name] = r.credential_value;
  });
  return creds;
}
serve(async (req)=>{
  if (req.method === 'OPTIONS') return new Response('ok', {
    headers: corsHeaders
  });
  const url = new URL(req.url);
  const action = url.pathname.split('/').pop() || "";
  const supabase = getSupabaseClient();
  const clientId = Deno.env.get("LINKEDIN_CLIENT_ID") || "77tem2qxeg8mwi";
  const clientSecret = Deno.env.get("LINKEDIN_CLIENT_SECRET") || "";
  const redirectUri = Deno.env.get("LINKEDIN_REDIRECT_URI") || "https://khepraexperts.com/linkedin-callback";
  const scope = "openid profile email w_member_social";
  // 1. Génère URL auth
  if (action === "auth") {
    const authUrl = "https://www.linkedin.com/oauth/v2/authorization?response_type=code&client_id=" + clientId + "&redirect_uri=" + encodeURIComponent(redirectUri) + "&scope=" + encodeURIComponent(scope) + "&state=kos_" + Date.now();
    return new Response(JSON.stringify({
      authUrl,
      clientId,
      redirectUri
    }), {
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json"
      }
    });
  }
  // 2. Callback - échange code contre token + SAUVE en DB
  if (action === "oauth" || url.searchParams.has("code")) {
    const code = url.searchParams.get("code");
    if (!code) return new Response(JSON.stringify({
      error: "missing code"
    }), {
      status: 400,
      headers: corsHeaders
    });
    const tokenRes = await fetch("https://www.linkedin.com/oauth/v2/accessToken", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code: code,
        redirect_uri: redirectUri,
        client_id: clientId,
        client_secret: clientSecret
      })
    });
    const tokenData = await tokenRes.json();
    if (tokenData.error) {
      return new Response(JSON.stringify({
        error: tokenData.error_description || tokenData.error,
        details: tokenData
      }), {
        status: 400,
        headers: corsHeaders
      });
    }
    // SAUVE en DB platform_credentials
    if (tokenData.access_token) {
      await saveToken(supabase, "access_token", tokenData.access_token);
      if (tokenData.expires_in) {
        const expiresAt = new Date(Date.now() + (tokenData.expires_in - 60) * 1000).toISOString();
        await saveToken(supabase, "expires_at", expiresAt);
      }
      await saveToken(supabase, "client_id", clientId);
      // Récupère profil LinkedIn pour vérifier
      try {
        const profileRes = await fetch("https://api.linkedin.com/v2/me", {
          headers: {
            Authorization: "Bearer " + tokenData.access_token
          }
        });
        const profile = await profileRes.json();
        if (profile.id) await saveToken(supabase, "linkedin_member_id", profile.id);
      } catch (e) {
        console.error("profile fetch failed", e);
      }
    }
    return new Response(JSON.stringify({
      success: true,
      saved: true,
      expires_in: tokenData.expires_in
    }), {
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json"
      }
    });
  }
  // 3. Publish
  if (action === "publish") {
    const body = await req.json().catch(()=>({}));
    const creds = await getCredentials(supabase);
    if (!creds?.access_token) return new Response(JSON.stringify({
      error: "not connected - no access_token"
    }), {
      status: 401,
      headers: corsHeaders
    });
    const memberId = creds.linkedin_member_id;
    if (!memberId) return new Response(JSON.stringify({
      error: "no linkedin_member_id - reconnect"
    }), {
      status: 400,
      headers: corsHeaders
    });
    const postBody = {
      author: "urn:li:person:" + memberId,
      lifecycleState: "PUBLISHED",
      specificContent: {
        "com.linkedin.ugc.ShareContent": {
          shareCommentary: {
            text: body.text || body.content || "Hello from KOS"
          },
          shareMediaCategory: "NONE"
        }
      },
      visibility: {
        "com.linkedin.ugc.MemberNetworkVisibility": "PUBLIC"
      }
    };
    const pubRes = await fetch("https://api.linkedin.com/v2/ugcPosts", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + creds.access_token,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(postBody)
    });
    const pubData = await pubRes.json();
    return new Response(JSON.stringify(pubData), {
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json"
      }
    });
  }
  // 4. Status
  const creds = await getCredentials(supabase);
  return new Response(JSON.stringify({
    status: "ready",
    clientId,
    redirectUri,
    connected: !!creds?.access_token,
    has_member_id: !!creds?.linkedin_member_id,
    endpoints: [
      "/auth",
      "/oauth?code=XXX",
      "/publish"
    ]
  }), {
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json"
    }
  });
});
