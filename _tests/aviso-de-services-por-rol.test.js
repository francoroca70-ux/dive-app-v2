// El aviso de services del inicio, filtrado por rol — index.html real en jsdom.
//
//   node _tests/aviso-de-services-por-rol.test.js
//
// Pedido por Fran el 08/12: un marinero mira reguladores y no motores; capitán,
// maquinista, dueño y encargado miran motores; instructores y divemasters, el
// equipo de buceo. Antes la tarjeta mostraba motores y compresor a TODOS y el
// equipo no aparecía nunca: el registro sólo marcaba en rojo el día exacto del
// vencimiento.
//
// Lo que se afirma es la regla, no la forma:
//   · cada rol ve lo suyo y NO pide a la red lo que no va a ver;
//   · el equipo avisa con ámbar dentro de los 14 días y rojo vencido;
//   · retirado o en reparación no avisa;
//   · el registro de equipo y la tarjeta dicen lo mismo de la misma pieza;
//   · el singular no se rompe con 1 (los tres bugs del 22/10 fueron de plural).
const fs=require('fs'); const {JSDOM}=require('./jsdom');
const P=require('path').join(__dirname,'..','index.html');
const html=fs.readFileSync(P,'utf8');
const dom=new JSDOM(html,{runScripts:'outside-only',url:'https://www.sevenseasops.com/'});
const {window}=dom;

let pedidas=[]; let filtros={};
let datos={engines:[],compressors:[],gear:[]};
function tabla(n){
  const ctx={tabla:n};
  const h={get(t,prop){
    if(prop==='then') return (res,rej)=>Promise.resolve(resolver(ctx)).then(res,rej);
    return (...args)=>{ if(prop==='lte') filtros[n+'.lte.'+args[0]]=args[1]; return new Proxy({},h); };
  }};
  return new Proxy({},h);
}
function resolver(ctx){
  pedidas.push(ctx.tabla);
  if(ctx.tabla in datos) return {data:datos[ctx.tabla],error:null};
  return {data:[],count:0,error:null};
}
window.supabase={createClient:()=>({
  auth:{getSession:async()=>({data:{session:null}}),getUser:async()=>({data:{user:{id:'u1'}}}),
        onAuthStateChange:()=>({data:{subscription:{}}})},
  from:(n)=>tabla(n), rpc:async()=>({data:null,error:null}),
  functions:{invoke:async()=>({})}})};
