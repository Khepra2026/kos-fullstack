import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
};
const SECTEURS_RISQUE = {
  banque: 25,
  crypto: 80,
  ong: 45,
  immobilier: 40,
  commerce: 35,
  autres: 15
};
function amlScoring(inputs) {
  const client_ppe = !!inputs.client_ppe;
  const pays_risque = String(inputs.pays_risque || "faible");
  const secteur_risque = String(inputs.secteur_risque || "banque");
  const montant = Number(inputs.montant_transaction || 0);
  let score = 0;
  const details = [];
  if (client_ppe) {
    score += 35;
    details.push("+35 — Client PPE (Personne Politiquement Exposée)");
  }
  if (pays_risque === "eleve") {
    score += 35;
    details.push("+35 — Pays à risque élevé (GAFI)");
  } else if (pays_risque === "moyen") {
    score += 20;
    details.push("+20 — Pays à risque moyen");
  } else {
    score += 5;
    details.push("+5 — Pays à risque faible");
  }
  const base = SECTEURS_RISQUE[secteur_risque] ?? 15;
  score += base / 2;
  details.push(`+${base / 2} — Secteur ${secteur_risque}`);
  if (montant > 100000000) {
    score += 30;
    details.push("+30 — Transaction > 100M FCFA");
  } else if (montant > 10000000) {
    score += 15;
    details.push("+15 — Transaction > 10M FCFA");
  }
  score = Math.min(100, score);
  const niveau = score >= 70 ? "ÉLEVÉ" : score >= 40 ? "MODÉRÉ" : "FAIBLE";
  const action = score >= 70 ? "EDD (Enhanced Due Diligence) + Déclaration CENTIF" : score >= 40 ? "CDD Renforcé — Vérification identité + PEP screening" : "CDD Standard — Vérification identité";
  return {
    score_risque: score,
    niveau,
    action,
    details
  };
}
function bceaoRatio(inputs) {
  const fpNets = Number(inputs.fonds_propres_durs || 0) + Number(inputs.fonds_propres_complementaires || 0);
  const rwaTotal = Number(inputs.rwa_credit || 0) + Number(inputs.rwa_marche || 0) + Number(inputs.rwa_operationnel || 0);
  const ratio = rwaTotal > 0 ? fpNets / rwaTotal * 100 : 0;
  const seuil = 11.5;
  return {
    ratio: Math.round(ratio * 100) / 100,
    seuil,
    conforme: ratio >= seuil,
    ecart: Math.round((ratio - seuil) * 100) / 100,
    score: Math.min(100, Math.round(ratio / 20 * 100)),
    fonds_propres_nets: fpNets,
    rwa_total: rwaTotal
  };
}
function syscohadaBilan(inputs) {
  const total_actif = Number(inputs.total_actif || 0);
  const total_passif = Number(inputs.total_passif || 0);
  const resultat_net = Number(inputs.resultat_net || 0);
  const ecart = total_actif - total_passif;
  const equilibre = Math.abs(ecart) < 1;
  const variation = total_actif > 0 ? resultat_net / total_actif * 100 : 0;
  return {
    equilibre,
    variation: Math.round(variation * 100) / 100,
    actif_total: total_actif,
    passif_total: total_passif,
    resultat_net_display: resultat_net
  };
}
serve(async (req)=>{
  if (req.method === "OPTIONS") return new Response("ok", {
    headers: CORS
  });
  try {
    const body = await req.json().catch(()=>null);
    const tool = String(body?.tool || "");
    const inputs = body?.inputs || {};
    if (tool === "AML_CFT_Scoring_BCEAO") return new Response(JSON.stringify(amlScoring(inputs)), {
      headers: CORS
    });
    if (tool === "BCEAO_Ratio_Solvabilite_BigFour") return new Response(JSON.stringify(bceaoRatio(inputs)), {
      headers: CORS
    });
    if (tool === "SYSCOHADA_Bilan_Diagnostic") return new Response(JSON.stringify(syscohadaBilan(inputs)), {
      headers: CORS
    });
    return new Response(JSON.stringify({
      error: `Outil inconnu : ${tool}`
    }), {
      status: 400,
      headers: CORS
    });
  } catch (err) {
    return new Response(JSON.stringify({
      error: err?.message || "Erreur interne"
    }), {
      status: 500,
      headers: CORS
    });
  }
});
