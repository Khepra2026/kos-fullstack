import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
const TASKS = {
  '0': [
    'crawler-bceao',
    'site-health-check'
  ],
  '6': [
    'security-scan'
  ],
  '*/6': [
    'tender-scraper'
  ]
};
Deno.serve(async (req)=>{
  const hour = new Date().getUTCHours();
  const supabase = createClient(Deno.env.get('SUPABASE_URL'), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'));
  // 1. Health check rapide (1 requête au lieu de 3)
  const { data: health } = await supabase.rpc('kos_health_check_combined');
  // 2. Détermine quoi lancer
  const toRun = [];
  if (hour === 2) toRun.push('crawler-bceao', 'seo-sitemap');
  if (hour === 6) toRun.push('kos-security-scan');
  if (hour % 6 === 0) toRun.push('kos-tender-scraper');
  // 3. Lancement parallèle avec circuit breaker
  const results = await Promise.allSettled(toRun.map((name)=>fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/${name}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`
      },
      body: JSON.stringify({
        trigger: 'orchestrator',
        health
      })
    }).then((r)=>r.json())));
  // 4. Si tender-scraper a trouvé des tenders, alors seulement notifie
  const tenderResult = results.find((r)=>JSON.stringify(r).includes('tender'));
  if (tenderResult && tenderResult.value?.new_count > 0) {
    await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/kos-tender-email-notify`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`
      }
    });
  }
  return new Response(JSON.stringify({
    ran: toRun,
    health,
    results
  }), {
    headers: {
      'Content-Type': 'application/json'
    }
  });
});
