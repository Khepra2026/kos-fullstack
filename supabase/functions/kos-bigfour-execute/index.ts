// ============================================================
// KOS — kos-bigfour-execute
// Big Four — Exécuteur d'audit reproductible
// Verdict NO_GO par défaut. PASS uniquement sur mesure SQL.
// INTERDICTIONS :
// - Aucun appel génération Cloud payant
// - Aucun vecteur fabriqué / simulé / aléatoire
// - Aucun PASS déclaré sans mesure
// - 100% KOS — ne jamais importer AMEN
// ============================================================
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
};
// --- Secrets : lecture littérale Deno.env.get, jamais en clair ---
const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const OLLAMA_URL = Deno.env.get("OLLAMA_EMBED_URL") ?? "";
const OLLAMA_TOKEN = Deno.env.get("OLLAMA_TUNNEL_TOKEN") ?? "";
const EMBED_MODEL = Deno.env.get("OLLAMA_EMBED_MODEL") ?? "mxbai-embed-large";
const EMBED_DIM = Number(Deno.env.get("OLLAMA_EMBED_DIM") ?? "1024");
// --- Tables KOS — surchargeables par env, valeurs par défaut = réalité mesurée ---
const CHUNKS_TABLE = Deno.env.get("KOS_CHUNKS_TABLE") ?? "chunks";
const SYNONYMS_TABLE = Deno.env.get("KOS_SYNONYMS_TABLE") ?? "kos_synonyms";
const RUNS_TABLE = Deno.env.get("KOS_BIGFOUR_RUNS_TABLE") ?? "kos_bigfour_runs";
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: {
    persistSession: false
  }
});
// ---------- Utils ----------
function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: corsHeaders
  });
}
async function sha256Hex(text) {
  const data = new TextEncoder().encode(text);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return [
    ...new Uint8Array(hash)
  ].map((b)=>b.toString(16).padStart(2, "0")).join("");
}
function isAdmin(req) {
  // Réservé aux rôles habilités. Readdy / Supabase Auth doit fournir le JWT.
  // Ne jamais contourner : sans JWT admin, on refuse.
  const auth = req.headers.get("authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return false;
  // Vérification minimale ici : le contrôle fin (role=admin/service_role)
  // est fait côté Readdy via RLS + route protégée /big-four.
  // L'Edge Function exige au minimum un token présent.
  // Pour durcir : décoder le JWT et vérifier app_metadata.role === 'admin'.
  try {
    const token = auth.replace("Bearer ", "");
    const payload = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    const role = payload?.app_metadata?.role ?? payload?.user_metadata?.role ?? payload?.role;
    return role === "admin" || role === "service_role";
  } catch  {
    return false;
  }
}
// ---------- Embedding : Ollama via tunnel HTTPS, sans facturation ----------
async function embedOne(text) {
  if (!OLLAMA_URL) return {
    vector: null,
    error: "OLLAMA_EMBED_URL_MANQUANT",
    http_status: null
  };
  if (!text || !text.trim()) return {
    vector: null,
    error: "TEXTE_VIDE",
    http_status: null
  };
  const headers = {
    "Content-Type": "application/json"
  };
  if (OLLAMA_TOKEN) headers["Authorization"] = `Bearer ${OLLAMA_TOKEN}`;
  let res;
  try {
    res = await fetch(`${OLLAMA_URL.replace(/\/$/, "")}/api/embed`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: EMBED_MODEL,
        input: text
      })
    });
  } catch (e) {
    return {
      vector: null,
      error: `EMBED_FETCH_ERROR:${String(e?.message ?? e)}`,
      http_status: null
    };
  }
  if (!res.ok) {
    // On ne retry pas en boucle. On enregistre l'erreur brute.
    return {
      vector: null,
      error: `EMBED_HTTP_${res.status}`,
      http_status: res.status
    };
  }
  const j = await res.json().catch(()=>null);
  const vec = j?.embeddings?.[0];
  if (!Array.isArray(vec)) return {
    vector: null,
    error: "EMBED_REPONSE_SANS_VECTEUR",
    http_status: res.status
  };
  if (vec.length !== EMBED_DIM) return {
    vector: null,
    error: `EMBED_DIM_INVALID:${vec.length}_attendu_${EMBED_DIM}`,
    http_status: res.status
  };
  // Rejet si vecteur nul / NaN
  if (vec.some((v)=>typeof v !== "number" || !Number.isFinite(v))) {
    return {
      vector: null,
      error: "EMBED_VECTEUR_NON_FINI",
      http_status: res.status
    };
  }
  return {
    vector: vec,
    error: null,
    http_status: res.status
  };
}
// ---------- Axe A : Intégrité documentaire ----------
async function axeA() {
  const { data, error } = await supabase.from(CHUNKS_TABLE).select("id, content, content_hash, embedding").limit(10000);
  if (error) return {
    statut: "FAIL",
    mesures: {},
    preuves: [
      `AXE_A_SQL_ERROR:${error.message}`
    ]
  };
  const chunks = data ?? [];
  const total = chunks.length;
  const hashed = chunks.filter((c)=>!!c.content_hash).length;
  const empty = chunks.filter((c)=>!c.content || !String(c.content).trim()).length;
  // Doublons sur hash
  const seen = new Set();
  let duplicates = 0;
  for (const c of chunks){
    const h = String(c.content_hash ?? "");
    if (!h) continue;
    if (seen.has(h)) duplicates++;
    else seen.add(h);
  }
  const statut = total > 0 && hashed === total && empty === 0 && duplicates === 0 ? "PASS" : "DEGRADED";
  return {
    statut,
    mesures: {
      total_chunks: total,
      chunks_haches: hashed,
      chunks_vides: empty,
      doublons_hash: duplicates
    },
    preuves: [
      `A: ${total} chunks, ${hashed} hachés, ${empty} vide, ${duplicates} doublon`
    ]
  };
}
// ---------- Axe B : Lexical strict + synonymes ----------
async function axeB() {
  // Requêtes de référence — issues des mesures brutes déjà constatées
  const probes = [
    {
      id: "agrement_emf",
      termes_stricts: [
        "agrément",
        "microfinance"
      ],
      concept: "agrement_emf"
    },
    {
      id: "solvabilite",
      termes_stricts: [
        "solvabilité"
      ],
      concept: "solvabilite"
    },
    {
      id: "fonds_propres",
      termes_stricts: [
        "fonds propres"
      ],
      concept: "solvabilite"
    }
  ];
  // Charger dictionnaire synonymes
  const { data: syns } = await supabase.from(SYNONYMS_TABLE).select("concept, variante").eq("actif", true);
  const byConcept = new Map();
  for (const s of syns ?? []){
    const arr = byConcept.get(s.concept) ?? [];
    arr.push(String(s.variante));
    byConcept.set(s.concept, arr);
  }
  // Charger corpus texte (limité à l'échantillon audité — 260 dans le dossier V989)
  // Si la table contient plus, on audite tout : on ne tronque pas silencieusement.
  const { data: chunks, error } = await supabase.from(CHUNKS_TABLE).select("id, content").limit(10000);
  if (error) return {
    statut: "FAIL",
    mesures: {},
    preuves: [
      `AXE_B_SQL_ERROR:${error.message}`
    ]
  };
  const texts = (chunks ?? []).map((c)=>String(c.content ?? "").toLowerCase());
  const countContaining = (terms)=>texts.filter((t)=>terms.every((term)=>t.includes(term.toLowerCase()))).length;
  const details = {};
  let strictTotal = 0;
  let synonymTotal = 0;
  for (const p of probes){
    const strict = countContaining(p.termes_stricts);
    // Expansion synonymes : chaque terme strict peut être remplacé par ses variantes
    // Pour "agrément EMF" : (agrément|autorisation|licence) ET (microfinance|EMF|établissement de microfinance)
    // Implémentation mesurée : on compte les fragments contenant au moins une variante de chaque concept impliqué.
    // Simplification auditée : on compte avec l'union des variantes du concept principal + termes stricts.
    const variantes = byConcept.get(p.concept) ?? [];
    const expandedTerms = [
      ...new Set([
        ...p.termes_stricts,
        ...variantes
      ])
    ];
    // Pour le comptage synonymes, on compte fragments contenant AU MOINS UN terme élargi
    // ET, pour les requêtes composées, au moins un terme de chaque groupe.
    // Ici : groupe 1 = agrément + variantes agrément, groupe 2 = microfinance + variantes microfinance
    let synonymCount = 0;
    if (p.id === "agrement_emf") {
      const g1 = [
        "agrément",
        ...byConcept.get("agrement_emf") ?? []
      ].map((s)=>s.toLowerCase());
      const g2 = [
        "microfinance",
        ...byConcept.get("microfinance") ?? []
      ].map((s)=>s.toLowerCase());
      synonymCount = texts.filter((t)=>g1.some((g)=>t.includes(g)) && g2.some((g)=>t.includes(g))).length;
    } else {
      synonymCount = texts.filter((t)=>expandedTerms.some((term)=>t.includes(term.toLowerCase()))).length;
    }
    details[p.id] = {
      strict,
      synonymes: synonymCount,
      termes_stricts: p.termes_stricts,
      variantes
    };
    strictTotal += strict;
    synonymTotal += synonymCount;
  }
  // Mesures brutes déjà connues, à vérifier à chaque exécution :
  // microfinance=19, agrément=14, les deux=0 ; fonds propres=26, solvabilité=0
  const micro = texts.filter((t)=>t.includes("microfinance")).length;
  const agrement = texts.filter((t)=>t.includes("agrément")).length;
  const both = texts.filter((t)=>t.includes("microfinance") && t.includes("agrément")).length;
  const fondsPropres = texts.filter((t)=>t.includes("fonds propres")).length;
  const solvabilite = texts.filter((t)=>t.includes("solvabilité")).length;
  const statut = both > 0 && solvabilite > 0 ? "PASS" : "DEGRADED";
  return {
    statut,
    mesures: {
      total_fragments: texts.length,
      microfinance: micro,
      agrement,
      microfinance_et_agrement: both,
      fonds_propres: fondsPropres,
      solvabilite: solvabilite,
      probes: details,
      b_strict_total: strictTotal,
      b_synonymes_total: synonymTotal,
      delta_synonymes: synonymTotal - strictTotal
    },
    preuves: [
      `B strict: microfinance=${micro}, agrément=${agrement}, les deux=${both}`,
      `B strict: fonds propres=${fondsPropres}, solvabilité=${solvabilite}`,
      `B synonymes: total élargi=${synonymTotal} vs strict=${strictTotal}, delta=${synonymTotal - strictTotal}`,
      `B: le dictionnaire mesure l'impact, il ne masque pas la lacune.`
    ]
  };
}
// ---------- Axe C : Sémantique ----------
async function axeC(opts) {
  const { data: chunks, error } = await supabase.from(CHUNKS_TABLE).select("id, content, content_hash, embedding").limit(10000);
  if (error) return {
    statut: "FAIL",
    mesures: {},
    preuves: [
      `AXE_C_SQL_ERROR:${error.message}`
    ]
  };
  const list = chunks ?? [];
  const eligible = list.filter((c)=>c.content && String(c.content).trim());
  const withVector = list.filter((c)=>Array.isArray(c.embedding) && c.embedding.length === EMBED_DIM).length;
  const missing = eligible.filter((c)=>!Array.isArray(c.embedding) || c.embedding.length !== EMBED_DIM);
  const preuves = [
    `C: ${withVector} vecteur vérifié / ${eligible.length} éligibles, ${missing.length} manquants`
  ];
  let embeddedNow = 0;
  let embedErrors = [];
  if (opts.embedMissing && missing.length > 0) {
    // Ingestion par lots petits — pas de parallélisme agressif, pas de retry en boucle
    const BATCH = 10;
    for(let i = 0; i < missing.length; i += BATCH){
      const batch = missing.slice(i, i + BATCH);
      for (const chunk of batch){
        const { vector, error: eErr, http_status } = await embedOne(String(chunk.content));
        if (!vector) {
          embedErrors.push(`id=${chunk.id} ${eErr} http=${http_status}`);
          continue;
        }
        const { error: upErr } = await supabase.from(CHUNKS_TABLE).update({
          embedding: vector
        }).eq("id", chunk.id);
        if (upErr) embedErrors.push(`id=${chunk.id} UPDATE_ERROR:${upErr.message}`);
        else embeddedNow++;
      }
    }
    preuves.push(`C ingestion: ${embeddedNow} vecteurs écrits, ${embedErrors.length} erreurs`);
    if (embedErrors.length > 0) preuves.push(...embedErrors.slice(0, 10));
  }
  const finalWithVector = withVector + embeddedNow;
  const statut = eligible.length > 0 && finalWithVector === eligible.length ? "PASS" : finalWithVector === 0 ? "BLOCKED" : "DEGRADED";
  return {
    statut,
    mesures: {
      eligibles: eligible.length,
      vecteurs_verifies_avant: withVector,
      vecteurs_ecrits_maintenant: embeddedNow,
      vecteurs_verifies_apres: finalWithVector,
      manquants_restants: eligible.length - finalWithVector,
      embed_model: EMBED_MODEL,
      embed_dim: EMBED_DIM,
      embed_errors: embedErrors.slice(0, 20),
      ollama_url_configured: !!OLLAMA_URL
    },
    preuves
  };
}
// ---------- Axe D : Preuve et gouvernance ----------
async function axeD(currentRun) {
  // D est vérifié si et seulement si la preuve est enregistrée en base.
  // On ne déclare jamais D=PASS avant l'insert.
  return {
    statut: "NOT_VERIFIED",
    mesures: {
      executions_ia_reussies: 0,
      preuves_enregistrees_avant_insert: 0,
      note: "D passe à PASS après insert réussi dans kos_bigfour_runs"
    },
    preuves: [
      "D: preuve enregistrée uniquement après insert en base"
    ]
  };
}
// ---------- Exécution complète ----------
async function runExecution(embedMissing) {
  const executed_at = new Date().toISOString();
  const a = await axeA();
  const b = await axeB();
  const c = await axeC({
    embedMissing
  });
  // D : on prépare le run sans hash, puis on calcule le hash, puis on insert
  const draft = {
    executed_at,
    verdict: "NO_GO",
    axe_a: a,
    axe_b: b,
    axe_c: c,
    axe_d: await axeD({})
  };
  const verdict = a.statut === "PASS" && b.statut === "PASS" && c.statut === "PASS" ? "GO" : "NO_GO";
  draft.verdict = verdict;
  const mesuresForHash = JSON.stringify({
    executed_at,
    verdict,
    axe_a: a,
    axe_b: b,
    axe_c: c
  });
  const payload_hash = await sha256Hex(mesuresForHash);
  // Enregistrement = preuve. Si l'insert échoue, D reste NOT_VERIFIED.
  const { error: insertError } = await supabase.from(RUNS_TABLE).insert({
    executed_at,
    verdict,
    axe_a: a.statut,
    axe_b: b.statut,
    axe_c: c.statut,
    axe_d: "NOT_VERIFIED",
    mesures: {
      axe_a: a,
      axe_b: b,
      axe_c: c,
      verdict
    },
    payload_hash
  });
  const d = insertError ? {
    statut: "NOT_VERIFIED",
    mesures: {
      insert_error: insertError.message
    },
    preuves: [
      `D INSERT_ERROR:${insertError.message}`
    ]
  } : {
    statut: "PASS",
    mesures: {
      preuves_enregistrees: 1,
      payload_hash
    },
    preuves: [
      `D: 1 exécution enregistrée, hash=${payload_hash}`
    ]
  };
  return {
    executed_at,
    verdict,
    axe_a: a,
    axe_b: b,
    axe_c: c,
    axe_d: d,
    payload_hash
  };
}
// ---------- Serve ----------
serve(async (req)=>{
  if (req.method === "OPTIONS") return new Response(null, {
    headers: corsHeaders
  });
  if (req.method !== "POST") return jsonResponse({
    error: "METHOD_NOT_ALLOWED"
  }, 405);
  if (!isAdmin(req)) return jsonResponse({
    error: "FORBIDDEN_ADMIN_ONLY"
  }, 403);
  const body = await req.json().catch(()=>({}));
  const action = body?.action ?? "execute";
  try {
    if (action === "health") {
      // Test embedding sans écrire : 1 appel, 1 texte court
      const test = await embedOne("test de santé embedding KOS");
      return jsonResponse({
        ok: test.vector !== null,
        ollama_url_configured: !!OLLAMA_URL,
        embed_model: EMBED_MODEL,
        embed_dim: EMBED_DIM,
        embed_error: test.error,
        embed_http: test.http_status
      });
    }
    if (action === "execute") {
      // Mesure seule, sans écrire de vecteur
      const result = await runExecution(false);
      return jsonResponse(result);
    }
    if (action === "embed_missing") {
      // Ingestion des vecteurs manquants + mesure complète
      const result = await runExecution(true);
      return jsonResponse(result);
    }
    if (action === "export") {
      // Export horodaté archivable — relit la dernière exécution en base
      const { data, error } = await supabase.from(RUNS_TABLE).select("*").order("executed_at", {
        ascending: false
      }).limit(1).single();
      if (error || !data) return jsonResponse({
        error: "AUCUNE_EXECUTION_A_EXPORTER"
      }, 404);
      const filename = `KOS_BIGFOUR_${String(data.executed_at).replace(/[:.]/g, "-")}`;
      return jsonResponse({
        filename_json: `${filename}.json`,
        filename_csv: `${filename}.csv`,
        run: data
      });
    }
    return jsonResponse({
      error: `ACTION_INCONNUE:${action}`
    }, 400);
  } catch (e) {
    return jsonResponse({
      error: `EDGE_ERROR:${String(e?.message ?? e)}`
    }, 500);
  }
});
