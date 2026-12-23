import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
Deno.serve(async (req)=>{
  const supa = createClient(Deno.env.get('SUPABASE_URL'), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'));
  const { text, french, ewe, kabye, youtubeScript } = await req.json();
  const { data: tokens } = await supa.from('kos_social_tokens').select('*');
  let results = {};
  // LinkedIn (marche)
  const li = tokens?.find((t)=>t.network === 'linkedin');
  if (li && text) {
    try {
      const post = await fetch('https://api.linkedin.com/v2/ugcPosts', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${li.token}`,
          'Content-Type': 'application/json',
          'X-Restli-Protocol-Version': '2.0.0'
        },
        body: JSON.stringify({
          author: `urn:li:person:${li.platform_user_id || 'me'}`,
          lifecycleState: 'PUBLISHED',
          specificContent: {
            'com.linkedin.ugc.ShareContent': {
              shareCommentary: {
                text
              },
              shareMediaCategory: 'NONE'
            }
          },
          visibility: {
            'com.linkedin.ugc.MemberNetworkVisibility': 'PUBLIC'
          }
        })
      });
      results.linkedin = await post.json();
    } catch (e) {
      results.linkedin = {
        error: String(e)
      };
    }
  }
  // Queue pour le reste (Ewe/Kabye/YouTube script)
  await supa.from('kos_content_queue').insert({
    french: french || text,
    ewe: ewe || '',
    kabye: kabye || '',
    youtube_script: youtubeScript || '',
    status: 'ready'
  });
  return new Response(JSON.stringify({
    ok: true,
    results,
    queued: true
  }), {
    headers: {
      'Content-Type': 'application/json'
    }
  });
});
