import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
const SUPABASE_URL = Deno.env.get('SUPABASE_URL');
const SUPABASE_SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const CANONICAL_DOMAIN = 'https://khepraexperts.com';
const STATIC_URLS = [
  {
    loc: '/',
    priority: '1.0',
    changefreq: 'daily'
  },
  {
    loc: '/services',
    priority: '0.9',
    changefreq: 'weekly'
  },
  {
    loc: '/about',
    priority: '0.9',
    changefreq: 'monthly'
  },
  {
    loc: '/blog',
    priority: '0.9',
    changefreq: 'daily'
  },
  {
    loc: '/pricing',
    priority: '0.8',
    changefreq: 'weekly'
  },
  {
    loc: '/contact',
    priority: '0.8',
    changefreq: 'monthly'
  },
  {
    loc: '/tools',
    priority: '0.8',
    changefreq: 'weekly'
  },
  {
    loc: '/resources',
    priority: '0.8',
    changefreq: 'weekly'
  },
  {
    loc: '/expertise',
    priority: '0.8',
    changefreq: 'monthly'
  },
  {
    loc: '/industries',
    priority: '0.7',
    changefreq: 'monthly'
  },
  {
    loc: '/case-studies',
    priority: '0.7',
    changefreq: 'monthly'
  },
  {
    loc: '/kos-access',
    priority: '0.9',
    changefreq: 'weekly'
  },
  {
    loc: '/kos-landing',
    priority: '0.8',
    changefreq: 'weekly'
  },
  {
    loc: '/kos-regtech',
    priority: '0.8',
    changefreq: 'weekly'
  },
  {
    loc: '/alexandria',
    priority: '0.8',
    changefreq: 'weekly'
  },
  {
    loc: '/observatoire-reglementaire-africain',
    priority: '0.7',
    changefreq: 'daily'
  },
  {
    loc: '/bceao',
    priority: '0.7',
    changefreq: 'weekly'
  },
  {
    loc: '/cobac',
    priority: '0.7',
    changefreq: 'weekly'
  },
  {
    loc: '/ohada',
    priority: '0.7',
    changefreq: 'weekly'
  },
  {
    loc: '/gafi',
    priority: '0.7',
    changefreq: 'monthly'
  },
  {
    loc: '/sfd-conformite',
    priority: '0.7',
    changefreq: 'weekly'
  },
  {
    loc: '/compliance-score',
    priority: '0.7',
    changefreq: 'weekly'
  },
  {
    loc: '/legal',
    priority: '0.5',
    changefreq: 'yearly'
  },
  {
    loc: '/privacy',
    priority: '0.5',
    changefreq: 'yearly'
  },
  {
    loc: '/cookies',
    priority: '0.5',
    changefreq: 'yearly'
  },
  {
    loc: '/cgu',
    priority: '0.5',
    changefreq: 'yearly'
  }
];
function escapeXml(str) {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}
function toISODate(date) {
  try {
    if (!date) return new Date().toISOString().split('T')[0];
    return new Date(date).toISOString().split('T')[0];
  } catch  {
    return new Date().toISOString().split('T')[0];
  }
}
Deno.serve(async (req)=>{
  // Allow CORS + preflight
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
    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, {
      auth: {
        persistSession: false
      }
    });
    const today = new Date().toISOString().split('T')[0];
    // Query dynamic pages from kos_public_pages if available
    let dynamicUrls = [];
    const { data: publicPages, error: pagesError } = await supabase.from('kos_public_pages').select('slug, updated_at, priority, changefreq').eq('indexed', true).order('updated_at', {
      ascending: false
    }).limit(500);
    if (!pagesError && publicPages && publicPages.length > 0) {
      dynamicUrls = publicPages.map((p)=>({
          loc: `/${p.slug}`.replace('//', '/'),
          lastmod: toISODate(p.updated_at),
          priority: String(p.priority ?? '0.6'),
          changefreq: p.changefreq ?? 'monthly'
        }));
    }
    // Query blog articles from kb_pages or knowledge_base
    const { data: blogPages, error: blogError } = await supabase.from('kb_pages').select('slug, updated_at').eq('published', true).order('updated_at', {
      ascending: false
    }).limit(200);
    if (!blogError && blogPages && blogPages.length > 0) {
      blogPages.forEach((p)=>{
        dynamicUrls.push({
          loc: `/blog/${p.slug}`,
          lastmod: toISODate(p.updated_at),
          priority: '0.7',
          changefreq: 'monthly'
        });
      });
    }
    // Deduplicate: static + dynamic (dynamic overrides static for same slug)
    const urlMap = new Map();
    STATIC_URLS.forEach((u)=>{
      urlMap.set(u.loc, {
        ...u,
        lastmod: today
      });
    });
    dynamicUrls.forEach((u)=>{
      urlMap.set(u.loc, u);
    });
    const allUrls = Array.from(urlMap.values());
    // Build XML
    const urlsXml = allUrls.map((u)=>`  <url>
    <loc>${escapeXml(CANONICAL_DOMAIN + u.loc)}</loc>
    <lastmod>${u.lastmod}</lastmod>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>
  </url>`).join('\n');
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
        xsi:schemaLocation="http://www.sitemaps.org/schemas/sitemap/0.9
        http://www.sitemaps.org/schemas/sitemap/0.9/sitemap.xsd">
${urlsXml}
</urlset>`;
    // Optionally upsert to kos_public_sitemap table for cache
    try {
      await supabase.from('kos_public_sitemap').upsert({
        id: 'main',
        xml_content: xml,
        generated_at: new Date().toISOString(),
        url_count: allUrls.length
      }, {
        onConflict: 'id'
      });
    } catch  {
    // Non-fatal: table may not exist yet
    }
    return new Response(xml, {
      status: 200,
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
        'Access-Control-Allow-Origin': '*',
        'X-Generated-At': new Date().toISOString(),
        'X-URL-Count': String(allUrls.length)
      }
    });
  } catch (err) {
    console.error('[seo-sitemap] Error:', err);
    return new Response(JSON.stringify({
      error: 'Sitemap generation failed',
      detail: String(err)
    }), {
      status: 500,
      headers: {
        'Content-Type': 'application/json'
      }
    });
  }
});
