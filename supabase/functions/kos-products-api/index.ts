import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'apikey, x-client-info, x-supabase-api-version, Authorization, content-type'
};
Deno.serve(async (req)=>{
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: corsHeaders
    });
  }
  const url = new URL(req.url);
  const pathSegments = url.pathname.split('/').filter(Boolean);
  const slug = pathSegments.length > 1 ? pathSegments[pathSegments.length - 1] : null;
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? Deno.env.get('VITE_PUBLIC_SUPABASE_URL') ?? '';
  const supabaseKey = Deno.env.get('SUPABASE_ANON_KEY') ?? Deno.env.get('VITE_PUBLIC_SUPABASE_ANON_KEY') ?? '';
  const supabase = createClient(supabaseUrl, supabaseKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false
    }
  });
  try {
    if (slug && slug !== 'products') {
      const { data, error } = await supabase.from('products').select('*').eq('slug', slug).eq('is_active', true).maybeSingle();
      if (error) throw error;
      if (!data) {
        return new Response(JSON.stringify({
          error: 'Product not found'
        }), {
          status: 404,
          headers: {
            ...corsHeaders,
            'Content-Type': 'application/json'
          }
        });
      }
      return new Response(JSON.stringify(data), {
        status: 200,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json'
        }
      });
    }
    const { data, error } = await supabase.from('products').select('*').eq('is_active', true).order('order_index', {
      ascending: true
    });
    if (error) throw error;
    const freemiumNoAuth = (data || []).filter((p)=>!p.requires_auth);
    return new Response(JSON.stringify({
      kpi: 100,
      count: data?.length ?? 0,
      products: data,
      freemium_no_auth: freemiumNoAuth
    }), {
      status: 200,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/json'
      }
    });
  } catch (err) {
    return new Response(JSON.stringify({
      error: err.message || 'Internal error'
    }), {
      status: 500,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/json'
      }
    });
  }
});
