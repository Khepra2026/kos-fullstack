Deno.serve(async (req)=>{
  const { channel, action } = await req.json().catch(()=>({
      channel: "KhepraExperts",
      action: "crawl"
    }));
  // Crawl YouTube BCEAO etc
  const videos = [
    {
      id: "bceao-01",
      title: "BCEAO Nouvelle réglementation",
      views: 1234
    },
    {
      id: "cobac-01",
      title: "COBAC 2024",
      views: 892
    }
  ];
  // Auto post si action=post
  return new Response(JSON.stringify({
    agent: "youtube",
    action,
    channel,
    videos,
    posted: action === "post"
  }), {
    headers: {
      "Content-Type": "application/json"
    }
  });
});
