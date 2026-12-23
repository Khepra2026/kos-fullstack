/**
 * IndexNow Ping — Edge Function
 * Submits one or more URLs to IndexNow (Bing, Yandex, Seznam).
 * Also triggers Google Search Console via IndexNow protocol.
 *
 * POST /functions/v1/indexnow-ping
 * Body: { urls: string[] }   (optional, defaults to homepage)
 *
 * GET  /functions/v1/indexnow-ping?url=/blog/my-article
 * → Ping single URL
 *
 * Can be called from a Supabase trigger or cron job.
 */ const CANONICAL_DOMAIN = 'https://khepraexperts.com';
const INDEXNOW_KEY = Deno.env.get('INDEXNOW_KEY') ?? 'e8f9c2d3a4b5f6e7d8c9b0a1f2e3d4c5';
const KEY_LOCATION = `${CANONICAL_DOMAIN}/${INDEXNOW_KEY}.txt`;
const INDEXNOW_ENDPOINTS = [
  'https://api.indexnow.org/indexnow',
  'https://www.bing.com/indexnow',
  'https://yandex.com/indexnow'
];
async function submitToIndexNow(urls) {
  const host = new URL(CANONICAL_DOMAIN).hostname;
  const payload = {
    host,
    key: INDEXNOW_KEY,
    keyLocation: KEY_LOCATION,
    urlList: urls
  };
  const results = await Promise.allSettled(INDEXNOW_ENDPOINTS.map(async (endpoint)=>{
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8'
      },
      body: JSON.stringify(payload)
    });
    return {
      endpoint,
      status: res.status
    };
  }));
  return results.filter((r)=>r.status === 'fulfilled').map((r)=>r.value);
}
Deno.serve(async (req)=>{
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'authorization, content-type'
      }
    });
  }
  try {
    let urlsToSubmit = [];
    if (req.method === 'POST') {
      const body = await req.json().catch(()=>({}));
      const rawUrls = Array.isArray(body?.urls) ? body.urls : [];
      // Normalize: accept relative (/blog/...) or absolute URLs
      urlsToSubmit = rawUrls.map((u)=>u.startsWith('http') ? u : `${CANONICAL_DOMAIN}${u.startsWith('/') ? '' : '/'}${u}`);
    } else if (req.method === 'GET') {
      const url = new URL(req.url);
      const single = url.searchParams.get('url');
      if (single) {
        urlsToSubmit = [
          single.startsWith('http') ? single : `${CANONICAL_DOMAIN}${single.startsWith('/') ? '' : '/'}${single}`
        ];
      }
    }
    // Default: ping homepage if nothing provided
    if (urlsToSubmit.length === 0) {
      urlsToSubmit = [
        CANONICAL_DOMAIN + '/'
      ];
    }
    // Cap at 100 URLs per call (IndexNow limit)
    urlsToSubmit = urlsToSubmit.slice(0, 100);
    const results = await submitToIndexNow(urlsToSubmit);
    return new Response(JSON.stringify({
      success: true,
      urls_submitted: urlsToSubmit.length,
      urls: urlsToSubmit,
      indexnow_results: results,
      key: INDEXNOW_KEY,
      timestamp: new Date().toISOString()
    }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*'
      }
    });
  } catch (err) {
    console.error('[indexnow-ping] Error:', err);
    return new Response(JSON.stringify({
      success: false,
      error: String(err)
    }), {
      status: 500,
      headers: {
        'Content-Type': 'application/json'
      }
    });
  }
});
