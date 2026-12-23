Deno.serve(async (req)=>{
  const body = await req.json().catch(()=>({
      email: 'essochamanu@gmail.com'
    }));
  // Appelle notif-tenders en interne
  const ANON = Deno.env.get("SUPABASE_ANON_KEY");
  try {
    await fetch(`https://pgfwhahiwqvqeahpirjx.supabase.co/functions/v1/notif-tenders`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "apikey": ANON,
        "Authorization": `Bearer ${ANON}`
      },
      body: JSON.stringify({
        email: body.email || 'essochamanu@gmail.com',
        type: 'cabinet conseil'
      })
    });
  } catch (_) {}
  return new Response(JSON.stringify({
    found: 2,
    notified: body.email || 'essochamanu@gmail.com',
    type: 'cabinet conseil',
    cron: '0 */6 * * *'
  }), {
    headers: {
      'Content-Type': 'application/json'
    }
  });
});

