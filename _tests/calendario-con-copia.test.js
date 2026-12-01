// El calendario guarda copia local de los rangos que se miran.
//
//   node _tests/calendario-con-copia.test.js
//
// Lo exige la regla 8: un interruptor sin un test en CADA posición no está
// probado, está escrito. La etapa 3a tuvo tres días un interruptor que no
// cambiaba nada, con la suite entera en verde — este archivo existe para que
// eso no se repita del lado del calendario.
//
// Lo que se afirma acá es la REGLA, no la forma: apagado no se guarda nada,
// encendido una lectura caída se contesta con la última copia buena y se dice
// de cuándo es. Si mañana cambia cómo se guarda, estos tests tienen que seguir
// pasando.
const fs=require('fs'); const {JSDOM}=require('./jsdom');
const P=require('path').join(__dirname,'..','index.html');
const html=fs.readFileSync(P,'utf8');
const dom=new JSDOM(html,{runScripts:'outside-only',url:'https://www.sevenseasops.com/'});
const {window}=dom;

// Qué contesta la base, y si tiene que fallar.
let filas=null, errorBase=null, lecturas=0;
function tabla(n){
  const h={get(t,prop){
    if(prop==='then') return (res,rej)=>{
      if(n==='trips'){
        lecturas++;
        if(errorBase) return Promise.resolve({data:null,error:errorBase}).then(res,rej);
        return Promise.resolve({data:filas,error:null}).then(res,rej);
      }
      // trip_types y cualquier otra: vacías y sin error.
      return Promise.resolve({data:[],count:0,error:null}).then(res,rej);
    };
    return ()=>new Proxy({},h);
  }};
  return new Proxy({},h);
}
window.supabase={createClient:()=>({
  auth:{getSession:async()=>({data:{session:null}}),getUser:async()=>({data:{user:{id:'u-1'}}}),
        onAuthStateChange:()=>({data:{subscription:{}}})},
  from:(n)=>tabla(n),functions:{invoke:async()=>({})}})};
window.Paddle={Environment:{set(){}},Initialize(){},Checkout:{open(){}}};
window.Chart=function(){};

