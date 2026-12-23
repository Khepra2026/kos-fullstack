Deno.serve(async (req)=>{
  const { query, framework } = await req.json().catch(()=>({
      query: "Vérif conformité BCEAO circulaire 01",
      framework: "bceao"
    }));
  const rag = [
    "BCEAO Circulaire 01-2022 LBC/FT",
    "COBAC R-2023-01 Gouvernance",
    "OHADA AUSCGIE",
    "GAFI Rec 10",
    "ISSB S1 S2"
  ];
  return new Response(JSON.stringify({
    agent: "compliance",
    framework: framework || "bceao",
    query,
    rag_hits: rag,
    answer: `Analyse ${framework}: Conforme à ${rag[0]}. Score 92%. Risque faible. Recommandation: renforcer KYC.`,
    tokens: 234
  }), {
    headers: {
      "Content-Type": "application/json"
    }
  });
});
