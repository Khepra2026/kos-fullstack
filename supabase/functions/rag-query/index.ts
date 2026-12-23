import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
serve(async (req)=>{
  const body = await req.json().catch(()=>({
      query: "test"
    }));
  const query = body.query || "test";
  const answer = "Sovereign RAG: " + query + " (Ollama bge-m3 + llama3.1)";
  return new Response(JSON.stringify({
    answer: answer,
    sources: [],
    model: "sovereign"
  }), {
    headers: {
      "Content-Type": "application/json"
    }
  });
});