window.Paddle={Environment:{set(){}},Initialize(){},Checkout:{open(){}}};
window.Chart=function(){};
const scripts=[...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
const main=scripts.find(s=>s.includes('[Seven Seas] build'));
const hook=main+"\n;window.__t={"+
  "setOrg:(id)=>{currentOrgId=id;},setRol:(r)=>{currentUserRole=r;},"+
  "tarjeta:()=>buildMaintenanceDueHtml(),"+
  "estado:(g,h)=>estadoDeServiceDeEquipo(g,h),"+
  "texto:(st)=>textoDeServiceDeEquipo(st),"+
  "registro:(items)=>renderGearRegistry(items),"+
  "hoy:()=>fechaLocal(),"+
  "dias:GEAR_AVISO_DIAS};";
let boot=null; try{window.eval(hook);}catch(e){boot=e;}
const doc=window.document;
let fail=0;
function chk(n,ok,x){console.log((ok?'PASS  ':'FAIL  ')+n+(x?'  '+x:'')); if(!ok)fail=1;}
chk('arranca sin excepción',!boot,boot?String(boot).slice(0,200):'');

function masDias(base,d){ const x=new Date(base+'T12:00:00'); x.setDate(x.getDate()+d);
  return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0'); }
const plano=(s)=>s.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();

(async () => {
try{
const T=window.__t;
T.setOrg('org-1');
const hoy=T.hoy();

// ─── 1 · La regla de fecha, en un lugar ───
chk('el aviso es de 14 días', T.dias===14);
const e=(d,status)=>T.estado({next_service_date:masDias(hoy,d),status:status||'available'},hoy);
chk('a 20 días: nada que avisar', e(20).state==='ok');
chk('a 14 días: ámbar', e(14).state==='due');
chk('hoy: ámbar, no rojo (todavía se puede hacer hoy)', e(0).state==='due');
chk('ayer: rojo', e(-1).state==='overdue');
chk('sin fecha: null', T.estado({status:'available'},hoy)===null);
chk('retirado no avisa', e(-5,'retired')===null);
chk('en reparación no avisa (ya está en el taller)', e(-5,'in_repair')===null);

// ─── 2 · El texto, con el singular cuidado ───
chk('vence hoy', T.texto(e(0))==='Due today', T.texto(e(0)));
chk('1 día adelante dice mañana', T.texto(e(1))==='Due tomorrow', T.texto(e(1)));
chk('n días', T.texto(e(9))==='Due in 9 days', T.texto(e(9)));
chk('vencido hace 1 día, en singular', T.texto(e(-1))==='Overdue by 1 day', T.texto(e(-1)));
chk('vencido hace n días', T.texto(e(-3))==='Overdue by 3 days', T.texto(e(-3)));

// ─── 3 · Qué ve cada rol ───
datos={
  engines:[{id:'m1',name:'Babor',current_hours:99,service_interval_hours:100,boats:{name:'Mako'}}],
  compressors:[{id:'c1',name:'Bauer',current_hours:49,filter_interval_hours:50,boats:null,locations:{name:'Muelle'}}],
  gear:[{id:'g1',name:'Reg Apeks #3',category:'Regulator',status:'available',next_service_date:masDias(hoy,5),locations:null},
        {id:'g2',name:'BCD M',category:'BCD',status:'available',next_service_date:masDias(hoy,-2),locations:null}]
};
async function ve(rol){ T.setRol(rol); pedidas=[]; filtros={}; const h=await T.tarjeta(); return {h, txt:plano(h), pedidas:[...pedidas]}; }

let r=await ve('deckhand');
chk('marinero: ve el regulador', /Reg Apeks #3/.test(r.txt));
chk('marinero: NO ve el motor', !/Babor/.test(r.txt), r.txt.slice(0,120));
chk('marinero: ve el compresor (llena sus tanques)', /Bauer/.test(r.txt));
chk('marinero: ni siquiera pide motores a la red', !r.pedidas.includes('engines'), r.pedidas.join(','));
chk('marinero: botón a Equipo, no a Flota... salvo por el compresor',
    /Gear &amp; Equipment|Gear & Equipment/.test(r.h) && /Open Fleet/.test(r.h));

r=await ve('engineer');
chk('maquinista: ve el motor', /Babor/.test(r.txt));
chk('maquinista: NO ve el equipo de buceo', !/Reg Apeks|BCD M/.test(r.txt));
chk('maquinista: no pide equipo a la red', !r.pedidas.includes('gear'));
chk('maquinista: sin botón a Equipo', !/Gear &amp; Equipment|Gear & Equipment/.test(r.h));

r=await ve('instructor');
chk('instructor: ve el equipo', /Reg Apeks/.test(r.txt) && /BCD M/.test(r.txt));
chk('instructor: no ve motores', !/Babor/.test(r.txt));

r=await ve('captain');
chk('capitán: ve motor y equipo', /Babor/.test(r.txt) && /Reg Apeks/.test(r.txt));

r=await ve('owner');
chk('dueño: ve todo', /Babor/.test(r.txt) && /Bauer/.test(r.txt) && /BCD M/.test(r.txt));
chk('el equipo se pide sólo hasta la ventana de 14 días',
    filtros['gear.lte.next_service_date']===masDias(hoy,14), filtros['gear.lte.next_service_date']);
chk('lo vencido va primero', r.txt.indexOf('BCD M') < r.txt.indexOf('Reg Apeks'));
chk('el vencido dice cuánto', /Overdue by 2 days/.test(r.txt));
chk('el próximo dice cuándo', /Due in 5 days/.test(r.txt));

for(const rol of ['front_desk','steward','head_steward','rol-que-no-existe']){
  r=await ve(rol);
  chk(rol+': no ve la tarjeta y no sale a la red', r.h==='' && r.pedidas.length===0, r.pedidas.join(','));
}

// Con todo al día, la tarjeta no aparece (no se felicita por lo que está bien).
datos={engines:[],compressors:[],gear:[{id:'g3',name:'Reg nuevo',category:'Regulator',status:'available',next_service_date:masDias(hoy,60)}]};
r=await ve('owner');
chk('sin nada por vencer, no hay tarjeta', r.h==='');

// Una pieza retirada no aparece aunque esté vencida.
datos={engines:[],compressors:[],gear:[{id:'g4',name:'Reg viejo',category:'Regulator',status:'retired',next_service_date:masDias(hoy,-30)}]};
r=await ve('deckhand');
chk('retirada vencida: no aparece', r.h==='');

// ─── 4 · El registro de equipo dice lo mismo, con ámbar antes ───
const lista=doc.getElementById('gear-registry-list');
chk('existe la lista del registro', !!lista);
T.registro([
  {id:'a',name:'Reg A',category:'Regulator',status:'available',next_service_date:masDias(hoy,5)},
  {id:'b',name:'Reg B',category:'Regulator',status:'available',next_service_date:masDias(hoy,-1)},
  {id:'c',name:'Reg C',category:'Regulator',status:'available',next_service_date:masDias(hoy,90)}
]);
const tarjetas=[...lista.querySelectorAll('.card')];
const insignia=(i)=>{ const b=tarjetas[i].querySelector('h2 .role-badge'); return b?{t:b.textContent,c:b.getAttribute('style')}:null; };
chk('registro: a 5 días lleva insignia ámbar', insignia(0) && /Due in 5 days/.test(insignia(0).t) && /#EF9F27/i.test(insignia(0).c), JSON.stringify(insignia(0)));
chk('registro: vencida lleva insignia roja', insignia(1) && /Overdue by 1 day/.test(insignia(1).t) && /--error/.test(insignia(1).c));
chk('registro: a 90 días no lleva insignia', insignia(2)===null);
}catch(err){ chk('el test corre sin excepción', false, String(err&&err.stack||err).slice(0,300)); }
console.log(fail?'\nFALLÓ':'\nOK');
process.exit(fail);
})();
