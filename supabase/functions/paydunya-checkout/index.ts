import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type"
};
const PAYDUNYA_API = "https://app.paydunya.com/api/v1";
// Token pack definitions (mirrored from frontend)
const TOKEN_PACKS = {
  "pack-100": {
    name: "Pack Essentiel",
    tokens: 100,
    price: 5000
  },
  "pack-250": {
    name: "Pack Standard",
    tokens: 250,
    price: 10000
  },
  "pack-500": {
    name: "Pack Premium",
    tokens: 500,
    price: 17500
  },
  "pack-1000": {
    name: "Pack Enterprise",
    tokens: 1000,
    price: 30000
  },
  "pack-s": {
    name: "Pack Small",
    tokens: 50,
    price: 30000
  },
  "pack-m": {
    name: "Pack Medium",
    tokens: 200,
    price: 100000
  },
  "pack-l": {
    name: "Pack Large",
    tokens: 500,
    price: 225000
  },
  "pack-xl": {
    name: "Pack Enterprise",
    tokens: 1500,
    price: 600000
  }
};
const PLANS = {
  "plan-free": {
    name: "Gratuit",
    tokens: 10,
    price: 0
  },
  "plan-pro": {
    name: "Professionnel",
    tokens: 500,
    price: 50000
  },
  "plan-enterprise": {
    name: "Enterprise",
    tokens: 5000,
    price: 500000
  }
};
Deno.serve(async (req)=>{
  if (req.method === "OPTIONS") {
    return new Response("ok", {
      headers: corsHeaders
    });
  }
  if (req.method !== "POST") {
    return new Response(JSON.stringify({
      error: "Method not allowed"
    }), {
      status: 405,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json"
      }
    });
  }
  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({
        error: "Missing Authorization header"
      }), {
        status: 401,
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json"
        }
      });
    }
    const supabase = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_ANON_KEY") ?? "", {
      global: {
        headers: {
          Authorization: authHeader
        }
      }
    });
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return new Response(JSON.stringify({
        error: "Unauthorized"
      }), {
        status: 401,
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json"
        }
      });
    }
    const body = await req.json();
    const { plan_id, token_pack_id, amount, description, return_url, cancel_url } = body;
    // Resolve the item being purchased
    let itemName = description || "Achat tokens KOS";
    let totalAmount = amount;
    if (token_pack_id && TOKEN_PACKS[token_pack_id]) {
      const pack = TOKEN_PACKS[token_pack_id];
      itemName = `${pack.name} — ${pack.tokens} tokens`;
      totalAmount = pack.price;
    } else if (plan_id && PLANS[plan_id]) {
      const plan = PLANS[plan_id];
      itemName = `${plan.name} — ${plan.tokens} tokens/mois`;
      totalAmount = plan.price;
    }
    if (!totalAmount || totalAmount <= 0) {
      return new Response(JSON.stringify({
        error: "Invalid amount"
      }), {
        status: 400,
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json"
        }
      });
    }
    const masterKey = Deno.env.get("PAYDUNYA_MASTER_KEY");
    const privateKey = Deno.env.get("PAYDUNYA_PRIVATE_KEY");
    const token = Deno.env.get("PAYDUNYA_TOKEN");
    if (!masterKey || !privateKey || !token) {
      return new Response(JSON.stringify({
        error: "PayDunya configuration incomplete",
        detail: "PAYDUNYA_MASTER_KEY, PAYDUNYA_PRIVATE_KEY, and PAYDUNYA_TOKEN must be set in Supabase secrets."
      }), {
        status: 500,
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json"
        }
      });
    }
    // Create PayDunya invoice
    const paydunyaPayload = {
      invoice: {
        items: [
          {
            name: itemName,
            quantity: 1,
            unit_price: totalAmount.toString(),
            total_price: totalAmount.toString(),
            description: `Achat de tokens KOS RegTech AI — ${user.email}`
          }
        ],
        total_amount: totalAmount.toString(),
        description: itemName,
        currency: "XOF"
      },
      store: {
        name: "KOS RegTech AI",
        website_url: "https://app.khepraexperts.com"
      },
      actions: {
        return_url: return_url || "https://app.khepraexperts.com/dashboard",
        cancel_url: cancel_url || "https://app.khepraexperts.com/dashboard"
      },
      custom_data: {
        user_id: user.id,
        user_email: user.email,
        token_pack_id: token_pack_id || plan_id || "",
        token_amount: token_pack_id ? TOKEN_PACKS[token_pack_id]?.tokens ?? 0 : plan_id ? PLANS[plan_id]?.tokens ?? 0 : 0
      }
    };
    const response = await fetch(`${PAYDUNYA_API}/checkout-invoice/create`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "PAYDUNYA-MASTER-KEY": masterKey,
        "PAYDUNYA-PRIVATE-KEY": privateKey,
        "PAYDUNYA-TOKEN": token
      },
      body: JSON.stringify(paydunyaPayload)
    });
    const result = await response.json();
    if (result.response_code !== "00" || !result.invoice_url) {
      return new Response(JSON.stringify({
        error: result.response_text || "PayDunya invoice creation failed",
        detail: JSON.stringify(result)
      }), {
        status: 400,
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json"
        }
      });
    }
    // Store pending transaction reference
    if (result.token) {
      const serviceClient = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "");
      await serviceClient.from("token_transactions").insert({
        user_id: user.id,
        type: "credit",
        amount: paydunyaPayload.custom_data.token_amount,
        description: `Paiement en cours — ${itemName}`,
        reference: result.token,
        balance_after: -1
      });
    }
    return new Response(JSON.stringify({
      invoice_url: result.invoice_url,
      token: result.token
    }), {
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json"
      }
    });
  } catch (err) {
    return new Response(JSON.stringify({
      error: err instanceof Error ? err.message : "Internal error"
    }), {
      status: 500,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json"
      }
    });
  }
});
