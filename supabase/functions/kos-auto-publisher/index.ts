import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type'
};
async function refreshYouTubeToken(supabase) {
  const client_id = Deno.env.get('YOUTUBE_CLIENT_ID');
  const client_secret = Deno.env.get('YOUTUBE_CLIENT_SECRET');
  const { data } = await supabase.from('social_platform_tokens').select('*').eq('platform', 'youtube').eq('status', 'active').single();
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: new URLSearchParams({
      client_id,
      client_secret,
      refresh_token: data.refresh_token,
      grant_type: 'refresh_token'
    })
  });
  const json = await res.json();
  if (!json.access_token) throw new Error('YT refresh failed: ' + JSON.stringify(json));
  await supabase.from('social_platform_tokens').update({
    access_token: json.access_token,
    expires_at: new Date(Date.now() + json.expires_in * 1000).toISOString(),
    updated_at: new Date().toISOString()
  }).eq('platform', 'youtube');
  await supabase.from('yt_tokens').update({
    access_token: json.access_token,
    updated_at: new Date().toISOString(),
    error_count: 0
  }).eq('id', '0677bf96-c7f1-49f5-b4a1-d70faca00c32');
  await supabase.from('audit_logs').insert({
    action: 'oauth.youtube.refreshed',
    details: json
  });
  return json.access_token;
}
async function refreshLinkedInToken(supabase) {
  const client_id = Deno.env.get('LINKEDIN_CLIENT_ID');
  const client_secret = Deno.env.get('LINKEDIN_CLIENT_SECRET');
  const { data } = await supabase.from('social_platform_tokens').select('*').eq('platform', 'linkedin').eq('status', 'active').single();
  const res = await fetch('https://www.linkedin.com/oauth/v2/accessToken', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: data.refresh_token,
      client_id,
      client_secret
    })
  });
  const json = await res.json();
  if (!json.access_token) throw new Error('LI refresh failed: ' + JSON.stringify(json));
  await supabase.from('social_platform_tokens').update({
    access_token: json.access_token,
    refresh_token: json.refresh_token || data.refresh_token,
    expires_at: new Date(Date.now() + json.expires_in * 1000).toISOString()
  }).eq('platform', 'linkedin');
  return json.access_token;
}
async function getAccessToken(supabase, platform, force = false) {
  const { data } = await supabase.from('social_platform_tokens').select('*').eq('platform', platform).eq('status', 'active').single();
  const exp = new Date(data.expires_at).getTime();
  if (force || Date.now() > exp - 10 * 60 * 1000) {
    return platform === 'youtube' ? await refreshYouTubeToken(supabase) : await refreshLinkedInToken(supabase);
  }
  return data.access_token;
}
function validateBigFour(content) {
  const errors = [];
  const forbidden = [
    'garanti',
    '100% financé',
    'rendement assuré',
    'sans risque',
    'devenez riche'
  ];
  if (content.length < 150 || content.length > 2000) errors.push(`QC1 Longueur ${content.length}`);
  if ((content.match(/#/g) || []).length < 3) errors.push('QC1 Min 3 hashtags');
  if (!content.includes('khepraexperts.com') && !content.includes('http')) errors.push('QC3 Lien manquant');
  const lower = content.toLowerCase();
  forbidden.forEach((w)=>{
    if (lower.includes(w)) errors.push(`QC2 Interdit: ${w}`);
  });
  const firstLine = content.split('\n')[0] || '';
  if (firstLine.split(' ').length > 15) errors.push('QC3 Hook >15 mots');
  if (!content.includes('?') && !lower.includes('comment') && !lower.includes('découvre')) errors.push('QC4 Pas de CTA');
  return {
    passed: errors.length === 0,
    errors
  };
}
const THEMES = [
  {
    theme: 'Financement immobilier diaspora: 3 erreurs qui bloquent ton dossier bancaire',
    country: 'SN',
    score: 92
  },
  {
    theme: 'Titre foncier au Sénégal: procédure 2026 pour sécuriser ton terrain',
    country: 'SN',
    score: 88
  },
  {
    theme: 'Investir à Abidjan depuis la France: rentabilité locative réelle',
    country: 'CI',
    score: 90
  }
];
function generatePost(theme) {
  return `🎯 ${theme}?\n\nChez KHEPRA Experts, on voit les mêmes blocages tous les jours. Voici ce qui fait la différence :\n\n1️⃣ Diagnostic bancaire avant terrain\n2️⃣ Sécurisation juridique\n3️⃣ Plan de financement phasé\n\n👉 Guide + simulateur : https://khepraexperts.com/lead-magnet/${theme.toLowerCase().replace(/[^a-z0-9]+/g, '-').substring(0, 40)}\n\nTon plus gros blocage? Commente, je réponds à tout.\n\n#InvestissementAfrique #ImmobilierDiaspora #KHEPRAExperts #AfriqueFrancophone`;
}
async function publishLinkedInWithRetry(supabase, content) {
  let token = await getAccessToken(supabase, 'linkedin');
  const orgId = Deno.env.get('LINKEDIN_ORGANIZATION_ID') || '111941349';
  const publish = async (tok)=>fetch('https://api.linkedin.com/v2/ugcPosts', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${tok}`,
        'Content-Type': 'application/json',
        'X-Restli-Protocol-Version': '2.0.0'
      },
      body: JSON.stringify({
        author: `urn:li:organization:${orgId}`,
        lifecycleState: 'PUBLISHED',
        specificContent: {
          'com.linkedin.ugc.ShareContent': {
            shareCommentary: {
              text: content
            },
            shareMediaCategory: 'NONE'
          }
        },
        visibility: {
          'com.linkedin.ugc.MemberNetworkVisibility': 'PUBLIC'
        }
      })
    });
  let res = await publish(token);
  if (res.status === 401) {
    token = await getAccessToken(supabase, 'linkedin', true);
    res = await publish(token);
  }
  const json = await res.json();
  if (!res.ok) throw new Error('LI publish failed: ' + JSON.stringify(json));
  return json;
}
serve(async (req)=>{
  if (req.method === 'OPTIONS') return new Response('ok', {
    headers: corsHeaders
  });
  const supabase = createClient(Deno.env.get('SUPABASE_URL'), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'));
  const body = await req.json().catch(()=>({
      action: 'auto'
    }));
  const { data: tokens } = await supabase.from('social_platform_tokens').select('platform,status,expires_at');
  if (body.action === 'status') return new Response(JSON.stringify({
    tokens,
    ok: true
  }), {
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json'
    }
  });
  if (body.action === 'live-test-linkedin') {
    const qc = validateBigFour(body.content);
    if (!qc.passed) return new Response(JSON.stringify({
      error: 'QC FAILED',
      qc
    }), {
      status: 400,
      headers: corsHeaders
    });
    const result = await publishLinkedInWithRetry(supabase, body.content);
    await supabase.from('social_publishing_log').insert({
      platform: 'linkedin',
      content: body.content,
      status: 'published',
      response: result
    });
    return new Response(JSON.stringify({
      success: true,
      qc,
      result
    }), {
      headers: corsHeaders
    });
  }
  const selected = body.forceTheme ? [
    body.forceTheme
  ] : THEMES.sort(()=>0.5 - Math.random()).slice(0, 2);
  const results = [];
  for (const t of selected){
    const themeStr = typeof t === 'string' ? t : t.theme;
    const post = generatePost(themeStr);
    const qc = validateBigFour(post);
    if (!qc.passed) {
      results.push({
        theme: themeStr,
        qc,
        skipped: true
      });
      continue;
    }
    try {
      const pub = await publishLinkedInWithRetry(supabase, post);
      await supabase.from('social_publishing_log').insert({
        platform: 'linkedin',
        content: post,
        status: 'published',
        theme: themeStr,
        response: pub
      });
      results.push({
        theme: themeStr,
        published: true,
        id: pub.id
      });
    } catch (e) {
      results.push({
        theme: themeStr,
        error: e.message
      });
    }
  }
  return new Response(JSON.stringify({
    action: 'auto',
    tokens,
    results
  }), {
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json'
    }
  });
});
