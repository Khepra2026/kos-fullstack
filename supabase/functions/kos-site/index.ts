Deno.serve(async ()=>{
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const r = await fetch(`${url}/rest/v1/kos_content_queue?select=*&order=created_at.desc&limit=6`, {
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`
    }
  });
  const s = await fetch(`${url}/rest/v1/kos_regulatory_sources?select=*&limit=8`, {
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`
    }
  });
  const data = await r.json();
  const sources = await s.json();
  const last = data?.[0];
  const safe = (t)=>(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7E\n\r]/g, ' ').trim();
  const html = `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><title>Khepra Experts - Methode Big Four</title><meta name="viewport" content="width=device-width,initial-scale=1"><script src="https://cdn.tailwindcss.com"></script></head><body class="bg-[#f8fafc]">
<header class="bg-[#0f172a] text-white p-6"><div class="max-w-7xl mx-auto flex justify-between"><div><h1 class="font-black text-xl">KHEPRA EXPERTS</h1><p class="text-xs text-slate-400">Methode Big Four | Audit Conformite Formation | UEMOA CEMAC</p></div><a href="https://wa.me/22890000000" class="bg-emerald-500 px-4 py-2 rounded-full text-sm font-bold">Audit Flash 30min - 500k FCFA</a></div></header>
<div class="max-w-7xl mx-auto p-6 grid lg:grid-cols-3 gap-6">
<div class="lg:col-span-2 space-y-6">
<div class="bg-white p-8 rounded-2xl border shadow-sm"><span class="bg-blue-600 text-white text-xs px-3 py-1 rounded-full">${last?.regulator_code}</span><h2 class="text-2xl font-black mt-3">${safe(last?.content_fr?.split('\n')[0])}</h2><pre class="whitespace-pre-wrap text-sm mt-4 text-slate-700 font-sans">${safe(last?.content_fr)}</pre></div>
<div class="bg-[#0f172a] text-white p-8 rounded-2xl"><h3 class="font-black text-lg">Methode Khepra 90 Jours - Standard Big Four</h3><div class="grid grid-cols-4 gap-4 mt-6 text-xs"><div class="bg-white/10 p-4 rounded-xl"><b class="text-emerald-400">J1-15 DIAG</b><p class="mt-2 text-slate-300">15 pts checklist COBAC/BCEAO + scoring maturite + heatmap risques</p></div><div class="bg-white/10 p-4 rounded-xl"><b class="text-blue-400">J16-45 FIX</b><p class="mt-2 text-slate-300">Politiques, procedures, registres BE, seuils LBC/FT, modeles Excel</p></div><div class="bg-white/10 p-4 rounded-xl"><b class="text-amber-400">J46-75 TRAIN</b><p class="mt-2 text-slate-300">Formation CA/DG/OPS + attestations + cas pratiques Togo</p></div><div class="bg-white/10 p-4 rounded-xl"><b class="text-purple-400">J76-90 AUDIT</b><p class="mt-2 text-slate-300">Audit blanc + rapport COBAC + plan de remediation</p></div></div><p class="text- text-slate-400 mt-4">Disclaimer: Ne constitue pas avis juridique. Base sur sources officielles citees.</p></div>
<div class="bg-white p-6 rounded-2xl border"><h3 class="font-bold">Livrables Big Four inclus</h3><div class="grid grid-cols-2 gap-3 mt-4 text-sm"><a class="border p-3 rounded-xl hover:bg-slate-50" href="#">📊 Checklist BEAC 15pts Excel (avec articles)</a><a class="border p-3 rounded-xl hover:bg-slate-50" href="#">📋 Matrice Risques LBC/FT + scoring</a><a class="border p-3 rounded-xl hover:bg-slate-50" href="#">📄 Modele Politique LBC/FT CA</a><a class="border p-3 rounded-xl hover:bg-slate-50" href="#">🎓 Attestation Formation 2025</a></div></div>
</div>
<div class="space-y-4"><div class="bg-white p-5 rounded-2xl border"><h4 class="font-black text-sm">Sources Officielles Citees</h4><div class="mt-3 space-y-2 text-xs">${(sources || []).map((x)=>`<div class="flex justify-between border-b pb-2"><span><b>${x.regulator_code}</b> ${x.article_ref}</span><a href="${x.url_officiel}" class="text-blue-600">source</a></div>`).join('')}</div></div><div class="bg-amber-50 border border-amber-200 p-5 rounded-2xl"><h4 class="font-bold text-sm">Lead Magnet Big Four</h4><p class="text-xs mt-2">Commentez "${last?.regulator_code}" sur LinkedIn = checklist + modele + 30min diag offert (valeur 500k FCFA)</p></div><div class="bg-white p-4 rounded-2xl border"><h4 class="font-bold text-sm">Archives</h4>${data.map((d)=>`<p class="text-xs mt-2 border-b pb-1"><b>${d.regulator_code}</b> ${safe(d.content_fr).slice(0, 70)}...</p>`).join('')}</div></div>
</div>
<footer class="text-center p-6 text-xs text-slate-400">© 2025 Khepra Experts - Lome Togo - BCEAO BEAC OHADA GIABAC GAFI IFRS ISO27001 - khepra-experts.com | Methode Big Four adaptee UEMOA/CEMAC</footer></body></html>`;
  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8'
    }
  });
});
