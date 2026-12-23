import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
const PINECONE_API_KEY = Deno.env.get("PINECONE_API_KEY");
const PINECONE_INDEX_HOST = Deno.env.get("PINECONE_INDEX_HOST");
function safeN(v, fallback = 0) {
  if (v === null || v === undefined) return fallback;
  const n = Number(v);
  if (isNaN(n) || !isFinite(n)) return fallback;
  return n;
}
function safeS(v, fallback = '') {
  if (typeof v === 'string') return v;
  if (v === null || v === undefined) return fallback;
  return String(v);
}
function safeArr(v) {
  return Array.isArray(v) ? v.filter((x)=>typeof x === 'string') : [];
}
function dynamicRank(matches, _query, intent) {
  const arr = Array.isArray(matches) ? matches : [];
  return arr.map((m)=>{
    const mo = m && typeof m === 'object' ? m : {};
    const raw_meta = mo.metadata && typeof mo.metadata === 'object' ? mo.metadata : {};
    const meta = {
      type: safeS(raw_meta.type, 'BigFour'),
      priority: Math.max(1, Math.min(6, safeN(raw_meta.priority, 5))),
      juridiction: safeS(raw_meta.juridiction, 'BCEAO'),
      metier: safeArr(raw_meta.metier),
      referentiel: safeS(raw_meta.referentiel, ''),
      date: safeS(raw_meta.date, ''),
      citations: safeN(raw_meta.citations, 0),
      qualite_doc: safeN(raw_meta.qualite_doc, 0.6)
    };
    let fraicheur = 0.5;
    if (meta.date) {
      try {
        const ageInDays = (Date.now() - new Date(meta.date).getTime()) / 86400000;
        if (isFinite(ageInDays)) {
          fraicheur = Math.max(0, 1 - ageInDays / 1825);
        }
      } catch  {
        fraicheur = 0.5;
      }
    }
    const vectorScore = safeN(mo.score, 0.3);
    const authorityScore = Math.max(0, 1.1 - meta.priority * 0.15);
    const jurisdictionScore = meta.juridiction === safeS(intent.juridiction, 'BCEAO') ? 1.0 : 0.5;
    const freshnessScore = fraicheur;
    const citationScore = Math.min(safeN(meta.citations, 0) / 10, 1);
    const metierScore = meta.metier.includes(safeS(intent.metier, '')) ? 1.0 : 0.0;
    const qualiteScore = safeN(meta.qualite_doc, 0.6);
    const rawScore = 0.20 * vectorScore + 0.15 * authorityScore + 0.15 * jurisdictionScore + 0.10 * freshnessScore + 0.10 * citationScore + 0.10 * metierScore + 0.05 * qualiteScore;
    const regScore = safeN(rawScore, 0.25);
    return {
      ...mo,
      metadata: meta,
      regScore: Math.round(Math.max(0.1, Math.min(1.0, regScore)) * 1000) / 1000,
      fraicheur: Math.round(Math.max(0, Math.min(1, fraicheur)) * 1000) / 1000
    };
  }).sort((a, b)=>safeN(b.regScore, 0) - safeN(a.regScore, 0));
}
function validateEvidenceChain(results) {
  const regCount = results.filter((r)=>safeN(r.metadata?.priority, 6) <= 3).length;
  const normeCount = results.filter((r)=>safeS(r.metadata?.type) === "Norme").length;
  const bigFourCount = results.filter((r)=>safeS(r.metadata?.type) === "BigFour").length;
  return regCount >= 2 && normeCount >= 1 && bigFourCount >= 1;
}
// ═══════════════════════════════════════════════════
// Phase 2 Souveraineté : Embeddings via KOS AI Router
// ═══════════════════════════════════════════════════
async function getEmbedding(text) {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const res = await fetch(`${supabaseUrl}/functions/v1/kos-ai-router`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${serviceRoleKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      operation: "embedding",
      input: text,
      model: "text-embedding-3-large"
    })
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`KOS Router Embeddings error ${res.status}: ${err}`);
  }
  const json = await res.json();
  if (json.error) throw new Error(json.error);
  return json.embedding;
}
async function queryPinecone(vector, intent) {
  if (!PINECONE_API_KEY || !PINECONE_INDEX_HOST) {
    throw new Error("Pinecone credentials not configured");
  }
  const res = await fetch(`https://${PINECONE_INDEX_HOST}/query`, {
    method: "POST",
    headers: {
      "Api-Key": PINECONE_API_KEY,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      vector,
      topK: 50,
      filter: {
        juridiction: {
          $in: [
            intent.juridiction,
            "ISO",
            "NIST"
          ]
        },
        metier: {
          $in: [
            intent.metier
          ]
        },
        priority: {
          $lte: 4
        }
      },
      includeMetadata: true
    })
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Pinecone query error ${res.status}: ${err}`);
  }
  const json = await res.json();
  return json.matches || [];
}
serve(async (req)=>{
  if (req.method === "OPTIONS") {
    return new Response(null, {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization"
      }
    });
  }
  if (req.method !== "POST") {
    return new Response(JSON.stringify({
      error: "Method not allowed"
    }), {
      status: 405,
      headers: {
        "Content-Type": "application/json"
      }
    });
  }
  try {
    const body = await req.json();
    const { query, intent } = body;
    if (!query || !intent) {
      return new Response(JSON.stringify({
        error: "Missing required fields: query, intent"
      }), {
        status: 400,
        headers: {
          "Content-Type": "application/json"
        }
      });
    }
    const missingKeys = [];
    if (!PINECONE_API_KEY) missingKeys.push("PINECONE_API_KEY");
    if (!PINECONE_INDEX_HOST) missingKeys.push("PINECONE_INDEX_HOST");
    if (missingKeys.length > 0) {
      return new Response(JSON.stringify({
        error: "Configuration incomplete",
        missingKeys,
        fallback: true,
        message: `Secrets manquants: ${missingKeys.join(", ")}. Utilise le RAG in-memory en fallback.`
      }), {
        status: 503,
        headers: {
          "Content-Type": "application/json"
        }
      });
    }
    const vector = await getEmbedding(query);
    const matches = await queryPinecone(vector, intent);
    const ranked = dynamicRank(matches, query, intent);
    const evidenceValid = validateEvidenceChain(ranked);
    const sanitizedResults = ranked.slice(0, 10).map((r)=>({
        id: typeof r.id === 'string' ? r.id : `result-${Math.random().toString(36).slice(2, 10)}`,
        score: safeN(r.score, 0.3),
        regScore: safeN(r.regScore, 0.25),
        fraicheur: safeN(r.fraicheur, 0.5),
        metadata: {
          type: safeS(r.metadata?.type, 'BigFour'),
          priority: Math.max(1, Math.min(6, safeN(r.metadata?.priority, 5))),
          juridiction: safeS(r.metadata?.juridiction, 'BCEAO'),
          metier: safeArr(r.metadata?.metier),
          referentiel: safeS(r.metadata?.referentiel, ''),
          date: safeS(r.metadata?.date, ''),
          citations: safeN(r.metadata?.citations, 0),
          qualite_doc: safeN(r.metadata?.qualite_doc, 0.6)
        }
      }));
    return new Response(JSON.stringify({
      results: sanitizedResults,
      evidenceValid,
      totalCandidates: matches.length,
      rerankedCount: ranked.length,
      embedding_provider: "kos-ai-router"
    }), {
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*"
      }
    });
  } catch (err) {
    console.error("Pinecone RAG error:", err);
    return new Response(JSON.stringify({
      error: err instanceof Error ? err.message : "Unknown error",
      fallback: true
    }), {
      status: 500,
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*"
      }
    });
  }
});
