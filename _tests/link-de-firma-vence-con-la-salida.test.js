// El link de firma vence con la fecha ACTUAL de la salida — 09/12.
//
//   node _tests/link-de-firma-vence-con-la-salida.test.js
//
// Encontrado mandando un mail real a la casilla de Fran: el recordatorio salió
// de una salida del 06/08 y el huésped recibió un link que abría «este link
// venció». Dos defectos detrás, los dos previenen y ninguno repara (medido: los
// 37 links de la base coincidían con su salida):
//   · se podía mandar un recordatorio de una salida pasada → link muerto;
//   · el vencimiento se fijaba al CREAR el link, así que una salida reprogramada
//     más tarde dejaba el link vencido antes del viaje.
//
// Lo que se afirma: la regla vive en UN archivo y se importa la VERDADERA (no
// una copia del test); las dos funciones de mail preguntan antes de mandar; y
// la página de firma decide con la fecha de la salida, no con lo guardado.
const fs=require('fs'); const path=require('path');
const RAIZ=path.join(__dirname,'..'); const FN=path.join(RAIZ,'supabase','functions');
const leer=(p)=>fs.readFileSync(path.join(FN,p),'utf8');
let fail=0;
function chk(n,ok,x){console.log((ok?'PASS  ':'FAIL  ')+n+(x?'  '+x:'')); if(!ok)fail=1;}

(async()=>{
try{
const url=require('url').pathToFileURL(path.join(FN,'_shared','vencimiento.ts')).href;
const m=await import(url);
const hoy=new Date('2026-12-09T15:00:00Z');

// ─── 1 · La regla ───
chk('tres días de gracia', m.DIAS_DE_GRACIA_DEL_LINK===3);
chk('vence al final del tercer día después de la salida',
    m.vencimientoDelLinkDeFirma('2026-12-06').toISOString()==='2026-12-09T23:59:59.000Z',
    m.vencimientoDelLinkDeFirma('2026-12-06').toISOString());
chk('salida de agosto: vencido (el caso de la prueba real)', m.linkDeFirmaVencido('2026-08-06',hoy)===true);
chk('salida hace 3 días: todavía sirve', m.linkDeFirmaVencido('2026-12-06',hoy)===false);
chk('salida hace 4 días: vencido', m.linkDeFirmaVencido('2026-12-05',hoy)===true);
chk('salida futura: sirve', m.linkDeFirmaVencido('2027-01-10',hoy)===false);
chk('sin fecha no se afirma que venció', m.linkDeFirmaVencido(null,hoy)===false && m.linkDeFirmaVencido('',hoy)===false);
chk('una fecha rota no se afirma vencida', m.linkDeFirmaVencido('06/08/2026',hoy)===false);

// ─── 2 · Un solo lugar ───
const archivos=[];
(function rec(d){ for(const f of fs.readdirSync(d)){ const p=path.join(d,f);
  if(fs.statSync(p).isDirectory()) rec(p); else if(p.endsWith('.ts')) archivos.push(p); } })(FN);
const conRegla=archivos.filter(p=>fs.readFileSync(p,'utf8').split('\n')
  .some(l=>/set(UTC)?Date\(/.test(l) && /\+\s*(3\b|DIAS_DE_GRACIA)/.test(l)));
chk('el «+3 días» se escribe en UN archivo de las funciones',
    conRegla.length===1 && conRegla[0].endsWith(path.join('_shared','vencimiento.ts')),
    conRegla.map(p=>path.relative(FN,p)).join(', '));

// ─── 3 · Las funciones de mail preguntan antes de mandar ───
const rec=leer('send-waiver-reminder/index.ts');
const iVenc=rec.indexOf('linkDeFirmaVencido(salida.trip_date)'), iLink=rec.indexOf('await linkDeFirmaDelGrupo(');
chk('recordatorio: pregunta si venció ANTES de armar el link', iVenc>0 && iLink>iVenc);
chk('recordatorio: con la salida pasada contesta 409 trip_over', /trip_over" \}, 409\)/.test(rec));
const conf=leer('send-booking-confirmation/index.ts');
const iV2=conf.indexOf('linkDeFirmaVencido(salida.trip_date)'), iM2=conf.indexOf('mandarMail(');
chk('confirmación: no se manda de una salida pasada', iV2>0 && iM2>iV2 && /skipped: "trip_over"/.test(conf));

// ─── 4 · La página de firma decide con la fecha de la salida ───
const firma=leer('waiver-remote-signing/index.ts');
chk('la página de firma importa la regla compartida', /from "\.\.\/_shared\/vencimiento\.ts"/.test(firma));
chk('lee la fecha actual de la salida del grupo', /select\("trips\(trip_date\)"\)/.test(firma));
chk('y decide con ella', /linkDeFirmaVencido\(fechaSalida\)/.test(firma));
chk('expires_at sólo cuando no hay salida', /fechaSalida\s*\?\s*linkDeFirmaVencido\(fechaSalida\)\s*:\s*!!\(link\.expires_at/.test(firma));

// ─── 5 · La app lo dice ───
const html=fs.readFileSync(path.join(RAIZ,'index.html'),'utf8');
chk('el botón distingue «la salida ya pasó» de «falló»', /error\.context\.status === 409/.test(html) && /wv_remind_trip_over/.test(html));
chk('en los dos idiomas', (html.match(/wv_remind_trip_over: '/g)||[]).length===2);
}catch(e){ chk('el test corre sin excepción', false, String(e&&e.stack||e).slice(0,300)); }
process.exit(fail);
})();
