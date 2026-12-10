// Lo que comparten las tres funciones que mandan mail: quién llama, el escapado
// y el envío por Resend. UN solo lugar.
//
// ─── POR QUÉ EXISTE (08/12) ───
//
// Medido ese día: las tres funciones de mail (`send-booking-confirmation`,
// `send-staff-invite`, `send-waiver-reminder`) NO verificaban quién las llamaba
// y le creían al navegador el destinatario, el texto y el link. Una llamada
// hecha sólo con la clave pública que está en el código de la página, SIN
// iniciar sesión, llegó a ejecutar la confirmación de reservas. O sea: cualquiera
// podía mandar, desde nuestro remitente, un mail a quien quisiera con un link a
// donde quisiera — phishing con el nombre de Seven Seas. Y los nombres iban sin
// escapar al HTML, cuando el del huésped lo escribe el propio huésped al firmar
// a distancia.
//
// Desde ahí, las tres funciones:
//   · reciben SÓLO ids (qué grupo, qué huésped, qué invitación);
//   · exigen una sesión de verdad y que quien llama sea del MISMO centro;
//   · arman el destinatario, los nombres y el link con datos de la BASE;
//   · escapan todo lo que va al HTML.
//
// Y los links salen siempre del dominio público, no de donde está abierta la
// app: desde la app instalada `window.location.origin` es `capacitor://localhost`
// y el link que le llegaba al huésped no abría.

import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { vencimientoDelLinkDeFirma, linkDeFirmaVencido } from "./vencimiento.ts";
export { linkDeFirmaVencido };

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
const FROM_EMAIL = Deno.env.get("RESEND_FROM_EMAIL") || "onboarding@resend.dev";

// El dominio que aprobó Paddle y el que tiene la landing. Los links de invitación
// y de firma se abren ahí, en el navegador del que los recibe.
export const APP_PUBLICA = "https://www.sevenseasops.com/index.html";
export const ORIGEN_DE_IMAGENES = "https://www.sevenseasops.com";

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

