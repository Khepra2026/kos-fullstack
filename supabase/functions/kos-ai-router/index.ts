import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
// ─── DIRECT CHAT HANDLER (Phase 2 Souveraineté) ───
async function handleDirectChat(supabase, body) {
  const { prompt, systemPrompt, model, fallback, user_id, session_id } = body;
  const finalPrompt = systemPrompt ? `System: ${systemPrompt}\n\nUser: ${prompt}` : prompt;
  let { data: providers } = await supabase.from('ai_providers').select('*').eq('enabled', true).order('priority', {
    ascending: true
  });
  if (model && providers) {
    if (model === 'kos-automaton') {
      const automaton = providers.filter((p)=>p.provider === 'kos-automaton');
      const others = providers.filter((p)=>p.provider !== 'kos-automaton');
      providers = [
        ...automaton,
        ...others
      ];
    } else if (fallback !== 'local') {
      providers = providers.filter((p)=>p.model === model || p.provider === model);
    }
  }
  await supabase.rpc('reset_ai_quotas_daily');
  for (const provider of providers || []){
    if (provider.daily_quota && provider.used_today >= provider.daily_quota) continue;
    const start = Date.now();
    let answer;
    let input_tokens = 0;
    let output_tokens = 0;
    let cost = 0;
    try {
      if (provider.provider === 'anthropic') {
        const apiKey = Deno.env.get(provider.api_key_secret_name);
        if (!apiKey) throw new Error(`Missing secret: ${provider.api_key_secret_name}`);
        const res = await fetch(`${provider.base_url}/messages`, {
          method: 'POST',
          headers: {
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
            'content-type': 'application/json'
          },
          body: JSON.stringify({
            model: provider.model,
            max_tokens: provider.max_tokens || 4096,
            temperature: Number(provider.temperature) || 0.3,
            messages: [
              {
                role: 'user',
                content: finalPrompt
              }
            ]
          })
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error?.message || `Anthropic HTTP ${res.status}`);
        input_tokens = json.usage?.input_tokens || 0;
        output_tokens = json.usage?.output_tokens || 0;
        cost = (input_tokens * 0.003 + output_tokens * 0.015) / 1000;
        answer = json.content?.[0]?.text || '';
      } else if (provider.provider === 'openai') {
        const apiKey = Deno.env.get(provider.api_key_secret_name);
        if (!apiKey) throw new Error(`Missing secret: ${provider.api_key_secret_name}`);
        const res = await fetch(`${provider.base_url}/chat/completions`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${apiKey}`,
            'content-type': 'application/json'
          },
          body: JSON.stringify({
            model: provider.model,
            temperature: Number(provider.temperature) || 0.3,
            messages: [
              {
                role: 'user',
                content: finalPrompt
              }
            ]
          })
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error?.message || `OpenAI HTTP ${res.status}`);
        input_tokens = json.usage?.prompt_tokens || 0;
        output_tokens = json.usage?.completion_tokens || 0;
        cost = (input_tokens * 0.005 + output_tokens * 0.015) / 1000;
        answer = json.choices?.[0]?.message?.content || '';
      } else if (provider.provider === 'mistral') {
        const apiKey = Deno.env.get(provider.api_key_secret_name);
        if (!apiKey) throw new Error(`Missing secret: ${provider.api_key_secret_name}`);
        const res = await fetch(`${provider.base_url}/chat/completions`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${apiKey}`,
            'content-type': 'application/json'
          },
          body: JSON.stringify({
            model: provider.model,
            temperature: Number(provider.temperature) || 0.3,
            messages: [
              {
                role: 'user',
                content: finalPrompt
              }
            ]
          })
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error?.message || `Mistral HTTP ${res.status}`);
        input_tokens = json.usage?.prompt_tokens || 0;
        output_tokens = json.usage?.completion_tokens || 0;
        cost = (input_tokens * 0.002 + output_tokens * 0.006) / 1000;
        answer = json.choices?.[0]?.message?.content || '';
      } else if (provider.provider === 'kos-automaton') {
        const { data: rag } = await supabase.rpc('kos_local_rag_v2', {
          p_query: finalPrompt
        });
        answer = rag?.answer || '';
        if (!answer || answer.includes('Donnee non disponible') || answer.includes('non disponible')) {
          throw new Error('KOS Automaton: reponse locale non disponible, fallback au provider suivant');
        }
        input_tokens = Math.ceil(finalPrompt.length / 4);
        output_tokens = Math.ceil(answer.length / 4);
      } else {
        throw new Error(`Provider ${provider.provider} non supporte`);
      }
      await supabase.from('ai_inference_logs').insert({
        provider: provider.provider,
        model: provider.model,
        prompt_id: null,
        input_tokens,
        output_tokens,
        latency_ms: Date.now() - start,
        cost_usd: cost,
        status: 'success',
        user_id,
        session_id
      });
      await supabase.from('ai_providers').update({
        used_today: (provider.used_today || 0) + input_tokens + output_tokens
      }).eq('id', provider.id);
      return new Response(JSON.stringify({
        answer,
        provider: provider.provider,
        model: provider.model,
        cost_usd: cost,
        tokens: {
          input: input_tokens,
          output: output_tokens,
          total: input_tokens + output_tokens
        },
        latency_ms: Date.now() - start
      }), {
        headers: {
          'Content-Type': 'application/json'
        }
      });
    } catch (e) {
      await supabase.from('ai_inference_logs').insert({
        provider: provider.provider,
        model: provider.model,
        prompt_id: null,
        latency_ms: Date.now() - start,
        status: 'error',
        error_message: e.message,
        user_id,
        session_id
      });
      continue;
    }
  }
  return new Response(JSON.stringify({
    error: 'All providers failed',
    answer: 'Tous les fournisseurs IA sont indisponibles.'
  }), {
    status: 503
  });
}
// ─── EMBEDDING HANDLER (Phase 2 Souveraineté) ───
async function handleEmbedding(supabase, body) {
  const { input, model: embeddingModel } = body;
  if (!input || input.trim().length === 0) {
    return new Response(JSON.stringify({
      error: 'input is required'
    }), {
      status: 400
    });
  }
  const { data: providers } = await supabase.from('ai_providers').select('*').eq('provider', 'openai').eq('enabled', true).order('priority', {
    ascending: true
  }).limit(1);
  const openaiProvider = providers?.[0];
  const apiKey = openaiProvider ? Deno.env.get(openaiProvider.api_key_secret_name) : Deno.env.get('OPENAI_API_KEY');
  if (!apiKey) {
    return new Response(JSON.stringify({
      error: 'No OpenAI provider configured for embeddings',
      fallback: true
    }), {
      status: 503
    });
  }
  try {
    const res = await fetch('https://api.openai.com/v1/embeddings', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        input,
        model: embeddingModel || 'text-embedding-3-large'
      })
    });
    if (!res.ok) {
      const err = await res.text();
      throw new Error(`OpenAI Embeddings error ${res.status}: ${err}`);
    }
    const json = await res.json();
    return new Response(JSON.stringify({
      embedding: json.data[0].embedding,
      model: embeddingModel || 'text-embedding-3-large'
    }), {
      headers: {
        'Content-Type': 'application/json'
      }
    });
  } catch (e) {
    return new Response(JSON.stringify({
      error: e.message,
      fallback: true
    }), {
      status: 500
    });
  }
}
serve(async (req)=>{
  const supabase = createClient(Deno.env.get('SUPABASE_URL'), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'));
  const body = await req.json();
  // ─── Phase 2 Souveraineté : Direct operation routing ───
  if (body.operation === 'chat') {
    return handleDirectChat(supabase, body);
  }
  if (body.operation === 'embedding') {
    return handleEmbedding(supabase, body);
  }
  const { prompt_name, variables, user_id, session_id, force_provider } = body;
  // 1. Charger prompt + provider chain
  const { data: prompt } = await supabase.from('ai_prompts').select('*').eq('name', prompt_name).eq('active', true).single();
  if (!prompt) return new Response(JSON.stringify({
    error: 'Prompt not found'
  }), {
    status: 404
  });
  let { data: providers } = await supabase.from('ai_providers').select('*').eq('enabled', true).order('priority', {
    ascending: true
  });
  if (force_provider && providers) {
    providers = providers.filter((p)=>p.provider === force_provider);
  }
  // 2. Reset quotas quotidiens
  await supabase.rpc('reset_ai_quotas_daily');
  // 3. Remplacer variables dans prompt
  let finalPrompt = prompt.prompt;
  if (prompt.variables && Array.isArray(prompt.variables)) {
    for (const key of prompt.variables){
      finalPrompt = finalPrompt.replace(new RegExp(`\\{\\{${key}\\}\\}`, 'g'), variables[key] ?? '');
    }
  }
  // 4. Essayer chaque provider par priorite
  for (const provider of providers || []){
    // Check quota
    if (provider.daily_quota && provider.used_today >= provider.daily_quota) continue;
    const start = Date.now();
    let answer;
    let input_tokens = 0;
    let output_tokens = 0;
    let cost = 0;
    try {
      if (provider.provider === 'anthropic') {
        const apiKey = Deno.env.get(provider.api_key_secret_name);
        if (!apiKey) throw new Error(`Missing secret: ${provider.api_key_secret_name}`);
        const res = await fetch(`${provider.base_url}/messages`, {
          method: 'POST',
          headers: {
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
            'content-type': 'application/json'
          },
          body: JSON.stringify({
            model: provider.model,
            max_tokens: provider.max_tokens || 4096,
            temperature: Number(provider.temperature) || 0.3,
            messages: [
              {
                role: 'user',
                content: finalPrompt
              }
            ]
          })
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error?.message || `Anthropic HTTP ${res.status}`);
        input_tokens = json.usage?.input_tokens || 0;
        output_tokens = json.usage?.output_tokens || 0;
        cost = (input_tokens * 0.003 + output_tokens * 0.015) / 1000;
        answer = json.content?.[0]?.text || '';
      } else if (provider.provider === 'openai') {
        const apiKey = Deno.env.get(provider.api_key_secret_name);
        if (!apiKey) throw new Error(`Missing secret: ${provider.api_key_secret_name}`);
        const res = await fetch(`${provider.base_url}/chat/completions`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${apiKey}`,
            'content-type': 'application/json'
          },
          body: JSON.stringify({
            model: provider.model,
            temperature: Number(provider.temperature) || 0.3,
            messages: [
              {
                role: 'user',
                content: finalPrompt
              }
            ]
          })
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error?.message || `OpenAI HTTP ${res.status}`);
        input_tokens = json.usage?.prompt_tokens || 0;
        output_tokens = json.usage?.completion_tokens || 0;
        cost = (input_tokens * 0.005 + output_tokens * 0.015) / 1000;
        answer = json.choices?.[0]?.message?.content || '';
      } else if (provider.provider === 'mistral') {
        const apiKey = Deno.env.get(provider.api_key_secret_name);
        if (!apiKey) throw new Error(`Missing secret: ${provider.api_key_secret_name}`);
        const res = await fetch(`${provider.base_url}/chat/completions`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${apiKey}`,
            'content-type': 'application/json'
          },
          body: JSON.stringify({
            model: provider.model,
            temperature: Number(provider.temperature) || 0.3,
            messages: [
              {
                role: 'user',
                content: finalPrompt
              }
            ]
          })
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error?.message || `Mistral HTTP ${res.status}`);
        input_tokens = json.usage?.prompt_tokens || 0;
        output_tokens = json.usage?.completion_tokens || 0;
        cost = (input_tokens * 0.002 + output_tokens * 0.006) / 1000;
        answer = json.choices?.[0]?.message?.content || '';
      } else if (provider.provider === 'kos-automaton') {
        // Fallback 100% local via kos_local_rag_v2 (kos_knowledge_base native)
        const { data: rag } = await supabase.rpc('kos_local_rag_v2', {
          p_query: variables.question || finalPrompt
        });
        answer = rag?.answer || 'Donnee non disponible dans KOS local';
        input_tokens = Math.ceil(finalPrompt.length / 4);
        output_tokens = Math.ceil(answer.length / 4);
      } else {
        throw new Error(`Provider ${provider.provider} non supporte`);
      }
      // 5. Log succes + update quota
      await supabase.from('ai_inference_logs').insert({
        provider: provider.provider,
        model: provider.model,
        prompt_id: prompt.id,
        input_tokens,
        output_tokens,
        latency_ms: Date.now() - start,
        cost_usd: cost,
        status: 'success',
        user_id,
        session_id
      });
      await supabase.from('ai_providers').update({
        used_today: (provider.used_today || 0) + input_tokens + output_tokens
      }).eq('id', provider.id);
      return new Response(JSON.stringify({
        answer,
        provider: provider.provider,
        model: provider.model,
        cost_usd: cost,
        tokens: {
          input: input_tokens,
          output: output_tokens,
          total: input_tokens + output_tokens
        },
        latency_ms: Date.now() - start
      }), {
        headers: {
          'Content-Type': 'application/json'
        }
      });
    } catch (e) {
      // Log erreur et essayer le provider suivant
      await supabase.from('ai_inference_logs').insert({
        provider: provider.provider,
        model: provider.model,
        prompt_id: prompt.id,
        latency_ms: Date.now() - start,
        status: 'error',
        error_message: e.message,
        user_id,
        session_id
      });
      continue;
    }
  }
  return new Response(JSON.stringify({
    error: 'All providers failed',
    answer: 'Tous les fournisseurs IA sont indisponibles. Le systeme de secours local est epuise egalement.'
  }), {
    status: 503
  });
});
