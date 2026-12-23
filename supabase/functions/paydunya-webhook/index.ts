import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type"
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
    const body = await req.json();
    const { invoice_token, status, custom_data } = body;
    if (!invoice_token) {
      return new Response(JSON.stringify({
        error: "Missing invoice_token"
      }), {
        status: 400,
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json"
        }
      });
    }
    const serviceClient = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "");
    if (status === "completed") {
      const userId = custom_data?.user_id;
      const tokenAmount = custom_data?.token_amount || 0;
      const tokenPackId = custom_data?.token_pack_id || "";
      const userEmail = custom_data?.user_email || "";
      if (!userId || tokenAmount <= 0) {
        return new Response(JSON.stringify({
          error: "Invalid custom_data"
        }), {
          status: 400,
          headers: {
            ...corsHeaders,
            "Content-Type": "application/json"
          }
        });
      }
      // Get current balance
      const { data: tokenRow, error: fetchError } = await serviceClient.from("user_tokens").select("balance").eq("user_id", userId).maybeSingle();
      if (fetchError) {
        return new Response(JSON.stringify({
          error: fetchError.message
        }), {
          status: 500,
          headers: {
            ...corsHeaders,
            "Content-Type": "application/json"
          }
        });
      }
      const currentBalance = tokenRow?.balance ?? 0;
      const newBalance = currentBalance + tokenAmount;
      // Update balance
      const { error: updateError } = await serviceClient.from("user_tokens").upsert({
        user_id: userId,
        balance: newBalance,
        updated_at: new Date().toISOString()
      }, {
        onConflict: "user_id"
      });
      if (updateError) {
        return new Response(JSON.stringify({
          error: updateError.message
        }), {
          status: 500,
          headers: {
            ...corsHeaders,
            "Content-Type": "application/json"
          }
        });
      }
      // Record confirmed transaction
      await serviceClient.from("token_transactions").insert({
        user_id: userId,
        type: "credit",
        amount: tokenAmount,
        description: `Paiement confirmé — Pack ${tokenPackId} (${userEmail})`,
        reference: invoice_token,
        balance_after: newBalance
      });
      // Send confirmation email via Resend if configured
      try {
        const resendApiKey = Deno.env.get("RESEND_API_KEY");
        const resendDomain = Deno.env.get("RESEND_FROM_DOMAIN");
        if (resendApiKey && resendDomain && userEmail) {
          await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
              "Authorization": `Bearer ${resendApiKey}`,
              "Content-Type": "application/json"
            },
            body: JSON.stringify({
              from: `Khepra KOS <noreply@${resendDomain}>`,
              to: [
                userEmail
              ],
              subject: "Confirmation de paiement — Crédit tokens KOS",
              html: `<div style="font-family:sans-serif;max-width:600px;margin:auto;padding:24px;border:1px solid #e5e7eb;border-radius:8px;">
                <h2 style="color:#166534;">Paiement confirmé</h2>
                <p>Bonjour,</p>
                <p>Votre paiement a été confirmé. <strong>${tokenAmount} tokens</strong> ont été crédités sur votre compte KOS.</p>
                <p><strong>Référence :</strong> ${invoice_token}</p>
                <p><strong>Nouveau solde :</strong> ${newBalance} tokens</p>
                <p style="margin-top:24px;font-size:12px;color:#9ca3af;">Khepra Experts — KOS RegTech AI</p>
              </div>`
            })
          });
        }
      } catch  {
      // Email non bloquant — ne pas faire échouer le webhook
      }
      return new Response(JSON.stringify({
        success: true,
        balance: newBalance
      }), {
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json"
        }
      });
    }
    // Payment failed or cancelled — log but don't credit
    return new Response(JSON.stringify({
      success: false,
      status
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