export function json(cuerpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(cuerpo), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

export function servicio(): SupabaseClient {
  return createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
}

// Todo lo que va al HTML de un mail pasa por acá. Un nombre es texto de afuera.
export function esc(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export type QuienLlama = { userId: string; orgId: string; role: string };

// Quién llama, medido: una sesión válida (no la clave pública) y su fila de
// personal. Devuelve la Response de error si no alcanza, para cortar ahí.
export async function quienLlama(req: Request, sb: SupabaseClient): Promise<QuienLlama | Response> {
  const auth = req.headers.get("Authorization") || "";
  const token = auth.replace(/^Bearer\s+/i, "").trim();
  if (!token) return json({ error: "not_authenticated" }, 401);
  const { data, error } = await sb.auth.getUser(token);
  if (error || !data?.user) return json({ error: "not_authenticated" }, 401);
  const { data: staff, error: errStaff } = await sb
    .from("staff").select("id, org_id, role").eq("id", data.user.id).maybeSingle();
  if (errStaff) return json({ error: "staff_lookup_failed" }, 500);
  if (!staff?.org_id) return json({ error: "not_staff" }, 403);
  return { userId: data.user.id, orgId: staff.org_id, role: staff.role || "" };
}

// Desde qué casilla sale un mail que es DE Seven Seas, no de un centro (10/12,
// decidido por Fran). `contact@` es una cuenta de Google Workspace con el logo
// como foto de perfil, así que Gmail lo muestra junto al remitente. Los mails
// al huésped (confirmación, recordatorio) NO salen de acá: son del centro, y
// salen de FROM_EMAIL con el nombre del centro, sin nuestra marca.
export const REMITENTE_SEVEN_SEAS = "contact@sevenseasops.com";

// El pie con el banner de Seven Seas, para los mails que son de Seven Seas.
// Es una imagen porque Gmail no carga tipografías web; el alt dice lo mismo
// para quien tenga las imágenes bloqueadas. Fuente: assets/email-banner.png
// (1200×240, se muestra a 600 para que se vea nítido en pantallas densas).
export function pieConBannerDeSevenSeas(): string {
  return `
          <tr>
            <td align="center" style="padding:0;border-top:1px solid #eef2f6;">
              <a href="https://www.sevenseasops.com" style="text-decoration:none;">
                <img src="${ORIGEN_DE_IMAGENES}/assets/email-banner.png" width="560" alt="Seven Seas Operations — Bookings, crew, gear, checklists and waivers, run from the boat. sevenseasops.com" style="display:block;width:100%;max-width:560px;height:auto;border:0;">
              </a>
            </td>
          </tr>`;
}

export async function mandarMail(p: {
  para: string; asunto: string; html: string; deParte: string; responderA?: string | null;
  desde?: string;
}): Promise<Response> {
  if (!RESEND_API_KEY) return json({ error: "RESEND_API_KEY secret is not set" }, 500);
  // El nombre del remitente es el del centro: se saca lo que podría romper el
  // encabezado («<», «>», comillas, saltos de línea).
  const nombre = String(p.deParte || "Seven Seas").replace(/[<>"\r\n]/g, "").slice(0, 80) || "Seven Seas";
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { "Authorization": `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: `${nombre} <${p.desde || FROM_EMAIL}>`,
      to: [p.para],
      reply_to: p.responderA || undefined,
      subject: p.asunto.replace(/[\r\n]/g, " "),
      html: p.html,
    }),
  });
  const datos = await res.json().catch(() => ({}));
  if (!res.ok) return json({ error: datos }, 502);
  return json({ success: true, id: (datos as { id?: string }).id });
}

// El link de firma de un grupo: el que ya tiene, o uno nuevo. Lo arma el
// servidor, con el token de la base y el dominio público.
// Devuelve el link, o null si no se pudo crear. Quien llama tiene que preguntar
// ANTES `linkDeFirmaVencido(fechaSalida)`: mandar un link muerto es peor que no
// mandar nada (el huésped lee «este link venció» en un mail que acaba de llegar).
export async function linkDeFirmaDelGrupo(
  sb: SupabaseClient, grupo: { id: string; orgId: string; fechaSalida?: string | null },
): Promise<string | null> {
  const { data: existente } = await sb
    .from("waiver_signing_links").select("token").eq("group_id", grupo.id).maybeSingle();
  let token = existente?.token as string | undefined;
  if (!token) {
    token = crypto.randomUUID();
    // Se guarda por compatibilidad; quien decide si sirve es
    // vencimientoDelLinkDeFirma() con la fecha ACTUAL de la salida.
    const expira = vencimientoDelLinkDeFirma(grupo.fechaSalida)?.toISOString() ?? null;
    const { error } = await sb.from("waiver_signing_links")
      .insert({ org_id: grupo.orgId, group_id: grupo.id, token, expires_at: expira });
    if (error) return null;
  }
  return `${APP_PUBLICA}?waiver=${encodeURIComponent(token)}`;
}

// Un grupo de reserva con su salida, y si es del centro de quien llama.
export async function grupoDelCentro(sb: SupabaseClient, groupId: string, orgId: string) {
  if (!groupId) return { error: json({ error: "missing_group" }, 400) };
  const { data: g, error } = await sb.from("trip_groups")
    .select("id, contact_name, contact_email, price_per_person, confirmation_sent_at, trip_id, trips(org_id, trip_type, trip_name, trip_date, trip_time, currency, boats(name))")
    .eq("id", groupId).maybeSingle();
  if (error) return { error: json({ error: "group_lookup_failed" }, 500) };
  // deno-lint-ignore no-explicit-any
  const salida = (g as any)?.trips;
  if (!g || !salida) return { error: json({ error: "group_not_found" }, 404) };
  if (salida.org_id !== orgId) return { error: json({ error: "not_your_org" }, 403) };
  return { grupo: g, salida };
}
