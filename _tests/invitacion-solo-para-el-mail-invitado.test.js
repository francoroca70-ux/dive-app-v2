// Aceptar una invitación sólo vincula la cuenta del mail invitado — 09/12.
//
//   node _tests/invitacion-solo-para-el-mail-invitado.test.js
//
// Hasta el 09/12 la tabla `invites` tenía una sola política, «cualquiera del
// centro puede todo», e invite-accept vinculaba cualquier userId que le
// mandaran con el link. Juntas: un tripulante creaba una invitación de
// encargado para un segundo mail suyo, la aceptaba y subía de rol.
//
// La mitad de la base (RLS: sólo dueño, encargado o capitán con permisos de
// gerente crean, ven y borran; nunca una de dueño; sin UPDATE) se probó contra
// la base real haciéndose pasar por cada rol — jsdom no puede verla. Esto
// cuida la otra mitad: que la función mire DE QUIÉN es la cuenta antes de
// darle un lugar en el centro.
const fs=require('fs'); const path=require('path');
const src=fs.readFileSync(path.join(__dirname,'..','supabase','functions','invite-accept','index.ts'),'utf8');
let fail=0;
function chk(n,ok,x){console.log((ok?'PASS  ':'FAIL  ')+n+(x?'  '+x:'')); if(!ok)fail=1;}

const iAccept=src.indexOf('if (action === "accept")');
const iCuenta=src.indexOf('sb.auth.admin.getUserById(userId)');
const iCompara=src.indexOf('mailDeLaCuenta !== String(invite.email');
const iStaff=src.indexOf('from("staff").insert(');
const iAceptada=src.indexOf('update({ accepted: true })');

chk('busca la cuenta con la clave de servicio, dentro de accept', iAccept>0 && iCuenta>iAccept);
chk('compara su mail con el de la invitación', iCompara>iCuenta);
chk('ANTES de crear la fila de personal', iStaff>iCompara);
chk('y antes de marcarla aceptada', iAceptada>iCompara);
chk('sin distinguir mayúsculas', /mailDeLaCuenta = String\(cuenta\.user\.email \|\| ""\)\.trim\(\)\.toLowerCase\(\)/.test(src)
  && /String\(invite\.email \|\| ""\)\.trim\(\)\.toLowerCase\(\)/.test(src));
chk('una cuenta sin mail no pasa', /!mailDeLaCuenta \|\|/.test(src));
chk('mail distinto → el código que la app ya traduce', /return json\(\{ error: "invalid_user_link" \}, 403\)/.test(src));
chk('el rol sale de la invitación, nunca del pedido', /role: invite\.role/.test(src) && !/const \{[^}]*\brole\b[^}]*\} = body/.test(src));
chk('el centro sale de la invitación, nunca del pedido', /org_id: invite\.org_id/.test(src) && !/const \{[^}]*\borg_?[iI]d\b[^}]*\} = body/.test(src));

// ─── Vencimiento (09/12) ───
// `expires_at` existía desde el principio y nadie lo miraba: un link servía
// para siempre. Se corta en la función, antes de status Y de accept.
const iBusca=src.indexOf('.eq("token", token)');
const iVence=src.indexOf('new Date(invite.expires_at) < new Date()');
const iStatus=src.indexOf('if (action === "status")');
chk('la función lee expires_at de la invitación', /location_id, accepted, expires_at"\)/.test(src));
chk('una vencida se corta antes de status y de accept', iVence>iBusca && iStatus>iVence && iAccept>iVence);
chk('y contesta expired, no not_found', /return json\(\{ valid: false, error: "expired" \}\)/.test(src));
chk('una vencida no cuenta como pendiente al registrarse', /\.gt\("expires_at", new Date\(\)\.toISOString\(\)\)/.test(src));

const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const lista=html.slice(html.indexOf('async function loadPendingInvites()'), html.indexOf('async function copyInviteLink('));
chk('la lista de pendientes marca las vencidas', /estaVencida\(inv\)/.test(lista) && /crew_status_expired_badge/.test(lista));
chk('a una vencida no se le ofrece copiar el link muerto',
  /estaVencida\(inv\)\s*\?\s*`<span[^`]*`\s*:\s*`[^`]*copyInviteLink/.test(lista));
chk('el mail de la invitación se escapa', /\$\{escapeHtml\(inv\.email\)\}/.test(lista) && !/\$\{inv\.email\}/.test(lista));
chk('los textos nuevos están en los dos idiomas',
  ['crew_status_expired_badge','crew_invite_expired_hint','auth_invite_link_invalid'].every(k=>(html.match(new RegExp(k+": '",'g'))||[]).length===2));

process.exit(fail);
