// Supabase Edge Function: invite-accept
// Powers the public, no-login "you're invited" page reached via a link in
// the staff invite email (index.html?invite=TOKEN). Same reasoning as
// waiver-remote-signing: the anon key has no RLS access to the `invites`
// table (an open anon SELECT policy would leak every pending invite --
// email, role, org name -- across every operation using this app), so this
// runs entirely on the service role key instead. Three actions:
//   - status: looks up the invite by token, returns the safe display fields
//   - accept: called after the browser's own supabase.auth.signUp/signIn
//     succeeds: creates the staff row + marks the invite accepted, using the
//     already-known user id -- avoids needing a self-insert RLS policy on
//     `staff` for brand-new accounts.
//   - check_pending: called from the GENERAL "create your shop's account"
//     signup form (not the invite link) -- catches the case of someone
//     being told "download the app and sign up" by a manager who actually
//     meant "use the invite I sent you". Without this, that person creates
//     and becomes owner of their OWN new shop instead of joining the one
//     they were hired at, which is confusing to unwind later (see the
//     jota.de.fardo@gmail.com case this was built in response to). Returns
//     only a boolean, not the org name/role -- enough to redirect someone to
//     their own inbox without turning this into a second, email-keyed way to
//     probe "who has a pending invite somewhere" beyond what's needed.
//
// Called from index.html via sb.functions.invoke('invite-accept', { body: {...} }).
// No secrets need to be set manually -- SUPABASE_URL and
// SUPABASE_SERVICE_ROLE_KEY are automatically available to every edge function.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const sb = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

  try {
    const body = await req.json();
    const { action, token } = body || {};
    if (!action) {
      return json({ error: "Missing action" }, 400);
    }

    // ─── action: check_pending ───
    // Doesn't take a token -- runs off the email the person is about to
    // sign up with, before any account is created.
    if (action === "check_pending") {
      const { email } = body || {};
      if (!email) return json({ error: "Missing email" }, 400);
      const { data: pending } = await sb
        .from("invites")
        .select("id")
        .eq("email", email)
        .or("accepted.eq.false,accepted.is.null")
        // Una invitación vencida no cuenta como pendiente: mandar a alguien a
        // buscar en su casilla un link que ya no abre es peor que dejarlo
        // registrarse (09/12).
        .gt("expires_at", new Date().toISOString())
        .limit(1)
        .maybeSingle();
      return json({ hasPending: !!pending });
    }

    if (!token) {
      return json({ error: "Missing token" }, 400);
    }

    // Every action starts by resolving the invite the same way -- must be
    // unaccepted. Re-checked again inside `accept` in case of a double click.
    // Match accepted = false OR NULL, not just false: the invites table's
    // `accepted` column has no default set at the row level in the insert
    // code (Settings -> Crew never sets it), so if the column itself
    // defaults to NULL rather than false, a plain `.eq('accepted', false)`
    // would never match ANY invite, ever, under normal SQL NULL semantics --
    // which looks exactly like "this invite is invalid" for every invite.
    const { data: invite } = await sb
      .from("invites")
      .select("id, org_id, email, role, custom_role_name, full_name, location_id, accepted, expires_at")
      .eq("token", token)
      .or("accepted.eq.false,accepted.is.null")
      .maybeSingle();

    if (!invite) return json({ valid: false, error: "not_found" });

    // Vencida (09/12): `expires_at` existía desde el principio (7 días por
    // defecto en la base) y nadie lo miraba, así que un link de invitación
    // servía para siempre. Se corta acá, antes de status y de accept. Medido
    // antes de elegir: de 15 aceptadas, 14 lo hicieron en menos de 6 días.
    // Una vencida la vuelve a mandar quien gestiona el personal.
    if (invite.expires_at && new Date(invite.expires_at) < new Date()) {
      return json({ valid: false, error: "expired" });
    }

    // ─── action: status ───
    if (action === "status") {
      const { data: org } = await sb.from("organizations").select("name").eq("id", invite.org_id).maybeSingle();
      return json({
        valid: true,
        email: invite.email,
        fullName: invite.full_name || "",
        role: invite.role,
        customRoleName: invite.custom_role_name || null,
        orgName: org?.name || "",
      });
    }

    // ─── action: accept ───
    // Runs after the browser has already created/signed in to the auth user
    // for invite.email, so userId is trustworthy for linking -- but we still
    // never trust org_id/role/email from the client, only from the token's
    // own invite row looked up above.
    if (action === "accept") {
      const { userId, fullName } = body || {};
      if (!userId) return json({ error: "Missing userId" }, 400);

      // 09/12: la cuenta que se vincula tiene que ser la del mail INVITADO.
      // Antes bastaba tener el link para pegarle cualquier cuenta, y junto con
      // que cualquiera del personal podía crear invitaciones, un tripulante se
      // podía hacer encargado con un segundo mail. No se exige sesión porque
      // el proyecto pide confirmar el mail: quien recién se registra todavía
      // no tiene sesión en este momento (medido el 09/12: sólo 1 de 50
      // cuentas quedó confirmada al crearse). Lo que sí se puede medir es de quién
      // es la cuenta, con la clave de servicio.
      // Un mail distinto devuelve el mismo código que una cuenta inexistente:
      // el flujo legítimo nunca llega acá (la app se registra con el mail de
      // la invitación), y así las apps ya instaladas muestran un texto
      // traducido en vez de un código crudo.
      const { data: cuenta, error: errCuenta } = await sb.auth.admin.getUserById(userId);
      if (errCuenta || !cuenta?.user) return json({ error: "invalid_user_link" }, 400);
      const mailDeLaCuenta = String(cuenta.user.email || "").trim().toLowerCase();
      if (!mailDeLaCuenta || mailDeLaCuenta !== String(invite.email || "").trim().toLowerCase()) {
        return json({ error: "invalid_user_link" }, 403);
      }

      const { data: existingStaff } = await sb
        .from("staff")
        .select("id")
        .eq("id", userId)
        .eq("org_id", invite.org_id)
        .maybeSingle();

      if (!existingStaff) {
        const { error: staffErr } = await sb.from("staff").insert({
          id: userId,
          org_id: invite.org_id,
          full_name: fullName || invite.full_name || "",
          email: invite.email,
          role: invite.role,
          custom_role_name: invite.role === "custom" ? (invite.custom_role_name || null) : null,
        });
        if (staffErr) {
          // A foreign-key failure here means userId doesn't exist in
          // auth.users -- the client sent a bad id (e.g. Supabase's
          // anti-enumeration decoy user for an email that already has an
          // account). Never leak the raw Postgres constraint name to the
          // tester; give index.html a stable code it can show a real
          // message for instead.
          if (staffErr.code === "23503") {
            return json({ error: "invalid_user_link" }, 400);
          }
          return json({ error: staffErr.message }, 500);
        }

        if (invite.location_id) {
          await sb.from("staff_locations").insert({ staff_id: userId, location_id: invite.location_id });
        }
      }

      await sb.from("invites").update({ accepted: true }).eq("id", invite.id);
      return json({ success: true });
    }

    return json({ error: "Unknown action" }, 400);
  } catch (err) {
    return json({ error: (err as Error).message }, 500);
  }
});
