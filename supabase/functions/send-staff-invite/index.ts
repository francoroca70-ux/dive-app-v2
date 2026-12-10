// Supabase Edge Function: send-staff-invite
// Manda el mail de invitación a una persona de la tripulación. La llama
// index.html al invitar desde Configuración → Tripulación, con { inviteId } y
// nada más: la invitación ya está guardada en `invites`.
//
// 08/12: reescrita para que reciba sólo el id. Antes aceptaba destinatario,
// nombre, rol y link del navegador sin verificar quién llamaba, así que se podía
// usar para mandar, desde nuestro remitente, un mail «te invitaron» con un link a
// cualquier lado. Ahora busca la invitación en la base, exige que quien llama sea
// del mismo centro y que sea dueño, encargado o quien la creó, y arma el link
// con el dominio público. Lo desplegado era además la versión del 18/07: el
// rediseño del 05/08 nunca se había subido. El porqué completo, en
// ../_shared/correo.ts.

import { esc, json, corsHeaders, servicio, quienLlama, mandarMail, APP_PUBLICA, ORIGEN_DE_IMAGENES, REMITENTE_SEVEN_SEAS, pieConBannerDeSevenSeas }
  from "../_shared/correo.ts";

const PUEDEN_INVITAR = ["owner", "manager"];

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const sb = servicio();
    const caller = await quienLlama(req, sb);
    if (caller instanceof Response) return caller;

    const { inviteId } = await req.json().catch(() => ({}));
    if (!inviteId) return json({ error: "missing_invite" }, 400);
    const { data: inv, error } = await sb.from("invites")
      .select("id, org_id, email, role, custom_role_name, full_name, token, created_by")
      .eq("id", inviteId).maybeSingle();
    if (error) return json({ error: "invite_lookup_failed" }, 500);
    if (!inv) return json({ error: "invite_not_found" }, 404);
    if (inv.org_id !== caller.orgId) return json({ error: "not_your_org" }, 403);
    if (!PUEDEN_INVITAR.includes(caller.role) && inv.created_by !== caller.userId) {
      return json({ error: "not_allowed" }, 403);
    }
    if (!inv.email || !inv.token) return json({ error: "invite_incomplete" }, 422);

    const { data: org } = await sb.from("organizations").select("name").eq("id", caller.orgId).maybeSingle();
    const centro = org?.name || "Seven Seas";
    const orgLabel = esc(centro);
    const fullName = inv.full_name || "";
    const roleLabel = esc(inv.custom_role_name || String(inv.role || "crew").replace(/_/g, " ")
      .replace(/\b\w/g, (c: string) => c.toUpperCase()));
    const inviteUrl = esc(`${APP_PUBLICA}?invite=${encodeURIComponent(inv.token)}`);

    const html = `
<!DOCTYPE html>
<html>
<body style="margin:0;padding:0;background:#f0f8ff;font-family:Arial,Helvetica,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f0f8ff;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
          <tr>
            <td align="center" style="background:#0a1628;padding:32px 24px;">
              <img src="${ORIGEN_DE_IMAGENES}/assets/icons/icon-192.png" width="52" height="52" alt="Seven Seas" style="display:block;margin:0 auto 14px;border-radius:12px;">
              <img src="${ORIGEN_DE_IMAGENES}/assets/logo-wordmark-white.png" width="150" alt="Seven Seas" style="display:block;margin:0 auto;">
            </td>
          </tr>
          <tr>
            <td style="padding:36px 32px 8px;">
              <p style="margin:0 0 6px;font-size:12px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#4fc3f7;">Crew Invitation</p>
              <h1 style="margin:0 0 20px;font-size:22px;line-height:1.3;color:#0a1628;">You're invited to join ${orgLabel}</h1>
              <p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#1a2a3a;">Hi ${esc(fullName || "there")},</p>
              <p style="margin:0 0 22px;font-size:15px;line-height:1.6;color:#1a2a3a;">
                ${orgLabel} added you as <strong>${roleLabel}</strong> on Seven Seas — the app the team uses to run day-to-day operations: trip schedules, checklists, digital waivers, and gear tracking, all in one place, even without wifi at the dock.
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:0 32px 8px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f0f8ff;border-radius:10px;">
                <tr>
                  <td style="padding:20px 22px;">
                    <p style="margin:0 0 12px;font-size:13px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:#1a6b8a;">Next steps</p>
                    <p style="margin:0 0 8px;font-size:14px;line-height:1.5;color:#1a2a3a;">1. Tap the button below and set a password for your account.</p>
                    <p style="margin:0 0 8px;font-size:14px;line-height:1.5;color:#1a2a3a;">2. Open Seven Seas from your phone's browser — no download needed, it works like an app.</p>
                    <p style="margin:0;font-size:14px;line-height:1.5;color:#1a2a3a;">3. You'll see today's trips and any tasks assigned to you as soon as you log in.</p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td align="center" style="padding:28px 32px 8px;">
              <a href="${inviteUrl}" style="background:#1a6b8a;color:#ffffff;padding:14px 32px;border-radius:8px;text-decoration:none;font-weight:700;font-size:15px;display:inline-block;">Set up your account</a>
            </td>
          </tr>
          <tr>
            <td style="padding:8px 32px 32px;">
              <p style="margin:0 0 4px;font-size:12px;color:#8a99ab;">If the button doesn't work, copy and paste this link into your browser:</p>
              <p style="margin:0;font-size:12px;color:#1a6b8a;word-break:break-all;">${inviteUrl}</p>
              <p style="margin:24px 0 0;font-size:14px;color:#1a2a3a;">Welcome aboard — see you on the water.</p>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 32px;border-top:1px solid #eef2f6;">
              <p style="margin:0;font-size:12px;color:#8a99ab;">This invite was sent by ${orgLabel} via Seven Seas.</p>
            </td>
          </tr>${pieConBannerDeSevenSeas()}
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
    `;

    return await mandarMail({
      para: inv.email,
      asunto: `You're invited to join ${centro}`,
      html,
      // La invitación es de Seven Seas (10/12): sale de contact@, que muestra
      // el logo en Gmail, con el centro en el nombre para que se reconozca.
      deParte: `${centro} via Seven Seas`,
      desde: REMITENTE_SEVEN_SEAS,
    });
  } catch (err) {
    return json({ error: (err as Error).message }, 500);
  }
});
