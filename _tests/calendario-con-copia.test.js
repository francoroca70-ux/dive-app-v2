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
  "semana:async(d)=>{calDate=d;await renderWeekView();return document.getElementById('cal-body').innerHTML;},"+
  "dia:async(d)=>{calDate=d;await renderDayView();return document.getElementById('cal-body').innerHTML;},"+
  "ventana:(d)=>ventanaDeCalendario(d),guardarVentana:()=>guardarVentanaDeCalendario(new Date('2026-12-02T12:00:00')),"+
  "olvidarVentana:()=>{ventanaGuardadaEn=0;},prefijoVentana:()=>cacheLocalClave(prefijoDeVentanaDeCalendario()),"+
  "contiene:(a,b)=>copiaQueContieneElRango(a,b),fecha:(d)=>fechaLocal(d),"+
  "tarjeta:(tr)=>tripCard(tr,0),idioma:(l)=>{currentLanguage=l;},verIdioma:()=>currentLanguage};";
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

  // ─── 10 · La ventana hacia adelante: qué cubre ───────────────────────────
  //
  // Pedido por Fran el 02/12: sin señal, el resto del mes y SIEMPRE al menos
  // cuatro semanas hacia adelante, aunque sea el último día del mes. Se afirma
  // para cada día de dos años, no para un ejemplo.
  window.__t.copia('encendido');
  const v1=window.__t.ventana(new Date('2026-12-02T12:00:00'));
  chk('el 02/12 la ventana va del 29/11 al 30/01 (8 semanas)',v1.startStr==='2026-11-29'&&v1.endStr==='2027-01-30',
    v1.startStr+' → '+v1.endStr);
  let malos=[];
  for(let d=new Date('2026-01-01T12:00:00'); d<new Date('2028-01-01T12:00:00'); d.setDate(d.getDate()+1)){
    const v=window.__t.ventana(new Date(d));
    const hoy=window.__t.fecha(d);
    const masOcho=window.__t.fecha(new Date(d.getTime()+56*864e5));
    const finMes=window.__t.fecha(new Date(d.getFullYear(),d.getMonth()+1,0,12));
    const iniMes=window.__t.fecha(new Date(d.getFullYear(),d.getMonth(),1,12));
    const iniSem=window.__t.fecha(new Date(d.getTime()-d.getDay()*864e5));
    if(!(v.startStr<=hoy && v.startStr<=iniMes && v.startStr<=iniSem && v.endStr>=masOcho && v.endStr>=finMes)) malos.push(hoy);
  }
  chk('en cada día de 2026 y 2027 cubre el mes entero, la semana y 8 semanas adelante',malos.length===0,
    malos.length?malos.slice(0,3).join(', '):'730 días');
  const vUlt=window.__t.ventana(new Date('2026-12-31T12:00:00'));
  chk('el último día del mes llega a 8 semanas adelante',vUlt.endStr>='2027-02-25',vUlt.endStr);

  // ─── 11 · Guardar la ventana ─────────────────────────────────────────────
  window.localStorage.clear();
  const filasVentana=[
    {id:'v1',trip_date:'2026-12-03',end_date:null,trip_time:'09:00'},
    {id:'v2',trip_date:'2026-12-20',end_date:null,trip_time:'09:00'},
    {id:'v3',trip_date:'2026-12-09',end_date:'2026-12-12',trip_time:'09:00'}];
  errorBase=null; filas=filasVentana; window.__t.olvidarVentana();
  const g1=await window.__t.guardarVentana();
  const clavesVentana=()=>{const p=window.__t.prefijoVentana();const r=[];for(let i=0;i<window.localStorage.length;i++){const k=window.localStorage.key(i);if(k.startsWith(p))r.push(k);}return r;};
  chk('con señal, la ventana se guarda',g1===true && clavesVentana().length===1,clavesVentana().join(','));
  const g2=await window.__t.guardarVentana();
  chk('no se vuelve a pedir antes de diez minutos',g2===false);
  window.__t.olvidarVentana(); errorBase={message:'Failed to fetch',code:''};
  const g3=await window.__t.guardarVentana();
  chk('si la lectura falla, NO se guarda el vacío y queda la anterior',g3===false && clavesVentana().length===1);
  errorBase=null; window.__t.olvidarVentana();
  await window.__t.guardarVentana();
  chk('una ventana nueva reemplaza a la anterior: hay una sola',clavesVentana().length===1);
  window.__t.copia('apagado'); window.__t.olvidarVentana();
  chk('con la copia del calendario apagada, no se guarda',(await window.__t.guardarVentana())===false);
  window.__t.copia('encendido');

  // La poda de las copias de rango no se lleva la ventana.
  for(let i=0;i<12;i++) window.__t.guardar(window.__t.nombre('2025-0'+((i%9)+1)+'-01','2025-0'+((i%9)+1)+'-2'+i%10),[]);
  window.__t.podar();
  chk('la poda de copias de rango no toca la ventana',clavesVentana().length===1);

  // ─── 12 · Sin señal, el rango se toma de la copia que lo contiene ────────
  const dia3=window.__t.contiene('2026-12-03','2026-12-03');
  chk('un día de adentro de la ventana sale de ahí',dia3 && dia3.filas.length===1 && dia3.filas[0].id==='v1',
    dia3?dia3.filas.map(f=>f.id).join(','):'nada');
  const dia10=window.__t.contiene('2026-12-10','2026-12-10');
  chk('una salida de varios días aparece en un día del medio',dia10 && dia10.filas.some(f=>f.id==='v3'));
  const fuera=window.__t.contiene('2027-01-25','2027-02-10');
  chk('un rango que se sale de la ventana NO se toma de ella',fuera===null);

  errorBase={message:'TypeError: Failed to fetch',code:''}; filas=null;
  const r20=await window.__t.rango(new Date('2026-12-20T12:00:00'),new Date('2026-12-20T12:00:00'));
  chk('sin señal y sin copia propia, el día sale de la ventana',r20.deCopia===true && r20.salidas.length===1 && r20.salidas[0].id==='v2',
    r20.salidas.map(s=>s.id).join(','));
  chk('y lleva la fecha de la ventana',!!r20.guardado);
  chk('y sigue devolviendo el error, para no ofrecer escribir',!!r20.error);

  // Un día de la ventana SIN salidas: la copia lo midió vacío.
  if(hayCalBody){
    const vacioCopia=await window.__t.dia(new Date('2026-12-05T12:00:00'));
    const noTripsDay=window.eval("t('cal_no_trips_day')"), noPudo=window.eval("t('lec_no_se_pudo')");
    chk('día vacío según la copia: dice «no hay salidas»',vacioCopia.includes(noTripsDay));
    chk('día vacío según la copia: NO dice «no se pudo cargar»',!vacioCopia.includes(noPudo));
    chk('día vacío según la copia: no ofrece agregar una salida',!/openNewTrip\(\)/.test(vacioCopia));
    chk('día vacío según la copia: el aviso de la copia está arriba',/cal-aviso/.test(vacioCopia));
  }
  errorBase=null;

  // ─── 13 · El estado de la salida se lee en el idioma de quien mira ───────
  //
  // Visto el 02/12: la tarjeta decía «SCHEDULED» con la app en español. Los
  // tres valores son los del CHECK `trips_status_check`.
  const idiomaAntes=window.__t.verIdioma();
  const insignia=(html)=>((html.match(/class="trip-status-badge[^"]*">([^<]*)</)||[])[1]||'').trim();
  const sal=(st)=>({id:'x',trip_date:'2026-12-02',trip_time:'09:00:00',status:st,trip_groups:[],trip_crew:[]});
  const ESTADOS={scheduled:['Scheduled','Programada'],completed:['Completed','Completada'],cancelled:['Cancelled','Cancelada']};
  for(const [st,[en,es]] of Object.entries(ESTADOS)){
    window.__t.idioma('es');
    chk('en español, '+st+' se lee «'+es+'»',insignia(window.__t.tarjeta(sal(st)))===es,insignia(window.__t.tarjeta(sal(st))));
    window.__t.idioma('en');
    chk('en inglés, '+st+' se lee «'+en+'»',insignia(window.__t.tarjeta(sal(st)))===en);
  }
  window.__t.idioma('es');
  chk('un estado que no conocemos se ve crudo, no vacío',insignia(window.__t.tarjeta(sal('raro')))==='raro');
  chk('la clase CSS sigue usando el valor crudo',/trip-status-badge cancelled/.test(window.__t.tarjeta(sal('cancelled'))));
  window.__t.idioma(idiomaAntes);

  console.log('\n'+corridas+' corridas, '+fail+' fallos');
  process.exit(fail);
} catch(e){ console.log('FAIL  excepción: '+e.message); console.log(e.stack); process.exit(1); } })();
