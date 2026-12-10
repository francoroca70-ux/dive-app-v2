// Las funciones que mandan mail reciben sólo ids y verifican quién llama.
//
//   node _tests/mails-solo-con-ids.test.js
//
// POR QUÉ EXISTE (08/12): las tres funciones de mail aceptaban del navegador el
// destinatario, el texto y el link, y no verificaban quién las llamaba. Una
// llamada hecha sólo con la clave pública, sin sesión, llegó a ejecutar la
// confirmación de reservas: cualquiera podía mandar, desde nuestro remitente,
// un mail a quien quisiera con un link a donde quisiera. Y lo desplegado del
// recordatorio de waiver era la plantilla de ejemplo de Supabase.
//
// Lo que se afirma es la REGLA, en los dos lados:
//   · la app manda SÓLO ids, nunca un destinatario, un nombre ni un link;
//   · cada función verifica quién llama ANTES de leer el pedido, busca todo en
//     la base, y lo que va al HTML pasa por esc();
//   · los links salen del dominio público, no de donde está abierta la app.
const fs=require('fs'); const path=require('path'); const {JSDOM}=require('./jsdom');
const RAIZ=path.join(__dirname,'..');
const html=fs.readFileSync(path.join(RAIZ,'index.html'),'utf8');
const leer=(f)=>fs.readFileSync(path.join(RAIZ,'supabase','functions',f),'utf8');
const compartido=leer('_shared/correo.ts');
const FUNCIONES=['send-booking-confirmation','send-staff-invite','send-waiver-reminder'];

let fail=0, corridas=0;
function chk(n,ok,x){corridas++;console.log((ok?'PASS  ':'FAIL  ')+n+(x?'  '+x:''));if(!ok)fail=1;}

