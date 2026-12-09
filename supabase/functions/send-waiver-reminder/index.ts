// Supabase Edge Function: send-waiver-reminder
// Le manda al contacto de un grupo de reserva un recordatorio de que UN huésped
// todavía no firmó su waiver, con el link para firmar a distancia. Lo llama
// remindWaiverGuest() en index.html con { groupId, participantId } y nada más.
//
// 08/12: reescrita. Lo desplegado con este nombre era la PLANTILLA DE EJEMPLO de
// Supabase («Hello …»), así que el botón nunca mandó nada; y la versión del repo
// aceptaba destinatario, nombres y link del navegador, sin verificar quién
// llamaba. Ahora busca todo en la base y exige que quien llama sea del centro.
// El porqué completo, en ../_shared/correo.ts.

import { esc, json, corsHeaders, servicio, quienLlama, grupoDelCentro, linkDeFirmaDelGrupo, linkDeFirmaVencido, mandarMail }
  from "../_shared/correo.ts";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const sb = servicio();
    const caller = await quienLlama(req, sb);
    if (caller instanceof Response) return caller;

    const { groupId, participantId } = await req.json().catch(() => ({}));
    const r = await grupoDelCentro(sb, groupId, caller.orgId);
    if (r.error) return r.error;
    const { grupo, salida } = r;
    if (!grupo.contact_email) return json({ error: "no_contact_email" }, 422);

    // El huésped tiene que ser de ESE grupo: si no, se podría usar el nombre de
    // cualquier huésped del centro en el mail de otro grupo.
    const { data: huesped } = await sb.from("participants")
      .select("full_name, group_id").eq("id", participantId || "").maybeSingle();
    if (!huesped || huesped.group_id !== grupo.id) return json({ error: "participant_not_in_group" }, 403);

    // Una salida que ya pasó (más los días de gracia) no admite firma: el mail
    // llevaría un link muerto. 409 y la app lo dice en el botón.
    if (linkDeFirmaVencido(salida.trip_date)) return json({ error: "trip_over" }, 409);

    const link = await linkDeFirmaDelGrupo(sb, { id: grupo.id, orgId: caller.orgId, fechaSalida: salida.trip_date });
    if (!link) return json({ error: "signing_link_failed" }, 500);

    const { data: org } = await sb.from("organizations").select("name, email").eq("id", caller.orgId).maybeSingle();
    const centro = org?.name || "Your dive operator";

    const html = `
      <div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;">
        <h2 style="color:#1a6b8a;">Waiver reminder — ${esc(centro)}</h2>
        <p>Hi ${esc(grupo.contact_name || "there")},</p>
        <p><strong>${esc(huesped.full_name || "One guest")}</strong> in your booking still needs to sign a waiver before the trip.</p>
        <p style="margin:16px 0;">
          <a href="${esc(link)}" style="background:#1a6b8a;color:#ffffff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:600;display:inline-block;">Sign now</a>
        </p>
        <p style="color:#888;font-size:0.85em;">If the button doesn't work, copy and paste this link into your browser:<br>${esc(link)}</p>
      </div>`;

    return await mandarMail({
      para: grupo.contact_email,
      asunto: `Reminder — please sign ${huesped.full_name ? huesped.full_name + "'s" : "your"} waiver`,
      html,
      deParte: centro,
      responderA: org?.email || null,
    });
  } catch (err) {
    return json({ error: (err as Error).message }, 500);
  }
});
