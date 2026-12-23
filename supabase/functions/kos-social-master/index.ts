import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': '*'
};
serve(async (req)=>{
  if (req.method === 'OPTIONS') return new Response('ok', {
    headers: cors
  });
  const body = await req.json().catch(()=>({}));
  // Ici branche Ayrshare API si AYRSHARE_KEY est set
  return new Response(JSON.stringify({
    status: 'LIVE',
    service: 'social-master',
    prod: true,
    received: body
  }), {
    headers: {
      ...cors,
      'Content-Type': 'application/json'
    }
  });
});