// ─── 1 · El lado de la app ────────────────────────────────────────────────
const llamados=[...html.matchAll(/functions\.invoke\('(send-[a-z-]+)',\s*\{\s*body:\s*\{([^}]*)\}/g)];
chk('la app llama a las tres funciones de mail',FUNCIONES.every(f=>llamados.some(m=>m[1]===f)),llamados.map(m=>m[1]).join(','));
const PERMITIDAS=/^(groupId|participantId|inviteId)$/;
for(const m of llamados){
  const claves=m[2].split(',').map(s=>s.trim().split(':')[0].trim()).filter(Boolean);
  chk(m[1]+': el navegador manda sólo ids',claves.length>0 && claves.every(k=>PERMITIDAS.test(k)),claves.join(', '));
}
chk('ningún llamado de mail manda «to», «waiverLink» ni «inviteUrl»',
  !llamados.some(m=>/\b(to|waiverLink|inviteUrl|orgName|guestName)\s*:/.test(m[2])));

// ─── 2 · El lado de las funciones ─────────────────────────────────────────
chk('la verificación de quién llama vive en UN lugar',/export async function quienLlama\(/.test(compartido));
chk('exige una sesión de verdad (getUser), no sólo una clave',/sb\.auth\.getUser\(token\)/.test(compartido));
chk('y la fila de personal de quien llama',/from\("staff"\)\.select\("id, org_id, role"\)\.eq\("id", data\.user\.id\)/.test(compartido));
for(const f of FUNCIONES){
  const src=leer(f+'/index.ts');
  const iQuien=src.indexOf('await quienLlama(');
  const iBody=src.indexOf('await req.json(');
  chk(f+': verifica quién llama ANTES de leer el pedido',iQuien>0 && iBody>iQuien);
  chk(f+': corta si no es alguien del centro',/if \(caller instanceof Response\) return caller;/.test(src));
  chk(f+': no toma del pedido un destinatario ni un link',!/const \{[^}]*\b(to|waiverLink|inviteUrl)\b[^}]*\} = /.test(src));
  chk(f+': compara el centro del dato con el de quien llama',/caller\.orgId/.test(src));
  // Todo lo que va al HTML: o pasa por esc(), o es algo armado acá ya escapado.
  // pieConBannerDeSevenSeas(): HTML fijo de correo.ts, sin ningún dato de afuera.
  const YA_SEGUROS=/^(esc\(|orgLabel|roleLabel|inviteUrl|ORIGEN_DE_IMAGENES|detailRows|waiverSection|orgEmail \?|pieConBannerDeSevenSeas\(\))/;
  const tramosHtml=[...src.matchAll(/`([\s\S]*?)`/g)].map(m=>m[1]).filter(t=>/<(p|td|h1|h2|a|div)\b/.test(t));
  const crudos=tramosHtml.flatMap(t=>[...t.matchAll(/\$\{\s*([^}]+)\}/g)].map(m=>m[1].trim())).filter(e=>!YA_SEGUROS.test(e));
  chk(f+': nada entra crudo al HTML del mail',crudos.length===0,crudos.join(' | '));
}
chk('los nombres armados por adelantado sí se escapan',
  /const orgLabel = esc\(centro\);/.test(leer('send-booking-confirmation/index.ts')) &&
  /const orgLabel = esc\(centro\);/.test(leer('send-staff-invite/index.ts')) &&
  /const roleLabel = esc\(/.test(leer('send-staff-invite/index.ts')) &&
  /const inviteUrl = esc\(/.test(leer('send-staff-invite/index.ts')));
chk('el huésped tiene que ser de ESE grupo',/huesped\.group_id !== grupo\.id/.test(leer('send-waiver-reminder/index.ts')));
chk('sólo dueño, encargado o quien creó la invitación puede mandarla',
  /PUEDEN_INVITAR = \["owner", "manager"\]/.test(leer('send-staff-invite/index.ts')) && /inv\.created_by !== caller\.userId/.test(leer('send-staff-invite/index.ts')));
chk('la confirmación sale una sola vez por grupo, y la marca el servidor',
  /if \(grupo\.confirmation_sent_at\) return/.test(leer('send-booking-confirmation/index.ts')) &&
  /update\(\{ confirmation_sent_at:/.test(leer('send-booking-confirmation/index.ts')) &&
  !/update\(\{ confirmation_sent_at:/.test(html));

// ─── 3 · Los links, siempre del dominio público ───────────────────────────
const publicaApp=(html.match(/const APP_PUBLICA = '([^']+)'/)||[])[1];
const publicaFn=(compartido.match(/export const APP_PUBLICA = "([^"]+)"/)||[])[1];
chk('la app y las funciones usan el MISMO dominio público',!!publicaApp && publicaApp===publicaFn,publicaApp+' · '+publicaFn);
chk('ningún link de firma o invitación se arma con window.location',
  !/window\.location\.origin\}\$\{window\.location\.pathname\}\?(invite|waiver)=/.test(html));

// ─── 4 · El botón de recordar, corriendo la app de verdad ─────────────────
(async()=>{ try {
  const dom=new JSDOM(html,{runScripts:'outside-only',url:'https://www.sevenseasops.com/'});
  const {window}=dom;
  const invocados=[];
  const tabla=(n)=>{ const h={get(_,p){ if(p==='then') return (res)=>Promise.resolve({data:n==='trip_groups'?{contact_name:'Ana',contact_email:'ana@x.com'}:null,error:null}).then(res); return ()=>new Proxy({},h); }}; return new Proxy({},h); };
  window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange:()=>({data:{subscription:{}}})},
    from:tabla,functions:{invoke:async(n,o)=>{invocados.push([n,o&&o.body]);return {data:{success:true},error:null};}}})};
  window.Paddle={Environment:{set(){}},Initialize(){},Checkout:{open(){}}}; window.Chart=function(){};
  const scripts=[...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
  const main=scripts.find(s=>s.includes('[Seven Seas] build'));
  let boot=null; try{ window.eval(main+"\n;window.__t={recordar:(g,p,b)=>remindWaiverGuest(g,p,b),firma:(t)=>buildWaiverSigningUrl(t)};"); }catch(e){boot=e;}
  chk('arranca sin excepción',!boot,boot?String(boot).slice(0,200):'');
  const btn=window.document.createElement('button'); btn.textContent='Recordar';
  await window.__t.recordar('g-1','p-1',btn);
  chk('el botón de recordar llama a la función con sólo los dos ids',
    invocados.length===1 && invocados[0][0]==='send-waiver-reminder' && JSON.stringify(invocados[0][1])===JSON.stringify({groupId:'g-1',participantId:'p-1'}),
    JSON.stringify(invocados));
  chk('el link de firma sale del dominio público',window.__t.firma('tok')==='https://www.sevenseasops.com/index.html?waiver=tok');

  // ─── Marca: qué mail es de Seven Seas y cuál es del centro (10/12) ───
  // La invitación es de Seven Seas: banner y contact@ (que muestra el logo).
  // Lo que recibe un huésped es del centro: ni banner ni nuestra casilla.
  const inv=leer('send-staff-invite/index.ts');
  chk('la invitación lleva el banner de Seven Seas',/\$\{pieConBannerDeSevenSeas\(\)\}/.test(inv));
  chk('y sale de la casilla de Seven Seas',/desde: REMITENTE_SEVEN_SEAS/.test(inv));
  for (const f of ['send-booking-confirmation/index.ts','send-waiver-reminder/index.ts']){
    const s=leer(f);
    chk(f+': al huésped le escribe el centro, sin nuestra marca',!/pieConBannerDeSevenSeas|REMITENTE_SEVEN_SEAS/.test(s));
  }
  chk('el banner existe en assets',fs.existsSync(path.join(RAIZ,'assets','email-banner.png')));
  console.log('\n'+corridas+' corridas, '+fail+' fallos');
  process.exit(fail);
} catch(e){ console.log('FAIL  excepción: '+e.message); console.log(e.stack); process.exit(1); } })();
