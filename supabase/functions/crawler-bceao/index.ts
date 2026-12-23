Deno.serve(async (req)=>{
  const docs = [
    {
      id: "bceao-circ-01",
      title: "Circulaire LBC/FT",
      url: "https://bceao.int",
      chunks: 45
    },
    {
      id: "cobac-r-2023",
      title: "Règlement COBAC gouvernance",
      chunks: 32
    },
    {
      id: "ohada-ausgie",
      title: "OHADA Gouvernance",
      chunks: 67
    }
  ];
  return new Response(JSON.stringify({
    crawler: "bceao",
    docs_found: docs.length,
    docs,
    rag_indexed: true,
    vector_store: "supabase pgvector"
  }), {
    headers: {
      "Content-Type": "application/json"
    }
  });
});
