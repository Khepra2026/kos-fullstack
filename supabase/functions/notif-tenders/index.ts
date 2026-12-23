Deno.serve(async (req)=>{
  const { email, type } = await req.json().catch(()=>({
      email: 'essochamanu@gmail.com',
      type: 'cabinet conseil'
    }));
  const to = email || 'essochamanu@gmail.com';
  const RESEND = Deno.env.get("RESEND_API_KEY");
  let sent = false;
  if (RESEND) {
    try {
      const r = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${RESEND}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          from: "KOS RegTech <onboarding@resend.dev>",
          to: [
            to
          ],
          subject: `[KOS] ${type || 'Appels offres'} - ${new Date().toLocaleDateString()}`,
          html: `<h2>KOS Veilleur Appels d'Offres</h2><p>Bonjour, 2 nouveaux appels détectés type <b>${type}</b></p><ul><li>Cabinet Conseil BCEAO</li><li>Consultant Gouvernance OHADA</li></ul><p>Dashboard: <a href="https://kos.khepraexperts.com">kos.khepraexperts.com</a></p>`
        })
      });
      sent = r.ok;
    } catch (e) {
      console.log(e);
    }
  }
  return new Response(JSON.stringify({
    sent_to: to,
    type: type || 'tenders+recruitment',
    resend: sent,
    timestamp: new Date().toISOString()
  }), {
    headers: {
      'Content-Type': 'application/json'
    }
  });
});
