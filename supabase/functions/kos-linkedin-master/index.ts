import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const CLIENT_ID = Deno.env.get("LINKEDIN_CLIENT_ID") || "776gq4ut86irkl";
const CLIENT_SECRET = Deno.env.get("LINKEDIN_CLIENT_SECRET");
const REDIRECT = "https://pgfwhahiwqvqeahpirjx.supabase.co/functions/v1/kos-linkedin-master/callback";
const ORG_ID = "111941349";
Deno.serve(async (req)=>{
  const url = new URL(req.url);
  const supabase = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
  if (url.pathname.endsWith("/callback")) {
    const code = url.searchParams.get("code");
    const error = url.searchParams.get("error");
    if (error) return new Response(`LinkedIn error: ${error} - ${url.searchParams.get("error_description")}`, {
      status: 400
    });
    if (!code) return new Response("Missing?code=", {
      status: 400
    });
    const form = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT,
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET
    });
    const tokenRes = await fetch("https://www.linkedin.com/oauth/v2/accessToken", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: form.toString()
    });
    const tokenData = await tokenRes.json();
    if (!tokenRes.ok) return new Response(JSON.stringify(tokenData), {
      status: 400
    });
    const expiresAt = new Date(Date.now() + tokenData.expires_in * 1000).toISOString();
    await supabase.from("kos_linkedin_tokens").insert({
      org_id: ORG_ID,
      access_token: tokenData.access_token,
      expires_at: expiresAt
    });
    return new Response(`<h1>KOS OK - Token sauve pour ${ORG_ID}</h1><p>Expire: ${expiresAt}</p><p>Tu peux fermer.</p>`, {
      headers: {
        "Content-Type": "text/html"
      }
    });
  }
  if (url.pathname.endsWith("/post") && req.method === "POST") {
    const { text } = await req.json();
    const { data } = await supabase.from("kos_linkedin_tokens").select("*").order("created_at", {
      ascending: false
    }).limit(1).single();
    if (!data) return new Response("No token", {
      status: 400
    });
    const meRes = await fetch("https://api.linkedin.com/v2/userinfo", {
      headers: {
        Authorization: `Bearer ${data.access_token}`
      }
    });
    const me = await meRes.json();
    const author = `urn:li:person:${me.sub}`;
    const body = {
      author,
      lifecycleState: "PUBLISHED",
      specificContent: {
        "com.linkedin.ugc.ShareContent": {
          shareCommentary: {
            text
          },
          shareMediaCategory: "NONE"
        }
      },
      visibility: {
        "com.linkedin.ugc.MemberNetworkVisibility": "PUBLIC"
      }
    };
    const pub = await fetch("https://api.linkedin.com/v2/ugcPosts", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${data.access_token}`,
        "X-Restli-Protocol-Version": "2.0.0",
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body)
    });
    const pubData = await pub.json();
    return new Response(JSON.stringify(pubData), {
      headers: {
        "Content-Type": "application/json"
      },
      status: pub.status
    });
  }
  return new Response("KOS LinkedIn Master - use /callback?code= or POST /post {text}");
});
