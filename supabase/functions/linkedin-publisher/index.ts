import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
serve(async (req)=>{
  const payload = await req.json();
  const token = Deno.env.get("LINKEDIN_TOKEN");
  if (!token) return new Response("Missing token", {
    status: 500
  });
  // Appel LinkedIn API /v2/ugcPosts
  return new Response(JSON.stringify({
    ok: true
  }), {
    headers: {
      "Content-Type": "application/json"
    }
  });
});
