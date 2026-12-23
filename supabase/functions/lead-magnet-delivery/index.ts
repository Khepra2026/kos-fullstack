import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.3";
const BRAND = {
  name: 'KHEPRA EXPERTS',
  primary: '#86BC25',
  secondary: '#0a0a0a',
  surface: '#ffffff',
  text: '#1a1a1a',
  textLight: '#6b6b6b',
  border: '#e5e5e5'
};
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type'
};
const LEAD_MAGNETS = {
  'checklist-conformite-bceao-cobac': {
    slug: 'checklist-conformite-bceao-cobac',
    pdfStoragePath: 'lead-magnets',
    pdfFilename: 'checklist-conformite-bceao-cobac.pdf',
    sequencePrefix: 'funnel_checklist',
    totalSequenceSteps: 5
  },
  'guide-levee-fonds-afrique': {
    slug: 'guide-levee-fonds-afrique',
    pdfStoragePath: 'lead-magnets',
    pdfFilename: 'guide-levee-fonds-afrique.pdf',
    sequencePrefix: 'funnel_guide_fonds',
    totalSequenceSteps: 5
  },
  'simulation-risque-reglementaire': {
    slug: 'simulation-risque-reglementaire',
    pdfStoragePath: 'lead-magnets',
    pdfFilename: 'simulation-risque-reglementaire.pdf',
    sequencePrefix: 'funnel_simulation',
    totalSequenceSteps: 5
  },
  'template-audit-gouvernance': {
    slug: 'template-audit-gouvernance',
    pdfStoragePath: 'lead-magnets',
    pdfFilename: 'template-audit-gouvernance.pdf',
    sequencePrefix: 'funnel_governance',
    totalSequenceSteps: 5
  },
  'mini-rapport-due-diligence': {
    slug: 'mini-rapport-due-diligence',
    pdfStoragePath: 'lead-magnets',
    pdfFilename: 'mini-rapport-due-diligence.pdf',
    sequencePrefix: 'funnel_dd',
    totalSequenceSteps: 5
  },
  'diagnostic-esg-maturite': {
    slug: 'diagnostic-esg-maturite',
    pdfStoragePath: 'lead-magnets',
    pdfFilename: 'diagnostic-esg-maturite.pdf',
    sequencePrefix: 'funnel_esg',
    totalSequenceSteps: 5
  }
};
function generateToken(length = 48) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b)=>chars[b % chars.length]).join('');
}
function wrapDeliveryEmail(leadMagnetName, downloadUrl, unsubscribeUrl) {
  return `<!DOCTYPE html>
<html lang="fr">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:0;background:#faf9f7;font-family:Helvetica Neue,Arial,sans-serif;line-height:1.6;color:${BRAND.text};">
<div style="max-width:640px;margin:0 auto;padding:20px;">
<div style="background:${BRAND.surface};border:1px solid ${BRAND.border};border-radius:8px;overflow:hidden;">
<div style="padding:28px 32px;border-bottom:3px solid ${BRAND.primary};text-align:center;background:${BRAND.secondary};">
<div style="font-size:20px;font-weight:800;color:${BRAND.primary};letter-spacing:2px;">${BRAND.name}</div>
</div>
<div style="padding:36px 32px;">
<h2 style="font-size:18px;color:${BRAND.secondary};margin:0 0 16px;">Votre ressource est prête !</h2>
<p style="font-size:14px;color:${BRAND.text};margin:0 0 12px;">Merci de votre interet pour <strong>${leadMagnetName}</strong>.</p>
<p style="font-size:14px;color:${BRAND.text};margin:0 0 24px;">Cliquez ci-dessous pour telecharger votre document :</p>
<div style="text-align:center;margin:24px 0;">
<a href="${downloadUrl}" style="display:inline-block;padding:14px 36px;background:${BRAND.primary};color:#0a0a0a;text-decoration:none;border-radius:8px;font-size:15px;font-weight:700;">Telecharger le document</a>
</div>
<p style="font-size:12px;color:${BRAND.textLight};margin:0 0 4px;">Ce lien de telechargement est valable 7 jours.</p>
<div style="margin-top:32px;padding-top:24px;border-top:1px solid ${BRAND.border};">
<p style="margin:0;font-size:13px;color:${BRAND.textLight};">${BRAND.name} — contact@khepraexperts.com</p>
</div>
</div>
<div style="padding:20px 32px;background:${BRAND.secondary};color:${BRAND.textLight};text-align:center;font-size:11px;">
<p style="margin:0 0 4px;">${BRAND.name} — Investment &amp; ESG Advisory</p>
<p style="margin:0;"><a href="${unsubscribeUrl}" style="color:${BRAND.textLight};text-decoration:underline;">Se desinscrire</a></p>
</div>
</div>
</div>
</body>
</html>`;
}
serve(async (req)=>{
  if (req.method === 'OPTIONS') {
    return new Response('ok', {
      headers: corsHeaders
    });
  }
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({
      success: false,
      error: 'Method not allowed'
    }), {
      status: 405,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/json'
      }
    });
  }
  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    const resendApiKey = Deno.env.get('RESEND_API_KEY');
    const supabase = createClient(supabaseUrl, supabaseServiceKey);
    const body = await req.json();
    const { email, full_name, organization, position, country, phone, lead_magnet_slug, source, utm_source, utm_medium, utm_campaign } = body;
    if (!email || !email.includes('@')) {
      return new Response(JSON.stringify({
        success: false,
        error: 'Email requis et valide'
      }), {
        status: 400,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json'
        }
      });
    }
    const config = LEAD_MAGNETS[lead_magnet_slug];
    if (!config) {
      return new Response(JSON.stringify({
        success: false,
        error: `Lead magnet inconnu: ${lead_magnet_slug}`,
        available: Object.keys(LEAD_MAGNETS)
      }), {
        status: 400,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json'
        }
      });
    }
    const now = new Date().toISOString();
    const downloadToken = generateToken();
    // 1. UPSERT LEAD
    const { data: existingLeads, error: lookupError } = await supabase.from('leads').select('id').eq('email', email).limit(1);
    if (lookupError) {
      console.error('Erreur lookup lead:', lookupError);
      return new Response(JSON.stringify({
        success: false,
        error: 'Erreur base de donnees'
      }), {
        status: 500,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json'
        }
      });
    }
    let leadId;
    if (existingLeads && existingLeads.length > 0) {
      leadId = existingLeads[0].id;
      await supabase.from('leads').update({
        full_name: full_name || undefined,
        organization: organization || undefined,
        position: position || undefined,
        country: country || undefined,
        phone: phone || undefined,
        lead_magnet_slug,
        source: source || 'lead_magnet',
        utm_source: utm_source || undefined,
        utm_medium: utm_medium || undefined,
        utm_campaign: utm_campaign || undefined,
        updated_at: now
      }).eq('id', leadId);
    } else {
      const { data: newLead, error: insertError } = await supabase.from('leads').insert({
        email,
        full_name: full_name || '',
        organization: organization || '',
        position: position || '',
        country: country || '',
        phone: phone || '',
        lead_magnet_slug,
        source: source || 'lead_magnet',
        utm_source: utm_source || null,
        utm_medium: utm_medium || null,
        utm_campaign: utm_campaign || null,
        status: 'new',
        created_at: now,
        updated_at: now
      }).select('id').single();
      if (insertError) {
        console.error('Erreur creation lead:', insertError);
        return new Response(JSON.stringify({
          success: false,
          error: 'Erreur creation lead'
        }), {
          status: 500,
          headers: {
            ...corsHeaders,
            'Content-Type': 'application/json'
          }
        });
      }
      leadId = newLead.id;
    }
    // 2. ENREGISTRER DOWNLOAD TOKEN
    const nextWeek = new Date();
    nextWeek.setDate(nextWeek.getDate() + 7);
    const expiresAt = nextWeek.toISOString();
    const { error: tokenError } = await supabase.from('lead_magnet_downloads').insert({
      lead_id: leadId,
      lead_magnet_slug,
      download_token: downloadToken,
      expires_at: expiresAt,
      downloaded: false,
      created_at: now
    });
    if (tokenError) {
      console.error('Erreur creation token:', tokenError);
    }
    // 3. ENROLLER DANS LA SEQUENCE EMAIL (5 emails)
    const sequenceId = `${config.sequencePrefix}_${leadId}_${Date.now()}`;
    const firstSendAt = new Date();
    firstSendAt.setHours(firstSendAt.getHours() + 1);
    const { error: enrollError } = await supabase.from('email_sequence_enrollments').insert({
      lead_id: leadId,
      sequence_id: sequenceId,
      lead_magnet_slug,
      status: 'active',
      current_step: 0,
      next_send_at: firstSendAt.toISOString(),
      created_at: now,
      updated_at: now
    });
    if (enrollError) {
      console.error('Erreur enrollment sequence:', enrollError);
    }
    // 4. ENVOYER EMAIL DE LIVRAISON IMMEDIATE via Resend
    const downloadUrl = `${supabaseUrl}/storage/v1/object/public/lead-magnets/${config.pdfFilename}?token=${downloadToken}`;
    const unsubscribeUrl = `${supabaseUrl}/functions/v1/unsubscribe?email=${encodeURIComponent(email)}&sequence=${sequenceId}`;
    const leadMagnetNames = {
      'checklist-conformite-bceao-cobac': 'Checklist Conformite BCEAO/COBAC',
      'guide-levee-fonds-afrique': 'Guide Levee de Fonds en Afrique',
      'simulation-risque-reglementaire': 'Simulation Risque Reglementaire',
      'template-audit-gouvernance': 'Template Audit Gouvernance',
      'mini-rapport-due-diligence': 'Mini-Rapport Due Diligence',
      'diagnostic-esg-maturite': 'Diagnostic ESG Maturite'
    };
    const leadMagnetName = leadMagnetNames[lead_magnet_slug] || lead_magnet_slug;
    let emailSent = false;
    let emailError = null;
    if (resendApiKey) {
      try {
        const htmlBody = wrapDeliveryEmail(leadMagnetName, downloadUrl, unsubscribeUrl);
        const textBody = `Votre ressource "${leadMagnetName}" est prete !\n\nTelechargez-la ici : ${downloadUrl}\n\nCe lien est valable 7 jours.\n\n${BRAND.name} — contact@khepraexperts.com\n\nSe desinscrire : ${unsubscribeUrl}`;
        const emailResponse = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${resendApiKey}`
          },
          body: JSON.stringify({
            from: `${BRAND.name} <contact@khepra-experts.com>`,
            to: [
              email
            ],
            subject: `Votre ${leadMagnetName} est pret — ${BRAND.name}`,
            html: htmlBody,
            text: textBody
          })
        });
        if (emailResponse.ok) {
          emailSent = true;
        } else {
          emailError = await emailResponse.text();
          console.error('Erreur Resend:', emailError);
        }
      } catch (err) {
        emailError = err.message;
        console.error('Exception Resend:', err);
      }
    } else {
      console.log(`SIMULATION — Email livraison a ${email} pour ${leadMagnetName}`);
      emailSent = true;
    }
    // 5. LOG ACTIVITE
    await supabase.from('lead_activities').insert({
      lead_id: leadId,
      activity_type: 'lead_magnet_delivery',
      metadata: {
        lead_magnet_slug,
        lead_magnet_name: leadMagnetName,
        email_sent: emailSent,
        email_error: emailError,
        sequence_enrolled: !enrollError,
        sequence_id: sequenceId,
        total_steps: config.totalSequenceSteps
      }
    });
    // 6. LOG EMAIL
    await supabase.from('email_logs').insert({
      type: 'lead_magnet_delivery',
      status: emailSent ? 'sent' : 'failed',
      recipient_email: email,
      subject: `Votre ${leadMagnetName} est pret`,
      function_name: 'lead-magnet-delivery'
    });
    return new Response(JSON.stringify({
      success: true,
      lead_id: leadId,
      download_token: downloadToken,
      email_sent: emailSent,
      email_error: emailError,
      sequence_enrolled: !enrollError,
      sequence_id: sequenceId,
      message: emailSent ? `Lead magnet "${leadMagnetName}" livre a ${email}. Sequence de ${config.totalSequenceSteps} emails programmee.` : `Lead enregistre mais email non envoye: ${emailError || 'Resend non configure'}`
    }), {
      status: 200,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/json'
      }
    });
  } catch (error) {
    console.error('Erreur lead-magnet-delivery:', error);
    return new Response(JSON.stringify({
      success: false,
      error: error.message || 'Erreur interne'
    }), {
      status: 500,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/json'
      }
    });
  }
});
