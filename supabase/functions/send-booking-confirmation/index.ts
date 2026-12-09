// Supabase Edge Function: send-booking-confirmation
// Manda la confirmación de una reserva al contacto del grupo, con el link para
// firmar los waivers. La llama sendBookingConfirmationIfNeeded() en index.html
// con { groupId } y nada más.
//
// 08/12: reescrita para que reciba sólo el id. Antes aceptaba destinatario,
// nombres, precio y link del navegador SIN verificar quién llamaba: una llamada
// con la clave pública, sin sesión, llegó a ejecutarse. Ahora busca todo en la
// base, exige que quien llama sea del centro, escapa lo que va al HTML y marca
// `confirmation_sent_at` del lado del servidor. Lo desplegado era además la
// versión del 15/07: el rediseño del 05/08 nunca se había subido. El porqué
// completo, en ../_shared/correo.ts.

import { esc, json, corsHeaders, servicio, quienLlama, grupoDelCentro, linkDeFirmaDelGrupo, linkDeFirmaVencido, mandarMail, ORIGEN_DE_IMAGENES }
  from "../_shared/correo.ts";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const sb = servicio();
    const caller = await quienLlama(req, sb);
    if (caller instanceof Response) return caller;

    const { groupId } = await req.json().catch(() => ({}));
    const r = await grupoDelCentro(sb, groupId, caller.orgId);
    if (r.error) return r.error;
    const { grupo, salida } = r;
    if (!grupo.contact_email) return json({ error: "no_contact_email" }, 422);
    // Una sola vez por grupo: si ya salió, no se repite aunque alguien insista.
    if (grupo.confirmation_sent_at) return json({ success: true, skipped: "already_sent" });
    // Una reserva cargada después del viaje no se confirma: el mail diría «see
    // you on…» de una fecha pasada, con un link de firma muerto.
    if (linkDeFirmaVencido(salida.trip_date)) return json({ success: true, skipped: "trip_over" });

    const { data: org } = await sb.from("organizations").select("name, email, currency").eq("id", caller.orgId).maybeSingle();
    const centro = org?.name || "Your dive operator";
    const orgEmail = org?.email || null;
    const guestName = grupo.contact_name || "Guest";
    const tripType = (salida.trip_name || String(salida.trip_type || "Trip").replace(/_/g, " "));
    const tripDate = salida.trip_date || "";
    const tripTime = salida.trip_time || "";
    const boatName = salida.boats?.name || "";
    const pricePerPerson = grupo.price_per_person || null;
    const currency = salida.currency || org?.currency || "USD";
    const waiverLink = await linkDeFirmaDelGrupo(sb, { id: grupo.id, orgId: caller.orgId, fechaSalida: tripDate });

    const orgLabel = esc(centro);
    const dateLabel = tripDate
      ? new Date(tripDate + "T12:00:00").toLocaleDateString("en-US", {
          weekday: "long", year: "numeric", month: "long", day: "numeric",
        })
      : "";

    function detailRow(label: string, value: string) {
      return `
        <tr>
          <td style="padding:6px 0;font-size:13px;color:#667085;width:120px;vertical-align:top;">${esc(label)}</td>
          <td style="padding:6px 0;font-size:14px;color:#0a1628;font-weight:600;">${esc(value)}</td>
        </tr>
      `;
    }

    const detailRows = [
      detailRow("Trip", tripType || "Trip"),
      dateLabel ? detailRow("Date", dateLabel) : "",
      tripTime ? detailRow("Departure", String(tripTime).slice(0, 5)) : "",
      boatName ? detailRow("Boat", boatName) : "",
      pricePerPerson ? detailRow("Price per person", `${currency || "USD"} ${Number(pricePerPerson).toFixed(2)}`) : "",
    ].join("");

    // Waiver CTA: the group's signing link, built here from the database (see
    // linkDeFirmaDelGrupo). Lets every guest in the group sign before they
    // arrive, same as Smartwaiver's event-link / WaiverForever's group flow.
    const waiverSection = waiverLink
      ? `
        <tr>
          <td style="padding:0 32px 8px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fff8e6;border:1px solid #f0d78c;border-radius:10px;">
              <tr>
                <td style="padding:18px 20px;">
                  <p style="margin:0 0 12px;font-size:14px;line-height:1.5;color:#5a4c1f;"><strong>One more thing</strong> — please sign your waiver(s) before you arrive so check-in is quick. If your booking has more than one guest, everyone can sign from the same link.</p>
                  <a href="${esc(waiverLink)}" style="background:#1a6b8a;color:#ffffff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:700;font-size:14px;display:inline-block;">Sign waiver(s)</a>
                  <p style="margin:12px 0 0;font-size:11px;color:#8a7a3d;word-break:break-all;">If the button doesn't work, copy and paste this link into your browser:<br>${esc(waiverLink)}</p>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      `
      : "";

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
              <p style="margin:0 0 6px;font-size:12px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#4fc3f7;">Booking Confirmed</p>
              <h1 style="margin:0 0 20px;font-size:22px;line-height:1.3;color:#0a1628;">Your trip with ${orgLabel} is booked!</h1>
              <p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#1a2a3a;">Hi ${esc(guestName || "there")},</p>
              <p style="margin:0 0 22px;font-size:15px;line-height:1.6;color:#1a2a3a;">Thanks for booking with ${orgLabel}! Here's a summary of your upcoming trip, plus what to do before you arrive.</p>
            </td>
          </tr>
          <tr>
            <td style="padding:0 32px 20px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f0f8ff;border-radius:10px;">
                <tr>
                  <td style="padding:18px 22px;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                      ${detailRows}
                    </table>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          ${waiverSection}
          <tr>
            <td style="padding:20px 32px 8px;">
              <p style="margin:0 0 12px;font-size:13px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:#1a6b8a;">Before you arrive</p>
              <p style="margin:0 0 8px;font-size:14px;line-height:1.5;color:#1a2a3a;">• Sign your waiver(s) ahead of time so check-in is quick.</p>
              <p style="margin:0 0 8px;font-size:14px;line-height:1.5;color:#1a2a3a;">• Please arrive a few minutes before departure.</p>
              <p style="margin:0;font-size:14px;line-height:1.5;color:#1a2a3a;">• Need to change anything? Just reply to this email${orgEmail ? ` or reach us at ${esc(orgEmail)}` : ""}.</p>
            </td>
          </tr>
          <tr>
            <td style="padding:24px 32px 32px;">
              <p style="margin:0;font-size:14px;color:#1a2a3a;">See you soon — safe travels!</p>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 32px;border-top:1px solid #eef2f6;">
              <p style="margin:0;font-size:12px;color:#8a99ab;">Seven Seas Operations · sent on behalf of ${orgLabel}</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
    `;

    const enviado = await mandarMail({
      para: grupo.contact_email,
      asunto: `Booking confirmed — ${tripType} on ${dateLabel}`,
      html,
      deParte: centro,
      responderA: orgEmail,
    });
    if (enviado.ok) {
      await sb.from("trip_groups").update({ confirmation_sent_at: new Date().toISOString() }).eq("id", grupo.id);
    }
    return enviado;
  } catch (err) {
    return json({ error: (err as Error).message }, 500);
  }
});
