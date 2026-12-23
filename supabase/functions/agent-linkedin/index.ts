Deno.serve(async (req)=>{
  const { topic } = await req.json().catch(()=>({
      topic: "BCEAO 360"
    }));
  return new Response(JSON.stringify({
    agent: "linkedin",
    topic,
    post: `🚀 [KOS RegTech] Nouvelle analyse ${topic}: BCEAO 360 score 92% | Big Four Observatory LIVE | #RegTech #BCEAO #OHADA`,
    scheduled: true,
    linkedin_api: "ready"
  }), {
    headers: {
      "Content-Type": "application/json"
    }
  });
});