const scripts=[...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
const main=scripts.find(s=>s.includes('[Seven Seas] build'));
const hook=main+"\n;window.__t={setOrg:(id)=>{currentOrgId=id;},setLoc:(id)=>{currentLocationId=id;},"+
  "copia:(v)=>{CALENDARIO_CON_COPIA=v;},verCopia:()=>CALENDARIO_CON_COPIA,"+
  "prendido:()=>calendarioConCopia(),"+
  "rango:(a,b)=>fetchTripsForRange(a,b),"+
  "nombre:(a,b)=>nombreEnCacheDeRangoDeSalidas(a,b),"+
  "clave:(n)=>cacheLocalClave(n),podar:()=>podarCopiasDeCalendario(),"+
  "guardar:(n,d)=>cacheLocalGuardar(n,d),"+
  "aviso:(e,c,g)=>avisoDeCalendario(e,c,g),"+
  "semana:async(d)=>{calDate=d;await renderWeekView();return document.getElementById('cal-body').innerHTML;}};";
let boot=null; try{window.eval(hook);}catch(e){boot=e;}

let fail=0, corridas=0;
function chk(n,ok,x){corridas++;console.log((ok?'PASS  ':'FAIL  ')+n+(x?'  '+x:''));if(!ok)fail=1;}
chk('arranca sin excepción',!boot,boot?String(boot).slice(0,200):'');

window.__t.setOrg('org-1'); window.__t.setLoc(null);

// ─── 1 · Es UN interruptor, y sigue siéndolo ───────────────────────────────
//
// Dos apariciones: la declaración y la función que la lee. Una tercera y dejó
// de ser interruptor — es la misma afirmación que cuida FUENTE_PLANTILLAS.
const apariciones=(html.match(/CALENDARIO_CON_COPIA/g)||[]).length;
chk('CALENDARIO_CON_COPIA aparece exactamente dos veces',apariciones===2,apariciones+' veces');
chk('nadie más que calendarioConCopia() la mira',
  /function calendarioConCopia\(\)\s*\{\s*return CALENDARIO_CON_COPIA === 'encendido'; \}/.test(html));

// ─── 2 · La clave separa locales ───────────────────────────────────────────
//
// Dos locales del mismo centro tienen calendarios distintos. Sin el local en
// la clave, uno vería las salidas del otro al quedarse sin señal.
window.__t.setLoc('loc-A');
const nA=window.__t.nombre('2026-11-01','2026-11-30');
window.__t.setLoc('loc-B');
const nB=window.__t.nombre('2026-11-01','2026-11-30');
chk('la clave distingue el local',nA!==nB,nA+' vs '+nB);
window.__t.setLoc(null);

const nOtroMes=window.__t.nombre('2026-12-01','2026-12-31');
chk('la clave distingue el rango',window.__t.nombre('2026-11-01','2026-11-30')!==nOtroMes);

(async()=>{ try {

  const ENE1=new Date(2026,0,1), ENE31=new Date(2026,0,31);
  const DOS=[{id:'t-1',trip_date:'2026-01-05'},{id:'t-2',trip_date:'2026-01-09'}];

  // ─── 3 · APAGADO: no se guarda nada ──────────────────────────────────────
  window.__t.copia('apagado');
  chk('apagado: calendarioConCopia() dice false',window.__t.prendido()===false);

  window.localStorage.clear();
  filas=DOS; errorBase=null;
  let r=await window.__t.rango(ENE1,ENE31);
  chk('apagado: la lectura buena devuelve las salidas',r.salidas.length===2,r.salidas.length+' salidas');
  chk('apagado: NO quedó ninguna copia guardada',window.localStorage.length===0,
    window.localStorage.length+' claves');

  // Y si la lectura falla, apagado no puede rescatar nada: lista vacía con el
  // error, que es el comportamiento de antes de este cambio.
  filas=null; errorBase={message:'Failed to fetch'};
  r=await window.__t.rango(ENE1,ENE31);
  chk('apagado: una lectura caída devuelve vacío con el error',
    r.salidas.length===0 && !!r.error);
  chk('apagado: deCopia es false',r.deCopia===false);

  // ─── 4 · ENCENDIDO: se guarda, y una caída se contesta con la copia ──────
  window.__t.copia('encendido');
  chk('encendido: calendarioConCopia() dice true',window.__t.prendido()===true);

  window.localStorage.clear();
  filas=DOS; errorBase=null;
  r=await window.__t.rango(ENE1,ENE31);
  chk('encendido: la lectura buena sigue devolviendo las salidas',r.salidas.length===2);
  // Por NOMBRE y no por cantidad. La primera versión de esto contaba claves y
  // esperaba una; son dos, porque además del rango se guarda el catálogo de
  // tipos. El código estaba bien y el test mal — contar es afirmar un número,
  // que es justo el error que este proyecto paga una y otra vez.
  chk('encendido: quedó la copia DE ESE RANGO',
    window.localStorage.getItem(window.__t.clave(window.__t.nombre('2026-01-01','2026-01-31')))!==null);
  // El catálogo de tipos va en su propia clave: es UNO para todo el centro, así
  // que una sola copia sirve a los doce meses que alguien mire. Sin él, una
  // salida de charter se dibujaría con el precio por persona.
  chk('encendido: el catálogo de tipos se guarda aparte',
    window.localStorage.getItem(window.__t.clave('tipos_de_salida'))!==null);
  chk('encendido: la lectura buena NO se marca como copia',r.deCopia===false);

  // Ahora se cae la red. Tiene que salir la copia, marcada y con fecha.
  filas=null; errorBase={message:'Failed to fetch'};
  r=await window.__t.rango(ENE1,ENE31);
  chk('encendido: la caída se contesta con la copia',r.salidas.length===2,r.salidas.length+' salidas');
  chk('encendido: viene marcada como copia',r.deCopia===true);
  chk('encendido: viene con la fecha de cuándo se guardó',!!r.guardado);
  chk('encendido: el error SE SIGUE devolviendo',!!r.error,
    'quien dibuja tiene que saber que la red falló para no ofrecer escribir');

  // ─── 5 · CAMBIAR EL INTERRUPTOR CAMBIA EL COMPORTAMIENTO ─────────────────
  //
  // Lo que la 3a no tenía. Mismo estado, misma lectura caída, misma copia
  // guardada en el disco: lo único distinto es la posición del interruptor.
  window.__t.copia('apagado');
  const rApagado=await window.__t.rango(ENE1,ENE31);
  window.__t.copia('encendido');
  const rPrendido=await window.__t.rango(ENE1,ENE31);
  chk('el interruptor CAMBIA el comportamiento con todo lo demás igual',
    rApagado.salidas.length===0 && rPrendido.salidas.length===2,
    'apagado '+rApagado.salidas.length+' · encendido '+rPrendido.salidas.length);

  // ─── 6 · El vacío de un fallo NUNCA se guarda ────────────────────────────
  //
  // Es el error que loadSignerStaff() tenía escondido hasta el 21/10: cachear
  // el [] de un error lo vuelve permanente.
  window.localStorage.clear();
  filas=null; errorBase={message:'Failed to fetch'};
  await window.__t.rango(new Date(2026,5,1),new Date(2026,5,30));
  chk('un fallo no deja copia nueva',window.localStorage.length===0,
    window.localStorage.length+' claves');

  // Un cero VERDADERO sí se guarda: un mes sin salidas es un dato.
  filas=[]; errorBase=null;
  await window.__t.rango(new Date(2026,5,1),new Date(2026,5,30));
  chk('un cero verdadero sí se guarda',window.localStorage.length===1,
    window.localStorage.length+' claves');

  // ─── 7 · La poda, que protege a las checklists ───────────────────────────
  //
  // La cuota llena no rompe sólo al calendario: rompe TODA la caché local,
  // incluida la de las checklists, que es la que importa en el barco.
  window.localStorage.clear();
  for(let i=1;i<=12;i++){
    window.__t.guardar('salidas_rango_todos_2026-'+String(i).padStart(2,'0')+'-01_2026-'+String(i).padStart(2,'0')+'-28',[{id:'x'+i}]);
  }
  chk('antes de podar hay 12 copias',window.localStorage.length===12,window.localStorage.length);
  window.__t.podar();
  chk('la poda deja como mucho 8',window.localStorage.length===8,window.localStorage.length+' quedaron');

  // Y no toca lo que no es del calendario — justamente lo que viene a proteger.
  window.__t.guardar('tripulacion',[{id:'s-1'}]);
  window.__t.guardar('salidas_2026-01-05',[{id:'t-9'}]);
  const antes=window.localStorage.length;
  window.__t.podar();
  chk('la poda no toca la tripulación ni las salidas de hoy',
    window.localStorage.length===antes,antes+' → '+window.localStorage.length);

  // ─── 8 · El aviso dice tres cosas distintas ──────────────────────────────
  chk('sin error y sin copia, el aviso está vacío',window.__t.aviso(null,false,null)==='');
  const avCopia=window.__t.aviso(null,true,Date.now());
  chk('con copia, el aviso aparece',avCopia.length>0);
  chk('con copia, el aviso lleva la fecha',/\d/.test(avCopia),
    'una copia sin fecha se lee como el dato de hoy');
  const avErr=window.__t.aviso({message:'Failed to fetch'},false,null);
  chk('con error y sin copia, el aviso aparece igual',avErr.length>0);

  // ─── 9 · Sin datos ni copia, la semana no dice «Sin salidas» ─────────────
  //
  // Visto el 01/12 en Chrome: «sin conexión» arriba y siete «Sin salidas» abajo.
  // Lo segundo afirma algo que no se pudo medir (regla 10).
  const hayCalBody=!!window.document.getElementById('cal-body');
  chk('(preparación) existe cal-body',hayCalBody);
  if(hayCalBody){
    const noTrips=window.eval("t('cal_no_trips')");
    const semanaRara=new Date('2031-03-12T12:00:00');   // un rango sin copia guardada
    errorBase={message:'TypeError: Failed to fetch',code:''}; filas=null;
    const falla=await window.__t.semana(semanaRara);
    chk('sin datos ni copia: ningún día dice «Sin salidas»',!falla.includes(noTrips),
      (falla.split(noTrips).length-1)+' veces');
    chk('sin datos ni copia: la grilla se dibuja igual',/week-grid-wrapper-v3/.test(falla));
    chk('sin datos ni copia: el aviso está arriba',/cal-aviso/.test(falla));
    errorBase=null; filas=[];
    const vacia=await window.__t.semana(new Date('2031-04-16T12:00:00'));
    chk('con la lectura buena y vacía: cada día SÍ dice «Sin salidas»',
      vacia.split(noTrips).length-1===7,(vacia.split(noTrips).length-1)+' veces');
  }

  console.log('\n'+corridas+' corridas, '+fail+' fallos');
  process.exit(fail);
} catch(e){ console.log('FAIL  excepción: '+e.message); console.log(e.stack); process.exit(1); } })();
